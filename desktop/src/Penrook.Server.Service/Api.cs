namespace Penrook.Server.Service;

/// <summary>The local API the app uses. Long tasks return a job to follow at /api/jobs/{id}.</summary>
internal static class Api
{
    public static readonly string Version = typeof(Api).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";

    private static object View(ServerCore core, Project p) => new
    {
        p.Id, p.Name, p.Port, p.LocalUrl, DashboardUrl = p.LocalUrl + "/dashboard", p.Running, p.StartOnBoot, p.Domain,
        p.Tunnel, p.TunnelUrl, TunnelRunning = core.Tunnels.IsRunning(p.Id), p.PenrookVersion, p.CreatedAt, p.Database,
        Folder = core.Paths.Project(p.Id),
    };

    private static IResult NotFound() => Results.NotFound(new { error = "No such project." });

    public static void Map(WebApplication app)
    {
        var api = app.MapGroup("/api");

        api.MapGet("/status", async (ServerCore core) => new
        {
            Version, Platform.Rid, DataFolder = core.Paths.Root,
            Database = new { Ready = await core.Postgres.IsReadyAsync(), core.Postgres.Port },
            Processes = core.Supervisor.Status(),
            Runtimes = core.Catalogue.Components.ToDictionary(c => c.Key, c => new { c.Value.Version, Installed = core.Runtimes.IsInstalled(c.Key) }),
            Resources = core.Resources(),
        });

        api.MapGet("/projects", (ServerCore core) => core.Projects.All().Select(p => View(core, p)));

        api.MapGet("/projects/{id}", (ServerCore core, string id) => core.Projects.Get(id) is { } p ? Results.Ok(View(core, p)) : NotFound());

        api.MapPost("/projects", (ServerCore core, NewProject body) =>
        {
            if (ServerCore.Validate(body) is { } problem) return Results.BadRequest(new { error = problem });
            var job = core.Run("create", null, async (j, progress) => View(core, await core.CreateProjectAsync(body, progress, j)));
            return Results.Accepted($"/api/jobs/{job.Id}", job);
        });

        api.MapPatch("/projects/{id}", async (ServerCore core, string id, ProjectChanges body) =>
        {
            if (core.Projects.Get(id) is not { } p) return NotFound();
            if (body.Name is { Length: > 0 } name) p.Name = name.Trim();
            if (body.StartOnBoot is { } boot) p.StartOnBoot = boot;
            core.Projects.Save(p);
            if (body.Tunnel is { } tunnel && tunnel != p.Tunnel)
            {
                p.Tunnel = tunnel;
                core.Projects.Save(p);
                if (tunnel && p.Running) { await core.Tunnels.StartAsync(p); await core.Tunnels.WaitForUrlAsync(p.Id, TimeSpan.FromSeconds(20)); }
                if (!tunnel) await core.Tunnels.StopAsync(p.Id);
            }
            return Results.Ok(View(core, core.Projects.Get(id)!));
        });

        api.MapPost("/projects/{id}/start", async (ServerCore core, string id) =>
        {
            if (core.Projects.Get(id) is null) return NotFound();
            await core.SetRunningAsync(id, true);
            return Results.Ok(View(core, core.Projects.Get(id)!));
        });

        api.MapPost("/projects/{id}/stop", async (ServerCore core, string id) =>
        {
            if (core.Projects.Get(id) is null) return NotFound();
            await core.SetRunningAsync(id, false);
            return Results.Ok(View(core, core.Projects.Get(id)!));
        });

        api.MapPost("/projects/{id}/backup", (ServerCore core, string id) =>
        {
            if (core.Projects.Get(id) is null) return NotFound();
            var job = core.Run("backup", id, async (_, progress) => await core.BackupAsync(id, progress));
            return Results.Accepted($"/api/jobs/{job.Id}", job);
        });

        api.MapGet("/projects/{id}/backups", (ServerCore core, string id) =>
            core.Projects.Get(id) is null ? NotFound() : Results.Ok(core.Backups(id).Select(f => new { File = f.FullName, f.Name, Size = f.Length, Created = f.LastWriteTimeUtc })));

        api.MapPost("/projects/{id}/restore", (ServerCore core, string id, RestoreRequest body) =>
        {
            if (core.Projects.Get(id) is null) return NotFound();
            var job = core.Run("restore", id, async (_, progress) => { await core.RestoreAsync(id, body.File, progress); return null; });
            return Results.Accepted($"/api/jobs/{job.Id}", job);
        });

        api.MapDelete("/projects/{id}", (ServerCore core, string id, bool? backup) =>
        {
            if (core.Projects.Get(id) is null) return NotFound();
            var job = core.Run("delete", id, async (_, progress) =>
            {
                string? kept = null;
                if (backup == true) kept = await core.BackupAsync(id, progress);
                progress.Report(new Progress("Deleting"));
                await core.DeleteProjectAsync(id);
                return kept;
            });
            return Results.Accepted($"/api/jobs/{job.Id}", job);
        });

        api.MapGet("/projects/{id}/logs", (ServerCore core, string id, int? lines) =>
        {
            if (core.Projects.Get(id) is null) return NotFound();
            var n = Math.Clamp(lines ?? 200, 1, 2000);
            var siteLog = Path.Combine(core.Paths.Site(id), "storage", "logs");
            var newest = Directory.Exists(siteLog) ? new DirectoryInfo(siteLog).GetFiles("*.log").OrderByDescending(f => f.LastWriteTimeUtc).FirstOrDefault() : null;
            return Results.Ok(new
            {
                Site = newest == null ? [] : Tail(newest.FullName, n),
                Cron = Tail(Path.Combine(core.Paths.Logs, $"cron-{id}.log"), n),
                Tunnel = core.Supervisor.Tail("tunnel-" + id, n),
            });
        });

        api.MapGet("/logs/{name}", (ServerCore core, string name, int? lines) =>
            System.Text.RegularExpressions.Regex.IsMatch(name, "^[a-z0-9-]+$") ? Results.Ok(core.Supervisor.Tail(name, Math.Clamp(lines ?? 200, 1, 2000))) : Results.BadRequest());

        api.MapGet("/jobs", (ServerCore core) => core.Jobs);
        api.MapGet("/jobs/{id}", (ServerCore core, string id) => core.Job(id) is { } j ? Results.Ok(j) : Results.NotFound());
    }

    private static IReadOnlyList<string> Tail(string file, int lines)
    {
        if (!File.Exists(file)) return [];
        using var fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        fs.Seek(Math.Max(0, fs.Length - 256 * 1024), SeekOrigin.Begin);
        var all = new StreamReader(fs).ReadToEnd().Split('\n').Select(l => l.TrimEnd('\r')).Where(l => l.Length > 0).ToList();
        return all.Skip(Math.Max(0, all.Count - lines)).ToList();
    }
}

internal sealed record ProjectChanges(string? Name, bool? StartOnBoot, bool? Tunnel);
internal sealed record RestoreRequest(string File);
