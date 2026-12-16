using System.Net;
using Afc.Api;
using Azure;
using Azure.Core;
using Azure.Core.Pipeline;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Configuration.AzureAppConfiguration;
using Microsoft.Extensions.DependencyInjection;

namespace Afc.Api.Tests;

public sealed class ConfigurationBootstrapTests
{
    [Fact]
    public void TransientStoreFailure_OverridesLocalPrivilegesAndLiveProvider()
    {
        using var configuration = new ConfigurationManager
        {
            ["Authentication:Enabled"] = "true",
            ["FootballData:Provider"] = "ApiFootball",
            ["FeatureManagement:premium-tier"] = "true"
        };
        Assert.False(ConfigurationBootstrap.TryAttach(configuration, () =>
            throw new TimeoutException("startup", new AggregateException(new RequestFailedException(503, "offline")))));
        Assert.False(configuration.GetValue<bool>("Authentication:Enabled"));
        Assert.False(configuration.GetValue<bool>("FeatureManagement:premium-tier"));
        Assert.True(configuration.GetValue<bool>("FeatureManagement:trophy-screen"));
        Assert.Equal("Mock", configuration["FootballData:Provider"]);
        Assert.Contains("Degraded", configuration["Application:Environment"]);
    }

    [Fact]
    public void DeniedOrInvalidConfiguration_IsNotTreatedAsAnOutage()
    {
        using var configuration = new ConfigurationManager();
        Assert.Throws<FormatException>(() => ConfigurationBootstrap.TryAttach(configuration, () => throw new FormatException()));
        Assert.Throws<RequestFailedException>(() => ConfigurationBootstrap.TryAttach(configuration,
            () => throw new RequestFailedException(403, "denied")));
        Assert.Throws<TimeoutException>(() => ConfigurationBootstrap.TryAttach(configuration, () =>
            throw new TimeoutException("startup", new AggregateException(
                new RequestFailedException(503, "offline"), new RequestFailedException(401, "denied")))));
    }

    [Fact]
    public async Task SinglePageStartup_UsesBoundedReadsAndCachesRepeatedRefreshes()
    {
        using var handler = new StoreHandler();
        using var client = new HttpClient(handler);
        using var configuration = new ConfigurationManager();
        Assert.True(ConfigurationBootstrap.TryAttach(configuration, () => ConfigurationBootstrap.Load(
            new Uri("https://test.azconfig.io"), new TestCredential(), options =>
            {
                options.ReplicaDiscoveryEnabled = false;
                options.ConfigureClientOptions(clientOptions =>
                {
                    clientOptions.Transport = new HttpClientTransport(client);
                    clientOptions.Retry.MaxRetries = 0;
                });
            })));
        Assert.Equal("1", configuration["Application:Sentinel"]);
        using var services = new ServiceCollection().AddLogging().AddSingleton<IConfiguration>(configuration)
            .AddAzureAppConfiguration().BuildServiceProvider();
        var refresher = Assert.Single(services.GetRequiredService<IConfigurationRefresherProvider>().Refreshers);
        int startup = handler.Requests;
        Assert.InRange(startup, 2, 3);
        for (var i = 0; i < 20; i++)
        {
            await refresher.TryRefreshAsync();
        }
        Assert.Equal(startup, handler.Requests);
        handler.Offline = true;
        refresher.ProcessPushNotification(new PushNotification
        {
            ResourceUri = new Uri("https://test.azconfig.io"),
            EventType = "Microsoft.AppConfiguration.KeyValueModified",
            SyncToken = "test=MQ==;sn=1"
        }, TimeSpan.Zero);
        Assert.False(await refresher.TryRefreshAsync());
        Assert.True(handler.Requests > startup);
        Assert.Equal("1", configuration["Application:Sentinel"]);
    }

    private sealed class TestCredential : TokenCredential
    {
        public override AccessToken GetToken(TokenRequestContext requestContext, CancellationToken cancellationToken) =>
            new("test", DateTimeOffset.UtcNow.AddHours(1));

        public override ValueTask<AccessToken> GetTokenAsync(TokenRequestContext requestContext, CancellationToken cancellationToken) =>
            ValueTask.FromResult(GetToken(requestContext, cancellationToken));
    }

    private sealed class StoreHandler : HttpMessageHandler
    {
        public int Requests { get; private set; }
        public bool Offline { get; set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests++;
            if (Offline)
            {
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.ServiceUnavailable));
            }
            var flags = request.RequestUri!.Query.Contains("featureflag", StringComparison.Ordinal);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(flags ? """{"items":[]}""" :
                    """{"items":[{"key":"Application:Sentinel","value":"1","etag":"test","label":null,"tags":{}}]}""")
            });
        }
    }
}
