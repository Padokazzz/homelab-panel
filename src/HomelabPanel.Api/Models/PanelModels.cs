namespace HomelabPanel.Api.Models;

public sealed record ServiceDefinition(
    string Name,
    string DisplayName,
    string? InternalUrl);

public sealed record DiskUsageSnapshot(
    string Path,
    bool Available,
    long TotalBytes,
    long UsedBytes,
    long FreeBytes,
    double UsedPercent);

public sealed record SystemMetricsSnapshot(
    double CpuPercent,
    long MemoryTotalBytes,
    long MemoryUsedBytes,
    double MemoryUsedPercent,
    DiskUsageSnapshot SystemDisk,
    DiskUsageSnapshot ExternalDisk,
    long UptimeSeconds,
    long NetworkRxBytes,
    long NetworkTxBytes,
    double NetworkRxBytesPerSec,
    double NetworkTxBytesPerSec,
    DateTimeOffset TimestampUtc,
    string Source);

public sealed record ServiceStatusDto(
    string Name,
    string DisplayName,
    string? InternalUrl,
    string State,
    string Status,
    bool Running,
    double CpuPercent,
    long MemoryUsageBytes,
    long MemoryLimitBytes,
    double MemoryPercent,
    long? UptimeSeconds,
    DateTimeOffset? StartedAtUtc);

public sealed record LogEntryDto(
    DateTimeOffset? TimestampUtc,
    string Stream,
    string Message);

public sealed record ServiceLogsResponse(
    string Name,
    int Tail,
    IReadOnlyList<LogEntryDto> Lines,
    DateTimeOffset TimestampUtc);

public sealed record PanelEventSnapshot(
    SystemMetricsSnapshot System,
    IReadOnlyList<ServiceStatusDto> Services,
    DateTimeOffset TimestampUtc);

public enum ServiceAction
{
    Start,
    Stop,
    Restart,
}

public sealed record ServiceActionResponse(
    string Name,
    string Action,
    string Message,
    ServiceStatusDto Service,
    DateTimeOffset TimestampUtc);
