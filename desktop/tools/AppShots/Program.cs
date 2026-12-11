using Avalonia;
using Avalonia.Headless;
using Avalonia.Styling;
using Avalonia.Threading;
using Penrook.Server.App;

var outDir = args.Length > 0 ? args[0] : ".";
Directory.CreateDirectory(outDir);
AppBuilder.Configure<App>().UseSkia().UseHeadless(new AvaloniaHeadlessPlatformOptions { UseHeadlessDrawing = false }).SetupWithoutStarting();

// No message loop here: let the window's work (API calls, timers) run by pumping the UI queue.
void Pump(int ms)
{
    var until = DateTime.UtcNow.AddMilliseconds(ms);
    while (DateTime.UtcNow < until) { Dispatcher.UIThread.RunJobs(); Thread.Sleep(30); }
}

void Shot(string name, string theme, Action<MainWindow>? act = null)
{
    Application.Current!.RequestedThemeVariant = theme == "dark" ? ThemeVariant.Dark : ThemeVariant.Light;
    var w = new MainWindow(new ApiClient()) { Width = 1120, Height = 740 };
    w.Show();
    Pump(4000);
    if (act != null) { act(w); Pump(1500); }
    w.CaptureRenderedFrame()?.Save(Path.Combine(outDir, name + ".png"));
    w.Close();
    Console.WriteLine("saved " + name);
}

Shot("sites-light", "light");
Shot("sites-dark", "dark");
Shot("new-site", "light", w => w.ShowForShots("new"));
Shot("server", "light", w => w.ShowForShots("server"));
