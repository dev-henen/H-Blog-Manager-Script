namespace Penrook.Server;

/// <summary>
/// The runtimes from the catalogue (PHP, Caddy, PostgreSQL, cloudflared), each installed once per version into
/// runtimes/&lt;name&gt;/&lt;version&gt;. Every file is checked against its pinned SHA-256 before it is unpacked.
/// A version stays until a newer one works, so an update can be rolled back.
/// </summary>
public sealed class Runtimes(ServerPaths paths, Catalogue catalogue, Helper helper)
{
    private readonly SemaphoreSlim _lock = new(1, 1);

    public string Dir(string name) => Path.Combine(paths.Runtimes, name, catalogue.Get(name).Version);

    public bool IsInstalled(string name) => File.Exists(Path.Combine(Dir(name), ".installed"));

    /// <summary>Install a runtime if it is not there yet; returns its folder.</summary>
    public async Task<string> EnsureAsync(string name, IProgress<Progress>? progress = null, CancellationToken ct = default)
    {
        var dir = Dir(name);
        if (IsInstalled(name)) return dir;
        await _lock.WaitAsync(ct);
        try
        {
            if (IsInstalled(name)) return dir;
            var work = dir + ".partial";
            if (Directory.Exists(work)) Directory.Delete(work, true);
            Directory.CreateDirectory(work);
            foreach (var f in catalogue.Files(name))
            {
                var fileName = f.SaveAs ?? Path.GetFileName(new Uri(f.Url).AbsolutePath);
                var download = Path.Combine(paths.Downloads, $"{name}-{catalogue.Get(name).Version}-{Path.GetFileName(new Uri(f.Url).AbsolutePath)}");
                // Connections drop: try again a few times; the helper resumes where it stopped.
                for (var attempt = 1; ; attempt++)
                {
                    try { await helper.DownloadAsync(f.Url, download, f.Sha256, progress, ct); break; }
                    catch (HelperException e) when (attempt < 4 && !e.Message.Contains("checksum"))
                    {
                        progress?.Report(new Progress($"Connection lost, trying again ({attempt})"));
                        await Task.Delay(TimeSpan.FromSeconds(3 * attempt), ct);
                    }
                }
                var into = Path.Combine(work, f.Into);
                Directory.CreateDirectory(into);
                if (f.SaveAs != null)
                {
                    var target = Path.Combine(into, fileName);
                    File.Copy(download, target, true);
                    MakeExecutable(target);
                }
                else
                {
                    await helper.ExtractAsync(download, into, f.Strip, progress, ct);
                }
                File.Delete(download);
            }
            if (!Platform.IsWindows) foreach (var bin in Directory.EnumerateFiles(work, "*", SearchOption.AllDirectories).Where(IsBinaryName)) MakeExecutable(bin);
            await File.WriteAllTextAsync(Path.Combine(work, ".installed"), DateTime.UtcNow.ToString("O"), ct);
            if (Directory.Exists(dir)) Directory.Delete(dir, true);
            Directory.Move(work, dir);
            return dir;
        }
        finally { _lock.Release(); }
    }

    /// <summary>Find a program inside a runtime folder (php, php-cgi, caddy, postgres…).</summary>
    public string Find(string name, string program)
    {
        var exe = Platform.Exe(program);
        var hit = Directory.EnumerateFiles(Dir(name), exe, SearchOption.AllDirectories)
            .OrderBy(f => f.Length).FirstOrDefault();
        return hit ?? throw new FileNotFoundException($"{exe} is not in the {name} runtime.");
    }

    private static bool IsBinaryName(string f)
    {
        var dir = Path.GetFileName(Path.GetDirectoryName(f));
        var n = Path.GetFileName(f);
        return dir == "bin" || n is "php" or "php-fpm" or "caddy" or "cloudflared";
    }

    private static void MakeExecutable(string file)
    {
        if (OperatingSystem.IsWindows()) return;
        File.SetUnixFileMode(file, File.GetUnixFileMode(file) | UnixFileMode.UserExecute | UnixFileMode.GroupExecute | UnixFileMode.OtherExecute);
    }
}
