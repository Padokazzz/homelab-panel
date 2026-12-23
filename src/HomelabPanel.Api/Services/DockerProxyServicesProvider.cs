using System.Buffers.Binary;
using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using HomelabPanel.Api.Models;

namespace HomelabPanel.Api.Services;

/// <summary>
/// Comunica exclusivamente com o docker-socket-proxy via HTTP e filtra pela lista fechada.
/// </summary>
public sealed class DockerProxyServicesProvider : IDockerServicesProvider
{
    private const int MaxConcurrentDetailRequests = 3;
    private readonly HttpClient _httpClient;

    public DockerProxyServicesProvider(HttpClient httpClient)
    {
        _httpClient = httpClient;
    }

    public async Task<IReadOnlyList<ServiceStatusDto>> ListServicesAsync(CancellationToken cancellationToken)
    {
        var knownContainers = await FetchKnownContainersAsync(cancellationToken);
        var now = DateTimeOffset.UtcNow;

        using var throttle = new SemaphoreSlim(MaxConcurrentDetailRequests);
        var tasks = AllowedServicesCatalog.All.Select(async service =>
        {
            if (!knownContainers.TryGetValue(service.Name, out var container))
            {
                return new ServiceStatusDto(
                    Name: service.Name,
                    DisplayName: service.DisplayName,
                    InternalUrl: service.InternalUrl,
                    State: "missing",
                    Status: "Não encontrado",
                    Running: false,
                    CpuPercent: 0,
                    MemoryUsageBytes: 0,
                    MemoryLimitBytes: 0,
                    MemoryPercent: 0,
                    UptimeSeconds: null,
                    StartedAtUtc: null);
            }

            var isRunning = string.Equals(container.State, "running", StringComparison.OrdinalIgnoreCase);
            if (!isRunning)
            {
                return new ServiceStatusDto(
                    Name: service.Name,
                    DisplayName: service.DisplayName,
                    InternalUrl: service.InternalUrl,
                    State: container.State,
                    Status: container.Status,
                    Running: false,
                    CpuPercent: 0,
                    MemoryUsageBytes: 0,
                    MemoryLimitBytes: 0,
                    MemoryPercent: 0,
                    UptimeSeconds: null,
                    StartedAtUtc: null);
            }

            await throttle.WaitAsync(cancellationToken);
            try
            {
                var statsTask = FetchStatsAsync(container.Id, cancellationToken);
                var startedAtTask = FetchStartedAtAsync(container.Id, cancellationToken);
                await Task.WhenAll(statsTask, startedAtTask);

                var stats = await statsTask;
                var startedAt = await startedAtTask;
                long? uptimeSeconds = startedAt.HasValue
                    ? Math.Max(0, (long)(now - startedAt.Value).TotalSeconds)
                    : null;

                return new ServiceStatusDto(
                    Name: service.Name,
                    DisplayName: service.DisplayName,
                    InternalUrl: service.InternalUrl,
                    State: container.State,
                    Status: container.Status,
                    Running: true,
                    CpuPercent: stats.CpuPercent,
                    MemoryUsageBytes: stats.MemoryUsageBytes,
                    MemoryLimitBytes: stats.MemoryLimitBytes,
                    MemoryPercent: stats.MemoryPercent,
                    UptimeSeconds: uptimeSeconds,
                    StartedAtUtc: startedAt);
            }
            finally
            {
                throttle.Release();
            }
        });

        var results = await Task.WhenAll(tasks);
        return results;
    }

    public async Task<ServiceLogsResponse> GetLogsAsync(
        ServiceDefinition service,
        int tail,
        CancellationToken cancellationToken)
    {
        if (!AllowedServicesCatalog.TryGet(service.Name, out _))
        {
            throw new ArgumentException("Serviço fora da lista permitida.", nameof(service));
        }

        var knownContainers = await FetchKnownContainersAsync(cancellationToken);
        if (!knownContainers.TryGetValue(service.Name, out var container))
        {
            throw new DockerProxyException($"O container '{service.Name}' não foi encontrado no Docker.");
        }

        var path = $"containers/{Uri.EscapeDataString(container.Id)}/logs?stdout=1&stderr=1&timestamps=1&tail={tail}";
        using var response = await SendGetAsync(path, cancellationToken);

        if (response.StatusCode == HttpStatusCode.NotFound)
        {
            throw new DockerProxyException($"O container '{service.Name}' não está mais disponível.");
        }

        if (!response.IsSuccessStatusCode)
        {
            throw new DockerProxyException($"Falha ao ler logs de '{service.Name}' no proxy Docker (HTTP {(int)response.StatusCode}).");
        }

        var payload = await response.Content.ReadAsByteArrayAsync(cancellationToken);
        var contentType = response.Content.Headers.ContentType?.MediaType;
        var entries = ParseLogsPayload(payload, contentType);

        return new ServiceLogsResponse(
            Name: service.Name,
            Tail: tail,
            Lines: entries,
            TimestampUtc: DateTimeOffset.UtcNow);
    }

    public async Task<ServiceStatusDto> ExecuteActionAsync(
        ServiceDefinition service,
        ServiceAction action,
        CancellationToken cancellationToken)
    {
        if (!AllowedServicesCatalog.TryGet(service.Name, out _))
        {
            throw new ArgumentException("Serviço fora da lista permitida.", nameof(service));
        }

        var knownContainers = await FetchKnownContainersAsync(cancellationToken);
        if (!knownContainers.TryGetValue(service.Name, out var container))
        {
            throw new DockerProxyException($"O container '{service.Name}' não foi encontrado no Docker.");
        }

        var escapedId = Uri.EscapeDataString(container.Id);
        var (actionPath, actionLabel) = action switch
        {
            ServiceAction.Start => ($"containers/{escapedId}/start", "iniciar"),
            ServiceAction.Stop => ($"containers/{escapedId}/stop?t=10", "parar"),
            ServiceAction.Restart => ($"containers/{escapedId}/restart?t=10", "reiniciar"),
            _ => throw new ArgumentOutOfRangeException(nameof(action), action, "Ação não permitida."),
        };

        using var response = await SendPostAsync(actionPath, cancellationToken);
        if (response.StatusCode != HttpStatusCode.NoContent &&
            response.StatusCode != HttpStatusCode.NotModified &&
            !response.IsSuccessStatusCode)
        {
            throw new DockerProxyException(
                $"Falha ao {actionLabel} '{service.Name}' no proxy Docker (HTTP {(int)response.StatusCode}).");
        }

        var services = await ListServicesAsync(cancellationToken);
        var updated = services.FirstOrDefault(s => s.Name == service.Name);
        if (updated is not null)
        {
            return updated;
        }

        throw new DockerProxyException($"O container '{service.Name}' não está disponível após {actionLabel}.");
    }

    private async Task<Dictionary<string, DockerContainerSummary>> FetchKnownContainersAsync(
        CancellationToken cancellationToken)
    {
        using var response = await SendGetAsync("containers/json?all=1", cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            throw new DockerProxyException(
                $"Falha ao listar containers no proxy Docker (HTTP {(int)response.StatusCode}).");
        }

        await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);

        var result = new Dictionary<string, DockerContainerSummary>(StringComparer.Ordinal);
        if (doc.RootElement.ValueKind != JsonValueKind.Array)
        {
            return result;
        }

        foreach (var element in doc.RootElement.EnumerateArray())
        {
            var id = element.TryGetProperty("Id", out var idProp) ? idProp.GetString() : null;
            if (string.IsNullOrWhiteSpace(id))
            {
                continue;
            }

            if (!element.TryGetProperty("Names", out var namesProp) || namesProp.ValueKind != JsonValueKind.Array)
            {
                continue;
            }

            string? matchedName = null;
            foreach (var nameElement in namesProp.EnumerateArray())
            {
                var rawName = nameElement.GetString();
                if (string.IsNullOrEmpty(rawName))
                {
                    continue;
                }

                var normalized = rawName.StartsWith('/') ? rawName[1..] : rawName;
                if (AllowedServicesCatalog.TryGet(normalized, out var definition))
                {
                    matchedName = definition.Name;
                    break;
                }
            }

            if (matchedName is null)
            {
                continue;
            }

            var state = element.TryGetProperty("State", out var stateProp) ? stateProp.GetString() ?? "unknown" : "unknown";
            var status = element.TryGetProperty("Status", out var statusProp) ? statusProp.GetString() ?? state : state;

            result[matchedName] = new DockerContainerSummary(id, state, status);
        }

        return result;
    }

    private async Task<ContainerStats> FetchStatsAsync(string containerId, CancellationToken cancellationToken)
    {
        try
        {
            using var response = await SendGetAsync(
                $"containers/{Uri.EscapeDataString(containerId)}/stats?stream=false",
                cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                return ContainerStats.Empty;
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
            return CalculateStats(doc.RootElement);
        }
        catch (DockerProxyException)
        {
            return ContainerStats.Empty;
        }
        catch (JsonException)
        {
            return ContainerStats.Empty;
        }
    }

    private async Task<DateTimeOffset?> FetchStartedAtAsync(string containerId, CancellationToken cancellationToken)
    {
        try
        {
            using var response = await SendGetAsync(
                $"containers/{Uri.EscapeDataString(containerId)}/json",
                cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                return null;
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);

            if (doc.RootElement.TryGetProperty("State", out var stateProp) &&
                stateProp.TryGetProperty("StartedAt", out var startedAtProp))
            {
                var raw = startedAtProp.GetString();
                if (!string.IsNullOrWhiteSpace(raw) &&
                    DateTimeOffset.TryParse(raw, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var parsed) &&
                    parsed.Year > 1970)
                {
                    return parsed.ToUniversalTime();
                }
            }

            return null;
        }
        catch (DockerProxyException)
        {
            return null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private async Task<HttpResponseMessage> SendGetAsync(string relativePath, CancellationToken cancellationToken)
    {
        try
        {
            return await _httpClient.GetAsync(relativePath, cancellationToken);
        }
        catch (HttpRequestException ex)
        {
            throw new DockerProxyException("Não foi possível conectar ao docker-socket-proxy.", ex);
        }
        catch (TaskCanceledException ex) when (!cancellationToken.IsCancellationRequested)
        {
            throw new DockerProxyException("Tempo esgotado ao consultar o docker-socket-proxy.", ex);
        }
    }

    private async Task<HttpResponseMessage> SendPostAsync(string relativePath, CancellationToken cancellationToken)
    {
        try
        {
            return await _httpClient.PostAsync(relativePath, content: null, cancellationToken);
        }
        catch (HttpRequestException ex)
        {
            throw new DockerProxyException("Não foi possível conectar ao docker-socket-proxy.", ex);
        }
        catch (TaskCanceledException ex) when (!cancellationToken.IsCancellationRequested)
        {
            throw new DockerProxyException("Tempo esgotado ao executar ação no docker-socket-proxy.", ex);
        }
    }

    public static ContainerStats CalculateStats(JsonElement root)
    {
        double cpuPercent = 0;

        if (root.TryGetProperty("cpu_stats", out var cpuStats) &&
            root.TryGetProperty("precpu_stats", out var preCpuStats))
        {
            var totalUsage = ReadNestedInt64(cpuStats, "cpu_usage", "total_usage");
            var preTotalUsage = ReadNestedInt64(preCpuStats, "cpu_usage", "total_usage");
            var systemUsage = ReadInt64(cpuStats, "system_cpu_usage");
            var preSystemUsage = ReadInt64(preCpuStats, "system_cpu_usage");

            var onlineCpus = ReadInt64(cpuStats, "online_cpus");
            if (onlineCpus <= 0 &&
                cpuStats.TryGetProperty("cpu_usage", out var cpuUsage) &&
                cpuUsage.TryGetProperty("percpu_usage", out var perCpu) &&
                perCpu.ValueKind == JsonValueKind.Array)
            {
                onlineCpus = perCpu.GetArrayLength();
            }

            if (onlineCpus <= 0)
            {
                onlineCpus = 1;
            }

            var cpuDelta = totalUsage - preTotalUsage;
            var systemDelta = systemUsage - preSystemUsage;
            if (cpuDelta > 0 && systemDelta > 0)
            {
                cpuPercent = Math.Round(cpuDelta * 100.0 / systemDelta * onlineCpus, 1);
            }
        }

        long memoryUsage = 0;
        long memoryLimit = 0;
        double memoryPercent = 0;

        if (root.TryGetProperty("memory_stats", out var memStats))
        {
            var rawUsage = ReadInt64(memStats, "usage");
            var cache = ReadNestedInt64(memStats, "stats", "inactive_file");
            if (cache == 0)
            {
                cache = ReadNestedInt64(memStats, "stats", "cache");
            }

            memoryUsage = Math.Max(0, rawUsage - cache);
            memoryLimit = ReadInt64(memStats, "limit");

            if (memoryLimit > 0)
            {
                memoryPercent = Math.Round(memoryUsage * 100.0 / memoryLimit, 1);
            }
        }

        return new ContainerStats(cpuPercent, memoryUsage, memoryLimit, memoryPercent);
    }

    public static IReadOnlyList<LogEntryDto> ParseLogsPayload(byte[] payload, string? contentType)
    {
        if (payload.Length == 0)
        {
            return [];
        }

        var isExplicitMultiplexed = string.Equals(
            contentType,
            "application/vnd.docker.multiplexed-stream",
            StringComparison.OrdinalIgnoreCase);

        if (isExplicitMultiplexed || LooksLikeMultiplexedStream(payload))
        {
            var entries = new List<LogEntryDto>();
            var offset = 0;
            var valid = true;

            while (offset < payload.Length)
            {
                if (offset + 8 > payload.Length)
                {
                    valid = false;
                    break;
                }

                var streamType = payload[offset];
                if ((streamType != 1 && streamType != 2) ||
                    payload[offset + 1] != 0 ||
                    payload[offset + 2] != 0 ||
                    payload[offset + 3] != 0)
                {
                    valid = false;
                    break;
                }

                var frameLength = BinaryPrimitives.ReadInt32BigEndian(payload.AsSpan(offset + 4, 4));
                offset += 8;

                if (frameLength < 0 || offset + frameLength > payload.Length)
                {
                    valid = false;
                    break;
                }

                var streamName = streamType == 2 ? "stderr" : "stdout";
                var text = Encoding.UTF8.GetString(payload, offset, frameLength);
                offset += frameLength;

                AppendLines(entries, text, streamName);
            }

            if (valid)
            {
                return entries;
            }
        }

        var plainEntries = new List<LogEntryDto>();
        AppendLines(plainEntries, Encoding.UTF8.GetString(payload), "stdout");
        return plainEntries;
    }

    private static bool LooksLikeMultiplexedStream(byte[] payload)
    {
        if (payload.Length < 8)
        {
            return false;
        }

        var streamType = payload[0];
        if ((streamType != 1 && streamType != 2) || payload[1] != 0 || payload[2] != 0 || payload[3] != 0)
        {
            return false;
        }

        var frameLength = BinaryPrimitives.ReadInt32BigEndian(payload.AsSpan(4, 4));
        return frameLength >= 0 && 8 + frameLength <= payload.Length;
    }

    private static void AppendLines(List<LogEntryDto> target, string chunk, string streamName)
    {
        var rawLines = chunk.Split('\n', StringSplitOptions.RemoveEmptyEntries);
        foreach (var rawLine in rawLines)
        {
            var trimmed = rawLine.TrimEnd('\r');
            if (trimmed.Length == 0)
            {
                continue;
            }

            target.Add(ParseTimestampedLine(trimmed, streamName));
        }
    }

    private static LogEntryDto ParseTimestampedLine(string line, string streamName)
    {
        var firstSpace = line.IndexOf(' ');
        if (firstSpace > 18 &&
            DateTimeOffset.TryParse(
                line[..firstSpace],
                CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal,
                out var timestamp))
        {
            return new LogEntryDto(timestamp.ToUniversalTime(), streamName, line[(firstSpace + 1)..]);
        }

        return new LogEntryDto(null, streamName, line);
    }

    private static long ReadInt64(JsonElement element, string propertyName) =>
        element.TryGetProperty(propertyName, out var prop) && prop.TryGetInt64(out var value) ? value : 0;

    private static long ReadNestedInt64(JsonElement element, string outer, string inner) =>
        element.TryGetProperty(outer, out var outerProp) ? ReadInt64(outerProp, inner) : 0;

    private readonly record struct DockerContainerSummary(string Id, string State, string Status);

    public readonly record struct ContainerStats(
        double CpuPercent,
        long MemoryUsageBytes,
        long MemoryLimitBytes,
        double MemoryPercent)
    {
        public static ContainerStats Empty => new(0, 0, 0, 0);
    }
}
