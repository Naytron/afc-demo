using System.Net;
using System.Net.Http.Json;
using Afc.Domain;

namespace Afc.Web.Tests;

public sealed class ApiJsonTests
{
    [Fact]
    public async Task PublicReadRecoversFromColdStartWithoutInventingData()
    {
        using var handler = new Handler(call => call < 3
            ? new(HttpStatusCode.ServiceUnavailable)
            : new(HttpStatusCode.OK) { Content = JsonContent.Create(new FixtureDetail(
                new("123", new("PL", "Premier League", "PL", false), "Arsenal", "City",
                    DateTimeOffset.UtcNow, FixtureStatus.Scheduled),
                new(false, "2026/27", null, "API-Football"))) });
        using var client = new HttpClient(handler) { BaseAddress = new Uri("https://test/") };
        var detail = await new FootballApiClient(client).GetFixtureAsync("123");
        Assert.Equal("123", detail.Fixture.Id);
        Assert.False(detail.Data.IsDemo);
        Assert.Equal(3, handler.Calls);
    }

    [Theory]
    [InlineData(HttpStatusCode.NotFound, 1)]
    [InlineData(HttpStatusCode.Unauthorized, 1)]
    [InlineData(HttpStatusCode.TooManyRequests, 1)]
    [InlineData(HttpStatusCode.ServiceUnavailable, 3)]
    public async Task RetriesAreBoundedAndDoNotRepeatPermanentErrors(HttpStatusCode status, int calls)
    {
        using var handler = new Handler(_ => new(status));
        using var client = new HttpClient(handler) { BaseAddress = new Uri("https://test/") };
        var error = await Assert.ThrowsAsync<HttpRequestException>(() => ApiJson.GetAsync<object>(client, "api/home"));
        Assert.Equal(status, error.StatusCode);
        Assert.Equal(calls, handler.Calls);
    }

    [Fact]
    public async Task InvalidJsonIsNotRetried()
    {
        using var handler = new Handler(_ => new(HttpStatusCode.OK) { Content = new StringContent("invalid") });
        using var client = new HttpClient(handler) { BaseAddress = new Uri("https://test/") };
        await Assert.ThrowsAsync<System.Text.Json.JsonException>(() => ApiJson.GetAsync<object>(client, "api/home"));
        Assert.Equal(1, handler.Calls);
    }

    [Fact]
    public async Task CancellationStopsRetryBackoff()
    {
        using var cancellation = new CancellationTokenSource();
        using var handler = new Handler(_ =>
        {
            cancellation.CancelAfter(TimeSpan.FromMilliseconds(50));
            return new(HttpStatusCode.ServiceUnavailable);
        });
        using var client = new HttpClient(handler) { BaseAddress = new Uri("https://test/") };
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            ApiJson.GetAsync<object>(client, "api/home", cancellation.Token));
        Assert.Equal(1, handler.Calls);
    }

    [Fact]
    public async Task TimedOutReadsRetryButEventuallyFail()
    {
        using var handler = new TimeoutHandler();
        using var client = new HttpClient(handler)
        {
            BaseAddress = new Uri("https://test/"),
            Timeout = TimeSpan.FromMilliseconds(50)
        };
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => ApiJson.GetAsync<object>(client, "api/configuration"));
        Assert.Equal(3, handler.Calls);
    }

    private sealed class TimeoutHandler : HttpMessageHandler
    {
        public int Calls { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Calls++;
            await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
            throw new InvalidOperationException("The timeout should have cancelled this request.");
        }
    }

    private sealed class Handler(Func<int, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public int Calls { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(respond(++Calls));
    }
}
