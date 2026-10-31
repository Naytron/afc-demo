namespace Afc.Domain;

public sealed record Competition(
    string Id,
    string Name,
    string ShortName,
    bool IsEliminated,
    string Format = "league");

public sealed record Fixture(
    string Id,
    Competition Competition,
    string HomeTeam,
    string AwayTeam,
    DateTimeOffset KickoffUtc,
    FixtureStatus Status,
    int? HomeScore = null,
    int? AwayScore = null,
    string? Round = null,
    string? Venue = null,
    int? Minute = null);

public enum FixtureStatus
{
    Scheduled,
    Live,
    Finished
}

public sealed record Standing(
    Competition Competition,
    int Position,
    int Played,
    int Won,
    int Drawn,
    int Lost,
    int GoalDifference,
    int Points,
    string TeamName = "",
    string TeamId = "");

public sealed record CompetitionSnapshot(
    Competition Competition,
    IReadOnlyList<Standing> Standings,
    CupProgress? Progress = null,
    FootballDataContext? Data = null,
    bool IsFullTable = false);

public sealed record CupProgress(string Round, string Opponent, string Summary, bool IsComplete);

public sealed record FootballDataContext(
    bool IsDemo,
    string Season,
    DateTimeOffset? ReferenceUtc,
    string SourceLabel);

public sealed record FixtureDetail(Fixture Fixture, FootballDataContext Data);

public sealed record HomeResponse(
    Fixture? FeaturedFixture,
    IReadOnlyList<CompetitionSnapshot> Competitions,
    bool IsLineupNotificationEnabled,
    FootballDataContext? Data = null);

public sealed record Lineup(string FixtureId);

public sealed record MatchStats(string FixtureId);

public sealed record PublicAppConfiguration(
    string DisplayName,
    string Environment,
    string TestValue,
    PublicAuthenticationConfiguration Authentication);

public sealed record PublicAuthenticationConfiguration(
    bool Enabled,
    string Authority,
    string Issuer,
    string ClientId,
    string ApiScope);

public sealed record UserProfile(string DisplayName, bool LineupOptIn);

public sealed record UpdateUserPreferences(bool LineupOptIn);
