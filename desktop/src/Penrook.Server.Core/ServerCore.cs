using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Penrook.Server;

/// <summary>A long task (creating a project, a backup…) the app can follow.</summary>
public sealed class Job
{
    public string Id { get; } = Guid.NewGuid().ToString("n")[..12];
    public required string Kind { get; init; }
    public string? ProjectId { get; set; }
    public string Step { get; set; } = "Starting";
    public long Done { get; set; }
    public long Total { get; set; }
    /// <summary>running, done or failed.</summary>
    public string State { get; set; } = "running";
    public string? Error { get; set; }
    public object? Result { get; set; }
    public DateTime StartedAt { get; } = DateTime.UtcNow;
    public DateTime? FinishedAt { get; set; }
}

/// <summary>
/// Penrook Server's core: the shared services (database, PHP, web server), the projects and what can be done with
/// them, background jobs (Penrook's cron) and tunnels. The background service hosts one of these; the app talks to
/// it through the local API.
/// </summary>
public sealed class ServerCore : IAsyncDisposable
{
    public ServerPaths Paths { get; }
    public Catalogue Catalogue { get; } = Catalogue.Load();
    public Helper Helper { get; }
    public Runtimes Runtimes { get; }
    public Supervisor Supervisor { get; }
    public Postgres Postgres { get; }
    public Php Php { get; }
    public Caddy Caddy { get; }
    public ProjectStore Projects { get; }
    public PenrookPackage Package { get; }
    public Tunnels Tunnels { get; }

    private readonly ConcurrentDictionary<string, Job> _jobs = new();
    private readonly SemaphoreSlim _change = new(1, 1);
    private CancellationTokenSource? _cron;

    public ServerCore(ServerPaths? paths = null, Helper? helper = null)
    {
        Paths = paths ?? new ServerPaths();
        Helper = helper ?? new Helper();
        Runtimes = new Runtimes(Paths, Catalogue, Helper);
        Supervisor = new Supervisor(Paths);
        Postgres = new Postgres(Paths, Runtimes);
        Php = new Php(Paths, Runtimes, Supervisor);
        Caddy = new Caddy(Paths, Runtimes, Supervisor);
        Projects = new ProjectStore(Paths);
        Package = new PenrookPackage(Paths, Helper);
        Tunnels = new Tunnels(Paths, Runtimes, Supervisor, Projects);
    }

    /* ------------------------------------------------------------- services */

    /// <summary>Start the shared services when there are projects (at boot, or when the service starts).</summary>
    public async Task StartAsync(CancellationToken ct = default)
    {
        var projects = Projects.All();
        if (projects.Count == 0) return;
        await StartServicesAsync(null, ct);
        foreach (var p in projects.Where(p => p.Running && p.Tunnel && p.StartOnBoot)) await Tunnels.StartAsync(p, ct);
        StartCron();
    }

    private async Task StartServicesAsync(IProgress<Progress>? progress, CancellationToken ct)
    {
        await Postgres.StartAsync(progress, ct);
        await Php.StartAsync(progress, ct);
        await Caddy.ReloadAsync(Projects.All(), Php.Upstreams, ct);
    }

    public async Task StopAsync()
    {
        _cron?.Cancel();
        await Tunnels.StopAllAsync();
        await Caddy.StopAsync();
        await Php.StopAsync();
        await Postgres.StopAsync();
        await Supervisor.StopAllAsync();
    }

    public async ValueTask DisposeAsync() => await StopAsync();

    /// <summary>Penrook's background jobs (`penrook cron`), every five minutes for each running project.</summary>
    private void StartCron()
    {
        if (_cron is { IsCancellationRequested: false }) return;
        _cron = new CancellationTokenSource();
        var ct = _cron.Token;
        _ = Task.Run(async () =>
        {
            while (!ct.IsCancellationRequested)
            {
                foreach (var p in Projects.All().Where(p => p.Running))
                {
                    try
                    {
                        var (_, output) = await Php.RunAsync(Paths.Site(p.Id), ["engines/php/bin/penrook", "cron"], ct: ct);
                        if (output.Trim().Length > 0) await File.AppendAllTextAsync(Path.Combine(Paths.Logs, $"cron-{p.Id}.log"), $"{DateTime.UtcNow:O} {output.Trim()}\n", ct);
                    }
                    catch (OperationCanceledException) { return; }
                    catch { /* next round */ }
                }
                try { await Task.Delay(TimeSpan.FromMinutes(5), ct); } catch (OperationCanceledException) { return; }
            }
        }, ct);
    }

    /* ----------------------------------------------------------------- jobs */

    public IReadOnlyList<Job> Jobs => _jobs.Values.OrderByDescending(j => j.StartedAt).ToList();
    public Job? Job(string id) => _jobs.GetValueOrDefault(id);

    /// <summary>Run work in the background as a job the app can follow.</summary>
    public Job Run(string kind, string? projectId, Func<Job, IProgress<Progress>, Task<object?>> work)
    {
        var job = new Job { Kind = kind, ProjectId = projectId };
        _jobs[job.Id] = job;
        var progress = new Progress<Progress>(p => { job.Step = p.Step; job.Done = p.Done; job.Total = p.Total; });
        _ = Task.Run(async () =>
        {
            try { job.Result = await work(job, progress); job.State = "done"; job.Step = "Done"; }
            catch (Exception e) { job.State = "failed"; job.Error = e.Message; }
            finally { job.FinishedAt = DateTime.UtcNow; }
        });
        // Keep the last 50 finished jobs.
        foreach (var old in _jobs.Values.Where(j => j.FinishedAt != null).OrderByDescending(j => j.StartedAt).Skip(50)) _jobs.TryRemove(old.Id, out _);
        return job;
    }

    /* ------------------------------------------------------------- projects */

    public static string? Validate(NewProject n)
    {
        if (string.IsNullOrWhiteSpace(n.Name)) return "Give the site a name.";
        if (string.IsNullOrWhiteSpace(n.AdminName)) return "Give the admin a name.";
        if (!Regex.IsMatch(n.AdminEmail ?? "", @"^[^@\s]+@[^@\s]+\.[^@\s]+$")) return "Enter a valid email address for the admin.";
        if ((n.AdminPassword ?? "").Length < 8) return "The admin password needs at least 8 characters.";
        if (n.Domain is { Length: > 0 } d && !Regex.IsMatch(d, @"^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$")) return "That domain does not look right (for example example.com).";
        return null;
    }

    /// <summary>Create a site: Penrook in its own folder, its own database and user, installed and served on a port.</summary>
    public async Task<Project> CreateProjectAsync(NewProject n, IProgress<Progress>? progress = null, Job? job = null, CancellationToken ct = default)
    {
        if (Validate(n) is { } problem) throw new ArgumentException(problem);
        await StartServicesAsync(progress, ct);
        var (zip, version) = await Package.GetAsync(progress, ct);

        Project project;
        await _change.WaitAsync(ct);
        try
        {
            var id = Projects.NewId(n.Name);
            var db = "pk_" + id.Replace('-', '_');
            project = new Project
            {
                Id = id, Name = n.Name.Trim(), Database = db, DbUser = db, DbPassword = Postgres.Secret(),
                Port = Ports.Free(8100, Projects.All().Select(p => p.Port)), PenrookVersion = version,
                Domain = string.IsNullOrWhiteSpace(n.Domain) ? null : n.Domain.Trim().ToLowerInvariant(), Tunnel = n.Tunnel, Running = false,
            };
            Projects.Save(project);
        }
        finally { _change.Release(); }
        if (job != null) job.ProjectId = project.Id;

        try
        {
            var site = Paths.Site(project.Id);
            await Helper.ExtractAsync(zip, site, 1, progress, ct);
            progress?.Report(new Progress("Creating the database"));
            await Postgres.CreateDatabaseAsync(project.Database, project.DbUser, project.DbPassword, ct);
            progress?.Report(new Progress("Installing Penrook"));
            var answers = JsonSerializer.Serialize(new Dictionary<string, object>
            {
                ["db_driver"] = "pgsql", ["db_host"] = "127.0.0.1", ["db_port"] = Postgres.Port.ToString(),
                ["db_name"] = project.Database, ["db_user"] = project.DbUser, ["db_pass"] = project.DbPassword,
                ["site_name"] = project.Name, ["site_description"] = "", ["theme"] = n.Theme, ["timezone"] = n.Timezone, ["language"] = n.Language,
                ["admin_name"] = n.AdminName, ["admin_email"] = n.AdminEmail, ["admin_password"] = n.AdminPassword,
                ["features"] = n.Features is { Count: > 0 } f ? f : new[] { "blog" },
            });
            var (code, output) = await Php.RunAsync(site, ["engines/php/bin/penrook", "install"], answers, ct);
            if (code != 0) throw new InvalidOperationException("Penrook's installer said: " + InstallError(output));
            project.Running = true;
            Projects.Save(project);
            progress?.Report(new Progress("Putting the site online"));
            await Caddy.ReloadAsync(Projects.All(), Php.Upstreams, ct);
            if (project.Tunnel) await Tunnels.StartAsync(project, ct);
            StartCron();
            return project;
        }
        catch
        {
            // Leave nothing half made.
            try { await DeleteProjectAsync(project.Id, CancellationToken.None); } catch { /* best effort */ }
            throw;
        }
    }

    private static string InstallError(string output)
    {
        var line = output.Split('\n').Select(l => l.Trim()).LastOrDefault(l => l.StartsWith('{'));
        if (line == null) return output.Trim();
        try
        {
            using var doc = JsonDocument.Parse(line);
            if (doc.RootElement.TryGetProperty("errors", out var e)) return string.Join(" ", e.EnumerateObject().Select(x => x.Value.GetString()));
        }
        catch (JsonException) { }
        return output.Trim();
    }

    public async Task SetRunningAsync(string id, bool running, CancellationToken ct = default)
    {
        var p = Projects.Get(id) ?? throw new KeyNotFoundException("No such project.");
        p.Running = running;
        Projects.Save(p);
        if (running) await StartServicesAsync(null, ct);
        else await Caddy.ReloadAsync(Projects.All(), Php.Upstreams, ct);
        if (running && p.Tunnel) await Tunnels.StartAsync(p, ct);
        if (!running) await Tunnels.StopAsync(p.Id);
        if (running) StartCron();
    }

    public async Task DeleteProjectAsync(string id, CancellationToken ct = default)
    {
        var p = Projects.Get(id) ?? throw new KeyNotFoundException("No such project.");
        await Tunnels.StopAsync(id);
        Projects.Remove(id);
        try { await Caddy.ReloadAsync(Projects.All(), Php.Upstreams, ct); } catch { /* web server not running */ }
        if (await Postgres.IsReadyAsync(ct)) await Postgres.DropDatabaseAsync(p.Database, p.DbUser, ct);
        var dir = Paths.Project(id);
        if (Directory.Exists(dir)) Directory.Delete(dir, true);
    }

    /// <summary>
    /// A backup of a project: its database (a SQL dump) and its folder (code, uploads, settings; not caches), in one
    /// .tar.gz under backups/&lt;project&gt;/.
    /// </summary>
    public async Task<string> BackupAsync(string id, IProgress<Progress>? progress = null, CancellationToken ct = default)
    {
        var p = Projects.Get(id) ?? throw new KeyNotFoundException("No such project.");
        await Postgres.StartAsync(progress, ct);
        progress?.Report(new Progress("Saving the database"));
        var dump = Path.Combine(Paths.Project(id), "site", "storage", "penrook-server-database.sql");
        Directory.CreateDirectory(Path.GetDirectoryName(dump)!);
        await Postgres.DumpAsync(p.Database, dump, ct);
        try
        {
            var file = Path.Combine(Paths.Backups, id, $"{id}-{DateTime.Now:yyyy-MM-dd-HHmmss}.tar.gz");
            await Helper.BackupAsync(Paths.Site(id), file, ["storage/cache", "storage/tmp", "storage/sessions", "storage/logs"], progress, ct);
            return file;
        }
        finally { File.Delete(dump); }
    }

    public IReadOnlyList<FileInfo> Backups(string id)
    {
        var dir = Path.Combine(Paths.Backups, id);
        return Directory.Exists(dir) ? new DirectoryInfo(dir).GetFiles("*.tar.gz").OrderByDescending(f => f.LastWriteTimeUtc).ToList() : [];
    }

    /// <summary>Put a project back as it was in a backup (its folder and its database). A backup of now is made first.</summary>
    public async Task RestoreAsync(string id, string backupFile, IProgress<Progress>? progress = null, CancellationToken ct = default)
    {
        var p = Projects.Get(id) ?? throw new KeyNotFoundException("No such project.");
        if (!File.Exists(backupFile) || !Path.GetFullPath(backupFile).StartsWith(Path.GetFullPath(Paths.Backups))) throw new FileNotFoundException("No such backup.");
        await BackupAsync(id, progress, ct);
        var wasRunning = p.Running;
        await SetRunningAsync(id, false, ct);
        var site = Paths.Site(id);
        var old = site + ".before-restore";
        if (Directory.Exists(old)) Directory.Delete(old, true);
        Directory.Move(site, old);
        try
        {
            await Helper.RestoreAsync(backupFile, site, progress, ct);
            progress?.Report(new Progress("Restoring the database"));
            await Postgres.DropDatabaseAsync(p.Database, p.DbUser, ct);
            await Postgres.CreateDatabaseAsync(p.Database, p.DbUser, p.DbPassword, ct);
            var dump = Path.Combine(site, "storage", "penrook-server-database.sql");
            await Postgres.RestoreAsync(p.Database, p.DbUser, p.DbPassword, dump, ct);
            File.Delete(dump);
            Directory.Delete(old, true);
        }
        catch
        {
            if (Directory.Exists(site)) Directory.Delete(site, true);
            Directory.Move(old, site);
            throw;
        }
        finally { if (wasRunning) await SetRunningAsync(id, true, ct); }
    }

    /// <summary>Free disk space and memory, with warnings when they run low.</summary>
    public object Resources()
    {
        var drive = new DriveInfo(Path.GetPathRoot(Path.GetFullPath(Paths.Root))!);
        var mem = GC.GetGCMemoryInfo();
        var freeDisk = drive.AvailableFreeSpace;
        var freeMemory = mem.TotalAvailableMemoryBytes - mem.MemoryLoadBytes;
        var warnings = new List<string>();
        if (freeDisk < 2L << 30) warnings.Add("The disk has less than 2 GB free.");
        if (freeMemory < 1L << 30) warnings.Add("The computer has less than 1 GB of memory free.");
        return new { freeDisk, totalDisk = drive.TotalSize, freeMemory, totalMemory = mem.TotalAvailableMemoryBytes, warnings };
    }
}
