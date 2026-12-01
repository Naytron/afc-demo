using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Afc.Domain;
using Microsoft.Azure.Cosmos;
using System.Text.Json.Serialization;

namespace Afc.Api;

public sealed class CosmosOptions
{
    public string Endpoint { get; init; } = "";
    public string Database { get; init; } = "afc";
    public string UsersContainer { get; init; } = "users";
}

public interface IUserStore
{
    Task<UserProfile> GetOrCreateAsync(ClaimsPrincipal user, CancellationToken cancellationToken);
    Task<UserProfile> UpdateAsync(
        ClaimsPrincipal user, UpdateUserPreferences preferences, CancellationToken cancellationToken);
}

public sealed class UserStore(CosmosClient client, CosmosOptions options) : IUserStore
{
    private readonly Container container = client.GetContainer(options.Database, options.UsersContainer);

    public async Task<UserProfile> GetOrCreateAsync(
        ClaimsPrincipal user, CancellationToken cancellationToken)
    {
        var document = CreateDocument(user, false);
        var partition = new PartitionKey(document.UserId);
        try
        {
            var response = await container.ReadItemAsync<UserDocument>(
                document.Id, partition, cancellationToken: cancellationToken);
            return ToProfile(response.Resource);
        }
        catch (CosmosException exception) when (exception.StatusCode == HttpStatusCode.NotFound)
        {
            try
            {
                var created = await container.CreateItemAsync(
                    document, partition, cancellationToken: cancellationToken);
                return ToProfile(created.Resource);
            }
            catch (CosmosException conflict) when (conflict.StatusCode == HttpStatusCode.Conflict)
            {
                var existing = await container.ReadItemAsync<UserDocument>(
                    document.Id, partition, cancellationToken: cancellationToken);
                return ToProfile(existing.Resource);
            }
        }
    }

    public async Task<UserProfile> UpdateAsync(
        ClaimsPrincipal user, UpdateUserPreferences preferences, CancellationToken cancellationToken)
    {
        var document = CreateDocument(user, preferences.LineupOptIn);
        var response = await container.UpsertItemAsync(
            document, new PartitionKey(document.UserId), cancellationToken: cancellationToken);
        return ToProfile(response.Resource);
    }

    public static string GetUserId(ClaimsPrincipal user)
    {
        var issuer = user.FindFirstValue("iss");
        var subject = user.FindFirstValue("sub");
        if (string.IsNullOrWhiteSpace(issuer) || string.IsNullOrWhiteSpace(subject))
        {
            throw new InvalidOperationException("A validated issuer and subject are required.");
        }

        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{issuer}\n{subject}")));
    }

    private static UserDocument CreateDocument(ClaimsPrincipal user, bool lineupOptIn)
    {
        var id = GetUserId(user);
        return new UserDocument(id, id, user.FindFirstValue("name") ?? "Arsenal supporter", lineupOptIn);
    }

    private static UserProfile ToProfile(UserDocument document) =>
        new(document.DisplayName, document.LineupOptIn);

    public sealed record UserDocument(
        [property: JsonPropertyName("id")] string Id,
        [property: JsonPropertyName("userId")] string UserId,
        [property: JsonPropertyName("displayName")] string DisplayName,
        [property: JsonPropertyName("lineupOptIn")] bool LineupOptIn);
}
