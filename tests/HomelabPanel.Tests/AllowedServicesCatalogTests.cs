using HomelabPanel.Api.Services;
using Xunit;

namespace HomelabPanel.Tests;

public sealed class AllowedServicesCatalogTests
{
    [Theory]
    [InlineData("uptime-kuma", "http://uptime.home.arpa")]
    [InlineData("adguardhome", "http://adguard.home.arpa")]
    [InlineData("nginx-proxy-manager", null)]
    [InlineData("portainer", "http://portainer.home.arpa")]
    [InlineData("netdata", "http://netdata.home.arpa")]
    [InlineData("samba", null)]
    public void TryGet_AceitaTodosOsSeisServicosPermitidos(string name, string? expectedUrl)
    {
        var found = AllowedServicesCatalog.TryGet(name, out var definition);

        Assert.True(found);
        Assert.Equal(name, definition.Name);
        Assert.Equal(expectedUrl, definition.InternalUrl);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("redis")]
    [InlineData("homelab-panel")]
    [InlineData("UPTIME-KUMA")]
    [InlineData("uptime-kuma ")]
    [InlineData(" uptime-kuma")]
    [InlineData("../etc/passwd")]
    [InlineData("samba/restart")]
    public void TryGet_RejeitaServicosForaDaListaFechada(string name)
    {
        var found = AllowedServicesCatalog.TryGet(name, out _);

        Assert.False(found);
    }

    [Fact]
    public void ValidateTail_UsaPadrao200QuandoOmitido()
    {
        var valid = AllowedServicesCatalog.ValidateTail(null, out var normalized, out var error);

        Assert.True(valid);
        Assert.Equal(200, normalized);
        Assert.Null(error);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(200)]
    [InlineData(1000)]
    public void ValidateTail_AceitaValoresDentroDoIntervalo(int tail)
    {
        var valid = AllowedServicesCatalog.ValidateTail(tail, out var normalized, out var error);

        Assert.True(valid);
        Assert.Equal(tail, normalized);
        Assert.Null(error);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(1001)]
    [InlineData(5000)]
    public void ValidateTail_RejeitaValoresForaDoIntervalo(int tail)
    {
        var valid = AllowedServicesCatalog.ValidateTail(tail, out _, out var error);

        Assert.False(valid);
        Assert.NotNull(error);
    }
}
