using Afc.Domain;

namespace Afc.Api;

public sealed class AccountOptions
{
    public bool Enabled { get; init; }
    public string Authority { get; init; } = "";
    public string Issuer { get; init; } = "";
    public string ClientId { get; init; } = "";
    public string Audience { get; init; } = "";
    public string ApiScope { get; init; } = "";
    public string RequiredScope { get; init; } = "access_as_user";

    public void Validate()
    {
        if (Enabled && (!Uri.TryCreate(Authority, UriKind.Absolute, out var authority)
            || authority.Scheme != Uri.UriSchemeHttps
            || !string.IsNullOrEmpty(authority.Query)
            || !string.IsNullOrEmpty(authority.Fragment)
            || !string.IsNullOrEmpty(authority.UserInfo)
            || !Uri.TryCreate(Issuer, UriKind.Absolute, out var issuer)
            || issuer.Scheme != Uri.UriSchemeHttps
            || !string.IsNullOrEmpty(issuer.Query)
            || !string.IsNullOrEmpty(issuer.Fragment)
            || !string.IsNullOrEmpty(issuer.UserInfo)
            || string.IsNullOrWhiteSpace(ClientId)
            || string.IsNullOrWhiteSpace(Audience)
            || string.IsNullOrWhiteSpace(ApiScope)
            || string.IsNullOrWhiteSpace(RequiredScope)))
        {
            throw new InvalidOperationException(
                "Enabled authentication requires HTTPS Authority and Issuer values, ClientId, Audience, ApiScope and RequiredScope.");
        }
    }

    public PublicAuthenticationConfiguration ToPublicConfiguration() =>
        new(
            Enabled,
            Enabled ? Authority : "",
            Enabled ? Issuer : "",
            Enabled ? ClientId : "",
            Enabled ? ApiScope : "");
}
