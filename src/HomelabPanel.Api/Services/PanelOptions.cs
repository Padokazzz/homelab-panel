namespace HomelabPanel.Api.Services;

public sealed record PanelOptions(
    bool MockMode,
    Uri? DockerProxyUrl,
    string SystemDiskPath,
    string ExternalDiskPath,
    int SseIntervalSeconds,
    string DbPath,
    string? InitialAdminPassword,
    bool CookieSecure,
    int SessionLifetimeHours,
    int LoginRateLimitPerMinute)
{
    public const int DefaultSseIntervalSeconds = 5;
    public const int MinSseIntervalSeconds = 2;
    public const int MaxSseIntervalSeconds = 60;
    public const int DefaultSessionLifetimeHours = 24;
    public const int DefaultLoginRateLimitPerMinute = 5;

    public static PanelOptions FromConfiguration(IConfiguration configuration)
    {
        var mockMode = ParseBool(configuration["PANEL_MOCK"]);
        var systemDiskPath = GetNonEmptyOrDefault(configuration["PANEL_SYSTEM_DISK_PATH"], "/");
        var externalDiskPath = GetNonEmptyOrDefault(configuration["PANEL_EXTERNAL_DISK_PATH"], "/mnt/homelab");
        var dbPath = GetNonEmptyOrDefault(configuration["PANEL_DB_PATH"], "/data/panel.db");
        var initialAdminPassword = string.IsNullOrEmpty(configuration["PANEL_ADMIN_PASSWORD"])
            ? null
            : configuration["PANEL_ADMIN_PASSWORD"];
        var cookieSecure = ParseBool(configuration["PANEL_COOKIE_SECURE"]);

        var sseInterval = ParseClampedInt(
            configuration["PANEL_SSE_INTERVAL_SECONDS"],
            DefaultSseIntervalSeconds,
            MinSseIntervalSeconds,
            MaxSseIntervalSeconds);

        var sessionHours = ParseClampedInt(
            configuration["PANEL_SESSION_HOURS"],
            DefaultSessionLifetimeHours,
            1,
            168);

        var loginRateLimit = ParseClampedInt(
            configuration["PANEL_LOGIN_RATE_LIMIT"],
            DefaultLoginRateLimitPerMinute,
            1,
            60);

        var rawProxyUrl = configuration["DOCKER_PROXY_URL"];
        Uri? proxyUrl = null;

        if (!mockMode)
        {
            if (string.IsNullOrWhiteSpace(rawProxyUrl))
            {
                throw new InvalidOperationException(
                    "Defina DOCKER_PROXY_URL (ex.: http://docker-proxy:2375) ou ative PANEL_MOCK=true.");
            }

            proxyUrl = ValidateProxyUri(rawProxyUrl);
        }
        else if (!string.IsNullOrWhiteSpace(rawProxyUrl))
        {
            proxyUrl = ValidateProxyUri(rawProxyUrl);
        }

        return new PanelOptions(
            MockMode: mockMode,
            DockerProxyUrl: proxyUrl,
            SystemDiskPath: systemDiskPath,
            ExternalDiskPath: externalDiskPath,
            SseIntervalSeconds: sseInterval,
            DbPath: dbPath,
            InitialAdminPassword: initialAdminPassword,
            CookieSecure: cookieSecure,
            SessionLifetimeHours: sessionHours,
            LoginRateLimitPerMinute: loginRateLimit);
    }

    public static Uri ValidateProxyUri(string rawUrl)
    {
        if (!Uri.TryCreate(rawUrl.Trim(), UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            throw new InvalidOperationException(
                "DOCKER_PROXY_URL deve ser uma URL HTTP ou HTTPS válida para o docker-socket-proxy (nunca unix://).");
        }

        return uri.AbsoluteUri.EndsWith('/')
            ? uri
            : new Uri(uri.AbsoluteUri + "/");
    }

    private static int ParseClampedInt(string? raw, int fallback, int min, int max) =>
        int.TryParse(raw, out var parsed) ? Math.Clamp(parsed, min, max) : fallback;

    private static bool ParseBool(string? value) =>
        string.Equals(value?.Trim(), "true", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(value?.Trim(), "1", StringComparison.Ordinal);

    private static string GetNonEmptyOrDefault(string? value, string fallback) =>
        string.IsNullOrWhiteSpace(value) ? fallback : value.Trim();
}
