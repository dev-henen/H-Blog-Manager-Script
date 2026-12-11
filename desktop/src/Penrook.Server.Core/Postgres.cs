using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json;

namespace Penrook.Server;

/// <summary>
/// The shared PostgreSQL server: one cluster in postgres/data, listening on 127.0.0.1 only, with a generated
/// superuser password. Each project gets its own database and user. Started and stopped through pg_ctl (which on
/// Windows drops administrator rights, as PostgreSQL requires), with a watchdog that starts it again if it stops.
/// </summary>
public sealed class Postgres(ServerPaths paths, Runtimes runtimes)
{
    private sealed record Settings(int Port, string Password);

    private string SettingsFile => Path.Combine(paths.Config, "postgres.json");
    private string LogFile => Path.Combine(paths.Logs, "postgres.log");
    private CancellationTokenSource? _watch;

    public int Port => Load()?.Port ?? 0;
    public bool Initialized => File.Exists(Path.Combine(paths.PostgresData, "PG_VERSION"));

    private Settings? Load() => File.Exists(SettingsFile) ? JsonSerializer.Deserialize<Settings>(File.ReadAllText(SettingsFile)) : null;

    private string Bin(string program) => runtimes.Find("postgres", program);

    /// <summary>Make the cluster if there is none, then start it and wait until it accepts connections.</summary>
    public async Task StartAsync(IProgress<Progress>? progress = null, CancellationToken ct = default)
    {
        await runtimes.EnsureAsync("postgres", progress, ct);
        if (!Initialized) await InitAsync(progress, ct);
        if (!await IsReadyAsync(ct))
        {
            progress?.Report(new Progress("Starting the database"));
            var s = Load()!;
            // Something else took our port meanwhile: move to a free one (projects find it through Port).
            if (!Ports.CanBind(s.Port))
            {
                s = s with { Port = Ports.Free(s.Port + 1) };
                await File.WriteAllTextAsync(SettingsFile, JsonSerializer.Serialize(s), ct);
            }
            var code = await StartServerAsync(s, ct);
            if (code != 0 && !await IsReadyAsync(ct)) throw new InvalidOperationException("The database did not start; see logs/postgres.log.");
        }
        StartWatchdog();
    }

    private async Task InitAsync(IProgress<Progress>? progress, CancellationToken ct)
    {
        progress?.Report(new Progress("Setting up the database"));
        Directory.CreateDirectory(Path.GetDirectoryName(paths.PostgresData)!);
        var settings = new Settings(Ports.Free(5433), Secret());
        var pw = Path.Combine(paths.Config, "pg-pw.tmp");
        await File.WriteAllTextAsync(pw, settings.Password, ct);
        try
        {
            var (code, output) = await RunAsync(Bin("initdb"), ["-D", paths.PostgresData, "-U", "postgres", "--pwfile", pw,
                "--auth=scram-sha-256", "-E", "UTF8", "--locale=C"], ct: ct);
            if (code != 0) throw new InvalidOperationException("Could not set up the database: " + output.Trim());
        }
        finally { File.Delete(pw); }
        await File.WriteAllTextAsync(SettingsFile, JsonSerializer.Serialize(settings), ct);
    }

    /// <summary>Our database answers: running from our data folder (not another server on the same port).</summary>
    public async Task<bool> IsReadyAsync(CancellationToken ct = default)
    {
        var s = Load();
        if (s == null || !runtimes.IsInstalled("postgres")) return false;
        if (!File.Exists(Path.Combine(paths.PostgresData, "postmaster.pid"))) return false;
        var (code, _) = await RunAsync(Bin("pg_isready"), ["-h", "127.0.0.1", "-p", s.Port.ToString(), "-t", "2"], ct: ct);
        return code == 0;
    }

    /// <summary>
    /// pg_ctl start. Its output is not captured: the database server it starts inherits the output handles and would
    /// keep them open, so reading them would never finish. The server writes to logs/postgres.log instead.
    /// </summary>
    private async Task<int> StartServerAsync(Settings s, CancellationToken ct)
    {
        var psi = new ProcessStartInfo(Bin("pg_ctl")) { UseShellExecute = false, CreateNoWindow = true };
        foreach (var a in new[] { "start", "-w", "-t", "60", "-D", paths.PostgresData, "-l", LogFile, "-o", $"-p {s.Port} -c listen_addresses=127.0.0.1" }) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi)!;
        await p.WaitForExitAsync(ct);
        return p.ExitCode;
    }

    public async Task StopAsync()
    {
        _watch?.Cancel();
        if (!Initialized || !runtimes.IsInstalled("postgres")) return;
        await RunAsync(Bin("pg_ctl"), ["stop", "-w", "-D", paths.PostgresData, "-m", "fast"]);
    }

    private void StartWatchdog()
    {
        if (_watch is { IsCancellationRequested: false }) return;
        _watch = new CancellationTokenSource();
        var ct = _watch.Token;
        _ = Task.Run(async () =>
        {
            while (!ct.IsCancellationRequested)
            {
                try
                {
                    await Task.Delay(TimeSpan.FromSeconds(15), ct);
                    if (!await IsReadyAsync(ct) && !ct.IsCancellationRequested)
                    {
                        await File.AppendAllTextAsync(LogFile, $"[penrook-server] database not answering, starting it again at {DateTime.UtcNow:O}\n", ct);
                        var s = Load()!;
                        await StartServerAsync(s, ct);
                    }
                }
                catch (OperationCanceledException) { return; }
                catch { /* try again next round */ }
            }
        }, ct);
    }

    /// <summary>A database and its own user (owner) for a project; the user can reach only this database.</summary>
    public async Task CreateDatabaseAsync(string name, string user, string password, CancellationToken ct = default)
    {
        Ident(name); Ident(user);
        await SqlAsync($"CREATE ROLE \"{user}\" LOGIN PASSWORD '{password.Replace("'", "''")}'", ct: ct);
        await SqlAsync($"CREATE DATABASE \"{name}\" OWNER \"{user}\" ENCODING 'UTF8' TEMPLATE template0", ct: ct);
        await SqlAsync($"REVOKE ALL ON DATABASE \"{name}\" FROM PUBLIC", ct: ct);
    }

    public async Task DropDatabaseAsync(string name, string user, CancellationToken ct = default)
    {
        Ident(name); Ident(user);
        await SqlAsync($"DROP DATABASE IF EXISTS \"{name}\" WITH (FORCE)", ct: ct);
        await SqlAsync($"DROP ROLE IF EXISTS \"{user}\"", ct: ct);
    }

    /// <summary>A plain SQL dump of one database (pg_dump), for backups.</summary>
    public async Task DumpAsync(string database, string file, CancellationToken ct = default)
    {
        Ident(database);
        var s = Load()!;
        var (code, output) = await RunAsync(Bin("pg_dump"), ["-h", "127.0.0.1", "-p", s.Port.ToString(), "-U", "postgres", "--no-owner", "--no-privileges", "-f", file, database],
            new() { ["PGPASSWORD"] = s.Password }, ct);
        if (code != 0) throw new InvalidOperationException("Database backup failed: " + output.Trim());
    }

    /// <summary>Load a dump made by DumpAsync into a database (owned by its project user).</summary>
    public async Task RestoreAsync(string database, string user, string password, string file, CancellationToken ct = default)
    {
        Ident(database); Ident(user);
        var s = Load()!;
        var (code, output) = await RunAsync(Bin("psql"), ["-h", "127.0.0.1", "-p", s.Port.ToString(), "-U", user, "-d", database, "-v", "ON_ERROR_STOP=1", "-q", "-f", file],
            new() { ["PGPASSWORD"] = password }, ct);
        if (code != 0) throw new InvalidOperationException("Database restore failed: " + output.Trim());
    }

    private async Task SqlAsync(string sql, string db = "postgres", CancellationToken ct = default)
    {
        var s = Load()!;
        var (code, output) = await RunAsync(Bin("psql"), ["-h", "127.0.0.1", "-p", s.Port.ToString(), "-U", "postgres", "-d", db, "-v", "ON_ERROR_STOP=1", "-q", "-c", sql],
            new() { ["PGPASSWORD"] = s.Password }, ct);
        if (code != 0) throw new InvalidOperationException("Database command failed: " + output.Trim());
    }

    private static void Ident(string s)
    {
        if (!System.Text.RegularExpressions.Regex.IsMatch(s, "^[a-z][a-z0-9_]{0,62}$")) throw new ArgumentException($"Not a valid database name: {s}");
    }

    public static string Secret(int bytes = 24) => Convert.ToHexString(RandomNumberGenerator.GetBytes(bytes)).ToLowerInvariant();

    internal static async Task<(int Code, string Output)> RunAsync(string file, IEnumerable<string> args, Dictionary<string, string>? env = null, CancellationToken ct = default)
    {
        var psi = new ProcessStartInfo(file) { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
        foreach (var a in args) psi.ArgumentList.Add(a);
        if (env != null) foreach (var (k, v) in env) psi.Environment[k] = v;
        using var p = Process.Start(psi)!;
        var stdout = p.StandardOutput.ReadToEndAsync(ct);
        var stderr = p.StandardError.ReadToEndAsync(ct);
        await p.WaitForExitAsync(ct);
        return (p.ExitCode, (await stdout) + (await stderr));
    }
}
