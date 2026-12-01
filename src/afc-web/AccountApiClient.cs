using System.Net.Http.Json;
using Afc.Domain;

namespace Afc.Web;

public sealed class AccountApiClient(HttpClient httpClient)
{
    public async Task<UserProfile> GetProfileAsync() =>
        await httpClient.GetFromJsonAsync<UserProfile>("api/account")
        ?? throw new System.Text.Json.JsonException("The account response was empty.");

    public async Task<UserProfile> UpdatePreferencesAsync(bool lineupOptIn)
    {
        using var response = await httpClient.PutAsJsonAsync(
            "api/account/preferences", new UpdateUserPreferences(lineupOptIn));
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<UserProfile>()
            ?? throw new System.Text.Json.JsonException("The account response was empty.");
    }

    public async Task<string[]> GetFeaturesAsync() =>
        await httpClient.GetFromJsonAsync<string[]>("api/account/features")
        ?? throw new System.Text.Json.JsonException("The account features response was empty.");
}
