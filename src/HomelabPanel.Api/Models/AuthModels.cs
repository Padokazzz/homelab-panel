namespace HomelabPanel.Api.Models;

public sealed record LoginRequest(string? Username, string? Password);

public sealed record ChangePasswordRequest(string? CurrentPassword, string? NewPassword);

public sealed record AuthUserDto(
    string Username,
    bool MustChangePassword,
    DateTimeOffset ExpiresAtUtc);

public sealed record AuditLogDto(
    long Id,
    string Actor,
    string Action,
    string? Target,
    string Result,
    string? Detail,
    string? IpAddress,
    DateTimeOffset CreatedAtUtc);

public sealed record UserRecord(
    long Id,
    string Username,
    string PasswordHash,
    bool MustChangePassword);

public sealed record SessionRecord(
    long UserId,
    string Username,
    bool MustChangePassword,
    DateTimeOffset ExpiresAtUtc);
