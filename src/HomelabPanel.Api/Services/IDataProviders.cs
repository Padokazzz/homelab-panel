using HomelabPanel.Api.Models;

namespace HomelabPanel.Api.Services;

public interface ISystemMetricsProvider
{
    Task<SystemMetricsSnapshot> GetSnapshotAsync(CancellationToken cancellationToken);
}

public interface IDockerServicesProvider
{
    Task<IReadOnlyList<ServiceStatusDto>> ListServicesAsync(CancellationToken cancellationToken);

    Task<ServiceLogsResponse> GetLogsAsync(
        ServiceDefinition service,
        int tail,
        CancellationToken cancellationToken);

    Task<ServiceStatusDto> ExecuteActionAsync(
        ServiceDefinition service,
        ServiceAction action,
        CancellationToken cancellationToken);
}

public sealed class DockerProxyException(string message, Exception? innerException = null)
    : Exception(message, innerException);
