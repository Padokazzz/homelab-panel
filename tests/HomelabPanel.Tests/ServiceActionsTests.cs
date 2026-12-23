using System.Net;
using System.Net.Http.Json;
using System.Text;
using HomelabPanel.Api.Models;
using HomelabPanel.Api.Services;
using Xunit;

namespace HomelabPanel.Tests;

public sealed class ServiceActionsTests
{
    [Fact]
    public async Task Acoes_RequeremAutenticacao()
    {
        await using var factory = MockApiFactory.Create(MockApiFactory.DefaultTestPassword);
        using var client = factory.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsync("/api/services/uptime-kuma/stop", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsync("/api/services/uptime-kuma/start", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsync("/api/services/uptime-kuma/restart", null)).StatusCode);
    }

    [Theory]
    [InlineData("desconhecido", "restart")]
    [InlineData("UPTIME-KUMA", "stop")]
    [InlineData("homelab-panel", "stop")]
    [InlineData("netdata", "stop")]
    [InlineData("uptime-kuma", "exec")]
    [InlineData("uptime-kuma", "delete")]
    public async Task Acoes_Retornam404ParaServicoOuAcaoForaDaLista(string name, string action)
    {
        await using var factory = MockApiFactory.Create(MockApiFactory.DefaultTestPassword);
        using var client = factory.CreateClient();
        await LoginAsync(client);

        var response = await client.PostAsync($"/api/services/{name}/{action}", null);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task StopStartRestart_AtualizamEstadoMockERegistramAuditoria()
    {
        await using var factory = MockApiFactory.Create(MockApiFactory.DefaultTestPassword);
        using var client = factory.CreateClient();
        await LoginAsync(client);

        var stopResponse = await client.PostAsync("/api/services/samba/stop", null);
        Assert.Equal(HttpStatusCode.OK, stopResponse.StatusCode);
        var stopped = await stopResponse.Content.ReadFromJsonAsync<ServiceActionResponse>();
        Assert.NotNull(stopped);
        Assert.False(stopped.Service.Running);
        Assert.Equal("exited", stopped.Service.State);

        var startResponse = await client.PostAsync("/api/services/samba/start", null);
        Assert.Equal(HttpStatusCode.OK, startResponse.StatusCode);
        var started = await startResponse.Content.ReadFromJsonAsync<ServiceActionResponse>();
        Assert.NotNull(started);
        Assert.True(started.Service.Running);
        Assert.Equal("running", started.Service.State);

        var restartResponse = await client.PostAsync("/api/services/samba/restart", null);
        Assert.Equal(HttpStatusCode.OK, restartResponse.StatusCode);
        var restarted = await restartResponse.Content.ReadFromJsonAsync<ServiceActionResponse>();
        Assert.NotNull(restarted);
        Assert.Equal("restart", restarted.Action);
        Assert.True(restarted.Service.Running);

        var audit = await client.GetFromJsonAsync<List<AuditLogDto>>("/api/audit?limit=10");
        Assert.NotNull(audit);
        Assert.Contains(audit, a => a.Action == "service.stop" && a.Target == "samba" && a.Result == "success");
        Assert.Contains(audit, a => a.Action == "service.start" && a.Target == "samba" && a.Result == "success");
        Assert.Contains(audit, a => a.Action == "service.restart" && a.Target == "samba" && a.Result == "success");
    }

    [Fact]
    public async Task DockerProxy_ExecuteActionAsync_EnviaApenasPostPermitido()
    {
        var calls = new List<(HttpMethod Method, string Path)>();
        var handler = new FakeHandler(request =>
        {
            calls.Add((request.Method, request.RequestUri!.PathAndQuery));
            if (request.Method == HttpMethod.Get && request.RequestUri.PathAndQuery == "/containers/json?all=1")
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(
                        """[{"Id":"abc123","Names":["/portainer"],"State":"running","Status":"Up 1 hour"}]""",
                        Encoding.UTF8,
                        "application/json"),
                };
            }

            if (request.Method == HttpMethod.Post && request.RequestUri.PathAndQuery == "/containers/abc123/restart?t=10")
            {
                return new HttpResponseMessage(HttpStatusCode.NoContent);
            }

            if (request.Method == HttpMethod.Get && request.RequestUri.PathAndQuery.StartsWith("/containers/abc123/", StringComparison.Ordinal))
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent("{}", Encoding.UTF8, "application/json"),
                };
            }

            return new HttpResponseMessage(HttpStatusCode.NotFound);
        });

        using var httpClient = new HttpClient(handler) { BaseAddress = new Uri("http://docker-proxy:2375/") };
        var provider = new DockerProxyServicesProvider(httpClient);
        AllowedServicesCatalog.TryGet("portainer", out var portainer);

        var result = await provider.ExecuteActionAsync(portainer, ServiceAction.Restart, CancellationToken.None);

        Assert.Equal("portainer", result.Name);
        Assert.Contains(calls, c => c.Method == HttpMethod.Post && c.Path == "/containers/abc123/restart?t=10");
    }

    [Fact]
    public async Task DockerProxy_ExecuteActionAsync_RejeitaServicoForaDaLista()
    {
        using var httpClient = new HttpClient(new FakeHandler(_ => new HttpResponseMessage(HttpStatusCode.OK)))
        {
            BaseAddress = new Uri("http://docker-proxy:2375/"),
        };
        var provider = new DockerProxyServicesProvider(httpClient);

        await Assert.ThrowsAsync<ArgumentException>(() =>
            provider.ExecuteActionAsync(new ServiceDefinition("postgres", "Postgres", null), ServiceAction.Stop, CancellationToken.None));
    }

    private static async Task LoginAsync(HttpClient client)
    {
        var response = await client.PostAsJsonAsync(
            "/api/auth/login",
            new LoginRequest("admin", MockApiFactory.DefaultTestPassword));
        response.EnsureSuccessStatusCode();
    }

    private sealed class FakeHandler(Func<HttpRequestMessage, HttpResponseMessage> responder) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(responder(request));
    }
}
