using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Penrook.Server;

/// <summary>A site on this machine: its own folder, database, user, port and (optionally) domain and tunnel.</summary>
public sealed class Project
{
    public required string Id { get; init; }
    public required string Name { get; set; }
    public required int Port { get; init; }
    public required string Database { get; init; }
    public required string DbUser { get; init; }
    public required string DbPassword { get; init; }
    public string PenrookVersion { get; set; } = "";
    public DateTime CreatedAt { get; init; } = DateTime.UtcNow;
    /// <summary>Wanted state: running (served) or stopped.</summary>
    public bool Running { get; set; } = true;
    public bool StartOnBoot { get; set; } = true;
    public string? Domain { get; set; }
    public bool Tunnel { get; set; }
    /// <summary>The public address the tunnel was given (quick tunnels get a new one each time they start).</summary>
    public string? TunnelUrl { get; set; }

    [JsonIgnore] public string LocalUrl => $"http://localhost:{Port}";
}

/// <summary>Answers for a new project (the same as Penrook's installer asks, with defaults).</summary>
public sealed record NewProject(string Name, string AdminName, string AdminEmail, string AdminPassword,
    IReadOnlyList<string>? Features = null, string Theme = "default", string Timezone = "UTC", string Language = "en",
    bool Tunnel = false, string? Domain = null);

/// <summary>The list of projects, kept in config/state.json.</summary>
public sealed class ProjectStore(ServerPaths paths)
{
    private readonly object _gate = new();
    private static readonly JsonSerializerOptions Json = new() { WriteIndented = true };

    public List<Project> All()
    {
        lock (_gate)
        {
            if (!File.Exists(paths.State)) return [];
            return JsonSerializer.Deserialize<List<Project>>(File.ReadAllText(paths.State)) ?? [];
        }
    }

    public Project? Get(string id) => All().FirstOrDefault(p => p.Id == id);

    public void Save(Project project)
    {
        lock (_gate)
        {
            var all = All();
            all.RemoveAll(p => p.Id == project.Id);
            all.Add(project);
            Write(all.OrderBy(p => p.CreatedAt).ToList());
        }
    }

    public void Remove(string id)
    {
        lock (_gate) { var all = All(); all.RemoveAll(p => p.Id == id); Write(all); }
    }

    private void Write(List<Project> all)
    {
        var tmp = paths.State + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(all, Json));
        File.Move(tmp, paths.State, true);
    }

    /// <summary>A folder-safe id from a name ("My Food Blog" becomes "my-food-blog", then "my-food-blog-2"…).</summary>
    public string NewId(string name)
    {
        var slug = Regex.Replace(name.ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-');
        if (slug.Length == 0 || !char.IsLetter(slug[0])) slug = "site-" + slug;
        if (slug.Length > 40) slug = slug[..40].TrimEnd('-');
        var taken = All().Select(p => p.Id).ToHashSet();
        var id = slug;
        for (var i = 2; taken.Contains(id) || Directory.Exists(paths.Project(id)); i++) id = $"{slug}-{i}";
        return id;
    }
}

/// <summary>
/// Where new sites come from: the latest Penrook release on GitHub (penrook-&lt;version&gt;.zip, checked against the
/// SHA-256 GitHub records for it), or PENROOK_PACKAGE (a local zip, for testing).
/// </summary>
public sealed class PenrookPackage(ServerPaths paths, Helper helper)
{
    public const string Repo = "dev-henen/penrook";
    private static readonly HttpClient Http = new() { DefaultRequestHeaders = { { "User-Agent", "penrook-server" }, { "Accept", "application/vnd.github+json" } } };

    /// <summary>The zip for new sites, and its version.</summary>
    public async Task<(string Zip, string Version)> GetAsync(IProgress<Progress>? progress = null, CancellationToken ct = default)
    {
        var local = Environment.GetEnvironmentVariable("PENROOK_PACKAGE");
        if (!string.IsNullOrEmpty(local)) return (local, Regex.Match(Path.GetFileName(local), @"\d+\.\d+\.\d+").Value);
        progress?.Report(new Progress("Finding the latest Penrook"));
        using var doc = JsonDocument.Parse(await Http.GetStringAsync($"https://api.github.com/repos/{Repo}/releases/latest", ct));
        var version = doc.RootElement.GetProperty("tag_name").GetString()!.TrimStart('v');
        var asset = doc.RootElement.GetProperty("assets").EnumerateArray()
            .FirstOrDefault(a => a.GetProperty("name").GetString() == $"penrook-{version}.zip");
        if (asset.ValueKind == JsonValueKind.Undefined) throw new InvalidOperationException($"The Penrook {version} release has no package.");
        var digest = asset.TryGetProperty("digest", out var d) ? d.GetString() ?? "" : "";
        if (!digest.StartsWith("sha256:")) throw new InvalidOperationException("The Penrook package has no checksum to check it against.");
        var zip = Path.Combine(paths.Downloads, $"penrook-{version}.zip");
        if (!File.Exists(zip))
            await helper.DownloadAsync(asset.GetProperty("browser_download_url").GetString()!, zip, digest[7..], progress, ct);
        return (zip, version);
    }
}
