using HomelabPanel.Api.Models;

namespace HomelabPanel.Api.Services;

public sealed class MockSystemMetricsProvider : ISystemMetricsProvider
{
    private const long TotalMemoryBytes = 1_932_735_283; // ~1.8 GiB (Atom x5-Z8350)
    private static readonly DateTimeOffset BootTimeUtc = DateTimeOffset.UtcNow.AddDays(-12).AddHours(-4).AddMinutes(-37);
    private readonly PanelOptions _options;
    private int _tick;

    public MockSystemMetricsProvider(PanelOptions options)
    {
        _options = options;
    }

    public Task<SystemMetricsSnapshot> GetSnapshotAsync(CancellationToken cancellationToken)
    {
        var tick = Interlocked.Increment(ref _tick);
        var now = DateTimeOffset.UtcNow;

        var cpuWave = Math.Sin(tick * 0.7) * 6.5;
        var cpuPercent = Math.Round(Math.Clamp(18.4 + cpuWave, 4.0, 92.0), 1);

        var memoryUsed = (long)(TotalMemoryBytes * Math.Clamp(0.56 + Math.Cos(tick * 0.4) * 0.03, 0.35, 0.9));
        var memoryPercent = Math.Round(memoryUsed * 100.0 / TotalMemoryBytes, 1);

        var systemDisk = CreateDisk(_options.SystemDiskPath, totalBytes: 31_138_512_896L, usedBytes: 14_323_715_932L);
        var externalDisk = CreateDisk(_options.ExternalDiskPath, totalBytes: 1_000_204_886_016L, usedBytes: 368_075_398_053L);

        var rxBase = 48_210_940_120L + tick * 245_760L;
        var txBase = 19_884_112_384L + tick * 122_880L;
        var rxRate = Math.Round(38_400 + Math.Abs(Math.Sin(tick)) * 64_000, 1);
        var txRate = Math.Round(19_200 + Math.Abs(Math.Cos(tick)) * 32_000, 1);

        var snapshot = new SystemMetricsSnapshot(
            CpuPercent: cpuPercent,
            MemoryTotalBytes: TotalMemoryBytes,
            MemoryUsedBytes: memoryUsed,
            MemoryUsedPercent: memoryPercent,
            SystemDisk: systemDisk,
            ExternalDisk: externalDisk,
            UptimeSeconds: Math.Max(0, (long)(now - BootTimeUtc).TotalSeconds),
            NetworkRxBytes: rxBase,
            NetworkTxBytes: txBase,
            NetworkRxBytesPerSec: rxRate,
            NetworkTxBytesPerSec: txRate,
            TimestampUtc: now,
            Source: "mock");

        return Task.FromResult(snapshot);
    }

    private static DiskUsageSnapshot CreateDisk(string path, long totalBytes, long usedBytes)
    {
        var freeBytes = totalBytes - usedBytes;
        var usedPercent = Math.Round(usedBytes * 100.0 / totalBytes, 1);
        return new DiskUsageSnapshot(path, true, totalBytes, usedBytes, freeBytes, usedPercent);
    }
}

public sealed class MockDockerServicesProvider : IDockerServicesProvider
{
    private readonly record struct MockBaseline(
        double CpuPercent,
        long MemoryUsageBytes,
        long MemoryLimitBytes,
        TimeSpan Uptime,
        string State,
        string Status,
        bool Running);

    private static readonly Dictionary<string, MockBaseline> Baselines = new(StringComparer.Ordinal)
    {
        ["uptime-kuma"] = new(2.1, 134_217_728, 268_435_456, TimeSpan.FromDays(12).Add(TimeSpan.FromHours(4)), "running", "Up 12 days (healthy)", true),
        ["adguardhome"] = new(1.4, 96_468_992, 268_435_456, TimeSpan.FromDays(12).Add(TimeSpan.FromHours(4)), "running", "Up 12 days", true),
        ["nginx-proxy-manager"] = new(1.8, 178_257_920, 335_544_320, TimeSpan.FromDays(12).Add(TimeSpan.FromHours(4)), "running", "Up 12 days", true),
        ["portainer"] = new(0.6, 52_428_800, 134_217_728, TimeSpan.FromDays(12).Add(TimeSpan.FromHours(4)), "running", "Up 12 days", true),
        ["netdata"] = new(6.8, 162_529_280, 268_435_456, TimeSpan.FromDays(9).Add(TimeSpan.FromHours(11)), "running", "Up 9 days (healthy)", true),
        ["samba"] = new(0.3, 29_360_128, 134_217_728, TimeSpan.FromDays(12).Add(TimeSpan.FromHours(4)), "running", "Up 12 days", true),
    };

    private static readonly Dictionary<string, string[]> SampleMessages = new(StringComparer.Ordinal)
    {
        ["uptime-kuma"] =
        [
            "[MONITOR] AdGuard Home responded 200 OK in 11ms",
            "[MONITOR] Nginx Proxy Manager responded 200 OK in 18ms",
            "[MONITOR] Portainer responded 200 OK in 24ms",
            "[MONITOR] Netdata responded 200 OK in 15ms",
        ],
        ["adguardhome"] =
        [
            "[info] dnsproxy: listening on 0.0.0.0:53",
            "[info] filtering: updated blocklist cache (94,120 rules)",
            "[info] querylog: resolved uptime.home.arpa -> 192.168.1.103",
            "[info] stats: blocked 14.2% of requests in last hour",
        ],
        ["nginx-proxy-manager"] =
        [
            "[nginx] GET uptime.home.arpa 200 1.4ms",
            "[nginx] GET adguard.home.arpa 200 2.1ms",
            "[nginx] GET portainer.home.arpa 200 3.0ms",
            "[nginx] SSL renewal check completed: no certificates due",
        ],
        ["portainer"] =
        [
            "level=info msg=\"Portainer CE listening on :9000\"",
            "level=info msg=\"Docker endpoint local healthy\"",
            "level=info msg=\"Snapshot completed in 42ms\"",
        ],
        ["netdata"] =
        [
            "netdata INFO : Collecting system metrics (update every 2s)",
            "netdata INFO : Memory usage within configured tier limit",
            "netdata INFO : Health check 'ram_available' status CLEAR",
        ],
        ["samba"] =
        [
            "smbd: share 'homelab' active on /mnt/homelab",
            "smbd: client connected from 192.168.1.42 (read/write)",
            "nmbd: NetBIOS name resolution ready",
        ],
    };

    private readonly Lock _stateLock = new();
    private readonly Dictionary<string, MockRuntimeState> _states = Baselines.ToDictionary(
        kvp => kvp.Key,
        kvp => new MockRuntimeState(
            kvp.Value.Running,
            DateTimeOffset.UtcNow - kvp.Value.Uptime,
            kvp.Value.Status),
        StringComparer.Ordinal);
    private int _tick;

    private sealed class MockRuntimeState(bool running, DateTimeOffset? startedAtUtc, string status)
    {
        public bool Running { get; set; } = running;
        public DateTimeOffset? StartedAtUtc { get; set; } = startedAtUtc;
        public string Status { get; set; } = status;
    }

    public Task<IReadOnlyList<ServiceStatusDto>> ListServicesAsync(CancellationToken cancellationToken)
    {
        var tick = Interlocked.Increment(ref _tick);
        var now = DateTimeOffset.UtcNow;

        var results = new List<ServiceStatusDto>(AllowedServicesCatalog.All.Count);
        lock (_stateLock)
        {
            for (var i = 0; i < AllowedServicesCatalog.All.Count; i++)
            {
                var service = AllowedServicesCatalog.All[i];
                results.Add(BuildStatus(service, _states[service.Name], Baselines[service.Name], tick, i, now));
            }
        }

        return Task.FromResult<IReadOnlyList<ServiceStatusDto>>(results);
    }

    public Task<ServiceStatusDto> ExecuteActionAsync(
        ServiceDefinition service,
        ServiceAction action,
        CancellationToken cancellationToken)
    {
        if (!AllowedServicesCatalog.TryGet(service.Name, out _))
        {
            throw new ArgumentException("Serviço fora da lista permitida.", nameof(service));
        }

        var now = DateTimeOffset.UtcNow;
        var tick = Volatile.Read(ref _tick);
        var index = AllowedServicesCatalog.All
            .Select((item, idx) => (item.Name, idx))
            .First(x => x.Name == service.Name).idx;

        lock (_stateLock)
        {
            var state = _states[service.Name];
            switch (action)
            {
                case ServiceAction.Start:
                    if (!state.Running)
                    {
                        state.Running = true;
                        state.StartedAtUtc = now;
                        state.Status = "Up just now";
                    }
                    break;
                case ServiceAction.Stop:
                    state.Running = false;
                    state.StartedAtUtc = null;
                    state.Status = "Exited (0) just now";
                    break;
                case ServiceAction.Restart:
                    state.Running = true;
                    state.StartedAtUtc = now;
                    state.Status = "Up just now";
                    break;
                default:
                    throw new ArgumentOutOfRangeException(nameof(action), action, "Ação não permitida.");
            }

            var dto = BuildStatus(service, state, Baselines[service.Name], tick, index, now);
            return Task.FromResult(dto);
        }
    }

    private static ServiceStatusDto BuildStatus(
        ServiceDefinition service,
        MockRuntimeState state,
        MockBaseline baseline,
        int tick,
        int index,
        DateTimeOffset now)
    {
        if (!state.Running)
        {
            return new ServiceStatusDto(
                Name: service.Name,
                DisplayName: service.DisplayName,
                InternalUrl: service.InternalUrl,
                State: "exited",
                Status: state.Status,
                Running: false,
                CpuPercent: 0,
                MemoryUsageBytes: 0,
                MemoryLimitBytes: baseline.MemoryLimitBytes,
                MemoryPercent: 0,
                UptimeSeconds: null,
                StartedAtUtc: null);
        }

        var cpuJitter = Math.Sin((tick + index) * 0.8) * 0.4;
        var cpu = Math.Round(Math.Max(0.1, baseline.CpuPercent + cpuJitter), 1);

        var memFactor = 1.0 + Math.Cos((tick + index) * 0.5) * 0.025;
        var memUsage = Math.Min(baseline.MemoryLimitBytes, (long)(baseline.MemoryUsageBytes * memFactor));
        var memPercent = Math.Round(memUsage * 100.0 / baseline.MemoryLimitBytes, 1);

        var startedAt = state.StartedAtUtc ?? now;
        var uptimeSeconds = Math.Max(0, (long)(now - startedAt).TotalSeconds);

        return new ServiceStatusDto(
            Name: service.Name,
            DisplayName: service.DisplayName,
            InternalUrl: service.InternalUrl,
            State: "running",
            Status: state.Status,
            Running: true,
            CpuPercent: cpu,
            MemoryUsageBytes: memUsage,
            MemoryLimitBytes: baseline.MemoryLimitBytes,
            MemoryPercent: memPercent,
            UptimeSeconds: uptimeSeconds,
            StartedAtUtc: startedAt);
    }

    public Task<ServiceLogsResponse> GetLogsAsync(
        ServiceDefinition service,
        int tail,
        CancellationToken cancellationToken)
    {
        if (!AllowedServicesCatalog.TryGet(service.Name, out _))
        {
            throw new ArgumentException("Serviço fora da lista permitida.", nameof(service));
        }

        var now = DateTimeOffset.UtcNow;
        var templates = SampleMessages[service.Name];
        var lines = new List<LogEntryDto>(tail);

        for (var i = tail; i >= 1; i--)
        {
            var index = (tail - i) % templates.Length;
            var timestamp = now.AddSeconds(-i * 3);
            var stream = index == templates.Length - 1 && i % 17 == 0 ? "stderr" : "stdout";
            lines.Add(new LogEntryDto(timestamp, stream, templates[index]));
        }

        return Task.FromResult(new ServiceLogsResponse(service.Name, tail, lines, now));
    }
}
