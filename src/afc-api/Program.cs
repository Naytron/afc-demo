using Afc.Api;
using Afc.Domain;
using Azure.Identity;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Azure.Cosmos;
using Microsoft.FeatureManagement;

var builder = WebApplication.CreateBuilder(args);

var appConfigurationEndpoint = builder.Configuration["AppConfiguration:Endpoint"];
if (!string.IsNullOrWhiteSpace(appConfigurationEndpoint)
    && (!Uri.TryCreate(appConfigurationEndpoint, UriKind.Absolute, out var configuredEndpoint)
        || configuredEndpoint.Scheme != Uri.UriSchemeHttps))
{
    throw new InvalidOperationException("AppConfiguration:Endpoint must be an absolute HTTPS URL.");
}

var degraded = false;
if (Uri.TryCreate(appConfigurationEndpoint, UriKind.Absolute, out var endpoint))
{
    degraded = !ConfigurationBootstrap.TryAttach(builder.Configuration,
        () => ConfigurationBootstrap.Load(endpoint, new DefaultAzureCredential()));
    if (!degraded)
    {
        builder.Services.AddAzureAppConfiguration();
    }
}

var authentication = builder.Configuration.GetSection("Authentication")
    .Get<AccountOptions>() ?? new AccountOptions();
authentication.Validate();
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(options =>
{
    options.MapInboundClaims = false;
    if (authentication.Enabled)
    {
        options.Authority = authentication.Authority;
        options.Audience = authentication.Audience;
        options.TokenValidationParameters.ValidIssuer = authentication.Issuer;
        options.TokenValidationParameters.NameClaimType = "name";
    }
});
builder.Services.AddAuthorization(options => options.AddPolicy("account", policy =>
    policy.RequireAuthenticatedUser().RequireAssertion(context =>
        context.User.HasClaim(claim => claim.Type == "sub" && !string.IsNullOrWhiteSpace(claim.Value))
        && context.User.HasClaim(claim => claim.Type == "iss" && !string.IsNullOrWhiteSpace(claim.Value))
        && context.User.FindAll("scp").Any(claim =>
            claim.Value.Split(' ', StringSplitOptions.RemoveEmptyEntries)
                .Contains(authentication.RequiredScope, StringComparer.Ordinal)))));

if (authentication.Enabled)
{
    var cosmos = builder.Configuration.GetSection("Cosmos").Get<CosmosOptions>() ?? new CosmosOptions();
    if (!Uri.TryCreate(cosmos.Endpoint, UriKind.Absolute, out var cosmosEndpoint)
        || cosmosEndpoint.Scheme != Uri.UriSchemeHttps
        || string.IsNullOrWhiteSpace(cosmos.Database)
        || string.IsNullOrWhiteSpace(cosmos.UsersContainer))
    {
        throw new InvalidOperationException("Accounts require an HTTPS Cosmos:Endpoint, Database and UsersContainer.");
    }

    builder.Services.AddSingleton(cosmos);
    builder.Services.AddSingleton(_ => new CosmosClient(
        cosmos.Endpoint, new DefaultAzureCredential(), new CosmosClientOptions
        {
            UseSystemTextJsonSerializerWithOptions = new System.Text.Json.JsonSerializerOptions
            {
                PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase
            }
        }));
    builder.Services.AddSingleton<IUserStore, UserStore>();
}

builder.Services.Configure<FootballDataOptions>(
    builder.Configuration.GetSection(FootballDataOptions.SectionName));
builder.Services.AddMemoryCache();
builder.Services.AddFeatureManagement();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddApplicationInsightsTelemetry();
builder.Services.AddApplicationInsightsTelemetryProcessor<SuccessfulProbeFilter>();
builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
    policy.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod()));

var footballData = builder.Configuration.GetSection(FootballDataOptions.SectionName)
    .Get<FootballDataOptions>() ?? new FootballDataOptions();
footballData.Validate();
var providerName = footballData.Provider;
if (string.Equals(providerName, "FootballDataOrg", StringComparison.OrdinalIgnoreCase))
{
    builder.Services.AddHttpClient<IFootballDataProvider, FootballDataOrgProvider>((services, client) =>
    {
        var options = services.GetRequiredService<
            Microsoft.Extensions.Options.IOptions<FootballDataOptions>>().Value;
        client.BaseAddress = new Uri(options.BaseUrl, UriKind.Absolute);
        client.DefaultRequestHeaders.Add("X-Auth-Token", options.ApiKey);
    });
}
else if (string.Equals(providerName, "ApiFootball", StringComparison.OrdinalIgnoreCase))
{
    builder.Services.AddHttpClient<IFootballDataProvider, ApiFootballProvider>(client =>
    {
        client.BaseAddress = new Uri(footballData.ApiFootballBaseUrl, UriKind.Absolute);
        client.DefaultRequestHeaders.Add("x-apisports-key", footballData.ApiKey);
        client.Timeout = TimeSpan.FromSeconds(10);
    });
}
else
{
    builder.Services.AddSingleton<IFootballDataProvider, MockFootballDataProvider>();
}

var app = builder.Build();
app.UseExceptionHandler(error => error.Run(async context =>
{
    var exception = context.Features.Get<Microsoft.AspNetCore.Diagnostics.IExceptionHandlerFeature>()?.Error;
    var status = exception is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException
        ? StatusCodes.Status503ServiceUnavailable
        : StatusCodes.Status500InternalServerError;
    await Results.Problem("The service could not complete this request. Please try again.",
        statusCode: status).ExecuteAsync(context);
}));
if (degraded)
{
    app.Logger.LogWarning("App Configuration startup timed out or returned a transient error. Serving demo reads only; restart after recovery.");
}
else if (endpoint is not null)
{
    app.UseAzureAppConfiguration();
}

app.UseCors();
if (authentication.Enabled)
{
    app.UseAuthentication();
    app.UseAuthorization();
}

app.MapGet("/health", () => Results.Ok(new { status = degraded ? "degraded" : "ok" }));

var api = app.MapGroup("/api");
api.MapGet("/configuration", () => new PublicAppConfiguration(
    builder.Configuration["Application:DisplayName"] ?? "AFC Trophy",
    builder.Configuration["Application:Environment"] ?? "Local",
    builder.Configuration["Application:TestValue"] ?? "",
    authentication.ToPublicConfiguration()));

if (authentication.Enabled)
{
    var account = api.MapGroup("/account").RequireAuthorization("account");
    account.MapGet("/", async (
        System.Security.Claims.ClaimsPrincipal user, IUserStore store, CancellationToken cancellationToken) =>
        Results.Ok(await store.GetOrCreateAsync(user, cancellationToken)));
    account.MapPut("/preferences", async (
        UpdateUserPreferences preferences,
        System.Security.Claims.ClaimsPrincipal user, IUserStore store, CancellationToken cancellationToken) =>
        Results.Ok(await store.UpdateAsync(user, preferences, cancellationToken)));
    account.MapGet("/features", async (IFeatureManager features) =>
    {
        var enabled = new List<string>();
        foreach (var flag in new[] { "player-ratings", "transfer-news", "search", "premium-tier" })
        {
            if (await features.IsEnabledAsync(flag))
            {
                enabled.Add(flag);
            }
        }
        return Results.Ok(enabled);
    });
}
else
{
    api.MapGet("/account", () => Results.Problem(
        "Account sign-in is not configured for this environment.", statusCode: 503));
    api.MapPut("/account/preferences", () => Results.Problem(
        "Account sign-in is not configured for this environment.", statusCode: 503));
}

api.MapGet("/home", async (
    IFootballDataProvider provider,
    IFeatureManager featureManager,
    TimeProvider timeProvider,
    CancellationToken cancellationToken) =>
{
    if (!await featureManager.IsEnabledAsync("trophy-screen"))
    {
        return Results.NotFound();
    }

    var fixtures = await provider.GetFixturesAsync(cancellationToken);
    var competitions = provider.Competitions;
    var standings = await Task.WhenAll(competitions.Select(competition =>
        CreateSnapshotAsync(competition, provider, cancellationToken)));

    return Results.Ok(new HomeResponse(
        FixtureSelector.SelectNextOrLive(fixtures,
            provider is MockFootballDataProvider ? MockFootballDataProvider.ReferenceUtc : timeProvider.GetUtcNow()),
        standings,
        await featureManager.IsEnabledAsync("lineup-notification"),
        provider.DataContext));
});

api.MapGet("/competitions/{competitionId}", async (
    string competitionId,
    IFootballDataProvider provider,
    CancellationToken cancellationToken) =>
{
    var competition = provider.Competitions
        .SingleOrDefault(item => item.Id == competitionId);
    if (competition is null)
    {
        return Results.NotFound();
    }

    return Results.Ok(await CreateSnapshotAsync(competition, provider, cancellationToken));
});

api.MapGet("/fixtures/{fixtureId}", async (
    string fixtureId, IFootballDataProvider provider, CancellationToken cancellationToken) =>
{
    var fixtures = await provider.GetFixturesAsync(cancellationToken);
    var fixture = fixtures.SingleOrDefault(item => item.Id == fixtureId);
    return fixture is null ? Results.NotFound() : Results.Ok(new FixtureDetail(fixture, provider.DataContext));
});

app.Run();

static async Task<CompetitionSnapshot> CreateSnapshotAsync(
    Competition competition, IFootballDataProvider provider, CancellationToken cancellationToken)
{
    var isDemo = provider is MockFootballDataProvider;
    var standings = competition.Format == "knockout"
        ? Array.Empty<Standing>()
        : await provider.GetStandingsAsync(competition.Id, cancellationToken);
    return new CompetitionSnapshot(competition, standings,
        isDemo ? MockFootballDataProvider.GetProgress(competition.Id) : null,
        provider.DataContext, competition.Id == "PL" && standings.Count == 20);
}

public partial class Program;
