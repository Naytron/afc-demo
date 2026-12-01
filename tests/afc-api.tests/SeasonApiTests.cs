using System.Net;
using System.Net.Http.Json;
using Afc.Api;
using Afc.Domain;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace Afc.Api.Tests;

public sealed class SeasonApiTests
{
    [Fact]
    public async Task DemoApi_UsesFixedReferenceAndAppropriateCompetitionContent()
    {
        using var factory = new Factory();
        using var client = factory.CreateClient();
        var home = (await client.GetFromJsonAsync<HomeResponse>("/api/home"))!;
        Assert.True(home.Data!.IsDemo);
        Assert.Equal(MockFootballDataProvider.ReferenceUtc, home.Data.ReferenceUtc);
        Assert.NotNull(home.FeaturedFixture);
        var second = (await client.GetFromJsonAsync<HomeResponse>("/api/home"))!;
        Assert.Equal(home.FeaturedFixture, second.FeaturedFixture);
        Assert.Equal(20, home.Competitions.Single(c => c.Competition.Id == "PL").Standings.Count);
        var cup = (await client.GetFromJsonAsync<CompetitionSnapshot>("/api/competitions/FAC"))!;
        Assert.Empty(cup.Standings);
        Assert.NotNull(cup.Progress);
        Assert.Equal("knockout", cup.Competition.Format);
        var fixture = (await client.GetFromJsonAsync<FixtureDetail>("/api/fixtures/arsenal-city"))!;
        Assert.Equal(home.FeaturedFixture, fixture.Fixture);
        Assert.True(fixture.Data.IsDemo);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/fixtures/unknown")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/competitions/unknown")).StatusCode);
    }

    private sealed class Factory : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder) =>
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["AppConfiguration:Endpoint"] = "",
                    ["Authentication:Enabled"] = "false",
                    ["FootballData:Provider"] = "Mock",
                    ["FeatureManagement:trophy-screen"] = "true"
                }));
    }
}
