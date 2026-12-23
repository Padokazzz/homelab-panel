using System.Security.Cryptography;

namespace HomelabPanel.Api.Services;

/// <summary>
/// Hash de senha usando PBKDF2-SHA256 com salt aleatório e comparação em tempo constante.
/// </summary>
public static class PasswordHasher
{
    public const int DefaultIterations = 120_000;
    public const int SaltSizeBytes = 16;
    public const int HashSizeBytes = 32;
    public const int MinPasswordLength = 8;
    public const int MaxPasswordLength = 128;

    private const string AlgorithmPrefix = "pbkdf2-sha256";

    public static string Hash(string password, int iterations = DefaultIterations)
    {
        ArgumentException.ThrowIfNullOrEmpty(password);
        if (iterations < 10_000)
        {
            throw new ArgumentOutOfRangeException(nameof(iterations), "Número de iterações abaixo do mínimo seguro.");
        }

        var salt = RandomNumberGenerator.GetBytes(SaltSizeBytes);
        var hash = Rfc2898DeriveBytes.Pbkdf2(
            password,
            salt,
            iterations,
            HashAlgorithmName.SHA256,
            HashSizeBytes);

        return $"{AlgorithmPrefix}${iterations}${Convert.ToBase64String(salt)}${Convert.ToBase64String(hash)}";
    }

    public static bool Verify(string password, string encodedHash)
    {
        if (string.IsNullOrEmpty(password) || string.IsNullOrWhiteSpace(encodedHash))
        {
            return false;
        }

        var parts = encodedHash.Split('$');
        if (parts.Length != 4 || !string.Equals(parts[0], AlgorithmPrefix, StringComparison.Ordinal))
        {
            return false;
        }

        if (!int.TryParse(parts[1], out var iterations) || iterations < 10_000 || iterations > 1_000_000)
        {
            return false;
        }

        byte[] salt;
        byte[] expectedHash;
        try
        {
            salt = Convert.FromBase64String(parts[2]);
            expectedHash = Convert.FromBase64String(parts[3]);
        }
        catch (FormatException)
        {
            return false;
        }

        if (salt.Length < 8 || expectedHash.Length == 0)
        {
            return false;
        }

        var actualHash = Rfc2898DeriveBytes.Pbkdf2(
            password,
            salt,
            iterations,
            HashAlgorithmName.SHA256,
            expectedHash.Length);

        return CryptographicOperations.FixedTimeEquals(actualHash, expectedHash);
    }

    public static bool ValidateNewPassword(string? password, out string? error)
    {
        if (string.IsNullOrWhiteSpace(password))
        {
            error = "Informe a nova senha.";
            return false;
        }

        if (password.Length < MinPasswordLength)
        {
            error = $"A nova senha deve ter pelo menos {MinPasswordLength} caracteres.";
            return false;
        }

        if (password.Length > MaxPasswordLength)
        {
            error = $"A nova senha deve ter no máximo {MaxPasswordLength} caracteres.";
            return false;
        }

        error = null;
        return true;
    }
}
