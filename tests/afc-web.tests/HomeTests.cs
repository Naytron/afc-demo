using System.Net;
using System.Net.Http.Json;
using Afc.Domain;
using Afc.Web.Pages;
using Bunit;
using Microsoft.Extensions.DependencyInjection;

namespace Afc.Web.Tests;

public sealed class HomeTests : BunitContext
{
    public HomeTests()
    {
        JSInterop.SetupVoid("afcNavigation.restore").SetVoidResult();
        Services.AddSingleton(new PublicAppConfiguration(
            "AFC Trophy", "Test", "configuration-test",
            new PublicAuthenticationConfiguration(false, "", "", "", "")));
    }

    [Fact]
    public void Home_RendersFourTrophiesAndEliminatedState()
    {
        Services.AddScoped(_ => new HttpClient(new StubHandler()) { BaseAddress = new Uri("http://test/") });
        Services.AddScoped<FootballApiClient>();

        var cut = Render<Home>();
        cut.WaitForAssertion(() =>
        {
            Assert.Equal(4, cut.FindAll(".trophy").Count);
            Assert.Equal(2, cut.FindAll(".trophy.eliminated").Count);
            Assert.Contains("Coming soon", cut.Markup, StringComparison.Ordinal);
            Assert.DoesNotContain("Continue with Google", cut.Markup, StringComparison.Ordinal);
            Assert.DoesNotContain("Lineup alerts are on", cut.Markup, StringComparison.Ordinal);
            Assert.Contains("configuration-test", cut.Markup, StringComparison.Ordinal);
        });
    }

    private sealed class StubHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var competitions = new[]
            {
                Snapshot("PL", false),
                Snapshot("CL", false),
                Snapshot("FAC", true),
                Snapshot("EFL", true)
            };
            var response = new HomeResponse(
                new Fixture(
                    "fixture",
                    competitions[0].Competition,
                    "Arsenal",
                    "Manchester City",
                    DateTimeOffset.UtcNow.AddDays(1),
                    FixtureStatus.Scheduled),
                competitions,
                true);

            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = JsonContent.Create(response)
            });
        }

        private static CompetitionSnapshot Snapshot(string id, bool eliminated)
        {
            var competition = new Competition(id, id, id, eliminated, eliminated ? "knockout" : "league");
            return new CompetitionSnapshot(
                competition,
                eliminated ? [] : [new Standing(competition, 2, 8, 7, 1, 0, 18, 22, "Arsenal", "57")]);
        }
    }
}
