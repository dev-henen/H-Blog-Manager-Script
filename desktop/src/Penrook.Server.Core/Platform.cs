using System.Runtime.InteropServices;

namespace Penrook.Server;

/// <summary>The system this runs on, in the catalogue's terms (win-x64, osx-arm64, linux-x64…).</summary>
public static class Platform
{
    public static bool IsWindows => OperatingSystem.IsWindows();
    public static bool IsMac => OperatingSystem.IsMacOS();
    public static bool IsLinux => OperatingSystem.IsLinux();

    public static string Rid
    {
        get
        {
            var os = IsWindows ? "win" : IsMac ? "osx" : "linux";
            var arch = RuntimeInformation.OSArchitecture switch
            {
                Architecture.Arm64 => "arm64",
                Architecture.X64 => "x64",
                var other => throw new PlatformNotSupportedException($"Penrook Server does not run on {other} processors."),
            };
            return $"{os}-{arch}";
        }
    }

    /// <summary>A program's file name on this system ("php" becomes "php.exe" on Windows).</summary>
    public static string Exe(string name) => IsWindows ? name + ".exe" : name;
}

/// <summary>
/// Where Penrook Server keeps everything. PENROOK_SERVER_DATA overrides the default:
/// Windows %ProgramData%\Penrook Server, macOS ~/Library/Application Support/Penrook Server,
/// Linux /var/lib/penrook-server when running as root, otherwise ~/.local/share/penrook-server.
/// </summary>
public sealed class ServerPaths
{
    public string Root { get; }

    public ServerPaths(string? root = null)
    {
        Root = root ?? Environment.GetEnvironmentVariable("PENROOK_SERVER_DATA") ?? DefaultRoot();
        foreach (var d in new[] { Runtimes, Downloads, Projects, Logs, Config, Backups }) Directory.CreateDirectory(d);
    }

    public string Runtimes => Path.Combine(Root, "runtimes");
    public string Downloads => Path.Combine(Root, "downloads");
    public string Projects => Path.Combine(Root, "projects");
    public string Logs => Path.Combine(Root, "logs");
    public string Config => Path.Combine(Root, "config");
    public string Backups => Path.Combine(Root, "backups");
    public string PostgresData => Path.Combine(Root, "postgres", "data");
    public string State => Path.Combine(Config, "state.json");
    public string ApiToken => Path.Combine(Config, "api-token");

    public string Project(string id) => Path.Combine(Projects, id);
    public string Site(string id) => Path.Combine(Projects, id, "site");

    private static string DefaultRoot()
    {
        if (Platform.IsWindows)
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Penrook Server");
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        if (Platform.IsMac) return Path.Combine(home, "Library", "Application Support", "Penrook Server");
        return Environment.UserName == "root" ? "/var/lib/penrook-server" : Path.Combine(home, ".local", "share", "penrook-server");
    }
}
