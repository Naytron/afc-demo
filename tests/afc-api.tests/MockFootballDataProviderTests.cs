namespace Afc.Api.Tests;

public sealed class MockFootballDataProviderTests
{
    [Fact]
    public async Task GetFixturesAsync_ReturnsScheduledArsenalFixtures()
    {
        var provider = new MockFootballDataProvider();

        var fixtures = await provider.GetFixturesAsync(CancellationToken.None);

        Assert.NotEmpty(fixtures);
        Assert.All(fixtures, fixture => Assert.Equal("Arsenal", fixture.HomeTeam));
        Assert.All(fixtures, fixture => Assert.True(fixture.KickoffUtc > MockFootballDataProvider.ReferenceUtc));
        Assert.Equal(fixtures, await provider.GetFixturesAsync(CancellationToken.None));
    }

    [Fact]
    public void GetCompetitions_IncludesEliminatedCompetitions()
    {
        var competitions = MockFootballDataProvider.GetCompetitions();

        Assert.Equal(4, competitions.Count);
        Assert.Contains(competitions, competition => competition.IsEliminated);
    }

    [Fact]
    public async Task SampleTables_NameTeamsAndDoNotInferArsenalFromFirstPlace()
    {
        var provider = new MockFootballDataProvider();
        var table = await provider.GetStandingsAsync("PL", CancellationToken.None);
        Assert.Equal(20, table.Count);
        Assert.Equal(20, table.Select(row => row.TeamName).Distinct().Count());
        var arsenal = Assert.Single(table, row => row.TeamId == "57");
        Assert.Equal("Arsenal", arsenal.TeamName);
        Assert.Equal(2, arsenal.Position);
        Assert.All(table, row =>
        {
            Assert.Equal(row.Played, row.Won + row.Drawn + row.Lost);
            Assert.Equal(row.Points, row.Won * 3 + row.Drawn);
        });
        Assert.True(MockFootballDataProvider.Context.IsDemo);
        Assert.NotNull(MockFootballDataProvider.Context.ReferenceUtc);
        Assert.Empty(await provider.GetStandingsAsync("FAC", CancellationToken.None));
        Assert.True(MockFootballDataProvider.GetProgress("FAC")!.IsComplete);
    }
}
