using System.Diagnostics;

namespace Penrook.Server.Service;

/// <summary>
/// Registering Penrook Server to start with the computer.
/// Windows: a Windows service (LocalSystem), restarted if it fails.
/// Linux: a systemd unit running as the "penrook" system user (PostgreSQL refuses to run as root), data in
/// /var/lib/penrook-server, allowed to use ports 80 and 443 for domains.
/// macOS: a launchd agent for the signed-in user (PostgreSQL refuses root here too), started at login.
/// </summary>
internal static class StartupService
{
    public const string Name = "PenrookServer";
    private const string LinuxUnit = "/etc/systemd/system/penrook-server.service";
    private const string LinuxData = "/var/lib/penrook-server";
    private const string MacLabel = "dev.penrook.server";

    private static string Exe => Environment.ProcessPath ?? throw new InvalidOperationException("Cannot tell where penrook-server is.");
    private static string MacPlist => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Library", "LaunchAgents", MacLabel + ".plist");

    public static string Install()
    {
        if (OperatingSystem.IsWindows())
        {
            Run("sc.exe", "create", Name, "binPath=", $"\"{Exe}\"", "start=", "auto", "DisplayName=", "Penrook Server");
            Run("sc.exe", "description", Name, "Runs the Penrook sites on this computer (database, PHP and web server).");
            Run("sc.exe", "failure", Name, "reset=", "86400", "actions=", "restart/5000/restart/10000/restart/60000");
            Run("sc.exe", "start", Name);
            return "Penrook Server is installed as a Windows service and starts with the computer.";
        }
        if (OperatingSystem.IsLinux())
        {
            if (Environment.UserName != "root") throw new InvalidOperationException("Run this as root (sudo).");
            if (Run("id", "-u", "penrook") != 0) Run("useradd", "--system", "--home-dir", LinuxData, "--shell", "/usr/sbin/nologin", "penrook");
            Directory.CreateDirectory(LinuxData);
            Run("chown", "-R", "penrook:penrook", LinuxData);
            File.WriteAllText(LinuxUnit, $"""
                [Unit]
                Description=Penrook Server (the Penrook sites on this computer)
                After=network-online.target
                Wants=network-online.target

                [Service]
                Type=notify
                User=penrook
                Group=penrook
                Environment=PENROOK_SERVER_DATA={LinuxData}
                ExecStart={Exe}
                Restart=always
                RestartSec=5
                AmbientCapabilities=CAP_NET_BIND_SERVICE
                LimitNOFILE=65536

                [Install]
                WantedBy=multi-user.target
                """);
            Run("systemctl", "daemon-reload");
            Run("systemctl", "enable", "--now", "penrook-server");
            return "Penrook Server is installed as a systemd service (penrook-server) and starts with the computer. Add yourself to the \"penrook\" group to use the app: sudo usermod -aG penrook $USER";
        }
        if (OperatingSystem.IsMacOS())
        {
            Directory.CreateDirectory(Path.GetDirectoryName(MacPlist)!);
            var log = Path.Combine(new ServerPaths().Logs, "service.log");
            File.WriteAllText(MacPlist, $"""
                <?xml version="1.0" encoding="UTF-8"?>
                <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
                <plist version="1.0">
                <dict>
                    <key>Label</key><string>{MacLabel}</string>
                    <key>ProgramArguments</key><array><string>{Exe}</string></array>
                    <key>RunAtLoad</key><true/>
                    <key>KeepAlive</key><true/>
                    <key>StandardOutPath</key><string>{log}</string>
                    <key>StandardErrorPath</key><string>{log}</string>
                </dict>
                </plist>
                """);
            Run("launchctl", "load", "-w", MacPlist);
            return "Penrook Server starts when you sign in to this Mac.";
        }
        throw new PlatformNotSupportedException();
    }

    public static string Uninstall()
    {
        if (OperatingSystem.IsWindows())
        {
            Run("sc.exe", "stop", Name);
            Run("sc.exe", "delete", Name);
            return "The Penrook Server service was removed. Your sites and their data are still in the data folder.";
        }
        if (OperatingSystem.IsLinux())
        {
            Run("systemctl", "disable", "--now", "penrook-server");
            if (File.Exists(LinuxUnit)) File.Delete(LinuxUnit);
            Run("systemctl", "daemon-reload");
            return $"The penrook-server service was removed. Your sites and their data are still in {LinuxData}.";
        }
        if (OperatingSystem.IsMacOS())
        {
            Run("launchctl", "unload", "-w", MacPlist);
            if (File.Exists(MacPlist)) File.Delete(MacPlist);
            return "Penrook Server no longer starts at sign-in. Your sites and their data are still there.";
        }
        throw new PlatformNotSupportedException();
    }

    private static int Run(string file, params string[] args)
    {
        var psi = new ProcessStartInfo(file) { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true };
        foreach (var a in args) psi.ArgumentList.Add(a);
        using var p = Process.Start(psi)!;
        p.WaitForExit();
        return p.ExitCode;
    }
}
