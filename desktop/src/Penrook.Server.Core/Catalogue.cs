using System.Text.Json;
using System.Text.Json.Serialization;

namespace Penrook.Server;

/// <summary>One file to fetch for a component: where from, its checksum, and how to unpack it.</summary>
public sealed record CatalogueFile(
    [property: JsonPropertyName("url")] string Url,
    [property: JsonPropertyName("sha256")] string Sha256,
    [property: JsonPropertyName("into")] string Into = "",
    [property: JsonPropertyName("strip")] int Strip = 0,
    [property: JsonPropertyName("saveAs")] string? SaveAs = null);

public sealed record CatalogueComponent(
    [property: JsonPropertyName("version")] string Version,
    [property: JsonPropertyName("platforms")] Dictionary<string, List<CatalogueFile>> Platforms);

/// <summary>The pinned runtimes (catalogue.json, made by desktop/tools/update-catalogue.mjs).</summary>
public sealed class Catalogue
{
    [JsonPropertyName("components")]
    public Dictionary<string, CatalogueComponent> Components { get; init; } = new();

    public static Catalogue Load()
    {
        using var s = typeof(Catalogue).Assembly.GetManifestResourceStream("catalogue.json")
            ?? throw new InvalidOperationException("catalogue.json is missing from the build.");
        return JsonSerializer.Deserialize<Catalogue>(s) ?? throw new InvalidOperationException("catalogue.json is empty.");
    }

    public CatalogueComponent Get(string name) =>
        Components.TryGetValue(name, out var c) ? c : throw new KeyNotFoundException($"No component \"{name}\" in the catalogue.");

    /// <summary>The files of a component for this (or another) system.</summary>
    public IReadOnlyList<CatalogueFile> Files(string name, string? rid = null)
    {
        var c = Get(name);
        rid ??= Platform.Rid;
        return c.Platforms.TryGetValue(rid, out var files) ? files
            : throw new PlatformNotSupportedException($"{name} has no build for {rid}.");
    }
}
