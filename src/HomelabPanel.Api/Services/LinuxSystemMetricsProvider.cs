using System.Globalization;
using HomelabPanel.Api.Models;

namespace HomelabPanel.Api.Services;

/// <summary>
/// Lê métricas do sistema diretamente de /proc e DriveInfo sem abrir processos externos.
/// </summary>
public sealed class LinuxSystemMetricsProvider : ISystemMetricsProvider
{
    private readonly PanelOptions _options;
    private readonly Lock _sync = new();

    private CpuTotals? _previousCpu;
    private NetSample? _previousNet;

    public LinuxSystemMetricsProvider(PanelOptions options)
    {
        _options = options;
    }

    public Task<SystemMetricsSnapshot> GetSnapshotAsync(CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow;

        var cpuPercent = ReadCpuPercent();
        var (memTotal, memUsed, memPercent) = ReadMemory();
        var uptimeSeconds = ReadUptimeSeconds();
        var (rxBytes, txBytes, rxRate, txRate) = ReadNetwork(now);
        var systemDisk = ReadDisk(_options.SystemDiskPath);
        var externalDisk = ReadDisk(_options.ExternalDiskPath);

        var snapshot = new SystemMetricsSnapshot(
            CpuPercent: cpuPercent,
            MemoryTotalBytes: memTotal,
            MemoryUsedBytes: memUsed,
            MemoryUsedPercent: memPercent,
            SystemDisk: systemDisk,
            ExternalDisk: externalDisk,
            UptimeSeconds: uptimeSeconds,
            NetworkRxBytes: rxBytes,
            NetworkTxBytes: txBytes,
            NetworkRxBytesPerSec: rxRate,
            NetworkTxBytesPerSec: txRate,
            TimestampUtc: now,
            Source: "linux");

        return Task.FromResult(snapshot);
    }

    private double ReadCpuPercent()
    {
        if (!File.Exists("/proc/stat"))
        {
            return 0;
        }

        var firstLine = File.ReadLines("/proc/stat").FirstOrDefault();
        if (string.IsNullOrWhiteSpace(firstLine))
        {
            return 0;
        }

        var parts = firstLine.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length < 5 || parts[0] != "cpu")
        {
            return 0;
        }

        long total = 0;
        long idle = 0;

        for (var i = 1; i < parts.Length; i++)
        {
            if (!long.TryParse(parts[i], NumberStyles.Integer, CultureInfo.InvariantCulture, out var value))
            {
                continue;
            }

            total += value;
            if (i == 4 || i == 5) // idle + iowait
            {
                idle += value;
            }
        }

        var current = new CpuTotals(total, idle);

        lock (_sync)
        {
            var previous = _previousCpu;
            _previousCpu = current;

            if (previous is null)
            {
                return 0;
            }

            var totalDelta = current.Total - previous.Value.Total;
            var idleDelta = current.Idle - previous.Value.Idle;

            if (totalDelta <= 0)
            {
                return 0;
            }

            var busyRatio = (double)(totalDelta - idleDelta) / totalDelta;
            return Math.Round(Math.Clamp(busyRatio * 100.0, 0.0, 100.0), 1);
        }
    }

    private static (long Total, long Used, double Percent) ReadMemory()
    {
        if (!File.Exists("/proc/meminfo"))
        {
            return (0, 0, 0);
        }

        long memTotalKb = 0;
        long memAvailableKb = 0;

        foreach (var line in File.ReadLines("/proc/meminfo"))
        {
            if (line.StartsWith("MemTotal:", StringComparison.Ordinal))
            {
                memTotalKb = ParseMemInfoValueKb(line);
            }
            else if (line.StartsWith("MemAvailable:", StringComparison.Ordinal))
            {
                memAvailableKb = ParseMemInfoValueKb(line);
            }

            if (memTotalKb > 0 && memAvailableKb > 0)
            {
                break;
            }
        }

        if (memTotalKb <= 0)
        {
            return (0, 0, 0);
        }

        var totalBytes = memTotalKb * 1024;
        var availableBytes = Math.Min(memAvailableKb * 1024, totalBytes);
        var usedBytes = totalBytes - availableBytes;
        var percent = Math.Round(usedBytes * 100.0 / totalBytes, 1);

        return (totalBytes, usedBytes, percent);
    }

    private static long ParseMemInfoValueKb(string line)
    {
        var parts = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        return parts.Length >= 2 &&
               long.TryParse(parts[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out var value)
            ? value
            : 0;
    }

    private static long ReadUptimeSeconds()
    {
        if (!File.Exists("/proc/uptime"))
        {
            return 0;
        }

        var content = File.ReadAllText("/proc/uptime");
        var firstPart = content.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();
        if (double.TryParse(firstPart, NumberStyles.Float, CultureInfo.InvariantCulture, out var seconds))
        {
            return Math.Max(0, (long)seconds);
        }

        return 0;
    }

    private (long RxBytes, long TxBytes, double RxRate, double TxRate) ReadNetwork(DateTimeOffset now)
    {
        if (!File.Exists("/proc/net/dev"))
        {
            return (0, 0, 0, 0);
        }

        long rxTotal = 0;
        long txTotal = 0;

        foreach (var line in File.ReadLines("/proc/net/dev").Skip(2))
        {
            var colonIndex = line.IndexOf(':');
            if (colonIndex <= 0)
            {
                continue;
            }

            var iface = line[..colonIndex].Trim();
            if (iface == "lo")
            {
                continue;
            }

            var fields = line[(colonIndex + 1)..].Split(' ', StringSplitOptions.RemoveEmptyEntries);
            if (fields.Length < 9)
            {
                continue;
            }

            if (long.TryParse(fields[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out var rx) &&
                long.TryParse(fields[8], NumberStyles.Integer, CultureInfo.InvariantCulture, out var tx))
            {
                rxTotal += rx;
                txTotal += tx;
            }
        }

        lock (_sync)
        {
            var previous = _previousNet;
            _previousNet = new NetSample(rxTotal, txTotal, now);

            if (previous is null)
            {
                return (rxTotal, txTotal, 0, 0);
            }

            var elapsed = (now - previous.Value.TimestampUtc).TotalSeconds;
            if (elapsed <= 0)
            {
                return (rxTotal, txTotal, 0, 0);
            }

            var rxRate = Math.Max(0, (rxTotal - previous.Value.RxBytes) / elapsed);
            var txRate = Math.Max(0, (txTotal - previous.Value.TxBytes) / elapsed);

            return (rxTotal, txTotal, Math.Round(rxRate, 1), Math.Round(txRate, 1));
        }
    }

    private static DiskUsageSnapshot ReadDisk(string path)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(path) || !Directory.Exists(path))
            {
                return new DiskUsageSnapshot(path, false, 0, 0, 0, 0);
            }

            var drive = new DriveInfo(path);
            if (!drive.IsReady || drive.TotalSize <= 0)
            {
                return new DiskUsageSnapshot(path, false, 0, 0, 0, 0);
            }

            var total = drive.TotalSize;
            var free = drive.AvailableFreeSpace;
            var used = Math.Max(0, total - free);
            var percent = Math.Round(used * 100.0 / total, 1);

            return new DiskUsageSnapshot(path, true, total, used, free, percent);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            return new DiskUsageSnapshot(path, false, 0, 0, 0, 0);
        }
    }

    private readonly record struct CpuTotals(long Total, long Idle);
    private readonly record struct NetSample(long RxBytes, long TxBytes, DateTimeOffset TimestampUtc);
}
