using System.Net;
using System.Net.Http.Json;
using Afc.Domain;
using Afc.Web.Pages;
using Bunit;
using Microsoft.Extensions.DependencyInjection;

namespace Afc.Web.Tests;

public sealed class AccountPanelTests : BunitContext
{
    [Fact]
    public void AccountPanel_LoadsAndPersistsExplicitOptIn()
    {
        var handler = new AccountHandler();
        Services.AddScoped(_ => new AccountApiClient(
            new HttpClient(handler) { BaseAddress = new Uri("https://test/") }));
        var cut = Render<AccountPanel>();
        cut.WaitForAssertion(() => Assert.Contains("Welcome, Test supporter", cut.Markup, StringComparison.Ordinal));
        Assert.False(cut.Find("input").HasAttribute("checked"));
        cut.Find("input").Change(true);
        cut.WaitForAssertion(() =>
        {
            Assert.True(handler.OptIn);
            Assert.Contains("has been saved", cut.Markup, StringComparison.Ordinal);
        });
        cut.Find("input").Change(false);
        cut.WaitForAssertion(() => Assert.False(handler.OptIn));
    }

    [Fact]
    public void AccountPanel_ShowsLoadFailuresWithoutClaimingSuccess()
    {
        Services.AddScoped(_ => new AccountApiClient(
            new HttpClient(new AccountHandler { Fail = true }) { BaseAddress = new Uri("https://test/") }));
        var cut = Render<AccountPanel>();
        cut.WaitForAssertion(() => Assert.Contains("could not be loaded", cut.Find("[role=alert]").TextContent));
    }

    [Theory]
    [InlineData("timeout")]
    [InlineData("malformed")]
    [InlineData("null")]
    public void AccountPanel_CanRetryTimeoutOrMalformedLoad(string failure)
    {
        var handler = new AccountHandler { Failure = failure };
        Services.AddScoped(_ => new AccountApiClient(
            new HttpClient(handler) { BaseAddress = new Uri("https://test/") }));
        var cut = Render<AccountPanel>();
        cut.WaitForAssertion(() => Assert.Contains("could not be loaded", cut.Find("[role=alert]").TextContent));
        handler.Failure = null;
        cut.Find("button").Click();
        cut.WaitForAssertion(() =>
        {
            Assert.Contains("Welcome, Test supporter", cut.Markup, StringComparison.Ordinal);
            Assert.Empty(cut.FindAll("[role=alert]"));
        });
    }

    [Theory]
    [InlineData("timeout")]
    [InlineData("malformed")]
    [InlineData("null")]
    public void AccountPanel_SaveFailureDoesNotClaimSuccess(string failure)
    {
        var handler = new AccountHandler();
        Services.AddScoped(_ => new AccountApiClient(
            new HttpClient(handler) { BaseAddress = new Uri("https://test/") }));
        var cut = Render<AccountPanel>();
        cut.WaitForAssertion(() => Assert.NotNull(cut.Find("input")));
        handler.Failure = failure;
        cut.Find("input").Change(true);
        cut.WaitForAssertion(() =>
        {
            Assert.Contains("could not be saved", cut.Find("[role=alert]").TextContent);
            Assert.DoesNotContain("has been saved", cut.Markup, StringComparison.Ordinal);
            Assert.False(handler.OptIn);
        });
        handler.Failure = null;
        cut.Find("button").Click();
        cut.WaitForAssertion(() => Assert.NotNull(cut.Find("input")));
        cut.Find("input").Change(true);
        cut.WaitForAssertion(() =>
        {
            Assert.True(handler.OptIn);
            Assert.Contains("has been saved", cut.Markup, StringComparison.Ordinal);
        });
    }

    private sealed class AccountHandler : HttpMessageHandler
    {
        public bool OptIn { get; private set; }
        public bool Fail { get; init; }
        public string? Failure { get; set; }

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken)
        {
            if (Fail)
            {
                return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
            }
            if (Failure == "timeout")
            {
                throw new TaskCanceledException("Synthetic request timeout.");
            }
            if (Failure is "malformed" or "null")
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(Failure == "null" ? "null" : "{invalid",
                        System.Text.Encoding.UTF8, "application/json")
                };
            }
            if (request.Method == HttpMethod.Put)
            {
                OptIn = (await request.Content!.ReadFromJsonAsync<UpdateUserPreferences>(cancellationToken))!.LineupOptIn;
            }
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = request.RequestUri!.AbsolutePath.EndsWith("/features", StringComparison.Ordinal)
                    ? JsonContent.Create(Array.Empty<string>())
                    : JsonContent.Create(new UserProfile("Test supporter", OptIn))
            };
        }
    }
}
