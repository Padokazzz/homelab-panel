using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using HomelabPanel.Api.Models;
using Microsoft.Data.Sqlite;

namespace HomelabPanel.Api.Services;

/// <summary>
/// Repositório SQLite enxuto para usuário único, sessões, auditoria e configurações.
/// </summary>
public sealed class PanelDatabase
{
    public const string DefaultAdminUsername = "admin";
    public const int DefaultAuditLimit = 50;
    public const int MaxAuditLimit = 200;

    private readonly PanelOptions _options;
    private readonly string _connectionString;
    private readonly SemaphoreSlim _initLock = new(1, 1);
    private bool _initialized;

    public PanelDatabase(PanelOptions options)
    {
        _options = options;
        var builder = new SqliteConnectionStringBuilder
        {
            DataSource = options.DbPath,
            Mode = SqliteOpenMode.ReadWriteCreate,
            Cache = SqliteCacheMode.Shared,
            Pooling = true,
        };
        _connectionString = builder.ToString();
    }

    public async Task InitializeAsync(CancellationToken cancellationToken = default)
    {
        if (_initialized)
        {
            return;
        }

        await _initLock.WaitAsync(cancellationToken);
        try
        {
            if (_initialized)
            {
                return;
            }

            EnsureDirectoryExists(_options.DbPath);

            await using var connection = await OpenConnectionAsync(cancellationToken);
            await ExecuteNonQueryAsync(connection, """
                PRAGMA journal_mode = WAL;
                PRAGMA foreign_keys = ON;
                PRAGMA busy_timeout = 5000;

                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    must_change_password INTEGER NOT NULL DEFAULT 1,
                    created_at_utc TEXT NOT NULL,
                    updated_at_utc TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL,
                    created_at_utc TEXT NOT NULL,
                    expires_at_utc TEXT NOT NULL,
                    ip_address TEXT NULL,
                    user_agent TEXT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at_utc);

                CREATE TABLE IF NOT EXISTS audit_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    actor TEXT NOT NULL,
                    action TEXT NOT NULL,
                    target TEXT NULL,
                    result TEXT NOT NULL,
                    detail TEXT NULL,
                    ip_address TEXT NULL,
                    created_at_utc TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at_utc DESC);

                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL,
                    updated_at_utc TEXT NOT NULL
                );
                """, cancellationToken);

            await BootstrapAdminUserAsync(connection, cancellationToken);
            _initialized = true;
        }
        finally
        {
            _initLock.Release();
        }
    }

    public async Task<UserRecord?> GetUserByUsernameAsync(string username, CancellationToken cancellationToken)
    {
        await using var connection = await OpenConnectionAsync(cancellationToken);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT id, username, password_hash, must_change_password
            FROM users
            WHERE username = $username
            LIMIT 1;
            """;
        command.Parameters.AddWithValue("$username", username);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return null;
        }

        return new UserRecord(
            Id: reader.GetInt64(0),
            Username: reader.GetString(1),
            PasswordHash: reader.GetString(2),
            MustChangePassword: reader.GetInt64(3) != 0);
    }

    public async Task UpdatePasswordAsync(long userId, string newPasswordHash, CancellationToken cancellationToken)
    {
        var now = FormatUtc(DateTimeOffset.UtcNow);
        await using var connection = await OpenConnectionAsync(cancellationToken);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            UPDATE users
            SET password_hash = $passwordHash,
                must_change_password = 0,
                updated_at_utc = $updatedAtUtc
            WHERE id = $userId;
            """;
        command.Parameters.AddWithValue("$passwordHash", newPasswordHash);
        command.Parameters.AddWithValue("$updatedAtUtc", now);
        command.Parameters.AddWithValue("$userId", userId);
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    public async Task<(string RawToken, DateTimeOffset ExpiresAtUtc)> CreateSessionAsync(
        long userId,
        TimeSpan lifetime,
        string? ipAddress,
        string? userAgent,
        CancellationToken cancellationToken)
    {
        var tokenBytes = RandomNumberGenerator.GetBytes(32);
        var rawToken = Convert.ToBase64String(tokenBytes)
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');

        var tokenHash = HashToken(rawToken);
        var now = DateTimeOffset.UtcNow;
        var expiresAt = now.Add(lifetime);

        await using var connection = await OpenConnectionAsync(cancellationToken);

        await DeleteExpiredSessionsAsync(connection, now, cancellationToken);

        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO sessions (token_hash, user_id, created_at_utc, expires_at_utc, ip_address, user_agent)
            VALUES ($tokenHash, $userId, $createdAtUtc, $expiresAtUtc, $ipAddress, $userAgent);
            """;
        command.Parameters.AddWithValue("$tokenHash", tokenHash);
        command.Parameters.AddWithValue("$userId", userId);
        command.Parameters.AddWithValue("$createdAtUtc", FormatUtc(now));
        command.Parameters.AddWithValue("$expiresAtUtc", FormatUtc(expiresAt));
        command.Parameters.AddWithValue("$ipAddress", (object?)Truncate(ipAddress, 64) ?? DBNull.Value);
        command.Parameters.AddWithValue("$userAgent", (object?)Truncate(userAgent, 256) ?? DBNull.Value);
        await command.ExecuteNonQueryAsync(cancellationToken);

        return (rawToken, expiresAt);
    }

    public async Task<SessionRecord?> GetValidSessionAsync(string? rawToken, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(rawToken))
        {
            return null;
        }

        var tokenHash = HashToken(rawToken);
        var now = DateTimeOffset.UtcNow;

        await using var connection = await OpenConnectionAsync(cancellationToken);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT u.id, u.username, u.must_change_password, s.expires_at_utc
            FROM sessions s
            INNER JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = $tokenHash
            LIMIT 1;
            """;
        command.Parameters.AddWithValue("$tokenHash", tokenHash);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return null;
        }

        var expiresAt = ParseUtc(reader.GetString(3));
        if (expiresAt <= now)
        {
            await reader.CloseAsync();
            await DeleteSessionByHashAsync(connection, tokenHash, cancellationToken);
            return null;
        }

        return new SessionRecord(
            UserId: reader.GetInt64(0),
            Username: reader.GetString(1),
            MustChangePassword: reader.GetInt64(2) != 0,
            ExpiresAtUtc: expiresAt);
    }

    public async Task DeleteSessionAsync(string? rawToken, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(rawToken))
        {
            return;
        }

        await using var connection = await OpenConnectionAsync(cancellationToken);
        await DeleteSessionByHashAsync(connection, HashToken(rawToken), cancellationToken);
    }

    public async Task DeleteOtherSessionsAsync(
        long userId,
        string? keepRawToken,
        CancellationToken cancellationToken)
    {
        await using var connection = await OpenConnectionAsync(cancellationToken);
        await using var command = connection.CreateCommand();

        if (string.IsNullOrWhiteSpace(keepRawToken))
        {
            command.CommandText = "DELETE FROM sessions WHERE user_id = $userId;";
            command.Parameters.AddWithValue("$userId", userId);
        }
        else
        {
            command.CommandText = "DELETE FROM sessions WHERE user_id = $userId AND token_hash <> $tokenHash;";
            command.Parameters.AddWithValue("$userId", userId);
            command.Parameters.AddWithValue("$tokenHash", HashToken(keepRawToken));
        }

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    public async Task AppendAuditAsync(
        string actor,
        string action,
        string? target,
        string result,
        string? detail,
        string? ipAddress,
        CancellationToken cancellationToken)
    {
        await using var connection = await OpenConnectionAsync(cancellationToken);
        await InsertAuditRowAsync(connection, actor, action, target, result, detail, ipAddress, cancellationToken);
    }

    public async Task<IReadOnlyList<AuditLogDto>> ListAuditAsync(int limit, CancellationToken cancellationToken)
    {
        var safeLimit = Math.Clamp(limit, 1, MaxAuditLimit);
        var entries = new List<AuditLogDto>(safeLimit);

        await using var connection = await OpenConnectionAsync(cancellationToken);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT id, actor, action, target, result, detail, ip_address, created_at_utc
            FROM audit_logs
            ORDER BY id DESC
            LIMIT $limit;
            """;
        command.Parameters.AddWithValue("$limit", safeLimit);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            entries.Add(new AuditLogDto(
                Id: reader.GetInt64(0),
                Actor: reader.GetString(1),
                Action: reader.GetString(2),
                Target: reader.IsDBNull(3) ? null : reader.GetString(3),
                Result: reader.GetString(4),
                Detail: reader.IsDBNull(5) ? null : reader.GetString(5),
                IpAddress: reader.IsDBNull(6) ? null : reader.GetString(6),
                CreatedAtUtc: ParseUtc(reader.GetString(7))));
        }

        return entries;
    }

    public static string HashToken(string rawToken)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(rawToken));
        return Convert.ToHexString(bytes);
    }

    private async Task BootstrapAdminUserAsync(SqliteConnection connection, CancellationToken cancellationToken)
    {
        await using var countCmd = connection.CreateCommand();
        countCmd.CommandText = "SELECT COUNT(*) FROM users;";
        var count = (long)(await countCmd.ExecuteScalarAsync(cancellationToken) ?? 0L);

        if (count > 0)
        {
            return;
        }

        if (string.IsNullOrWhiteSpace(_options.InitialAdminPassword))
        {
            throw new InvalidOperationException(
                "Defina PANEL_ADMIN_PASSWORD no ambiente para criar o usuário administrador no primeiro boot.");
        }

        var now = FormatUtc(DateTimeOffset.UtcNow);
        var passwordHash = PasswordHasher.Hash(_options.InitialAdminPassword);

        await using var insertCmd = connection.CreateCommand();
        insertCmd.CommandText = """
            INSERT INTO users (username, password_hash, must_change_password, created_at_utc, updated_at_utc)
            VALUES ($username, $passwordHash, 1, $now, $now);
            """;
        insertCmd.Parameters.AddWithValue("$username", DefaultAdminUsername);
        insertCmd.Parameters.AddWithValue("$passwordHash", passwordHash);
        insertCmd.Parameters.AddWithValue("$now", now);
        await insertCmd.ExecuteNonQueryAsync(cancellationToken);

        await InsertAuditRowAsync(
            connection,
            actor: "system",
            action: "auth.bootstrap",
            target: DefaultAdminUsername,
            result: "success",
            detail: "Usuário inicial criado com troca de senha obrigatória.",
            ipAddress: null,
            cancellationToken);
    }

    private static async Task InsertAuditRowAsync(
        SqliteConnection connection,
        string actor,
        string action,
        string? target,
        string result,
        string? detail,
        string? ipAddress,
        CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO audit_logs (actor, action, target, result, detail, ip_address, created_at_utc)
            VALUES ($actor, $action, $target, $result, $detail, $ipAddress, $createdAtUtc);
            """;
        command.Parameters.AddWithValue("$actor", Truncate(actor, 64) ?? "unknown");
        command.Parameters.AddWithValue("$action", Truncate(action, 64) ?? "unknown");
        command.Parameters.AddWithValue("$target", (object?)Truncate(target, 128) ?? DBNull.Value);
        command.Parameters.AddWithValue("$result", Truncate(result, 32) ?? "unknown");
        command.Parameters.AddWithValue("$detail", (object?)Truncate(detail, 256) ?? DBNull.Value);
        command.Parameters.AddWithValue("$ipAddress", (object?)Truncate(ipAddress, 64) ?? DBNull.Value);
        command.Parameters.AddWithValue("$createdAtUtc", FormatUtc(DateTimeOffset.UtcNow));
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task DeleteExpiredSessionsAsync(
        SqliteConnection connection,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM sessions WHERE expires_at_utc <= $now;";
        command.Parameters.AddWithValue("$now", FormatUtc(now));
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task DeleteSessionByHashAsync(
        SqliteConnection connection,
        string tokenHash,
        CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM sessions WHERE token_hash = $tokenHash;";
        command.Parameters.AddWithValue("$tokenHash", tokenHash);
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private async Task<SqliteConnection> OpenConnectionAsync(CancellationToken cancellationToken)
    {
        var connection = new SqliteConnection(_connectionString);
        await connection.OpenAsync(cancellationToken);
        return connection;
    }

    private static async Task ExecuteNonQueryAsync(
        SqliteConnection connection,
        string sql,
        CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static void EnsureDirectoryExists(string dbPath)
    {
        if (string.IsNullOrWhiteSpace(dbPath) || dbPath == ":memory:")
        {
            return;
        }

        var fullPath = Path.GetFullPath(dbPath);
        var directory = Path.GetDirectoryName(fullPath);
        if (!string.IsNullOrWhiteSpace(directory))
        {
            Directory.CreateDirectory(directory);
        }
    }

    private static string FormatUtc(DateTimeOffset value) =>
        value.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture);

    private static DateTimeOffset ParseUtc(string value) =>
        DateTimeOffset.Parse(value, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind).ToUniversalTime();

    private static string? Truncate(string? value, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        var trimmed = value.Trim();
        return trimmed.Length <= maxLength ? trimmed : trimmed[..maxLength];
    }
}
