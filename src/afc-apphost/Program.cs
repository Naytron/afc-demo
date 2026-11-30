var builder = DistributedApplication.CreateBuilder(args);

var api = builder.AddProject<Projects.Afc_Api>("api")
    .WithEndpoint("http", endpoint => endpoint.Port = 5181);
builder.AddExecutable("next-web", "npm", "../../", "run", "dev:next")
    .WithEnvironment("API_BASE_URL", api.GetEndpoint("http"))
    .WithHttpEndpoint(port: 5183, targetPort: 5183, isProxied: false);

builder.Build().Run();
