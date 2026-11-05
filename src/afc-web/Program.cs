using Afc.Web;
using Microsoft.AspNetCore.Components.Web;
using Microsoft.AspNetCore.Components.WebAssembly.Hosting;
using Microsoft.AspNetCore.Components.WebAssembly.Authentication;
using System.Net.Http.Json;

var builder = WebAssemblyHostBuilder.CreateDefault(args);
builder.RootComponents.Add<HeadOutlet>("head::after");

var apiBaseUrl = builder.Configuration["ApiBaseUrl"] ?? "http://localhost:5181/";
if (builder.HostEnvironment.IsProduction())
{
    try
    {
        using var deploymentClient = new HttpClient
        {
            BaseAddress = new Uri(builder.HostEnvironment.BaseAddress),
            Timeout = TimeSpan.FromSeconds(15)
        };
        var deployment = await deploymentClient.GetFromJsonAsync<Dictionary<string, string>>("deployment-config.json")
            ?? throw new System.Text.Json.JsonException("Deployment configuration was empty.");
        if (!deployment.TryGetValue("ApiBaseUrl", out var configuredUrl) ||
            !Uri.TryCreate(configuredUrl, UriKind.Absolute, out var uri) ||
            uri.Scheme != Uri.UriSchemeHttps || !string.IsNullOrEmpty(uri.UserInfo) ||
            uri.AbsolutePath != "/" || !string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment))
        {
            throw new System.Text.Json.JsonException("Deployment API URL was invalid.");
        }
        apiBaseUrl = configuredUrl;
    }
    catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException)
    {
        Console.Error.WriteLine($"Deployment configuration could not be loaded: {exception.GetType().Name}");
        builder.RootComponents.Add<Afc.Web.Pages.BootstrapError>("#app");
        await builder.Build().RunAsync();
        return;
    }
}
using var bootstrap = new HttpClient
{
    BaseAddress = new Uri(apiBaseUrl, UriKind.Absolute),
    Timeout = TimeSpan.FromSeconds(15)
};
Afc.Domain.PublicAppConfiguration configuration;
try
{
    configuration = await bootstrap.GetFromJsonAsync<Afc.Domain.PublicAppConfiguration>("api/configuration")
        ?? throw new System.Text.Json.JsonException("The configuration response was empty.");
}
catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException)
{
    Console.Error.WriteLine($"Application configuration could not be loaded: {exception.GetType().Name}");
    builder.RootComponents.Add<Afc.Web.Pages.BootstrapError>("#app");
    await builder.Build().RunAsync();
    return;
}
builder.RootComponents.Add<App>("#app");
builder.Services.AddSingleton(configuration);
builder.Services.AddScoped(_ => new HttpClient
{
    BaseAddress = new Uri(apiBaseUrl, UriKind.Absolute),
    Timeout = TimeSpan.FromSeconds(15)
});
builder.Services.AddScoped<FootballApiClient>();

if (configuration.Authentication.Enabled)
{
    builder.Services.AddOidcAuthentication(options =>
    {
        options.ProviderOptions.Authority = configuration.Authentication.Authority;
        options.ProviderOptions.ClientId = configuration.Authentication.ClientId;
        options.ProviderOptions.ResponseType = "code";
        options.ProviderOptions.DefaultScopes.Add(configuration.Authentication.ApiScope);
    });
    builder.Services.AddCascadingAuthenticationState();
    builder.Services.AddScoped<AuthorizationMessageHandler>();
    builder.Services.AddScoped(services =>
    {
        var handler = services.GetRequiredService<AuthorizationMessageHandler>()
            .ConfigureHandler(
                authorizedUrls: [apiBaseUrl],
                scopes: [configuration.Authentication.ApiScope]);
        handler.InnerHandler = new HttpClientHandler();
        return new AccountApiClient(new HttpClient(handler)
        {
            BaseAddress = new Uri(apiBaseUrl, UriKind.Absolute),
            Timeout = TimeSpan.FromSeconds(15)
        });
    });
}

await builder.Build().RunAsync();
