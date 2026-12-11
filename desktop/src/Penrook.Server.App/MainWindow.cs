using System.Diagnostics;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Layout;
using Avalonia.Media;
using Avalonia.Threading;

namespace Penrook.Server.App;

/// <summary>
/// Penrook Server's window: the sites on this computer (start, stop, open, go online, back up, delete, add a new
/// one) and the server's state. Everything goes through the background service's local API; the window can be
/// closed and the sites keep running.
/// </summary>
public sealed class MainWindow : Window
{
    private readonly ApiClient _api;
    private readonly ContentControl _page = new();
    private readonly Panel _overlay = new() { IsVisible = false };
    private readonly Button _navSites, _navServer;
    private readonly TextBlock _footer = new() { FontSize = 12, Classes = { "muted" }, TextWrapping = TextWrapping.Wrap };
    private string _view = "sites";
    private List<SiteInfo>? _sites;
    private StatusInfo? _status;
    private bool _offline;
    private bool _busy;
    private bool _triedStart;
    private string _lastRender = "";

    public MainWindow(ApiClient api)
    {
        _api = api;
        Title = "Penrook Server";
        Width = 1120; Height = 740; MinWidth = 760; MinHeight = 520;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Icon = new WindowIcon(Avalonia.Platform.AssetLoader.Open(new Uri("avares://Penrook Server/Assets/penrook-192.png")));

        _navSites = Nav("Sites", "sites", () => Show("sites"));
        _navServer = Nav("Server", "server", () => Show("server"));
        var sidebar = new Border
        {
            Classes = { "sidebar" }, Width = 220, Padding = new Thickness(14, 18),
            Child = new DockPanel
            {
                Children =
                {
                    Dock(new StackPanel
                    {
                        Orientation = Orientation.Horizontal, Spacing = 10, Margin = new Thickness(6, 0, 0, 22),
                        Children = { Ui.Logo(26), Ui.Text("Penrook Server", 16, FontWeight.SemiBold) },
                    }, Avalonia.Controls.Dock.Top),
                    Dock(_footer, Avalonia.Controls.Dock.Bottom),
                    new StackPanel { Spacing = 4, Children = { _navSites, _navServer } },
                },
            },
        };
        var main = new ScrollViewer { Content = new Border { Padding = new Thickness(30, 26), Child = _page } };
        Content = new Panel
        {
            Children =
            {
                new DockPanel { Children = { Dock(sidebar, Avalonia.Controls.Dock.Left), main } },
                _overlay,
            },
        };
        Render();
        _ = RefreshAsync();
        DispatcherTimer.Run(() => { if (!_busy) _ = RefreshAsync(); return true; }, TimeSpan.FromSeconds(3));
    }

    private static T Dock<T>(T c, Avalonia.Controls.Dock d) where T : Control { DockPanel.SetDock(c, d); return c; }

    private Button Nav(string label, string icon, Action go)
    {
        var b = Ui.Button(label, icon, onClick: go);
        b.Classes.Add("nav");
        return b;
    }

    private void Show(string view) { _view = view; _lastRender = ""; Render(); }

    /// <summary>For the screenshot tool (tools/AppShots): open a page, or the New site form.</summary>
    public void ShowForShots(string what) { if (what == "new") NewSite(); else Show(what); }

    /* ---------------------------------------------------------------- data */

    private async Task RefreshAsync()
    {
        var status = await _api.StatusAsync();
        _offline = status == null;
        _status = status;
        // At launch, start the background service if it is not running (macOS, or a stopped service elsewhere).
        if (_offline && !_triedStart && File.Exists(Path.Combine(AppContext.BaseDirectory, Platform.Exe("penrook-server"))))
        {
            _triedStart = true;
            StartService();
        }
        if (!_offline)
        {
            try { _sites = await _api.SitesAsync(); }
            catch (ApiException) { _offline = true; }
        }
        Render();
    }

    /* -------------------------------------------------------------- render */

    private void Render()
    {
        // Only redraw when something changed (keeps focus and scroll position).
        var key = $"{_view}|{_offline}|{System.Text.Json.JsonSerializer.Serialize(_sites)}|{(_view == "server" ? System.Text.Json.JsonSerializer.Serialize(_status) : "")}";
        if (key == _lastRender) return;
        _lastRender = key;
        _navSites.Classes.Set("on", _view == "sites");
        _navServer.Classes.Set("on", _view == "server");
        _footer.Text = _status != null ? $"Penrook Server {_status.Version}" : "";
        _page.Content = _offline ? Offline() : _view == "sites" ? SitesPage() : ServerPage();
    }

    private Control Offline() => new StackPanel
    {
        Spacing = 14, MaxWidth = 620, HorizontalAlignment = HorizontalAlignment.Left,
        Children =
        {
            Ui.Text("Penrook Server is not running", 22, FontWeight.SemiBold),
            Ui.Text("The sites on this computer are run by Penrook Server's background service. It usually starts with the computer; it is not answering right now."),
            new StackPanel
            {
                Orientation = Orientation.Horizontal, Spacing = 8,
                Children = { Ui.Button("Start it", "play", true, StartService), Ui.Button("Try again", "restore", onClick: () => _ = RefreshAsync()) },
            },
        },
    };

    private void StartService()
    {
        var exe = Path.Combine(AppContext.BaseDirectory, Platform.Exe("penrook-server"));
        if (!File.Exists(exe)) { Toast("penrook-server was not found next to the app."); return; }
        Process.Start(new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = AppContext.BaseDirectory });
        _ = Task.Delay(2500).ContinueWith(_ => Dispatcher.UIThread.Post(() => _ = RefreshAsync()));
    }

    /* ------------------------------------------------------------- sites */

    private Control SitesPage()
    {
        var head = new DockPanel
        {
            Margin = new Thickness(0, 0, 0, 18),
            Children =
            {
                Dock(Ui.Button("New site", "plus", true, NewSite), Avalonia.Controls.Dock.Right),
                new StackPanel { Children = { Ui.Text("Sites", 24, FontWeight.SemiBold), new TextBlock { Text = "Each site has its own folder, database and address.", Classes = { "muted" } } } },
            },
        };
        var list = new StackPanel { Spacing = 10 };
        if (_sites == null)
        {
            for (var i = 0; i < 3; i++)
                list.Children.Add(Ui.Card(new StackPanel { Spacing = 10, Children = { Ui.Skeleton(220, 18), Ui.Skeleton(320), Ui.Skeleton(160) } }));
        }
        else if (_sites.Count == 0)
        {
            list.Children.Add(Ui.Card(new StackPanel
            {
                Spacing = 12,
                Children =
                {
                    Ui.Text("No sites yet", 17, FontWeight.SemiBold),
                    Ui.Text("A new site gets Penrook, its own database and an address on this computer. You can put it online whenever you are ready."),
                    new StackPanel { Orientation = Orientation.Horizontal, Children = { Ui.Button("Create your first site", "plus", true, NewSite) } },
                },
            }, 24));
        }
        else foreach (var s in _sites) list.Children.Add(SiteCard(s));
        return new StackPanel { Children = { head, list } };
    }

    private Control SiteCard(SiteInfo s)
    {
        var dot = new Avalonia.Controls.Shapes.Ellipse { Width = 9, Height = 9, Fill = s.Running ? Ui.Ok : Ui.Muted, VerticalAlignment = VerticalAlignment.Center };
        var title = new StackPanel
        {
            Orientation = Orientation.Horizontal, Spacing = 9,
            Children = { dot, Ui.Text(s.Name, 17, FontWeight.SemiBold), new TextBlock { Text = s.Running ? "Running" : "Stopped", Classes = { "muted" }, VerticalAlignment = VerticalAlignment.Center } },
        };
        var addresses = new StackPanel { Spacing = 4 };
        addresses.Children.Add(Link("On this computer", s.LocalUrl));
        if (s.Tunnel)
            addresses.Children.Add(s.TunnelUrl != null ? Link("Online", s.TunnelUrl)
                : new TextBlock { Text = s.Running ? "Online: connecting…" : "Online: starts with the site", Classes = { "muted" } });
        if (s.Domain != null) addresses.Children.Add(Link("Domain", "https://" + s.Domain));

        var actions = new WrapPanel { Orientation = Orientation.Horizontal, ItemSpacing = 8, LineSpacing = 8 };
        actions.Children.Add(Ui.Button("Open site", "external", onClick: () => Open(s.TunnelUrl ?? s.LocalUrl)));
        actions.Children.Add(Ui.Button("Dashboard", "dashboard", onClick: () => Open(s.DashboardUrl)));
        actions.Children.Add(s.Running
            ? Ui.Button("Stop", "stop", onClick: () => Act(() => _api.StopAsync(s.Id), $"{s.Name} is stopped."))
            : Ui.Button("Start", "play", true, () => Act(() => _api.StartAsync(s.Id), $"{s.Name} is running.")));
        actions.Children.Add(Ui.Button(s.Tunnel ? "Take offline" : "Put online", "globe", onClick: () => Act(() => _api.ChangeAsync(s.Id, new { tunnel = !s.Tunnel }),
            s.Tunnel ? $"{s.Name} is no longer online." : $"{s.Name} is going online.")));
        actions.Children.Add(Ui.Button("Back up", "backup", onClick: () => RunJob(() => _api.BackupAsync(s.Id), "Backing up " + s.Name, j => "Backup saved: " + (j.Result?.GetString() ?? ""))));
        actions.Children.Add(Ui.Button("", "restore", onClick: () => _ = Restore(s), tip: "Restore a backup"));
        actions.Children.Add(Ui.Button("", "folder", onClick: () => Open(s.Folder), tip: "Open the site's folder"));
        actions.Children.Add(Ui.Button("", "trash", onClick: () => Delete(s), tip: "Delete this site"));

        return Ui.Card(new StackPanel
        {
            Spacing = 12,
            Children =
            {
                title, addresses, actions,
                new TextBlock { Text = $"Penrook {s.PenrookVersion} · database {s.Database} · created {s.CreatedAt.ToLocalTime():d MMM yyyy}", FontSize = 12, Classes = { "muted" } },
            },
        });
    }

    private static Control Link(string label, string url)
    {
        var b = new Button { Content = url, Padding = new Thickness(0), Background = Brushes.Transparent, Foreground = Ui.AccentBrush, Cursor = new Avalonia.Input.Cursor(Avalonia.Input.StandardCursorType.Hand) };
        b.Click += (_, _) => Open(url);
        return new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, Children = { new TextBlock { Text = label + ":", Width = 130, Classes = { "muted" } }, b } };
    }

    private static void Open(string target)
    {
        try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); } catch { /* nothing to open with */ }
    }

    private async void Act(Func<Task<SiteInfo?>> call, string done)
    {
        _busy = true;
        try { await call(); Toast(done); }
        catch (Exception e) { Toast(e.Message, true); }
        finally { _busy = false; await RefreshAsync(); }
    }

    /* ---------------------------------------------------------- new site */

    private void NewSite()
    {
        var name = Field("Site name", "My site");
        var adminName = Field("Your name", "");
        var email = Field("Your email (to sign in)", "");
        var password = Field("Password (at least 8 characters)", "", secret: true);
        var features = new (string Id, string Label)[] { ("blog", "Blog"), ("recipes", "Recipes"), ("events", "Events"), ("images", "Photo galleries"), ("downloads", "Downloads"), ("portfolio", "Portfolio"), ("podcast", "Podcast"), ("jobs", "Job board") };
        var boxes = features.Select(f => new CheckBox { Content = f.Label, Tag = f.Id, IsChecked = f.Id == "blog", MinWidth = 150 }).ToList();
        var online = new CheckBox { Content = "Put it online now (a free Cloudflare address; you can do this later)" };
        var error = new TextBlock { Foreground = Ui.AccentBrush, TextWrapping = TextWrapping.Wrap, IsVisible = false };
        var create = Ui.Button("Create site", "check", true);
        var form = new StackPanel
        {
            Spacing = 12,
            Children =
            {
                Ui.Text("New site", 20, FontWeight.SemiBold),
                name.Panel, adminName.Panel, email.Panel, password.Panel,
                new TextBlock { Text = "What is it for? (change this later in its dashboard)", Classes = { "muted" } },
                WrapOf(boxes),
                online, error,
                new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, HorizontalAlignment = HorizontalAlignment.Right, Children = { Ui.Button("Cancel", onClick: CloseOverlay), create } },
            },
        };
        create.Click += async (_, _) =>
        {
            error.IsVisible = false;
            var chosen = boxes.Where(b => b.IsChecked == true).Select(b => (string)b.Tag!).ToList();
            if (chosen.Count == 0) chosen.Add("blog");
            var answers = new
            {
                name = name.Box.Text?.Trim() ?? "", adminName = adminName.Box.Text?.Trim() ?? "", adminEmail = email.Box.Text?.Trim() ?? "",
                adminPassword = password.Box.Text ?? "", features = chosen, tunnel = online.IsChecked == true,
                timezone = TimeZoneInfo.Local.HasIanaId ? TimeZoneInfo.Local.Id : (TimeZoneInfo.TryConvertWindowsIdToIanaId(TimeZoneInfo.Local.Id, out var iana) ? iana : "UTC"),
            };
            try
            {
                var job = await _api.CreateAsync(answers);
                if (job != null) RunJob(() => Task.FromResult<JobInfo?>(job), "Creating " + answers.name, _ => $"{answers.name} is ready. Open its dashboard to start.");
            }
            catch (ApiException e) { error.Text = e.Message; error.IsVisible = true; }
        };
        ShowOverlay(form);
        name.Box.Focus();
        name.Box.SelectAll();
    }

    private static WrapPanel WrapOf(IEnumerable<Control> items)
    {
        var w = new WrapPanel { ItemSpacing = 6, LineSpacing = 2 };
        foreach (var c in items) w.Children.Add(c);
        return w;
    }

    private static (StackPanel Panel, TextBox Box) Field(string label, string value, bool secret = false)
    {
        var box = new TextBox { Text = value, PasswordChar = secret ? '•' : '\0' };
        return (new StackPanel { Spacing = 5, Children = { new TextBlock { Text = label }, box } }, box);
    }

    /* ----------------------------------------------------------- jobs, dialogs */

    /// <summary>Run a background job with a progress panel, then say how it went.</summary>
    private async void RunJob(Func<Task<JobInfo?>> start, string title, Func<JobInfo, string> done)
    {
        var step = new TextBlock { Text = "Starting…", Classes = { "muted" } };
        var bar = new ProgressBar { IsIndeterminate = true, Height = 6, CornerRadius = new CornerRadius(3) };
        ShowOverlay(new StackPanel { Spacing = 14, Children = { Ui.Text(title, 18, FontWeight.SemiBold), bar, step } }, closable: false);
        _busy = true;
        try
        {
            var job = await start() ?? throw new ApiException("The service did not start the task.");
            var end = await _api.WaitAsync(job, j =>
            {
                step.Text = j.Step;
                bar.IsIndeterminate = j.Total <= 0;
                if (j.Total > 0) { bar.Maximum = j.Total; bar.Value = j.Done; }
            });
            CloseOverlay();
            if (end.State == "done") Toast(done(end)); else Toast(end.Error ?? "Something went wrong.", true);
        }
        catch (Exception e) { CloseOverlay(); Toast(e.Message, true); }
        finally { _busy = false; await RefreshAsync(); }
    }

    private async Task Restore(SiteInfo s)
    {
        List<BackupInfo> backups;
        try { backups = await _api.BackupsAsync(s.Id); } catch (Exception e) { Toast(e.Message, true); return; }
        var list = new StackPanel { Spacing = 8 };
        if (backups.Count == 0) list.Children.Add(Ui.Text("There are no backups of this site yet. Use Back up first."));
        foreach (var b in backups)
        {
            list.Children.Add(new DockPanel
            {
                Children =
                {
                    Dock(Ui.Button("Restore", "restore", onClick: () =>
                    {
                        CloseOverlay();
                        RunJob(() => _api.RestoreAsync(s.Id, b.File), $"Restoring {s.Name}", _ => $"{s.Name} is back as it was on {b.Created.ToLocalTime():f}.");
                    }), Avalonia.Controls.Dock.Right),
                    Ui.Text($"{b.Created.ToLocalTime():f} · {Ui.Size(b.Size)}"),
                },
            });
        }
        ShowOverlay(new StackPanel
        {
            Spacing = 14,
            Children =
            {
                Ui.Text("Restore " + s.Name, 20, FontWeight.SemiBold),
                new TextBlock { Text = "The site and its database go back to the chosen backup. A backup of how it is now is made first.", Classes = { "muted" }, TextWrapping = TextWrapping.Wrap },
                list,
                new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, Children = { Ui.Button("Close", onClick: CloseOverlay) } },
            },
        });
    }

    private void Delete(SiteInfo s)
    {
        var keep = new CheckBox { Content = "Make a backup first (kept in the backups folder)", IsChecked = true };
        var confirm = Ui.Button("Delete site", "trash", true);
        confirm.Click += (_, _) =>
        {
            CloseOverlay();
            RunJob(() => _api.DeleteAsync(s.Id, keep.IsChecked == true), "Deleting " + s.Name, _ => $"{s.Name} was deleted.");
        };
        ShowOverlay(new StackPanel
        {
            Spacing = 14,
            Children =
            {
                Ui.Text($"Delete {s.Name}?", 20, FontWeight.SemiBold),
                Ui.Text("Its folder, uploads and database are removed from this computer."),
                keep,
                new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, HorizontalAlignment = HorizontalAlignment.Right, Children = { Ui.Button("Cancel", onClick: CloseOverlay), confirm } },
            },
        });
    }

    private void ShowOverlay(Control content, bool closable = true)
    {
        _overlay.Children.Clear();
        var shade = new Border { Background = new SolidColorBrush(Color.Parse("#66000000")) };
        if (closable) shade.PointerPressed += (_, _) => CloseOverlay();
        _overlay.Children.Add(shade);
        _overlay.Children.Add(new Border
        {
            Classes = { "card" }, CornerRadius = new CornerRadius(14), Padding = new Thickness(24), Width = 520,
            HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, Child = content,
        });
        _overlay.IsVisible = true;
    }

    private void CloseOverlay() { _overlay.IsVisible = false; _overlay.Children.Clear(); }

    private void Toast(string message, bool error = false)
    {
        var t = new Border
        {
            Classes = { "card" }, CornerRadius = new CornerRadius(10), Padding = new Thickness(16, 12), Margin = new Thickness(0, 0, 24, 24),
            HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Bottom, MaxWidth = 460,
            BorderBrush = error ? Ui.AccentBrush : null, BorderThickness = new Thickness(error ? 1.5 : 0),
            Child = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10, Children = { Ui.Icon(error ? "warning" : "check", 18, error ? Ui.AccentBrush : Ui.Ok), Ui.Text(message) } },
        };
        if (Content is Panel root)
        {
            root.Children.Add(t);
            _ = Task.Delay(5000).ContinueWith(_ => Dispatcher.UIThread.Post(() => root.Children.Remove(t)));
        }
    }

    /* ------------------------------------------------------------- server */

    private Control ServerPage()
    {
        var s = _status;
        var page = new StackPanel { Spacing = 14, Children = { Ui.Text("Server", 24, FontWeight.SemiBold) } };
        if (s == null) { page.Children.Add(Ui.Card(new StackPanel { Spacing = 10, Children = { Ui.Skeleton(260), Ui.Skeleton(180) } })); return page; }
        foreach (var w in s.Resources.Warnings)
            page.Children.Add(Ui.Card(new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10, Children = { Ui.Icon("warning", 18, Ui.AccentBrush), Ui.Text(w) } }));
        page.Children.Add(Ui.Card(Rows(
            ("Database", s.Database.Ready ? $"Running (PostgreSQL, port {s.Database.Port})" : "Not running"),
            ("Disk", $"{Ui.Size(s.Resources.FreeDisk)} free of {Ui.Size(s.Resources.TotalDisk)}"),
            ("Memory", $"{Ui.Size(Math.Max(0, s.Resources.FreeMemory))} free of {Ui.Size(s.Resources.TotalMemory)}"),
            ("System", s.Rid),
            ("Data folder", s.DataFolder))));
        page.Children.Add(Ui.Text("Programs", 16, FontWeight.SemiBold));
        page.Children.Add(Ui.Card(Rows(s.Runtimes.Select(r => (Pretty(r.Key), $"{r.Value.Version}{(r.Value.Installed ? "" : " · downloaded when first needed")}")).ToArray())));
        if (s.Processes.Count > 0)
        {
            page.Children.Add(Ui.Text("Running now", 16, FontWeight.SemiBold));
            page.Children.Add(Ui.Card(Rows(s.Processes.OrderBy(p => p.Name).Select(p => (ProcessName(p.Name), p.Running ? $"running (pid {p.Pid}){(p.Restarts > 0 ? $", restarted {p.Restarts}×" : "")}" : "stopped")).ToArray())));
        }
        return page;
    }

    private string ProcessName(string name) => name switch
    {
        "caddy" => "Web server",
        "php" => "PHP",
        _ when name.StartsWith("php-") => "PHP worker " + name[4..],
        _ when name.StartsWith("tunnel-") => "Online: " + (_sites?.FirstOrDefault(x => x.Id == name[7..])?.Name ?? name[7..]),
        _ => name,
    };

    private static string Pretty(string runtime) => runtime switch { "php" => "PHP", "caddy" => "Caddy (web server)", "postgres" => "PostgreSQL (database)", "cloudflared" => "cloudflared (going online)", _ => runtime };

    private static Control Rows(params (string Label, string Value)[] rows)
    {
        var g = new Grid { ColumnDefinitions = new ColumnDefinitions("170,*"), RowSpacing = 10 };
        for (var i = 0; i < rows.Length; i++)
        {
            g.RowDefinitions.Add(new RowDefinition(GridLength.Auto));
            var l = new TextBlock { Text = rows[i].Label, Classes = { "muted" } };
            var v = new SelectableTextBlock { Text = rows[i].Value, TextWrapping = TextWrapping.Wrap };
            Grid.SetRow(l, i); Grid.SetRow(v, i); Grid.SetColumn(v, 1);
            g.Children.Add(l); g.Children.Add(v);
        }
        return g;
    }
}
