using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Shapes;
using Avalonia.Layout;
using Avalonia.Media;
using Path = Avalonia.Controls.Shapes.Path;

namespace Penrook.Server.App;

/// <summary>
/// The app's look, from Penrook's dashboard rules: calm and plain, the logo's red (#ff4545) for main actions and
/// highlights, line icons (no emoji), light and dark following the system.
/// </summary>
internal static class Ui
{
    public static readonly Color Accent = Color.Parse("#ff4545");
    public static readonly IBrush AccentBrush = new SolidColorBrush(Accent);
    public static readonly IBrush AccentSoft = new SolidColorBrush(Color.Parse("#26ff4545"));
    public static readonly IBrush Ok = new SolidColorBrush(Color.Parse("#2f9e5b"));
    public static readonly IBrush Muted = new SolidColorBrush(Color.Parse("#8a8a85"));

    /// <summary>Penrook's line icons (24 x 24, drawn with a 1.75 stroke).</summary>
    private static readonly Dictionary<string, string> Icons = new()
    {
        ["sites"] = "M6 3h8l4 4v14H6z M14 3v4h4 M9 12h6 M9 16h6",
        ["server"] = "M4 4h16v6H4z M4 14h16v6H4z M8 7h.01 M8 17h.01",
        ["plus"] = "M12 5v14 M5 12h14",
        ["external"] = "M14 5h5v5 M19 5l-8 8 M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4",
        ["dashboard"] = "M4 4h7v7H4z M13 4h7v4h-7z M13 10h7v10h-7z M4 13h7v7H4z",
        ["play"] = "M8 5v14l11-7z",
        ["stop"] = "M7 7h10v10H7z",
        ["globe"] = "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0 M3 12h18 M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z",
        ["backup"] = "M12 4v11 M7 10.5l5 5 5-5 M5 20h14",
        ["trash"] = "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v6 M14 11v6",
        ["folder"] = "M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z",
        ["logs"] = "M5 4h14v16H5z M8 8h8 M8 12h8 M8 16h5",
        ["copy"] = "M9 9h11v11H9z M5 15V4h11",
        ["check"] = "M5 12.5l4.5 4.5L19 7",
        ["warning"] = "M12 4l9 16H3z M12 10v4 M12 17h.01",
        ["close"] = "M6 6l12 12 M18 6L6 18",
        ["restore"] = "M4 12a8 8 0 1 0 2.4-5.7 M4 4v4h4",
    };

    public static Control Icon(string name, double size = 18, IBrush? brush = null)
    {
        var path = new Path
        {
            Data = Geometry.Parse(Icons[name]), StrokeThickness = 1.75, StrokeLineCap = PenLineCap.Round, StrokeJoin = PenLineJoin.Round,
            Width = 24, Height = 24, Stretch = Stretch.None,
        };
        if (brush != null) path.Stroke = brush;
        else path.Bind(Shape.StrokeProperty, path.GetResourceObservable("TextControlForeground"));
        return new Viewbox { Width = size, Height = size, Child = path };
    }

    /// <summary>The Penrook mark: a geometric P in the brand red.</summary>
    public static Control Logo(double size) => new Viewbox
    {
        Width = size, Height = size,
        Child = new Path { Fill = AccentBrush, Width = 512, Height = 512, Data = Geometry.Parse("F0 M112 64 H272 A128 128 0 0 1 272 320 H192 V448 H112 Z M192 136 H268 A56 56 0 0 1 268 248 H192 Z") },
    };

    public static TextBlock Text(string text, double size = 14, FontWeight weight = FontWeight.Normal, IBrush? brush = null)
    {
        var t = new TextBlock { Text = text, FontSize = size, FontWeight = weight, TextWrapping = TextWrapping.Wrap };
        // Only set a colour when one is given; otherwise the theme's text colour applies.
        if (brush != null) t.Foreground = brush;
        return t;
    }

    /// <summary>A button with an icon; "primary" is the red main action.</summary>
    public static Button Button(string label, string? icon = null, bool primary = false, Action? onClick = null, string? tip = null)
    {
        var content = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 7, VerticalAlignment = VerticalAlignment.Center };
        if (icon != null) content.Children.Add(Icon(icon, 16, primary ? Brushes.White : null));
        if (label.Length > 0) content.Children.Add(new TextBlock { Text = label, VerticalAlignment = VerticalAlignment.Center });
        var b = new Button { Content = content, Padding = new Thickness(12, 7), CornerRadius = new CornerRadius(8) };
        if (primary) b.Classes.Add("accent");
        if (tip != null) ToolTip.SetTip(b, tip);
        if (label.Length == 0 && tip != null) Avalonia.Automation.AutomationProperties.SetName(b, tip);
        if (onClick != null) b.Click += (_, _) => onClick();
        return b;
    }

    /// <summary>A card: a plain rounded surface (no borders, no shadows).</summary>
    public static Border Card(Control child, double padding = 18) => new()
    {
        Child = child, Padding = new Thickness(padding), CornerRadius = new CornerRadius(12), Classes = { "card" },
    };

    public static string Size(long bytes)
    {
        string[] units = ["B", "KB", "MB", "GB", "TB"];
        double v = bytes;
        var i = 0;
        while (v >= 1024 && i < units.Length - 1) { v /= 1024; i++; }
        return $"{v:0.#} {units[i]}";
    }

    /// <summary>A grey placeholder bar while data loads.</summary>
    public static Border Skeleton(double width, double height = 14) => new()
    {
        Width = width, Height = height, CornerRadius = new CornerRadius(6), Classes = { "skeleton" }, HorizontalAlignment = HorizontalAlignment.Left,
    };
}
