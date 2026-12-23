namespace HomelabPanel.Api.Services;

public sealed record PanelOptions(
    bool MockMode,
    Uri? DockerProxyUrl,
    string SystemDiskPath,
    string ExternalDiskPath,
    int SseIntervalSeconds)
{
    public const int DefaultSseIntervalSeconds = 5;
    public const int MinSseIntervalSeconds = 2;
    public const int MaxSseIntervalSeconds = 60;

    public static PanelOptions FromConfiguration(IConfiguration configuration)
    {
        var mockMode = ParseBool(configuration["PANEL_MOCK"]);
        var systemDiskPath = GetNonEmptyOrDefault(configuration["PANEL_SYSTEM_DISK_PATH"], "/");
        var externalDiskPath = GetNonEmptyOrDefault(configuration["PANEL_EXTERNAL_DISK_PATH"], "/mnt/homelab");

        var rawInterval = configuration["PANEL_SSE_INTERVAL_SECONDS"];
        var sseInterval = int.TryParse(rawInterval, out var parsed)
            ? Math.Clamp(parsed, MinSseIntervalSeconds, MaxSseIntervalSeconds)
            : DefaultSseIntervalSeconds;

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
            SseIntervalSeconds: sseInterval);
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

    private static bool ParseBool(string? value) =>
        string.Equals(value?.Trim(), "true", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(value?.Trim(), "1", StringComparison.Ordinal);

    private static string GetNonEmptyOrDefault(string? value, string fallback) =>
        string.IsNullOrWhiteSpace(value) ? fallback : value.Trim();
}
