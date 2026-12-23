using System.Net;
using System.Net.Http.Json;
using HomelabPanel.Api.Models;
using HomelabPanel.Api.Services;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace HomelabPanel.Tests;

public sealed class PasswordHasherTests
{
    [Fact]
    public void HashEVerify_ValidamSenhaCorretaERejeitamIncorreta()
    {
        var hash = PasswordHasher.Hash("SenhaSegura123");

        Assert.StartsWith("pbkdf2-sha256$", hash, StringComparison.Ordinal);
        Assert.DoesNotContain("SenhaSegura123", hash, StringComparison.Ordinal);
        Assert.True(PasswordHasher.Verify("SenhaSegura123", hash));
        Assert.False(PasswordHasher.Verify("OutraSenha123", hash));
        Assert.False(PasswordHasher.Verify("SenhaSegura123", "hash-invalido"));
    }

    [Fact]
    public void Hash_GeraSaltsDiferentesParaAMesmaSenha()
    {
        var first = PasswordHasher.Hash("MesmaSenha123");
        var second = PasswordHasher.Hash("MesmaSenha123");

        Assert.NotEqual(first, second);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("curta")]
    [InlineData("1234567")]
    public void ValidateNewPassword_RejeitaSenhasCurtasOuVazias(string? password)
    {
        var valid = PasswordHasher.ValidateNewPassword(password, out var error);

        Assert.False(valid);
        Assert.NotNull(error);
    }
}

public sealed class AuthAndAuditIntegrationTests
{
    private const string InitialPassword = "InitialTestPassword!1";
    private const string NewPassword = "UpdatedTestPassword!2";

    [Fact]
    public async Task RotasProtegidas_Retornam401SemSessao()
    {
        await using var factory = MockApiFactory.Create(InitialPassword);
        using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/system")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/services")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/services/uptime-kuma/logs")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/events")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/audit")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task Login_DefineCookieHttpOnlySameSiteStrictERegistraAuditoria()
    {
        await using var factory = MockApiFactory.Create(InitialPassword);
        using var client = factory.CreateClient();

        var loginResponse = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", InitialPassword));

        Assert.Equal(HttpStatusCode.OK, loginResponse.StatusCode);
        Assert.True(loginResponse.Headers.TryGetValues("Set-Cookie", out var setCookies));
        var sessionCookie = Assert.Single(setCookies, c => c.StartsWith(SessionAuth.CookieName + "=", StringComparison.Ordinal));
        Assert.Contains("httponly", sessionCookie, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", sessionCookie, StringComparison.OrdinalIgnoreCase);

        var user = await loginResponse.Content.ReadFromJsonAsync<AuthUserDto>();
        Assert.NotNull(user);
        Assert.Equal("admin", user.Username);
        Assert.True(user.MustChangePassword);

        var audit = await client.GetFromJsonAsync<List<AuditLogDto>>("/api/audit?limit=10");
        Assert.NotNull(audit);
        Assert.Contains(audit, a => a.Action == "auth.bootstrap" && a.Result == "success");
        Assert.Contains(audit, a => a.Action == "auth.login" && a.Result == "success");
        Assert.DoesNotContain(audit, a => (a.Detail ?? string.Empty).Contains(InitialPassword, StringComparison.Ordinal));
    }

    [Fact]
    public async Task Login_InvalidoRetorna401ERegistraFalhaNaAuditoria()
    {
        await using var factory = MockApiFactory.Create(InitialPassword);
        using var client = factory.CreateClient();

        var wrongResponse = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", "SenhaErrada99"));
        Assert.Equal(HttpStatusCode.Unauthorized, wrongResponse.StatusCode);

        var okResponse = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", InitialPassword));
        Assert.Equal(HttpStatusCode.OK, okResponse.StatusCode);

        var audit = await client.GetFromJsonAsync<List<AuditLogDto>>("/api/audit?limit=10");
        Assert.NotNull(audit);
        Assert.Contains(audit, a => a.Action == "auth.login" && a.Result == "failure");
    }

    [Fact]
    public async Task Login_RateLimitRetorna429AposLimitePorMinuto()
    {
        await using var factory = MockApiFactory.Create(InitialPassword, loginRateLimit: 2);
        using var client = factory.CreateClient();

        var first = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", "Errada1"));
        var second = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", "Errada2"));
        var third = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", "Errada3"));

        Assert.Equal(HttpStatusCode.Unauthorized, first.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, second.StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, third.StatusCode);
    }

    [Fact]
    public async Task ChangePassword_AtualizaHashDesativaFlagERevogaOutrasSessoes()
    {
        await using var factory = MockApiFactory.Create(InitialPassword, loginRateLimit: 10);
        using var firstDevice = factory.CreateClient();
        using var secondDevice = factory.CreateClient();

        Assert.Equal(
            HttpStatusCode.OK,
            (await firstDevice.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", InitialPassword))).StatusCode);
        Assert.Equal(
            HttpStatusCode.OK,
            (await secondDevice.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", InitialPassword))).StatusCode);

        var changeResponse = await firstDevice.PostAsJsonAsync(
            "/api/auth/change-password",
            new ChangePasswordRequest(InitialPassword, NewPassword));

        Assert.Equal(HttpStatusCode.OK, changeResponse.StatusCode);
        var updatedUser = await changeResponse.Content.ReadFromJsonAsync<AuthUserDto>();
        Assert.NotNull(updatedUser);
        Assert.False(updatedUser.MustChangePassword);

        // A outra sessão deve ter sido revogada
        Assert.Equal(HttpStatusCode.Unauthorized, (await secondDevice.GetAsync("/api/auth/me")).StatusCode);
        // A sessão atual permanece válida
        Assert.Equal(HttpStatusCode.OK, (await firstDevice.GetAsync("/api/auth/me")).StatusCode);

        // Login com senha antiga falha e com nova funciona
        using var checkClient = factory.CreateClient();
        Assert.Equal(
            HttpStatusCode.Unauthorized,
            (await checkClient.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", InitialPassword))).StatusCode);
        Assert.Equal(
            HttpStatusCode.OK,
            (await checkClient.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", NewPassword))).StatusCode);
    }

    [Fact]
    public async Task Logout_RevogaSessaoNoBanco()
    {
        await using var factory = MockApiFactory.Create(InitialPassword);
        using var client = factory.CreateClient();

        Assert.Equal(
            HttpStatusCode.OK,
            (await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("admin", InitialPassword))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/auth/me")).StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/auth/logout", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/auth/me")).StatusCode);
    }
}
