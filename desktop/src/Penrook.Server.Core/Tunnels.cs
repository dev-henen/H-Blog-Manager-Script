using System.Text.RegularExpressions;

namespace Penrook.Server;

/// <summary>
/// Putting a project online without opening router ports: a Cloudflare quick tunnel (cloudflared, no account) per
/// project. The address it is given (https://&lt;words&gt;.trycloudflare.com) is read from its output and saved on the
/// project; it changes each time the tunnel starts. A custom domain needs a named tunnel (see docs).
/// </summary>
public sealed partial class Tunnels
{
    private readonly ServerPaths _paths;
    private readonly Runtimes _runtimes;
    private readonly Supervisor _supervisor;
    private readonly ProjectStore _projects;

    public Tunnels(ServerPaths paths, Runtimes runtimes, Supervisor supervisor, ProjectStore projects)
    {
        _paths = paths; _runtimes = runtimes; _supervisor = supervisor; _projects = projects;
        _supervisor.Output += OnOutput;
    }

    private static string Name(string projectId) => "tunnel-" + projectId;

    [GeneratedRegex(@"https://[a-z0-9-]+\.trycloudflare\.com")]
    private static partial Regex QuickUrl();

    private void OnOutput(string process, string line)
    {
        if (!process.StartsWith("tunnel-")) return;
        var m = QuickUrl().Match(line);
        if (!m.Success) return;
        var p = _projects.Get(process["tunnel-".Length..]);
        if (p == null || p.TunnelUrl == m.Value) return;
        p.TunnelUrl = m.Value;
        _projects.Save(p);
    }

    public bool IsRunning(string projectId) => _supervisor.IsRunning(Name(projectId));

    public async Task StartAsync(Project p, CancellationToken ct = default)
    {
        await _runtimes.EnsureAsync("cloudflared", null, ct);
        p.TunnelUrl = null;
        _projects.Save(p);
        _supervisor.Start(new ProcessSpec(Name(p.Id), _runtimes.Find("cloudflared", "cloudflared"),
            ["tunnel", "--no-autoupdate", "--url", $"http://127.0.0.1:{p.Port}"], WorkDir: _paths.Root));
    }

    /// <summary>Wait until the tunnel has its address (it takes a few seconds).</summary>
    public async Task<string?> WaitForUrlAsync(string projectId, TimeSpan timeout, CancellationToken ct = default)
    {
        var until = DateTime.UtcNow + timeout;
        while (DateTime.UtcNow < until)
        {
            if (_projects.Get(projectId)?.TunnelUrl is { } url) return url;
            await Task.Delay(500, ct);
        }
        return null;
    }

    public async Task StopAsync(string projectId)
    {
        await _supervisor.StopAsync(Name(projectId), TimeSpan.FromSeconds(5));
        if (_projects.Get(projectId) is { } p && p.TunnelUrl != null) { p.TunnelUrl = null; _projects.Save(p); }
    }

    public async Task StopAllAsync()
    {
        foreach (var p in _projects.All()) await StopAsync(p.Id);
    }
}
