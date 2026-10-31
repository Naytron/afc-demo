using System.Net;
using System.Text;
using System.Text.Json;
using Afc.Api;
using Afc.Domain;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using System.Net.Http.Json;

namespace Afc.Api.Tests;

public sealed class ApiFootballProviderTests
{
    private const string Table = """
        {"errors":{},"results":1,"paging":{"current":1,"total":1},"response":[
          {"league":{"id":39,"season":2026,"standings":[[
            {"rank":1,"team":{"id":42,"name":"Arsenal"},"points":22,"goalsDiff":15,
             "all":{"played":8,"win":7,"draw":1,"lose":0}},
            {"rank":2,"team":{"id":57,"name":"Watford"},"points":20,"goalsDiff":10,
             "all":{"played":8,"win":6,"draw":2,"lose":0}}
          ]]}}
        ]}
        """;
    private const string Empty = """{"errors":[],"results":0,"paging":{"current":1,"total":1},"response":[]}""";

    private static string Fixtures(string status = "NS") => $$$"""
        {"errors":[],"results":1,"paging":{"current":1,"total":1},"response":[{
          "fixture":{"id":123,"date":"2026-10-29T20:00:00+00:00",
                     "status":{"short":"{{{status}}}","elapsed":45},"venue":{"name":"Emirates Stadium"}},
          "league":{"id":39,"season":2026,"round":"Regular Season - 9"},
          "teams":{"home":{"id":42,"name":"Arsenal"},"away":{"id":50,"name":"Manchester City"}},
          "goals":{"home":2,"away":1}
        }]}
        """;

    private static ApiFootballProvider Create(Handler handler, IMemoryCache cache, int season = 2026) =>
        new(new HttpClient(handler) { BaseAddress = new Uri("https://provider.test/") }, cache,
            Options.Create(new FootballDataOptions { Season = season }),
            NullLogger<ApiFootballProvider>.Instance);

    [Theory]
    [InlineData("NS", FixtureStatus.Scheduled)]
    [InlineData("1H", FixtureStatus.Live)]
    [InlineData("HT", FixtureStatus.Live)]
    [InlineData("2H", FixtureStatus.Live)]
    [InlineData("ET", FixtureStatus.Live)]
    [InlineData("BT", FixtureStatus.Live)]
    [InlineData("P", FixtureStatus.Live)]
    [InlineData("LIVE", FixtureStatus.Live)]
    [InlineData("FT", FixtureStatus.Finished)]
    [InlineData("AET", FixtureStatus.Finished)]
    [InlineData("PEN", FixtureStatus.Finished)]
    public async Task MapsFixturesAndCachesSuccessfulRequests(string status, FixtureStatus expected)
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var handler = new Handler(_ => Json(Fixtures(status)));
        var provider = Create(handler, cache);
        var fixture = Assert.Single(await provider.GetFixturesAsync(default));
        Assert.Equal(expected, fixture.Status);
        Assert.Equal("123", fixture.Id);
        Assert.Equal("PL", fixture.Competition.Id);
        Assert.Equal("Arsenal", fixture.HomeTeam);
        Assert.Equal(2, fixture.HomeScore);
        Assert.Equal(1, fixture.AwayScore);
        Assert.Equal(45, fixture.Minute);
        Assert.Equal("Emirates Stadium", fixture.Venue);
        Assert.Equal("Regular Season - 9", fixture.Round);
        Assert.Equal(DateTimeOffset.Parse("2026-10-29T20:00Z"), fixture.KickoffUtc);
        await provider.GetFixturesAsync(default);
        Assert.Equal(1, handler.Calls);
        Assert.Equal("/fixtures?league=39&season=2026&team=42", handler.LastPath);
    }

    [Theory]
    [InlineData("PST")]
    [InlineData("TBD")]
    [InlineData("CANC")]
    [InlineData("ABD")]
    [InlineData("AWD")]
    [InlineData("WO")]
    [InlineData("SUSP")]
    [InlineData("INT")]
    public async Task UnplayableFixturesAreNotAdvertisedAsUpcomingOrLive(string status)
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        Assert.Empty(await Create(new Handler(_ => Json(Fixtures(status))), cache).GetFixturesAsync(default));
    }

    [Fact]
    public async Task MapsStandingsWithProviderScopedIdsAndSeasonMetadata()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var handler = new Handler(_ => Json(Table));
        var provider = Create(handler, cache);
        var rows = await provider.GetStandingsAsync("PL", default);
        Assert.Equal(2, rows.Count);
        Assert.Equal(new Standing(new("PL", "Premier League", "PL", false), 1, 8, 7, 1, 0,
            15, 22, "Arsenal", "api-football:42"), rows[0]);
        Assert.Equal("api-football:57", rows[1].TeamId);
        await provider.GetStandingsAsync("PL", default);
        Assert.Equal(1, handler.Calls);
        Assert.Equal("/standings?league=39&season=2026", handler.LastPath);
        Assert.False(provider.DataContext.IsDemo);
        Assert.Null(provider.DataContext.ReferenceUtc);
        Assert.Equal("2026/27", provider.DataContext.Season);
        Assert.Equal("PL", Assert.Single(provider.Competitions).Id);
        await Assert.ThrowsAsync<KeyNotFoundException>(() => provider.GetStandingsAsync("FAC", default));
    }

    [Fact]
    public async Task ValidEmptyResponsesStayEmpty()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var provider = Create(new Handler(_ => Json(Empty)), cache);
        Assert.Empty(await provider.GetFixturesAsync(default));
        Assert.Empty(await provider.GetStandingsAsync("PL", default));
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized)]
    [InlineData(HttpStatusCode.TooManyRequests)]
    [InlineData(HttpStatusCode.InternalServerError)]
    public async Task HttpFailuresAreNotCachedOrReplacedByMockData(HttpStatusCode status)
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var handler = new Handler(_ => new HttpResponseMessage(status));
        var provider = Create(handler, cache);
        for (var attempt = 0; attempt < 2; attempt++)
        {
            var error = await Assert.ThrowsAsync<HttpRequestException>(() => provider.GetFixturesAsync(default));
            Assert.Equal(status, error.StatusCode);
        }
        Assert.Equal(2, handler.Calls);
    }

    [Theory]
    [InlineData("""{"quota":"private-account-detail"}""")]
    [InlineData("""["private-account-detail"]""")]
    public async Task ProviderErrorsInSuccessfulHttpResponseFailWithoutLeakingDetails(string errors)
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var provider = Create(new Handler(_ => Json(Empty.Replace(
            "\"errors\":[]", $"\"errors\":{errors}", StringComparison.Ordinal))), cache);
        var exception = await Assert.ThrowsAsync<HttpRequestException>(() => provider.GetFixturesAsync(default));
        Assert.DoesNotContain("private-account-detail", exception.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("null")]
    [InlineData("""{"errors":[],"results":0,"paging":{"current":1,"total":1},"response":null}""")]
    [InlineData("""{"errors":[],"results":1,"paging":{"current":1,"total":1},"response":[]}""")]
    [InlineData("""{"errors":[],"results":0,"paging":{"current":1,"total":2},"response":[]}""")]
    public async Task MalformedOrPartialResponsesAreNotPresentedAsValidEmptyData(string payload)
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var provider = Create(new Handler(_ => Json(payload)), cache);
        await Assert.ThrowsAsync<JsonException>(() => provider.GetFixturesAsync(default));
    }

    [Fact]
    public async Task RejectsUnknownStatusesAndWrongSeason()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        await Assert.ThrowsAsync<JsonException>(() =>
            Create(new Handler(_ => Json(Fixtures("UNKNOWN"))), cache).GetFixturesAsync(default));
        await Assert.ThrowsAsync<JsonException>(() =>
            Create(new Handler(_ => Json(Fixtures())), cache, 2025).GetFixturesAsync(default));
    }

    [Fact]
    public async Task CancellationIsPropagated()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        using var source = new CancellationTokenSource();
        source.Cancel();
        var provider = Create(new Handler(_ => Json(Fixtures())), cache);
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => provider.GetFixturesAsync(source.Token));
    }

    [Fact]
    public void ConfigurationRequiresKnownProviderKeyHttpsAndExplicitSeason()
    {
        new FootballDataOptions().Validate();
        new FootballDataOptions { Provider = "ApiFootball", Season = 2026, ApiKey = "test-key" }.Validate();
        Assert.Throws<InvalidOperationException>(() => new FootballDataOptions { Provider = "typo" }.Validate());
        Assert.Throws<InvalidOperationException>(() => new FootballDataOptions { Provider = "ApiFootball", Season = 2026 }.Validate());
        Assert.Throws<InvalidOperationException>(() => new FootballDataOptions { Provider = "ApiFootball", ApiKey = "test-key" }.Validate());
        Assert.Throws<InvalidOperationException>(() => new FootballDataOptions
        {
            Provider = "ApiFootball", Season = 2026, ApiKey = "test-key", ApiFootballBaseUrl = "http://provider.test/"
        }.Validate());
    }

    [Fact]
    public async Task ApiUsesRealProviderCatalogMetadataAndSafeFailureResponse()
    {
        var fail = false;
        var handler = new Handler(request =>
        {
            Assert.Equal("test-key", Assert.Single(request.Headers.GetValues("x-apisports-key")));
            return fail ? new(HttpStatusCode.TooManyRequests)
                : Json(request.RequestUri!.AbsolutePath == "/fixtures" ? Fixtures() : Table);
        });
        using var factory = new Factory(handler);
        using var client = factory.CreateClient();
        var home = (await client.GetFromJsonAsync<HomeResponse>("/api/home"))!;
        Assert.Equal("PL", Assert.Single(home.Competitions).Competition.Id);
        Assert.False(home.Data!.IsDemo);
        Assert.Contains("API-Football", home.Data.SourceLabel, StringComparison.Ordinal);
        var detail = (await client.GetFromJsonAsync<FixtureDetail>("/api/fixtures/123"))!;
        Assert.False(detail.Data.IsDemo);
        Assert.Equal("123", detail.Fixture.Id);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/competitions/FAC")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/fixtures/unknown")).StatusCode);
        fail = true;
        factory.Services.GetRequiredService<IMemoryCache>().Remove("api-football:https://v3.football.api-sports.io/:2026:fixtures");
        var response = await client.GetAsync("/api/home");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType!.MediaType);
        Assert.DoesNotContain("test-key", await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    private static HttpResponseMessage Json(string content) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(content, Encoding.UTF8, "application/json")
    };

    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public int Calls { get; private set; }
        public string? LastPath { get; private set; }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            cancellationToken.ThrowIfCancellationRequested();
            Calls++;
            LastPath = request.RequestUri!.PathAndQuery;
            return Task.FromResult(respond(request));
        }
    }

    private sealed class Factory(Handler handler) : WebApplicationFactory<Program>
    {
        protected override IHost CreateHost(IHostBuilder builder)
        {
            builder.ConfigureHostConfiguration(configuration => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["AppConfiguration:Endpoint"] = "",
                    ["Authentication:Enabled"] = "false",
                    ["FootballData:Provider"] = "ApiFootball",
                    ["FootballData:Season"] = "2026",
                    ["FootballData:ApiKey"] = "test-key",
                    ["FeatureManagement:trophy-screen"] = "true"
                }));
            return base.CreateHost(builder);
        }

        protected override void ConfigureWebHost(IWebHostBuilder builder) =>
            builder.ConfigureServices(services =>
                services.AddHttpClient<IFootballDataProvider, ApiFootballProvider>()
                    .ConfigurePrimaryHttpMessageHandler(() => handler));
    }
}
