using HomelabPanel.Api.Models;

namespace HomelabPanel.Api.Services;

public static class SessionAuth
{
    public const string CookieName = "homelab_panel_session";
    public const string SessionItemKey = "homelab.session";
    public const string LoginRateLimitPolicy = "login";

    public static CookieOptions BuildCookieOptions(PanelOptions options, DateTimeOffset expiresAtUtc) => new()
    {
        HttpOnly = true,
        SameSite = SameSiteMode.Strict,
        Secure = options.CookieSecure,
        Path = "/",
        IsEssential = true,
        Expires = expiresAtUtc,
    };

    public static CookieOptions BuildClearCookieOptions(PanelOptions options) => new()
    {
        HttpOnly = true,
        SameSite = SameSiteMode.Strict,
        Secure = options.CookieSecure,
        Path = "/",
        IsEssential = true,
        Expires = DateTimeOffset.UnixEpoch,
    };

    public static SessionRecord? GetCurrentSession(HttpContext context) =>
        context.Items.TryGetValue(SessionItemKey, out var item) ? item as SessionRecord : null;

    public static string? GetClientIp(HttpContext context) =>
        context.Connection.RemoteIpAddress?.ToString();

    public static async ValueTask<object?> RequireSessionAsync(
        EndpointFilterInvocationContext invocationContext,
        EndpointFilterDelegate next)
    {
        var httpContext = invocationContext.HttpContext;
        var database = httpContext.RequestServices.GetRequiredService<PanelDatabase>();

        httpContext.Request.Cookies.TryGetValue(CookieName, out var rawToken);
        var session = await database.GetValidSessionAsync(rawToken, httpContext.RequestAborted);
        if (session is null)
        {
            return Results.Json(
                new { error = "Sessão inválida ou expirada. Faça login novamente." },
                statusCode: StatusCodes.Status401Unauthorized);
        }

        httpContext.Items[SessionItemKey] = session;
        return await next(invocationContext);
    }
}
