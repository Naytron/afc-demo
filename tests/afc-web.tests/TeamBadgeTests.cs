using Afc.Web.Pages;
using Bunit;

namespace Afc.Web.Tests;

public sealed class TeamBadgeTests : BunitContext
{
    [Theory]
    [InlineData("Arsenal", "arsenal.png")]
    [InlineData("Arsenal FC", "arsenal.png")]
    [InlineData("Manchester City", "manchester-city.png")]
    [InlineData("Brighton & Hove Albion", "brighton.png")]
    [InlineData("Nottingham Forest", "nottingham-forest.png")]
    [InlineData("Tottenham Hotspur", "tottenham.png")]
    [InlineData("Brighton", "brighton.png")]
    [InlineData("Newcastle", "newcastle.png")]
    [InlineData("Tottenham", "tottenham.png")]
    [InlineData("West Ham", "west-ham-united.png")]
    [InlineData("Leeds", "leeds-united.png")]
    [InlineData("Leicester", "leicester-city.png")]
    public void KnownClubRendersLocalDecorativeCrest(string name, string file)
    {
        var cut = Render<TeamBadge>(p => p.Add(c => c.Name, name));
        var image = cut.Find("img");
        Assert.Equal($"/images/{file}", image.GetAttribute("src"));
        Assert.Equal("", image.GetAttribute("alt"));
        Assert.Equal("true", cut.Find(".team-badge").GetAttribute("aria-hidden"));
    }

    [Theory]
    [InlineData("Real Madrid", "RM")]
    [InlineData("", "")]
    public void UnknownClubKeepsMonogram(string name, string monogram)
    {
        var cut = Render<TeamBadge>(p => p.Add(c => c.Name, name));
        Assert.Empty(cut.FindAll("img"));
        Assert.Equal(monogram, cut.Find(".team-badge").TextContent);
    }
}
