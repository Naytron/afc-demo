using Microsoft.ApplicationInsights.Channel;
using Microsoft.ApplicationInsights.DataContracts;
using Microsoft.ApplicationInsights.Extensibility;

namespace Afc.Api;

public sealed class SuccessfulProbeFilter(ITelemetryProcessor next) : ITelemetryProcessor
{
    public void Process(ITelemetry item)
    {
        if (item is not RequestTelemetry { Success: true, ResponseCode: "200", Url.AbsolutePath: "/health" })
        {
            next.Process(item);
        }
    }
}
