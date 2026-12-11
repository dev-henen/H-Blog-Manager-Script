using System.Text;

namespace Penrook.Server;

/// <summary>
/// The web server in front of every project: Caddy, configured with a generated Caddyfile (one block per project,
/// listening on the project's port on 127.0.0.1, and on its domain when it has one). Changes are applied by
/// reloading the configuration, without stopping running sites.
/// </summary>
public sealed class Caddy(ServerPaths paths, Runtimes runtimes, Supervisor supervisor)
{
    private string File_ => Path.Combine(paths.Config, "Caddyfile");
    private string AdminFile => Path.Combine(paths.Config, "caddy-admin-port");

    public int AdminPort
    {
        get
        {
            if (File.Exists(AdminFile) && int.TryParse(File.ReadAllText(AdminFile), out var p)) return p;
            var port = Ports.Free(2019);
            File.WriteAllText(AdminFile, port.ToString());
            return port;
        }
    }

    /// <summary>The Caddyfile for these projects (public so it can be tested).</summary>
    public string Config(IEnumerable<Project> projects, IReadOnlyList<string> upstreams)
    {
        var sb = new StringBuilder();
        sb.AppendLine("# Written by Penrook Server; changes are replaced.");
        sb.AppendLine("{");
        sb.AppendLine($"\tadmin 127.0.0.1:{AdminPort}");
        sb.AppendLine("\tpersist_config off");
        // Tunnels (cloudflared) run on this machine: keep the visitor's address and the https they forward.
        sb.AppendLine("\tservers {");
        sb.AppendLine("\t\ttrusted_proxies static 127.0.0.1/32 ::1");
        sb.AppendLine("\t}");
        sb.AppendLine($"\tstorage file_system \"{Path.Combine(paths.Root, "caddy-data").Replace('\\', '/')}\"");
        sb.AppendLine("}");
        foreach (var p in projects)
        {
            // Any host name on the project's port: localhost, and the public name a tunnel forwards.
            var addresses = new List<string> { $"http://:{p.Port}" };
            sb.AppendLine();
            sb.AppendLine($"# {p.Name}");
            sb.AppendLine($"{string.Join(", ", addresses)} {{");
            sb.AppendLine("\tbind 127.0.0.1");
            Body(sb, p, upstreams);
            sb.AppendLine("}");
            if (!string.IsNullOrEmpty(p.Domain))
            {
                // A connected domain: Caddy gets an HTTPS certificate for it automatically.
                sb.AppendLine($"{p.Domain}, www.{p.Domain} {{");
                Body(sb, p, upstreams);
                sb.AppendLine("}");
            }
        }
        return sb.ToString();
    }

    private void Body(StringBuilder sb, Project p, IReadOnlyList<string> upstreams)
    {
        if (!p.Running)
        {
            sb.AppendLine("\trespond \"This site is stopped. Start it in Penrook Server.\" 503");
            return;
        }
        var site = paths.Site(p.Id).Replace('\\', '/');
        sb.AppendLine($"\troot * \"{site}\"");
        sb.AppendLine("\tencode gzip");
        // The same private folders and files as Penrook's .htaccess.
        sb.AppendLine("\t@private path_regexp ^/(config|engines|shared|storage|docs|desktop|node_modules|\\.git)(/|$)");
        sb.AppendLine("\trespond @private 404");
        sb.AppendLine("\t@hidden path_regexp (?i)\\.(twig|tpl|lock|sql|ini|env|md|penrook)$");
        sb.AppendLine("\trespond @hidden 404");
        sb.AppendLine("\t@uploadsphp path_regexp (?i)^/(uploads|themes|plugins)/.*\\.(php\\d?|phtml|phar)$");
        sb.AppendLine("\trespond @uploadsphp 404");
        sb.AppendLine($"\tphp_fastcgi {string.Join(" ", upstreams)} {{");
        sb.AppendLine("\t\tlb_try_duration 10s");
        sb.AppendLine("\t}");
        sb.AppendLine("\tfile_server");
    }

    public async Task StartAsync(IEnumerable<Project> projects, IReadOnlyList<string> upstreams, IProgress<Progress>? progress = null, CancellationToken ct = default)
    {
        await runtimes.EnsureAsync("caddy", progress, ct);
        await File.WriteAllTextAsync(File_, Config(projects, upstreams), ct);
        supervisor.Start(new ProcessSpec("caddy", runtimes.Find("caddy", "caddy"), ["run", "--config", File_, "--adapter", "caddyfile"],
            Env: new Dictionary<string, string> { ["XDG_DATA_HOME"] = Path.Combine(paths.Root, "caddy-data"), ["XDG_CONFIG_HOME"] = Path.Combine(paths.Root, "caddy-config") }));
    }

    /// <summary>Apply a new configuration to the running web server (or start it).</summary>
    public async Task ReloadAsync(IEnumerable<Project> projects, IReadOnlyList<string> upstreams, CancellationToken ct = default)
    {
        await File.WriteAllTextAsync(File_, Config(projects, upstreams), ct);
        if (!supervisor.IsRunning("caddy")) { await StartAsync(projects, upstreams, null, ct); return; }
        var (code, output) = await Postgres.RunAsync(runtimes.Find("caddy", "caddy"), ["reload", "--config", File_, "--adapter", "caddyfile", "--address", $"127.0.0.1:{AdminPort}"], ct: ct);
        if (code != 0) throw new InvalidOperationException("The web server did not accept the new settings: " + output.Trim());
    }

    public Task StopAsync() => supervisor.StopAsync("caddy");
}
