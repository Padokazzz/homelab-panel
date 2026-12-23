using System.Buffers.Binary;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using HomelabPanel.Api.Models;
using HomelabPanel.Api.Services;
using Xunit;

namespace HomelabPanel.Tests;

public sealed class DockerProxyParsingTests
{
    [Fact]
    public void ParseLogsPayload_DecodificaFramesMultiplexadosStdoutEStderr()
    {
        var stdoutLine = "2026-12-23T12:00:00.123456789Z servico iniciado\n";
        var stderrLine = "2026-12-23T12:00:01.000000000Z aviso de memoria\n";
        var payload = BuildFrame(1, stdoutLine).Concat(BuildFrame(2, stderrLine)).ToArray();

        var entries = DockerProxyServicesProvider.ParseLogsPayload(
            payload,
            "application/vnd.docker.multiplexed-stream");

        Assert.Equal(2, entries.Count);
        Assert.Equal("stdout", entries[0].Stream);
        Assert.Equal("servico iniciado", entries[0].Message);
        Assert.NotNull(entries[0].TimestampUtc);
        Assert.Equal("stderr", entries[1].Stream);
        Assert.Equal("aviso de memoria", entries[1].Message);
    }

    [Fact]
    public void ParseLogsPayload_FazFallbackParaTextoSimplesTty()
    {
        var payload = Encoding.UTF8.GetBytes("2026-12-23T12:00:00Z linha tty\nsegunda linha\n");

        var entries = DockerProxyServicesProvider.ParseLogsPayload(payload, "text/plain");

        Assert.Equal(2, entries.Count);
        Assert.Equal("stdout", entries[0].Stream);
        Assert.Equal("linha tty", entries[0].Message);
        Assert.Null(entries[1].TimestampUtc);
        Assert.Equal("segunda linha", entries[1].Message);
    }

    [Fact]
    public void CalculateStats_CalculaCpuEMemoriaDescontandoCache()
    {
        const string json = """
        {
          "cpu_stats": {
            "cpu_usage": { "total_usage": 200000000 },
            "system_cpu_usage": 2000000000,
            "online_cpus": 4
          },
          "precpu_stats": {
            "cpu_usage": { "total_usage": 100000000 },
            "system_cpu_usage": 1000000000
          },
          "memory_stats": {
            "usage": 150000000,
            "limit": 250000000,
            "stats": { "inactive_file": 50000000 }
          }
        }
        """;

        using var doc = JsonDocument.Parse(json);
        var stats = DockerProxyServicesProvider.CalculateStats(doc.RootElement);

        Assert.Equal(40.0, stats.CpuPercent);
        Assert.Equal(100_000_000, stats.MemoryUsageBytes);
        Assert.Equal(250_000_000, stats.MemoryLimitBytes);
        Assert.Equal(40.0, stats.MemoryPercent);
    }

    [Fact]
    public async Task ListServicesAsync_IgnoraContainersForaDaListaFechada()
    {
        var requestedPaths = new List<string>();
        var handler = new FakeHttpMessageHandler(request =>
        {
            var path = request.RequestUri!.PathAndQuery;
            requestedPaths.Add(path);

            if (path == "/containers/json?all=1")
            {
                const string listJson = """
                [
                  { "Id": "id-kuma", "Names": ["/uptime-kuma"], "State": "running", "Status": "Up 2 hours" },
                  { "Id": "id-secreto", "Names": ["/banco-secreto"], "State": "running", "Status": "Up 2 hours" },
                  { "Id": "id-samba", "Names": ["/samba"], "State": "exited", "Status": "Exited (0) 10 minutes ago" }
                ]
                """;
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(listJson, Encoding.UTF8, "application/json"),
                };
            }

            if (path == "/containers/id-kuma/stats?stream=false")
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent("""{"memory_stats":{"usage":100,"limit":200}}""", Encoding.UTF8, "application/json"),
                };
            }

            if (path == "/containers/id-kuma/json")
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent("""{"State":{"StartedAt":"2026-12-23T10:00:00Z"}}""", Encoding.UTF8, "application/json"),
                };
            }

            return new HttpResponseMessage(HttpStatusCode.NotFound);
        });

        using var httpClient = new HttpClient(handler) { BaseAddress = new Uri("http://docker-proxy:2375/") };
        var provider = new DockerProxyServicesProvider(httpClient);

        var services = await provider.ListServicesAsync(CancellationToken.None);

        Assert.Equal(5, services.Count);
        Assert.DoesNotContain(services, s => s.Name == "banco-secreto");
        Assert.DoesNotContain(requestedPaths, p => p.Contains("id-secreto", StringComparison.Ordinal));
        Assert.Contains(services, s => s.Name == "uptime-kuma" && s.Running);
        Assert.Contains(services, s => s.Name == "samba" && !s.Running && s.State == "exited");
        Assert.Contains(services, s => s.Name == "portainer" && s.State == "missing");
    }

    [Fact]
    public async Task GetLogsAsync_RejeitaServicoForaDaListaFechada()
    {
        using var httpClient = new HttpClient(new FakeHttpMessageHandler(_ => new HttpResponseMessage(HttpStatusCode.OK)))
        {
            BaseAddress = new Uri("http://docker-proxy:2375/"),
        };
        var provider = new DockerProxyServicesProvider(httpClient);

        await Assert.ThrowsAsync<ArgumentException>(() =>
            provider.GetLogsAsync(new ServiceDefinition("banco-secreto", "Banco Secreto", null), 100, CancellationToken.None));
    }

    [Theory]
    [InlineData("unix:///var/run/docker.sock")]
    [InlineData("ftp://docker-proxy:2375")]
    [InlineData("nao-e-url")]
    public void ValidateProxyUri_RejeitaEsquemasNaoHttp(string rawUrl)
    {
        Assert.Throws<InvalidOperationException>(() => PanelOptions.ValidateProxyUri(rawUrl));
    }

    private static byte[] BuildFrame(byte streamType, string text)
    {
        var body = Encoding.UTF8.GetBytes(text);
        var frame = new byte[8 + body.Length];
        frame[0] = streamType;
        BinaryPrimitives.WriteInt32BigEndian(frame.AsSpan(4, 4), body.Length);
        Buffer.BlockCopy(body, 0, frame, 8, body.Length);
        return frame;
    }

    private sealed class FakeHttpMessageHandler(Func<HttpRequestMessage, HttpResponseMessage> responder)
        : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken) =>
            Task.FromResult(responder(request));
    }
}
