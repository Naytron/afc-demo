using System.Net;
using System.Net.Http.Json;
using Afc.Domain;
using Afc.Web.Pages;
using Bunit;
using Microsoft.Extensions.DependencyInjection;

namespace Afc.Web.Tests;

public sealed class SeasonExperienceTests : BunitContext
{
    private static readonly Competition League = new("PL", "Premier League", "PL", false);
    private static readonly FootballDataContext Data =
        new(true, "Sample season", DateTimeOffset.Parse("2026-10-28T12:00:00Z"), "Synthetic data");

    public SeasonExperienceTests()
    {
        Services.AddSingleton(new PublicAppConfiguration("AFC Trophy", "test", "sample",
            new PublicAuthenticationConfiguration(false, "", "", "", "")));
        JSInterop.SetupVoid("afcNavigation.restore").SetVoidResult();
    }

    private void UseResponse(Func<HttpResponseMessage> response)
    {
        Services.AddScoped(_ => new HttpClient(new Handler(response)) { BaseAddress = new Uri("http://test/") });
        Services.AddScoped<FootballApiClient>();
    }

    [Theory]
    [InlineData("Arsenal")]
    [InlineData("Arsenal FC")]
    public void League_HighlightsArsenalByIdentity_NotPosition_AndShowsPointsFirst(string arsenalName)
    {
        UseResponse(() => new(HttpStatusCode.OK)
        {
            Content = JsonContent.Create(new CompetitionSnapshot(League,
            [
                new(League, 1, 8, 8, 0, 0, 20, 24, "Manchester City", "57"),
                new(League, 2, 8, 7, 1, 0, 18, 22, arsenalName, "api-football:42")
            ], Data: Data, IsFullTable: true))
        });
        var cut = Render<CompetitionDetail>(p => p.Add(c => c.CompetitionId, "PL"));
        cut.WaitForAssertion(() =>
        {
            Assert.Contains("Arsenal", cut.Find(".arsenal-row").TextContent, StringComparison.Ordinal);
            Assert.Single(cut.FindAll(".arsenal-row"));
            Assert.Contains("2 points behind Manchester City", cut.Markup, StringComparison.Ordinal);
            Assert.Equal("Pts", cut.FindAll("thead th")[2].TextContent);
            Assert.Contains("Demo", cut.Find(".data-notice").TextContent, StringComparison.Ordinal);
        });
    }

    [Fact]
    public void LiveTableDoesNotClaimToBeSampleData()
    {
        UseResponse(() => new(HttpStatusCode.OK)
        {
            Content = JsonContent.Create(new CompetitionSnapshot(League,
                [new(League, 1, 8, 7, 1, 0, 18, 22, "Arsenal", "api-football:42")],
                Data: new(false, "2026/27", null, "API-Football"), IsFullTable: true))
        });
        var cut = Render<CompetitionDetail>(p => p.Add(c => c.CompetitionId, "PL"));
        cut.WaitForAssertion(() =>
        {
            Assert.Contains("Full table", cut.Markup, StringComparison.Ordinal);
            Assert.DoesNotContain("Full sample table", cut.Markup, StringComparison.Ordinal);
        });
    }

    [Fact]
    public void MissingCupProgressDoesNotClaimArsenalIsStillInTheCompetition()
    {
        UseResponse(() => new(HttpStatusCode.OK)
        {
            Content = JsonContent.Create(new CompetitionSnapshot(
                new("FAC", "FA Cup", "FA Cup", false, "knockout"), []))
        });
        var cut = Render<CompetitionDetail>(p => p.Add(c => c.CompetitionId, "FAC"));
        cut.WaitForAssertion(() => Assert.Contains("Progress unavailable", cut.Markup, StringComparison.Ordinal));
        Assert.DoesNotContain("In the running", cut.Markup, StringComparison.Ordinal);
    }

    [Fact]
    public void Cup_ShowsEliminationContext_NotLeagueStandings()
    {
        UseResponse(() => new(HttpStatusCode.OK)
        {
            Content = JsonContent.Create(new CompetitionSnapshot(new("FAC", "FA Cup", "FA Cup", true, "knockout"),
                [], new("Fourth round", "Liverpool", "Sample result: Liverpool 2–1 Arsenal.", true), Data))
        });
        var cut = Render<CompetitionDetail>(p => p.Add(c => c.CompetitionId, "FAC"));
        cut.WaitForAssertion(() =>
        {
            Assert.Contains("Fourth round", cut.Markup, StringComparison.Ordinal);
            Assert.Contains("Liverpool", cut.Markup, StringComparison.Ordinal);
            Assert.Empty(cut.FindAll("table"));
        });
    }

    [Fact]
    public void Home_RequestFailureCanRetryWithoutInventingData()
    {
        var fail = true;
        UseResponse(() => fail ? new(HttpStatusCode.ServiceUnavailable) : new(HttpStatusCode.OK)
        {
            Content = JsonContent.Create(new HomeResponse(null, [], false, Data))
        });
        var cut = Render<Home>();
        cut.WaitForAssertion(() => Assert.Contains("unavailable", cut.Find("[role=alert]").TextContent, StringComparison.Ordinal),
            TimeSpan.FromSeconds(10));
        fail = false;
        cut.Find("button").Click();
        cut.WaitForAssertion(() =>
        {
            Assert.Contains("No upcoming match", cut.Markup, StringComparison.Ordinal);
            Assert.Contains("No competition information", cut.Markup, StringComparison.Ordinal);
            Assert.Empty(cut.FindAll("[role=alert]"));
        });
    }

    [Fact]
    public void UnknownCompetitionHasReturnPath_NotPermanentLoading()
    {
        UseResponse(() => new(HttpStatusCode.NotFound));
        var cut = Render<CompetitionDetail>(p => p.Add(c => c.CompetitionId, "unknown"));
        cut.WaitForAssertion(() =>
        {
            Assert.Contains("Competition not found", cut.Markup, StringComparison.Ordinal);
            Assert.NotNull(cut.Find("a[href='/']"));
            Assert.Empty(cut.FindAll("button"));
        });
    }

    [Fact]
    public void EmptyLeagueIsNotAnError()
    {
        UseResponse(() => new(HttpStatusCode.OK) { Content = JsonContent.Create(new CompetitionSnapshot(League, [], Data: Data)) });
        var cut = Render<CompetitionDetail>(p => p.Add(c => c.CompetitionId, "PL"));
        cut.WaitForAssertion(() => Assert.Contains("No standings yet", cut.Markup, StringComparison.Ordinal));
        Assert.Empty(cut.FindAll("[role=alert]"));
    }

    [Theory]
    [InlineData(FixtureStatus.Live, 2, 1, "2 – 1")]
    [InlineData(FixtureStatus.Finished, 0, 0, "0 – 0")]
    [InlineData(FixtureStatus.Live, null, null, "Live score is not available")]
    public void MatchSummaryHasHonestScoreAndTimezone(FixtureStatus status, int? home, int? away, string expected)
    {
        var cut = Render<FixtureSummary>(p => p.Add(c => c.Fixture,
            new Fixture("match", League, "Arsenal", "City", DateTimeOffset.UtcNow, status, home, away)));
        Assert.Contains(expected, cut.Markup, StringComparison.Ordinal);
        Assert.Contains("your local time", cut.Markup, StringComparison.Ordinal);
    }

    private sealed class Handler(Func<HttpResponseMessage> response) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(response());
    }
}
