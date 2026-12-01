using System.Net;
using System.Net.Http.Json;

namespace Afc.Web;

public static class ApiJson
{
    public static async Task<T> GetAsync<T>(
        HttpClient client, string path, CancellationToken cancellationToken = default)
    {
        for (var attempt = 0; ; attempt++)
        {
            try
            {
                return await client.GetFromJsonAsync<T>(path, cancellationToken)
                    ?? throw new System.Text.Json.JsonException("The service returned an empty response.");
            }
            catch (Exception exception) when (attempt < 2 && !cancellationToken.IsCancellationRequested
                && IsTransient(exception))
            {
                Console.Error.WriteLine($"Public API read will retry: {exception.GetType().Name}");
                await Task.Delay(TimeSpan.FromSeconds(attempt + 1), cancellationToken);
            }
        }
    }

    private static bool IsTransient(Exception exception) => exception is TaskCanceledException
        or HttpRequestException
        {
            StatusCode: null or HttpStatusCode.RequestTimeout or HttpStatusCode.BadGateway
                or HttpStatusCode.ServiceUnavailable or HttpStatusCode.GatewayTimeout
        };
}
