using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using HomelabPanel.Api.Models;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace HomelabPanel.Tests;

public sealed class ApiIntegrationTests : IClassFixture<MockApiFactory>
{
    private readonly HttpClient _client;

    public ApiIntegrationTests(MockApiFactory factory)
    {
        _client = factory.CreateClient();
        var response = _client.PostAsJsonAsync(
            "/api/auth/login",
            new LoginRequest("admin", MockApiFactory.DefaultTestPassword)).GetAwaiter().GetResult();
        response.EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task Health_RetornaOkEmModoMock()
    {
        var response = await _client.GetAsync("/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        using var doc = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
        Assert.Equal("ok", doc.RootElement.GetProperty("status").GetString());
        Assert.Equal("mock", doc.RootElement.GetProperty("mode").GetString());
    }

    [Fact]
    public async Task System_RetornaMetricasDoHomelabMock()
    {
        var snapshot = await _client.GetFromJsonAsync<SystemMetricsSnapshot>("/api/system");

        Assert.NotNull(snapshot);
        Assert.Equal("mock", snapshot.Source);
        Assert.True(snapshot.MemoryTotalBytes > 0);
        Assert.True(snapshot.SystemDisk.Available);
        Assert.True(snapshot.ExternalDisk.Available);
        Assert.InRange(snapshot.CpuPercent, 0, 100);
    }

    [Fact]
    public async Task Services_RetornaExatamenteOsCincoServicosPermitidos()
    {
        var services = await _client.GetFromJsonAsync<List<ServiceStatusDto>>("/api/services");

        Assert.NotNull(services);
        Assert.Equal(5, services.Count);
        Assert.Equal(
            ["uptime-kuma", "adguardhome", "nginx-proxy-manager", "portainer", "samba"],
            services.Select(s => s.Name).ToArray());
    }

    [Fact]
    public async Task Logs_UsaTailPadrao200QuandoOmitido()
    {
        var logs = await _client.GetFromJsonAsync<ServiceLogsResponse>("/api/services/uptime-kuma/logs");

        Assert.NotNull(logs);
        Assert.Equal("uptime-kuma", logs.Name);
        Assert.Equal(200, logs.Tail);
        Assert.Equal(200, logs.Lines.Count);
    }

    [Fact]
    public async Task Logs_RespeitaTailValido()
    {
        var logs = await _client.GetFromJsonAsync<ServiceLogsResponse>("/api/services/adguardhome/logs?tail=15");

        Assert.NotNull(logs);
        Assert.Equal(15, logs.Tail);
        Assert.Equal(15, logs.Lines.Count);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-10)]
    [InlineData(1001)]
    public async Task Logs_Retorna400ParaTailForaDoLimite(int tail)
    {
        var response = await _client.GetAsync($"/api/services/portainer/logs?tail={tail}");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData("desconhecido")]
    [InlineData("UPTIME-KUMA")]
    [InlineData("homelab-panel")]
    [InlineData("netdata")]
    public async Task Logs_Retorna404ParaServicoNaoPermitido(string name)
    {
        var response = await _client.GetAsync($"/api/services/{name}/logs");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Events_EmiteStreamSseComEventoMetrics()
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/events");
        using var response = await _client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cts.Token);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/event-stream", response.Content.Headers.ContentType?.MediaType);

        await using var stream = await response.Content.ReadAsStreamAsync(cts.Token);
        using var reader = new StreamReader(stream);

        var eventLine = await reader.ReadLineAsync(cts.Token);
        var dataLine = await reader.ReadLineAsync(cts.Token);

        Assert.Equal("event: metrics", eventLine);
        Assert.NotNull(dataLine);
        Assert.StartsWith("data: ", dataLine, StringComparison.Ordinal);

        var json = dataLine["data: ".Length..];
        using var doc = JsonDocument.Parse(json);
        Assert.True(doc.RootElement.TryGetProperty("system", out _));
        Assert.True(doc.RootElement.TryGetProperty("services", out var servicesProp));
        Assert.Equal(5, servicesProp.GetArrayLength());
    }
}

public sealed class MockApiFactory : WebApplicationFactory<Program>, IAsyncDisposable
{
    public const string DefaultTestPassword = "TestPassword!2026";
    private readonly string _tempDir;
    private readonly string _adminPassword;
    private readonly int _loginRateLimit;

    public MockApiFactory()
    {
        _adminPassword = DefaultTestPassword;
        _loginRateLimit = 30;
        _tempDir = Path.Combine(Path.GetTempPath(), $"homelab-panel-tests-{Guid.NewGuid():N}");
    }

    private MockApiFactory(string adminPassword, int loginRateLimit)
    {
        _adminPassword = adminPassword;
        _loginRateLimit = loginRateLimit;
        _tempDir = Path.Combine(Path.GetTempPath(), $"homelab-panel-tests-{Guid.NewGuid():N}");
    }

    public static MockApiFactory Create(string adminPassword, int loginRateLimit = 30) =>
        new(adminPassword, loginRateLimit);

    protected override void ConfigureWebHost(Microsoft.AspNetCore.Hosting.IWebHostBuilder builder)
    {
        var dbPath = Path.Combine(_tempDir, "panel.db");
        builder.UseSetting("PANEL_MOCK", "true");
        builder.UseSetting("PANEL_SSE_INTERVAL_SECONDS", "5");
        builder.UseSetting("PANEL_DB_PATH", dbPath);
        builder.UseSetting("PANEL_ADMIN_PASSWORD", _adminPassword);
        builder.UseSetting("PANEL_LOGIN_RATE_LIMIT", _loginRateLimit.ToString());
        builder.UseSetting("PANEL_COOKIE_SECURE", "false");
    }

    public override async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        try
        {
            if (Directory.Exists(_tempDir))
            {
                Directory.Delete(_tempDir, recursive: true);
            }
        }
        catch (IOException)
        {
            // Arquivo temporário pode estar sendo liberado pelo SO no shutdown.
        }
    }
}
