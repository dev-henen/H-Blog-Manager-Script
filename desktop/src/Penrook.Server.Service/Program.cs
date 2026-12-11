// Penrook Server's background service: hosts the core (database, PHP, web server, projects) and the local API the
// app uses. Listens on 127.0.0.1 only; every API request needs the token in the data folder (config/api-token).
//
//   penrook-server                      run (in the foreground, or as the start-up service)
//   penrook-server install-service      register it to start with the computer (needs administrator / root)
//   penrook-server uninstall-service    remove that registration
using System.Security.Cryptography;
using System.Text.Json;
using Penrook.Server;
using Penrook.Server.Service;

if (args.Length > 0 && args[0] is "install-service" or "uninstall-service")
{
    try
    {
        var message = args[0] == "install-service" ? StartupService.Install() : StartupService.Uninstall();
        Console.WriteLine(message);
        return 0;
    }
    catch (Exception e)
    {
        Console.Error.WriteLine(e.Message);
        return 1;
    }
}

var paths = new ServerPaths();
var token = ApiToken.Ensure(paths);
var port = int.TryParse(Environment.GetEnvironmentVariable("PENROOK_SERVER_PORT"), out var p) ? p : 47800;

var builder = WebApplication.CreateSlimBuilder(args);
builder.Host.UseWindowsService(o => o.ServiceName = StartupService.Name);
builder.Host.UseSystemd();
builder.WebHost.ConfigureKestrel(k => k.ListenLocalhost(port));
builder.Services.AddSingleton(new ServerCore(paths));
builder.Services.AddHostedService<CoreHost>();
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase);
builder.Logging.AddSimpleConsole(o => o.SingleLine = true);

var app = builder.Build();

// Every API call needs the token (the app reads it from the data folder).
app.Use(async (ctx, next) =>
{
    var auth = ctx.Request.Headers.Authorization.ToString();
    if (!auth.StartsWith("Bearer ") || !CryptographicOperations.FixedTimeEquals(System.Text.Encoding.UTF8.GetBytes(auth[7..]), System.Text.Encoding.UTF8.GetBytes(token)))
    {
        ctx.Response.StatusCode = 401;
        await ctx.Response.WriteAsJsonAsync(new { error = "Not allowed." });
        return;
    }
    // Browsers: no cross-site calls (the app is not a browser; this keeps web pages out).
    if (ctx.Request.Headers.Origin.Count > 0)
    {
        ctx.Response.StatusCode = 403;
        return;
    }
    await next();
});

Api.Map(app);
app.Run();
return 0;

/// <summary>Starts the core with the service and stops everything (sites, database) when it stops.</summary>
internal sealed class CoreHost(ServerCore core, ILogger<CoreHost> log) : IHostedService
{
    public async Task StartAsync(CancellationToken ct)
    {
        try { await core.StartAsync(ct); }
        catch (Exception e) { log.LogError(e, "Could not start the sites"); }
    }

    public Task StopAsync(CancellationToken ct) => core.StopAsync();
}

internal static class ApiToken
{
    /// <summary>The API token, made on first start; readable by the people who may use this computer's sites.</summary>
    public static string Ensure(ServerPaths paths)
    {
        if (File.Exists(paths.ApiToken)) return File.ReadAllText(paths.ApiToken).Trim();
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        File.WriteAllText(paths.ApiToken, token);
        if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(paths.ApiToken, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.GroupRead);
        return token;
    }
}
