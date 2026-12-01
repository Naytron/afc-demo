namespace Afc.Api;

public sealed class FootballDataOptions
{
    public const string SectionName = "FootballData";

    public string Provider { get; init; } = "Mock";

    public string BaseUrl { get; init; } = "https://api.football-data.org/v4/";

    public string? ApiKey { get; init; }

    public string ApiFootballBaseUrl { get; init; } = "https://v3.football.api-sports.io/";

    public int Season { get; init; }

    public void Validate()
    {
        if (Provider.Equals("Mock", StringComparison.OrdinalIgnoreCase))
        {
            return;
        }

        var apiFootball = Provider.Equals("ApiFootball", StringComparison.OrdinalIgnoreCase);
        if (!apiFootball && !Provider.Equals("FootballDataOrg", StringComparison.OrdinalIgnoreCase))
        {
            throw new InvalidOperationException("FootballData:Provider must be Mock, FootballDataOrg or ApiFootball.");
        }

        var url = apiFootball ? ApiFootballBaseUrl : BaseUrl;
        if (!Uri.TryCreate(url, UriKind.Absolute, out var endpoint)
            || endpoint.Scheme != Uri.UriSchemeHttps
            || !string.IsNullOrEmpty(endpoint.UserInfo)
            || !string.IsNullOrEmpty(endpoint.Query)
            || !string.IsNullOrEmpty(endpoint.Fragment)
            || !url.EndsWith("/", StringComparison.Ordinal)
            || string.IsNullOrWhiteSpace(ApiKey))
        {
            throw new InvalidOperationException("The selected football provider requires an HTTPS base URL ending in / and a secret API key.");
        }

        if (apiFootball && Season is < 2000 or > 2100)
        {
            throw new InvalidOperationException("FootballData:Season must be the subscription-covered season's starting year (2000-2100).");
        }
    }
}
