using Afc.Domain;

namespace Afc.Api;

public sealed class MockFootballDataProvider : IFootballDataProvider
{
    public IReadOnlyList<Competition> Competitions => GetCompetitions();

    public FootballDataContext DataContext => Context;

    public static readonly DateTimeOffset ReferenceUtc = new(2026, 10, 28, 12, 0, 0, TimeSpan.Zero);
    public static readonly FootballDataContext Context =
        new(true, "2026/27 sample season", ReferenceUtc, "Synthetic demo data — not live");

    private static readonly Competition PremierLeague = new("PL", "Premier League", "PL", false);
    private static readonly Competition ChampionsLeague = new("CL", "UEFA Champions League", "UCL", false);
    private static readonly Competition FaCup = new("FAC", "FA Cup", "FA Cup", true, "knockout");
    private static readonly Competition CarabaoCup = new("EFL", "Carabao Cup", "EFL Cup", true, "knockout");

    public Task<IReadOnlyList<Fixture>> GetFixturesAsync(CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<Fixture>>(
        [
            new("arsenal-city", PremierLeague, "Arsenal", "Manchester City",
                ReferenceUtc.AddDays(1).AddHours(8), FixtureStatus.Scheduled,
                Round: "Matchweek 9", Venue: "Emirates Stadium"),
            new("arsenal-madrid", ChampionsLeague, "Arsenal", "Real Madrid",
                ReferenceUtc.AddDays(4).AddHours(8), FixtureStatus.Scheduled,
                Round: "League phase · Matchday 4", Venue: "Emirates Stadium")
        ]);

    public Task<IReadOnlyList<Standing>> GetStandingsAsync(
        string competitionId, CancellationToken cancellationToken)
    {
        var competition = GetCompetition(competitionId);
        string[] teams = competitionId switch
        {
            "PL" => ["Manchester City", "Arsenal", "Liverpool", "Chelsea", "Aston Villa",
                "Newcastle United", "Brighton & Hove Albion", "Tottenham Hotspur", "Brentford",
                "Crystal Palace", "Fulham", "Everton", "Bournemouth", "Nottingham Forest",
                "West Ham United", "Leeds United", "Burnley", "Sunderland",
                "Leicester City", "Southampton"],
            "CL" => ["Real Madrid", "Arsenal", "Bayern Munich", "Barcelona", "Inter Milan", "Paris Saint-Germain"],
            _ => []
        };
        IReadOnlyList<Standing> standings = teams.Select((team, index) =>
        {
            var played = competitionId == "PL" ? 8 : 3;
            var won = index == 0 ? played : Math.Max(0, played - 1 - index / 3);
            var drawn = index == 0 || index % 3 == 2 ? 0 : 1;
            var lost = played - won - drawn;
            return new Standing(competition, index + 1, played, won, drawn, lost,
                played * 2 - index * 2, won * 3 + drawn, team, team == "Arsenal" ? "57" : $"sample-{competitionId}-{index}");
        }).ToArray();
        return Task.FromResult(standings);
    }

    public static CupProgress? GetProgress(string competitionId) => competitionId switch
    {
        "FAC" => new("Fourth round", "Liverpool", "Sample result: Liverpool 2–1 Arsenal. Arsenal's cup run ended in the fourth round.", true),
        "EFL" => new("Quarter-final", "Newcastle United", "Sample result: Arsenal 0–1 Newcastle United. Arsenal's cup run ended in the quarter-final.", true),
        _ => null
    };

    public Task<Lineup> GetLineupsAsync(string fixtureId, CancellationToken cancellationToken) =>
        throw new NotSupportedException("Lineups require API-Football and are introduced in Stage 4.");

    public Task<MatchStats> GetMatchStatsAsync(string fixtureId, CancellationToken cancellationToken) =>
        throw new NotSupportedException("Match statistics require API-Football and are introduced in Stage 4.");

    public static IReadOnlyList<Competition> GetCompetitions() =>
        [PremierLeague, ChampionsLeague, FaCup, CarabaoCup];

    private static Competition GetCompetition(string competitionId) =>
        GetCompetitions().SingleOrDefault(competition => competition.Id == competitionId)
        ?? throw new KeyNotFoundException($"Competition '{competitionId}' was not found.");
}
