using System.Globalization;
using System.Text.Json;
using Afc.Domain;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

namespace Afc.Api;

public sealed class ApiFootballProvider(
    HttpClient httpClient,
    IMemoryCache cache,
    IOptions<FootballDataOptions> options,
    ILogger<ApiFootballProvider> logger) : IFootballDataProvider
{
    private static readonly Competition PremierLeague = new("PL", "Premier League", "PL", false);
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true
    };
    private readonly FootballDataOptions settings = options.Value;

    public IReadOnlyList<Competition> Competitions => [PremierLeague];

    public FootballDataContext DataContext => new(
        false, $"{settings.Season}/{(settings.Season + 1) % 100:D2}", null,
        "API-Football · fixtures cached up to 1 minute; standings up to 10 minutes");

    public async Task<IReadOnlyList<Fixture>> GetFixturesAsync(CancellationToken cancellationToken) =>
        await cache.GetOrCreateAsync(CacheKey("fixtures"), async entry =>
        {
            entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(1);
            var items = await ReadAsync<FixtureItem>(
                $"fixtures?league=39&season={settings.Season}&team=42", cancellationToken);
            var fixtures = new List<Fixture>();
            foreach (var item in items)
            {
                var status = item.Fixture.Status.Short switch
                {
                    "NS" => FixtureStatus.Scheduled,
                    "1H" or "HT" or "2H" or "ET" or "BT" or "P" or "LIVE" => FixtureStatus.Live,
                    "FT" or "AET" or "PEN" => FixtureStatus.Finished,
                    "TBD" or "PST" or "CANC" or "ABD" or "AWD" or "WO" or "SUSP" or "INT" => (FixtureStatus?)null,
                    _ => throw new JsonException("API-Football returned an unsupported fixture status.")
                };
                if (status is null)
                {
                    logger.LogWarning("Excluding API-Football fixture {FixtureId} with status {Status}",
                        item.Fixture.Id, item.Fixture.Status.Short);
                    continue;
                }

                if (item.League.Id != 39 || item.League.Season != settings.Season
                    || (item.Teams.Home.Id != 42 && item.Teams.Away.Id != 42))
                {
                    throw new JsonException("API-Football returned fixtures outside the requested competition, season or team.");
                }

                fixtures.Add(new(
                    item.Fixture.Id.ToString(CultureInfo.InvariantCulture), PremierLeague,
                    item.Teams.Home.Name, item.Teams.Away.Name, item.Fixture.Date.ToUniversalTime(),
                    status.Value, item.Goals.Home, item.Goals.Away, item.League.Round,
                    item.Fixture.Venue?.Name, item.Fixture.Status.Elapsed));
            }

            return (IReadOnlyList<Fixture>)fixtures.OrderBy(fixture => fixture.KickoffUtc).ToArray();
        }) ?? throw new InvalidOperationException("The fixture cache returned no result.");

    public async Task<IReadOnlyList<Standing>> GetStandingsAsync(
        string competitionId, CancellationToken cancellationToken)
    {
        if (competitionId != "PL")
        {
            throw new KeyNotFoundException("The API-Football foundation currently supports Premier League standings only.");
        }

        return await cache.GetOrCreateAsync(CacheKey("standings"), async entry =>
        {
            entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(10);
            var items = await ReadAsync<StandingsItem>(
                $"standings?league=39&season={settings.Season}", cancellationToken);
            if (items.Length == 0)
            {
                return (IReadOnlyList<Standing>)[];
            }

            if (items.Length != 1 || items[0].League.Id != 39
                || items[0].League.Season != settings.Season || items[0].League.Standings.Length > 1)
            {
                throw new JsonException("API-Football returned an unexpected Premier League table.");
            }

            return (IReadOnlyList<Standing>)items[0].League.Standings.SelectMany(group => group)
                .OrderBy(row => row.Rank)
                .Select(row => new Standing(PremierLeague, row.Rank, row.All.Played,
                    row.All.Win, row.All.Draw, row.All.Lose, row.GoalsDiff, row.Points,
                    row.Team.Name, $"api-football:{row.Team.Id.ToString(CultureInfo.InvariantCulture)}"))
                .ToArray();
        }) ?? throw new InvalidOperationException("The standings cache returned no result.");
    }

    public Task<Lineup> GetLineupsAsync(string fixtureId, CancellationToken cancellationToken) =>
        throw new NotSupportedException("API-Football lineup ingestion is not implemented yet.");

    public Task<MatchStats> GetMatchStatsAsync(string fixtureId, CancellationToken cancellationToken) =>
        throw new NotSupportedException("API-Football player statistics are not implemented yet.");

    private string CacheKey(string resource) =>
        $"api-football:{settings.ApiFootballBaseUrl}:{settings.Season}:{resource}";

    private async Task<T[]> ReadAsync<T>(string path, CancellationToken cancellationToken)
    {
        using var response = await httpClient.GetAsync(path, cancellationToken);
        response.EnsureSuccessStatusCode();
        var envelope = await response.Content.ReadFromJsonAsync<Envelope<T>>(JsonOptions, cancellationToken)
            ?? throw new JsonException("API-Football returned an empty response.");
        var hasErrors = envelope.Errors.ValueKind switch
        {
            JsonValueKind.Array => envelope.Errors.GetArrayLength() > 0,
            JsonValueKind.Object => envelope.Errors.EnumerateObject().Any(),
            _ => throw new JsonException("API-Football returned an invalid errors field.")
        };
        if (hasErrors)
        {
            // Provider error text may contain account details; never forward it to clients or logs.
            throw new HttpRequestException("API-Football rejected the request. Check credentials, quota and season coverage.");
        }

        if (envelope.Paging.Current != 1 || envelope.Paging.Total > 1
            || envelope.Results != envelope.Response.Length)
        {
            throw new JsonException("API-Football returned an incomplete or paginated response.");
        }

        return envelope.Response;
    }

    private sealed record Envelope<T>(
        JsonElement Errors, int Results, Paging Paging, T[] Response);
    private sealed record Paging(int Current, int Total);
    private sealed record FixtureItem(FixtureInfo Fixture, LeagueInfo League, Teams Teams, Goals Goals);
    private sealed record FixtureInfo(int Id, DateTimeOffset Date, Status Status, Venue? Venue);
    private sealed record Status(string Short, int? Elapsed);
    private sealed record Venue(string? Name);
    private sealed record LeagueInfo(int Id, int Season, string? Round);
    private sealed record Teams(Team Home, Team Away);
    private sealed record Team(int Id, string Name);
    private sealed record Goals(int? Home, int? Away);
    private sealed record StandingsItem(LeagueTable League);
    private sealed record LeagueTable(int Id, int Season, TableRow[][] Standings);
    private sealed record TableRow(int Rank, Team Team, int Points, int GoalsDiff, Record All);
    private sealed record Record(int Played, int Win, int Draw, int Lose);
}
