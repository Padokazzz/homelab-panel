using System.Text.Json;
using HomelabPanel.Api.Models;
using HomelabPanel.Api.Services;

var builder = WebApplication.CreateBuilder(args);

var options = PanelOptions.FromConfiguration(builder.Configuration);
builder.Services.AddSingleton(options);

if (options.MockMode)
{
    builder.Services.AddSingleton<ISystemMetricsProvider, MockSystemMetricsProvider>();
    builder.Services.AddSingleton<IDockerServicesProvider, MockDockerServicesProvider>();
}
else
{
    builder.Services.AddSingleton<ISystemMetricsProvider, LinuxSystemMetricsProvider>();
    builder.Services.AddHttpClient<IDockerServicesProvider, DockerProxyServicesProvider>(client =>
    {
        client.BaseAddress = options.DockerProxyUrl!;
        client.Timeout = TimeSpan.FromSeconds(10);
    });
}

var jsonOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web);

var app = builder.Build();

app.Use(async (context, next) =>
{
    try
    {
        await next();
    }
    catch (DockerProxyException ex)
    {
        if (context.Response.HasStarted)
        {
            throw;
        }

        app.Logger.LogWarning(ex, "Erro ao consultar o proxy Docker.");
        context.Response.StatusCode = StatusCodes.Status502BadGateway;
        await context.Response.WriteAsJsonAsync(new { error = ex.Message }, context.RequestAborted);
    }
});

app.MapGet("/health", (PanelOptions panelOptions) => Results.Ok(new
{
    status = "ok",
    mode = panelOptions.MockMode ? "mock" : "live",
    timestampUtc = DateTimeOffset.UtcNow,
}));

app.MapGet("/api/system", async (ISystemMetricsProvider metrics, CancellationToken cancellationToken) =>
{
    var snapshot = await metrics.GetSnapshotAsync(cancellationToken);
    return Results.Ok(snapshot);
});

app.MapGet("/api/services", async (IDockerServicesProvider docker, CancellationToken cancellationToken) =>
{
    var services = await docker.ListServicesAsync(cancellationToken);
    return Results.Ok(services);
});

app.MapGet("/api/services/{name}/logs", async (
    string name,
    int? tail,
    IDockerServicesProvider docker,
    CancellationToken cancellationToken) =>
{
    if (!AllowedServicesCatalog.TryGet(name, out var service))
    {
        return Results.NotFound(new { error = "Serviço não encontrado ou não permitido." });
    }

    if (!AllowedServicesCatalog.ValidateTail(tail, out var normalizedTail, out var error))
    {
        return Results.BadRequest(new { error });
    }

    var logs = await docker.GetLogsAsync(service, normalizedTail, cancellationToken);
    return Results.Ok(logs);
});

app.MapGet("/api/events", async (
    HttpContext context,
    ISystemMetricsProvider metrics,
    IDockerServicesProvider docker,
    PanelOptions panelOptions,
    CancellationToken cancellationToken) =>
{
    context.Response.Headers.ContentType = "text/event-stream; charset=utf-8";
    context.Response.Headers.CacheControl = "no-cache";
    context.Response.Headers["X-Accel-Buffering"] = "no";

    await WriteMetricsEventAsync(context.Response, metrics, docker, jsonOptions, cancellationToken);

    using var timer = new PeriodicTimer(TimeSpan.FromSeconds(panelOptions.SseIntervalSeconds));
    try
    {
        while (await timer.WaitForNextTickAsync(cancellationToken))
        {
            await WriteMetricsEventAsync(context.Response, metrics, docker, jsonOptions, cancellationToken);
        }
    }
    catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
    {
        // Cliente encerrou a conexão SSE normalmente.
    }
});

app.Run();

static async Task WriteMetricsEventAsync(
    HttpResponse response,
    ISystemMetricsProvider metrics,
    IDockerServicesProvider docker,
    JsonSerializerOptions jsonOptions,
    CancellationToken cancellationToken)
{
    var systemTask = metrics.GetSnapshotAsync(cancellationToken);
    var servicesTask = docker.ListServicesAsync(cancellationToken);
    await Task.WhenAll(systemTask, servicesTask);

    var payload = new PanelEventSnapshot(
        System: await systemTask,
        Services: await servicesTask,
        TimestampUtc: DateTimeOffset.UtcNow);

    var json = JsonSerializer.Serialize(payload, jsonOptions);
    await response.WriteAsync($"event: metrics\ndata: {json}\n\n", cancellationToken);
    await response.Body.FlushAsync(cancellationToken);
}

public partial class Program;
