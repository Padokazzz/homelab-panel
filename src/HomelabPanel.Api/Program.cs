using System.Text.Json;
using System.Threading.RateLimiting;
using HomelabPanel.Api.Models;
using HomelabPanel.Api.Services;

var builder = WebApplication.CreateBuilder(args);

var options = PanelOptions.FromConfiguration(builder.Configuration);
builder.Services.AddSingleton(options);
builder.Services.AddSingleton<PanelDatabase>();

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

builder.Services.AddRateLimiter(limiterOptions =>
{
    limiterOptions.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    limiterOptions.AddPolicy(SessionAuth.LoginRateLimitPolicy, httpContext =>
    {
        var ipKey = SessionAuth.GetClientIp(httpContext) ?? "unknown";
        return RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: ipKey,
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = options.LoginRateLimitPerMinute,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true,
            });
    });

    limiterOptions.OnRejected = async (rejectedContext, cancellationToken) =>
    {
        var httpContext = rejectedContext.HttpContext;
        var database = httpContext.RequestServices.GetRequiredService<PanelDatabase>();
        await database.AppendAuditAsync(
            actor: "anonymous",
            action: "auth.login",
            target: PanelDatabase.DefaultAdminUsername,
            result: "rate_limited",
            detail: "Limite de tentativas por minuto atingido.",
            ipAddress: SessionAuth.GetClientIp(httpContext),
            cancellationToken);

        httpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        await httpContext.Response.WriteAsJsonAsync(
            new { error = "Muitas tentativas de login. Aguarde um minuto e tente novamente." },
            cancellationToken);
    };
});

var jsonOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web);

var app = builder.Build();

var database = app.Services.GetRequiredService<PanelDatabase>();
await database.InitializeAsync();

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

app.UseRateLimiter();
app.UseDefaultFiles();
app.UseStaticFiles();

app.MapGet("/health", (PanelOptions panelOptions) => Results.Ok(new
{
    status = "ok",
    mode = panelOptions.MockMode ? "mock" : "live",
    timestampUtc = DateTimeOffset.UtcNow,
}));

app.MapPost("/api/auth/login", async (
    LoginRequest request,
    HttpContext context,
    PanelDatabase db,
    PanelOptions panelOptions,
    CancellationToken cancellationToken) =>
{
    var username = request.Username?.Trim() ?? string.Empty;
    var password = request.Password ?? string.Empty;
    var ip = SessionAuth.GetClientIp(context);

    if (string.IsNullOrEmpty(username) || string.IsNullOrEmpty(password))
    {
        await db.AppendAuditAsync(
            actor: string.IsNullOrEmpty(username) ? "anonymous" : username,
            action: "auth.login",
            target: username,
            result: "failure",
            detail: "Credenciais não informadas.",
            ipAddress: ip,
            cancellationToken);

        return Results.Json(
            new { error = "Usuário ou senha inválidos." },
            statusCode: StatusCodes.Status401Unauthorized);
    }

    var user = await db.GetUserByUsernameAsync(username, cancellationToken);
    if (user is null || !PasswordHasher.Verify(password, user.PasswordHash))
    {
        await db.AppendAuditAsync(
            actor: username,
            action: "auth.login",
            target: username,
            result: "failure",
            detail: "Credenciais inválidas.",
            ipAddress: ip,
            cancellationToken);

        return Results.Json(
            new { error = "Usuário ou senha inválidos." },
            statusCode: StatusCodes.Status401Unauthorized);
    }

    var lifetime = TimeSpan.FromHours(panelOptions.SessionLifetimeHours);
    var userAgent = context.Request.Headers.UserAgent.ToString();
    var (rawToken, expiresAt) = await db.CreateSessionAsync(user.Id, lifetime, ip, userAgent, cancellationToken);

    context.Response.Cookies.Append(
        SessionAuth.CookieName,
        rawToken,
        SessionAuth.BuildCookieOptions(panelOptions, expiresAt));

    await db.AppendAuditAsync(
        actor: user.Username,
        action: "auth.login",
        target: user.Username,
        result: "success",
        detail: "Login realizado com sucesso.",
        ipAddress: ip,
        cancellationToken);

    return Results.Ok(new AuthUserDto(user.Username, user.MustChangePassword, expiresAt));
}).RequireRateLimiting(SessionAuth.LoginRateLimitPolicy);

app.MapPost("/api/auth/logout", async (
    HttpContext context,
    PanelDatabase db,
    PanelOptions panelOptions,
    CancellationToken cancellationToken) =>
{
    context.Request.Cookies.TryGetValue(SessionAuth.CookieName, out var rawToken);
    var session = await db.GetValidSessionAsync(rawToken, cancellationToken);
    await db.DeleteSessionAsync(rawToken, cancellationToken);

    context.Response.Cookies.Append(
        SessionAuth.CookieName,
        string.Empty,
        SessionAuth.BuildClearCookieOptions(panelOptions));

    if (session is not null)
    {
        await db.AppendAuditAsync(
            actor: session.Username,
            action: "auth.logout",
            target: session.Username,
            result: "success",
            detail: "Sessão encerrada.",
            ipAddress: SessionAuth.GetClientIp(context),
            cancellationToken);
    }

    return Results.Ok(new { ok = true });
});

var protectedApi = app.MapGroup("/api").AddEndpointFilter(SessionAuth.RequireSessionAsync);

protectedApi.MapGet("/auth/me", (HttpContext context) =>
{
    var session = SessionAuth.GetCurrentSession(context)!;
    return Results.Ok(new AuthUserDto(session.Username, session.MustChangePassword, session.ExpiresAtUtc));
});

protectedApi.MapPost("/auth/change-password", async (
    ChangePasswordRequest request,
    HttpContext context,
    PanelDatabase db,
    CancellationToken cancellationToken) =>
{
    var session = SessionAuth.GetCurrentSession(context)!;
    var ip = SessionAuth.GetClientIp(context);

    var currentPassword = request.CurrentPassword ?? string.Empty;
    if (!PasswordHasher.ValidateNewPassword(request.NewPassword, out var validationError))
    {
        return Results.BadRequest(new { error = validationError });
    }

    var user = await db.GetUserByUsernameAsync(session.Username, cancellationToken);
    if (user is null || !PasswordHasher.Verify(currentPassword, user.PasswordHash))
    {
        await db.AppendAuditAsync(
            actor: session.Username,
            action: "auth.change_password",
            target: session.Username,
            result: "failure",
            detail: "Senha atual incorreta.",
            ipAddress: ip,
            cancellationToken);

        return Results.Json(
            new { error = "A senha atual está incorreta." },
            statusCode: StatusCodes.Status400BadRequest);
    }

    if (string.Equals(currentPassword, request.NewPassword, StringComparison.Ordinal))
    {
        return Results.BadRequest(new { error = "A nova senha deve ser diferente da senha atual." });
    }

    var newHash = PasswordHasher.Hash(request.NewPassword!);
    await db.UpdatePasswordAsync(user.Id, newHash, cancellationToken);

    context.Request.Cookies.TryGetValue(SessionAuth.CookieName, out var currentToken);
    await db.DeleteOtherSessionsAsync(user.Id, currentToken, cancellationToken);

    await db.AppendAuditAsync(
        actor: session.Username,
        action: "auth.change_password",
        target: session.Username,
        result: "success",
        detail: "Senha alterada e demais sessões encerradas.",
        ipAddress: ip,
        cancellationToken);

    return Results.Ok(new AuthUserDto(session.Username, false, session.ExpiresAtUtc));
});

protectedApi.MapGet("/audit", async (
    int? limit,
    PanelDatabase db,
    CancellationToken cancellationToken) =>
{
    var requested = limit ?? PanelDatabase.DefaultAuditLimit;
    if (requested < 1 || requested > PanelDatabase.MaxAuditLimit)
    {
        return Results.BadRequest(new
        {
            error = $"O parâmetro 'limit' deve estar entre 1 e {PanelDatabase.MaxAuditLimit}.",
        });
    }

    var entries = await db.ListAuditAsync(requested, cancellationToken);
    return Results.Ok(entries);
});

protectedApi.MapGet("/system", async (ISystemMetricsProvider metrics, CancellationToken cancellationToken) =>
{
    var snapshot = await metrics.GetSnapshotAsync(cancellationToken);
    return Results.Ok(snapshot);
});

protectedApi.MapGet("/services", async (IDockerServicesProvider docker, CancellationToken cancellationToken) =>
{
    var services = await docker.ListServicesAsync(cancellationToken);
    return Results.Ok(services);
});

protectedApi.MapGet("/services/{name}/logs", async (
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

protectedApi.MapPost("/services/{name}/start", (
    string name,
    HttpContext context,
    IDockerServicesProvider docker,
    PanelDatabase db,
    CancellationToken cancellationToken) =>
    HandleServiceActionAsync(name, ServiceAction.Start, "start", "iniciado", context, docker, db, cancellationToken));

protectedApi.MapPost("/services/{name}/stop", (
    string name,
    HttpContext context,
    IDockerServicesProvider docker,
    PanelDatabase db,
    CancellationToken cancellationToken) =>
    HandleServiceActionAsync(name, ServiceAction.Stop, "stop", "parado", context, docker, db, cancellationToken));

protectedApi.MapPost("/services/{name}/restart", (
    string name,
    HttpContext context,
    IDockerServicesProvider docker,
    PanelDatabase db,
    CancellationToken cancellationToken) =>
    HandleServiceActionAsync(name, ServiceAction.Restart, "restart", "reiniciado", context, docker, db, cancellationToken));

protectedApi.MapGet("/events", async (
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

app.MapFallback(async context =>
{
    var path = context.Request.Path.Value ?? string.Empty;
    if (path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(path, "/api", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(path, "/health", StringComparison.OrdinalIgnoreCase))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        await context.Response.WriteAsJsonAsync(new { error = "Recurso não encontrado." });
        return;
    }

    var indexPath = Path.Combine(app.Environment.WebRootPath ?? string.Empty, "index.html");
    if (!File.Exists(indexPath))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }

    context.Response.ContentType = "text/html; charset=utf-8";
    await context.Response.SendFileAsync(indexPath);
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

static async Task<IResult> HandleServiceActionAsync(
    string name,
    ServiceAction action,
    string actionKey,
    string pastParticiple,
    HttpContext context,
    IDockerServicesProvider docker,
    PanelDatabase db,
    CancellationToken cancellationToken)
{
    var session = SessionAuth.GetCurrentSession(context)!;
    var ip = SessionAuth.GetClientIp(context);
    var auditAction = $"service.{actionKey}";

    if (!AllowedServicesCatalog.TryGet(name, out var service))
    {
        await db.AppendAuditAsync(
            actor: session.Username,
            action: auditAction,
            target: name,
            result: "failure",
            detail: "Serviço fora da lista permitida.",
            ipAddress: ip,
            cancellationToken);

        return Results.NotFound(new { error = "Serviço não encontrado ou não permitido." });
    }

    try
    {
        var updated = await docker.ExecuteActionAsync(service, action, cancellationToken);
        var message = $"Serviço {service.DisplayName} {pastParticiple} com sucesso.";

        await db.AppendAuditAsync(
            actor: session.Username,
            action: auditAction,
            target: service.Name,
            result: "success",
            detail: message,
            ipAddress: ip,
            cancellationToken);

        return Results.Ok(new ServiceActionResponse(
            Name: service.Name,
            Action: actionKey,
            Message: message,
            Service: updated,
            TimestampUtc: DateTimeOffset.UtcNow));
    }
    catch (DockerProxyException ex)
    {
        await db.AppendAuditAsync(
            actor: session.Username,
            action: auditAction,
            target: service.Name,
            result: "failure",
            detail: ex.Message,
            ipAddress: ip,
            cancellationToken);

        return Results.Json(new { error = ex.Message }, statusCode: StatusCodes.Status502BadGateway);
    }
}

public partial class Program;
