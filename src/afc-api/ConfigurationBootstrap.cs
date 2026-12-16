using Azure;
using Azure.Core;
using Azure.Identity;
using Microsoft.Extensions.Configuration.AzureAppConfiguration;

namespace Afc.Api;

public static class ConfigurationBootstrap
{
    public static IConfigurationRoot Load(Uri endpoint, TokenCredential credential,
        Action<AzureAppConfigurationOptions>? configure = null)
    {
        var interval = TimeSpan.FromMinutes(5);
        return new ConfigurationBuilder().AddAzureAppConfiguration(options =>
        {
            options.Connect(endpoint, credential)
                .Select("*")
                .ConfigureKeyVault(vault => vault.SetCredential(credential))
                .ConfigureStartupOptions(startup => startup.Timeout = TimeSpan.FromSeconds(15))
                .ConfigureRefresh(refresh => refresh.Register("Application:Sentinel", refreshAll: true)
                    .SetRefreshInterval(interval))
                .UseFeatureFlags(flags => flags.SetRefreshInterval(interval));
            configure?.Invoke(options);
        }).Build();
    }

    public static bool TryAttach(ConfigurationManager configuration, Func<IConfigurationRoot> load)
    {
        try
        {
            var remote = load();
            configuration.AddConfiguration(remote, shouldDisposeConfiguration: true);
            return true;
        }
        catch (Exception error) when (IsTransient(error))
        {
            // Never mix a partial remote load or local account/provider overrides into demo mode.
            configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Application:DisplayName"] = "AFC Trophy",
                ["Application:Environment"] = "Degraded demo",
                ["Application:TestValue"] = "Configuration temporarily unavailable",
                ["Authentication:Enabled"] = "false",
                ["FootballData:Provider"] = "Mock",
                ["FeatureManagement:trophy-screen"] = "true",
                ["FeatureManagement:lineup-notification"] = "false",
                ["FeatureManagement:player-ratings"] = "false",
                ["FeatureManagement:transfer-news"] = "false",
                ["FeatureManagement:search"] = "false",
                ["FeatureManagement:premium-tier"] = "false"
            });
            return false;
        }
    }

    // The provider wraps exhausted startup retries in TimeoutException(AggregateException).
    private static bool IsTransient(Exception error) => error switch
    {
        AuthenticationFailedException => false,
        RequestFailedException request => request.Status is 408 or 429 or 500 or 502 or 503 or 504 ||
            (request.Status == 0 && request.InnerException is HttpRequestException or IOException or System.Net.Sockets.SocketException),
        TimeoutException { InnerException: AggregateException attempts } =>
            attempts.InnerExceptions.All(IsTransient),
        AggregateException errors => errors.InnerExceptions.Count > 0 && errors.InnerExceptions.All(IsTransient),
        TaskCanceledException => true,
        _ => false
    };
}
