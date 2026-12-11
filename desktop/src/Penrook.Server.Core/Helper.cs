using System.Diagnostics;
using System.Text.Json;

namespace Penrook.Server;

/// <summary>Progress of a long job: a short message, and bytes done of total (total 0 when unknown).</summary>
public readonly record struct Progress(string Step, long Done = 0, long Total = 0);

/// <summary>
/// Runs penrook-helper (the Rust program next to this one, or PENROOK_HELPER) for heavy jobs and reads its JSON
/// lines: progress while it works, then "done" with the result or "error" with a message.
/// </summary>
public sealed class Helper
{
    public string Path { get; }

    public Helper(string? path = null)
    {
        Path = path ?? Environment.GetEnvironmentVariable("PENROOK_HELPER")
            ?? System.IO.Path.Combine(AppContext.BaseDirectory, Platform.Exe("penrook-helper"));
    }

    public async Task<JsonElement> RunAsync(IEnumerable<string> args, string step, IProgress<Progress>? progress = null, CancellationToken ct = default)
    {
        if (!File.Exists(Path)) throw new FileNotFoundException($"penrook-helper was not found at {Path}.");
        var psi = new ProcessStartInfo(Path) { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true };
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi) ?? throw new InvalidOperationException("Could not start penrook-helper.");
        using var reg = ct.Register(() => { try { p.Kill(true); } catch { /* already gone */ } });
        JsonElement? result = null;
        string? error = null;
        while (await p.StandardOutput.ReadLineAsync(ct) is { } line)
        {
            if (line.Length == 0 || line[0] != '{') continue;
            using var doc = JsonDocument.Parse(line);
            var root = doc.RootElement;
            switch (root.GetProperty("event").GetString())
            {
                case "progress":
                    progress?.Report(new Progress(step, root.GetProperty("done").GetInt64(), root.GetProperty("total").GetInt64()));
                    break;
                case "done":
                    result = root.Clone();
                    break;
                case "error":
                    error = root.GetProperty("message").GetString();
                    break;
            }
        }
        await p.WaitForExitAsync(ct);
        if (error != null) throw new HelperException(error);
        if (p.ExitCode != 0 || result == null)
            throw new HelperException($"penrook-helper failed ({p.ExitCode}): {(await p.StandardError.ReadToEndAsync(ct)).Trim()}");
        return result.Value;
    }

    public Task<JsonElement> DownloadAsync(string url, string file, string sha256, IProgress<Progress>? progress = null, CancellationToken ct = default) =>
        RunAsync(["download", url, file, "--sha256", sha256], "Downloading " + System.IO.Path.GetFileName(file), progress, ct);

    public Task<JsonElement> ExtractAsync(string archive, string dir, int strip = 0, IProgress<Progress>? progress = null, CancellationToken ct = default) =>
        RunAsync(["extract", archive, dir, "--strip", strip.ToString()], "Unpacking " + System.IO.Path.GetFileName(archive), progress, ct);

    public Task<JsonElement> BackupAsync(string dir, string file, IEnumerable<string> exclude, IProgress<Progress>? progress = null, CancellationToken ct = default) =>
        RunAsync(["backup", dir, file, .. exclude.SelectMany(x => new[] { "--exclude", x })], "Backing up", progress, ct);

    public Task<JsonElement> RestoreAsync(string file, string dir, IProgress<Progress>? progress = null, CancellationToken ct = default) =>
        RunAsync(["restore", file, dir], "Restoring", progress, ct);

    public async Task<long> SizeAsync(string dir, CancellationToken ct = default) =>
        (await RunAsync(["size", dir], "Measuring", null, ct)).GetProperty("bytes").GetInt64();
}

public sealed class HelperException(string message) : Exception(message);
