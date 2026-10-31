using System.Collections.Concurrent;
using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Security.Cryptography;
using Afc.Api;
using Afc.Domain;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Tokens;

namespace Afc.Api.Tests;

public sealed class AccountTests
{
    [Fact]
    public async Task DisabledAccounts_KeepAnonymousTrophyAndExposeOnlyPublicSettings()
    {
        using var factory = new AccountFactory(false);
        using var client = factory.CreateClient();
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/home")).StatusCode);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await client.GetAsync("/api/account")).StatusCode);
        var configuration = await client.GetStringAsync("/api/configuration");
        Assert.Contains("configuration-test", configuration, StringComparison.Ordinal);
        Assert.DoesNotContain("private-api-key", configuration, StringComparison.Ordinal);
        Assert.DoesNotContain("Audience", configuration, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Accounts_RequireSignedTokenAndDelegatedScope()
    {
        using var factory = new AccountFactory();
        using var client = factory.CreateClient();
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/home")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/account")).StatusCode);

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "forged");
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/account")).StatusCode);

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer", factory.Token(scope: "unrelated"));
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/account")).StatusCode);
    }

    [Theory]
    [InlineData("https://wrong-issuer.example/", "afc-api", false)]
    [InlineData(AccountFactory.Issuer, "wrong-audience", false)]
    [InlineData(AccountFactory.Issuer, "afc-api", true)]
    public async Task Accounts_RejectWrongIssuerAudienceOrExpiredToken(
        string issuer, string audience, bool expired)
    {
        using var factory = new AccountFactory();
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer", factory.Token(issuer: issuer, audience: audience, expired: expired));
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/account")).StatusCode);
    }

    [Fact]
    public async Task Preferences_PersistAreRevocableAndIsolatedPerUser()
    {
        using var factory = new AccountFactory();
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", factory.Token());
        var profile = await client.GetFromJsonAsync<UserProfile>("/api/account");
        Assert.False(profile!.LineupOptIn);

        (await client.PutAsJsonAsync("/api/account/preferences", new UpdateUserPreferences(true)))
            .EnsureSuccessStatusCode();
        Assert.True((await client.GetFromJsonAsync<UserProfile>("/api/account"))!.LineupOptIn);
        Assert.Empty((await client.GetFromJsonAsync<string[]>("/api/account/features"))!);

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue(
            "Bearer", factory.Token(subject: "second-user"));
        Assert.False((await client.GetFromJsonAsync<UserProfile>("/api/account"))!.LineupOptIn);

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", factory.Token());
        (await client.PutAsJsonAsync("/api/account/preferences", new UpdateUserPreferences(false)))
            .EnsureSuccessStatusCode();
        Assert.False((await client.GetFromJsonAsync<UserProfile>("/api/account"))!.LineupOptIn);
    }

    [Fact]
    public void EnabledAuthentication_FailsFastWithoutCompleteSettings()
    {
        Assert.Throws<InvalidOperationException>(() => new AccountOptions { Enabled = true }.Validate());
        new AccountOptions().Validate();
        new AccountOptions
        {
            Enabled = true,
            Authority = "https://contoso.ciamlogin.com/tenant-id/v2.0",
            Issuer = "https://contoso.ciamlogin.com/tenant-id/v2.0",
            ClientId = "spa-client",
            Audience = "api-client",
            ApiScope = "api://api-client/access_as_user"
        }.Validate();
        Assert.Throws<InvalidOperationException>(() => new AccountOptions
        {
            Enabled = true,
            Authority = "https://contoso.ciamlogin.com/tenant-id/v2.0",
            Issuer = "https://wrong-issuer.example/?tenant=wrong",
            ClientId = "spa-client",
            Audience = "api-client",
            ApiScope = "api://api-client/access_as_user"
        }.Validate());
    }

    [Fact]
    public void UserIdentity_IsIssuerScopedAndRequiresSubject()
    {
        static ClaimsPrincipal User(string issuer) =>
            new(new ClaimsIdentity([new Claim("iss", issuer), new Claim("sub", "same-subject")]));
        Assert.NotEqual(UserStore.GetUserId(User("tenant-a")), UserStore.GetUserId(User("tenant-b")));
        Assert.Throws<InvalidOperationException>(() => UserStore.GetUserId(new ClaimsPrincipal()));
    }

    private sealed class AccountFactory(bool enabled = true) : WebApplicationFactory<Program>
    {
        public const string Issuer = "https://identity.example/";
        private readonly RsaSecurityKey key = new(RSA.Create(2048)) { KeyId = "test-key" };

        protected override IHost CreateHost(IHostBuilder builder)
        {
            builder.ConfigureHostConfiguration(configuration => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["Authentication:Enabled"] = enabled.ToString(),
                    ["Authentication:Authority"] = Issuer,
                    ["Authentication:Issuer"] = Issuer,
                    ["Authentication:ClientId"] = "afc-web",
                    ["Authentication:Audience"] = "afc-api",
                    ["Authentication:ApiScope"] = "api://afc-api/access_as_user",
                    ["Cosmos:Endpoint"] = "https://cosmos.example/",
                    ["Application:TestValue"] = "configuration-test",
                    ["FootballData:ApiKey"] = "private-api-key"
                }));
            return base.CreateHost(builder);
        }

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<IUserStore>();
                services.AddSingleton<IUserStore, TestUserStore>();
                services.PostConfigure<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme, options =>
                {
                    options.Configuration = new OpenIdConnectConfiguration { Issuer = Issuer };
                    options.Configuration.SigningKeys.Add(key);
                    options.ConfigurationManager =
                        new StaticConfigurationManager<OpenIdConnectConfiguration>(options.Configuration);
                });
            });
        }

        public string Token(
            string subject = "first-user",
            string scope = "access_as_user",
            string issuer = Issuer,
            string audience = "afc-api",
            bool expired = false) =>
            new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(
                issuer, audience,
                [new Claim("sub", subject), new Claim("name", "Test supporter"), new Claim("scp", scope)],
                notBefore: DateTime.UtcNow.AddHours(-2),
                expires: expired ? DateTime.UtcNow.AddHours(-1) : DateTime.UtcNow.AddMinutes(5),
                signingCredentials: new SigningCredentials(key, SecurityAlgorithms.RsaSha256)));
    }

    private sealed class TestUserStore : IUserStore
    {
        private readonly ConcurrentDictionary<string, UserProfile> profiles = new();

        public Task<UserProfile> GetOrCreateAsync(ClaimsPrincipal user, CancellationToken cancellationToken) =>
            Task.FromResult(profiles.GetOrAdd(UserStore.GetUserId(user), new UserProfile("Test supporter", false)));

        public Task<UserProfile> UpdateAsync(
            ClaimsPrincipal user, UpdateUserPreferences preferences, CancellationToken cancellationToken)
        {
            var profile = new UserProfile("Test supporter", preferences.LineupOptIn);
            profiles[UserStore.GetUserId(user)] = profile;
            return Task.FromResult(profile);
        }
    }
}
