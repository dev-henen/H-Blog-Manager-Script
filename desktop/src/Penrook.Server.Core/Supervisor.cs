using System.Collections.Concurrent;
using System.Diagnostics;

namespace Penrook.Server;

/// <summary>How to run one background program.</summary>
public sealed record ProcessSpec(string Name, string File, IReadOnlyList<string> Args, string? WorkDir = null,
    IReadOnlyDictionary<string, string>? Env = null, bool Restart = true, Func<Task>? GracefulStop = null);

/// <summary>A running (or crashed) program as the app sees it.</summary>
public sealed record ProcessStatus(string Name, bool Running, int? Pid, int Restarts, DateTime? StartedAt, string? LastExit);

/// <summary>
/// Keeps the background programs (database, PHP, web server, tunnels) running: starts them, writes their output
/// to logs/&lt;name&gt;.log, restarts one that stops unexpectedly (waiting longer after each quick crash), and
/// stops them on request, gracefully where the program offers a way.
/// </summary>
public sealed class Supervisor(ServerPaths paths) : IAsyncDisposable
{
    private sealed class Managed
    {
        public required ProcessSpec Spec;
        public Process? Process;
        public bool Stopping;
        public int Restarts;
        public DateTime? StartedAt;
        public string? LastExit;
        public StreamWriter? Log;
        public readonly object Gate = new();
    }

    private readonly ConcurrentDictionary<string, Managed> _items = new();
    private const long MaxLog = 5 * 1024 * 1024;

    public string LogFile(string name) => Path.Combine(paths.Logs, name + ".log");

    /// <summary>Lines written to a program's output since it started (for example a tunnel's address).</summary>
    public event Action<string, string>? Output;

    public IReadOnlyList<ProcessStatus> Status() => _items.Values.Select(m => new ProcessStatus(
        m.Spec.Name, m.Process is { HasExited: false }, m.Process is { HasExited: false } p ? p.Id : null, m.Restarts, m.StartedAt, m.LastExit)).ToList();

    public bool IsRunning(string name) => _items.TryGetValue(name, out var m) && m.Process is { HasExited: false };

    public void Start(ProcessSpec spec)
    {
        var m = _items.AddOrUpdate(spec.Name, _ => new Managed { Spec = spec }, (_, old) => { old.Spec = spec; return old; });
        lock (m.Gate)
        {
            if (m.Process is { HasExited: false }) return;
            m.Stopping = false;
            Launch(m);
        }
    }

    private void Launch(Managed m)
    {
        var s = m.Spec;
        var psi = new ProcessStartInfo(s.File)
        {
            WorkingDirectory = s.WorkDir ?? Path.GetDirectoryName(s.File) ?? paths.Root,
            RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true,
            UseShellExecute = false, CreateNoWindow = true,
        };
        foreach (var a in s.Args) psi.ArgumentList.Add(a);
        if (s.Env != null) foreach (var (k, v) in s.Env) psi.Environment[k] = v;
        RotateLog(s.Name);
        m.Log ??= new StreamWriter(new FileStream(LogFile(s.Name), FileMode.Append, FileAccess.Write, FileShare.ReadWrite)) { AutoFlush = true };
        var p = new Process { StartInfo = psi, EnableRaisingEvents = true };
        void Line(string? l)
        {
            if (l == null) return;
            lock (m.Gate) { try { m.Log?.WriteLine(l); } catch (ObjectDisposedException) { } }
            Output?.Invoke(s.Name, l);
        }
        p.OutputDataReceived += (_, e) => Line(e.Data);
        p.ErrorDataReceived += (_, e) => Line(e.Data);
        p.Exited += (_, _) => OnExit(m, p);
        p.Start();
        p.BeginOutputReadLine();
        p.BeginErrorReadLine();
        m.Process = p;
        m.StartedAt = DateTime.UtcNow;
        Line($"[penrook-server] started {s.Name} (pid {p.Id})");
    }

    private void OnExit(Managed m, Process p)
    {
        int code;
        try { code = p.ExitCode; } catch { code = -1; }
        lock (m.Gate)
        {
            m.LastExit = $"exit code {code} at {DateTime.UtcNow:O}";
            try { m.Log?.WriteLine($"[penrook-server] {m.Spec.Name} stopped ({m.LastExit})"); } catch (ObjectDisposedException) { }
            if (m.Stopping || !m.Spec.Restart || !ReferenceEquals(m.Process, p)) return;
        }
        // Restart after a pause that grows when it keeps crashing soon after starting.
        var quick = m.StartedAt is { } t && DateTime.UtcNow - t < TimeSpan.FromSeconds(30);
        m.Restarts++;
        var delay = quick ? TimeSpan.FromSeconds(Math.Min(60, Math.Pow(2, Math.Min(m.Restarts, 6)))) : TimeSpan.FromSeconds(1);
        _ = Task.Delay(delay).ContinueWith(_ =>
        {
            lock (m.Gate) { if (!m.Stopping && ReferenceEquals(m.Process, p)) { try { Launch(m); } catch (Exception e) { m.LastExit = "could not restart: " + e.Message; } } }
        });
    }

    public async Task StopAsync(string name, TimeSpan? wait = null)
    {
        if (!_items.TryGetValue(name, out var m)) return;
        Process? p;
        lock (m.Gate) { m.Stopping = true; p = m.Process; }
        if (p is { HasExited: false })
        {
            if (m.Spec.GracefulStop != null) { try { await m.Spec.GracefulStop(); } catch { /* fall back to killing */ } }
            using var cts = new CancellationTokenSource(wait ?? TimeSpan.FromSeconds(15));
            try { await p.WaitForExitAsync(cts.Token); }
            catch (OperationCanceledException) { try { p.Kill(true); await p.WaitForExitAsync(); } catch { /* gone */ } }
        }
        lock (m.Gate) { m.Log?.Dispose(); m.Log = null; }
    }

    public async Task StopAllAsync()
    {
        foreach (var name in _items.Keys.ToList()) await StopAsync(name);
    }

    /// <summary>The last lines of a program's log.</summary>
    public IReadOnlyList<string> Tail(string name, int lines = 200)
    {
        var f = LogFile(name);
        if (!File.Exists(f)) return [];
        using var fs = new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        var start = Math.Max(0, fs.Length - 256 * 1024);
        fs.Seek(start, SeekOrigin.Begin);
        var all = new StreamReader(fs).ReadToEnd().Split('\n').Select(l => l.TrimEnd('\r')).Where(l => l.Length > 0).ToList();
        return all.Skip(Math.Max(0, all.Count - lines)).ToList();
    }

    private void RotateLog(string name)
    {
        var f = LogFile(name);
        try { if (File.Exists(f) && new FileInfo(f).Length > MaxLog) File.Move(f, f + ".1", true); } catch (IOException) { /* in use */ }
    }

    public async ValueTask DisposeAsync() => await StopAllAsync();
}
