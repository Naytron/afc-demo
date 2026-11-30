using Afc.Domain;

namespace Afc.Web;

public sealed class FootballApiClient(HttpClient httpClient)
{
    public async Task<FixtureDetail> GetFixtureAsync(string fixtureId, CancellationToken cancellationToken = default) =>
        await ApiJson.GetAsync<FixtureDetail>(httpClient,
            $"api/fixtures/{Uri.EscapeDataString(fixtureId)}", cancellationToken);

    public async Task<HomeResponse> GetHomeAsync(CancellationToken cancellationToken = default) =>
        await ApiJson.GetAsync<HomeResponse>(httpClient, "api/home", cancellationToken);

    public async Task<CompetitionSnapshot> GetCompetitionAsync(
        string competitionId,
        CancellationToken cancellationToken = default) =>
        await ApiJson.GetAsync<CompetitionSnapshot>(httpClient,
            $"api/competitions/{Uri.EscapeDataString(competitionId)}",
            cancellationToken);
}
