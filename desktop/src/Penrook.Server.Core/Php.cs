using System.Text;

namespace Penrook.Server;

/// <summary>
/// The shared PHP pool that runs every project (each request names its own script, so one pool serves all).
/// Windows: several php-cgi processes (FastCGI), one port each, which Caddy spreads requests over. macOS and Linux:
/// PHP-FPM. Also runs PHP on the command line for Penrook's installer and background jobs.
/// </summary>
public sealed class Php(ServerPaths paths, Runtimes runtimes, Supervisor supervisor)
{
    /// <summary>php-cgi processes on Windows (each handles one request at a time).</summary>
    public const int WindowsWorkers = 6;

    private string Ini => Path.Combine(paths.Config, "php.ini");
    private string FpmConf => Path.Combine(paths.Config, "php-fpm.conf");
    private string PortFile => Path.Combine(paths.Config, "php-port");

    /// <summary>The FastCGI addresses Caddy sends requests to.</summary>
    public IReadOnlyList<string> Upstreams
    {
        get
        {
            var basePort = BasePort;
            var n = Platform.IsWindows ? WindowsWorkers : 1;
            return Enumerable.Range(0, n).Select(i => $"127.0.0.1:{basePort + i}").ToList();
        }
    }

    private int BasePort
    {
        get
        {
            if (File.Exists(PortFile) && int.TryParse(File.ReadAllText(PortFile), out var p)) return p;
            var port = Ports.Free(9100);
            // Windows needs a run of free ports.
            while (Platform.IsWindows && !Enumerable.Range(port, WindowsWorkers).All(Ports.CanBind)) port = Ports.Free(port + 1);
            File.WriteAllText(PortFile, port.ToString());
            return port;
        }
    }

    /// <summary>The PHP command-line program (for `penrook install`, cron and migrations).</summary>
    public string Cli => runtimes.Find("php", "php");

    public async Task StartAsync(IProgress<Progress>? progress = null, CancellationToken ct = default)
    {
        await runtimes.EnsureAsync("php", progress, ct);
        await File.WriteAllTextAsync(Ini, IniText(), ct);
        if (Platform.IsWindows)
        {
            var cgi = runtimes.Find("php", "php-cgi");
            var env = new Dictionary<string, string> { ["PHP_FCGI_MAX_REQUESTS"] = "10000", ["PHPRC"] = Ini };
            foreach (var (u, i) in Upstreams.Select((u, i) => (u, i)))
                supervisor.Start(new ProcessSpec($"php-{i + 1}", cgi, ["-b", u, "-c", Ini], Env: env));
        }
        else
        {
            await File.WriteAllTextAsync(FpmConf, FpmText(), ct);
            supervisor.Start(new ProcessSpec("php", runtimes.Find("php", "php-fpm"), ["-F", "-y", FpmConf, "-c", Ini]));
        }
    }

    public async Task StopAsync()
    {
        if (Platform.IsWindows) for (var i = 1; i <= WindowsWorkers; i++) await supervisor.StopAsync($"php-{i}");
        else await supervisor.StopAsync("php");
    }

    /// <summary>Run PHP on the command line in a project's folder (input piped in), returning the exit code and output.</summary>
    public async Task<(int Code, string Output)> RunAsync(string workDir, IEnumerable<string> args, string? input = null, CancellationToken ct = default)
    {
        var psi = new System.Diagnostics.ProcessStartInfo(Cli)
        {
            WorkingDirectory = workDir, RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true,
            UseShellExecute = false, CreateNoWindow = true,
        };
        psi.ArgumentList.Add("-c");
        psi.ArgumentList.Add(Ini);
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = System.Diagnostics.Process.Start(psi)!;
        if (input != null) await p.StandardInput.WriteAsync(input);
        p.StandardInput.Close();
        var outTask = p.StandardOutput.ReadToEndAsync(ct);
        var errTask = p.StandardError.ReadToEndAsync(ct);
        await p.WaitForExitAsync(ct);
        return (p.ExitCode, (await outTask) + (await errTask));
    }

    private string IniText()
    {
        var sb = new StringBuilder();
        sb.AppendLine("; Written by Penrook Server; changes are replaced when it starts.");
        if (Platform.IsWindows)
        {
            var dir = Path.GetDirectoryName(runtimes.Find("php", "php"))!;
            sb.AppendLine($"extension_dir = \"{Path.Combine(dir, "ext")}\"");
            foreach (var ext in new[] { "curl", "fileinfo", "gd", "mbstring", "openssl", "pdo_mysql", "pdo_pgsql", "pgsql", "zip", "exif", "sodium", "intl" })
                sb.AppendLine($"extension = {ext}");
            sb.AppendLine("zend_extension = opcache");
        }
        sb.AppendLine("""
            memory_limit = 256M
            upload_max_filesize = 64M
            post_max_size = 64M
            max_execution_time = 120
            max_input_time = 120
            date.timezone = UTC
            expose_php = Off
            display_errors = Off
            log_errors = On
            opcache.enable = 1
            opcache.enable_cli = 0
            opcache.memory_consumption = 128
            opcache.validate_timestamps = 1
            opcache.revalidate_freq = 2
            realpath_cache_size = 4096k
            """);
        sb.AppendLine($"error_log = \"{Path.Combine(paths.Logs, "php-errors.log")}\"");
        return sb.ToString();
    }

    private string FpmText() => $"""
        ; Written by Penrook Server; changes are replaced when it starts.
        [global]
        error_log = {Path.Combine(paths.Logs, "php-fpm.log")}
        daemonize = no

        [penrook]
        listen = {Upstreams[0]}
        listen.allowed_clients = 127.0.0.1
        pm = dynamic
        pm.max_children = 12
        pm.start_servers = 2
        pm.min_spare_servers = 2
        pm.max_spare_servers = 4
        pm.max_requests = 1000
        clear_env = no
        catch_workers_output = yes
        """;
}
