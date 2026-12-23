using HomelabPanel.Api.Models;

namespace HomelabPanel.Api.Services;

/// <summary>
/// Lista fechada e explícita dos únicos containers Docker que o painel pode consultar.
/// </summary>
public static class AllowedServicesCatalog
{
    public const int DefaultLogTail = 200;
    public const int MinLogTail = 1;
    public const int MaxLogTail = 1000;

    private static readonly ServiceDefinition[] ServicesList =
    [
        new("uptime-kuma", "Uptime Kuma", "http://uptime.home.arpa"),
        new("adguardhome", "AdGuard Home", "http://adguard.home.arpa"),
        new("nginx-proxy-manager", "Nginx Proxy Manager", null),
        new("portainer", "Portainer", "http://portainer.home.arpa"),
        new("netdata", "Netdata", "http://netdata.home.arpa"),
        new("samba", "Samba", null),
    ];

    private static readonly Dictionary<string, ServiceDefinition> ServicesByName =
        ServicesList.ToDictionary(service => service.Name, StringComparer.Ordinal);

    public static IReadOnlyList<ServiceDefinition> All => ServicesList;

    public static bool TryGet(string? name, out ServiceDefinition definition)
    {
        if (string.IsNullOrEmpty(name))
        {
            definition = default!;
            return false;
        }

        return ServicesByName.TryGetValue(name, out definition!);
    }

    public static bool ValidateTail(int? tail, out int normalizedTail, out string? error)
    {
        if (tail is null)
        {
            normalizedTail = DefaultLogTail;
            error = null;
            return true;
        }

        if (tail.Value < MinLogTail || tail.Value > MaxLogTail)
        {
            normalizedTail = 0;
            error = $"O parâmetro 'tail' deve estar entre {MinLogTail} e {MaxLogTail}.";
            return false;
        }

        normalizedTail = tail.Value;
        error = null;
        return true;
    }
}
