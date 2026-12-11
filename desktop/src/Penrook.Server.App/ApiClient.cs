using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Penrook.Server.App;

public sealed record SiteInfo(string Id, string Name, int Port, string LocalUrl, string DashboardUrl, bool Running, bool StartOnBoot,
    string? Domain, bool Tunnel, string? TunnelUrl, bool TunnelRunning, string PenrookVersion, DateTime CreatedAt, string Database, string Folder);

public sealed record JobInfo(string Id, string Kind, string? ProjectId, string Step, long Done, long Total, string State, string? Error, JsonElement? Result);

public sealed record RuntimeInfo(string Version, bool Installed);
public sealed record ProcessInfo(string Name, bool Running, int? Pid, int Restarts, DateTime? StartedAt, string? LastExit);
public sealed record DatabaseInfo(bool Ready, int Port);
public sealed record ResourcesInfo(long FreeDisk, long TotalDisk, long FreeMemory, long TotalMemory, List<string> Warnings);
public sealed record StatusInfo(string Version, string Rid, string DataFolder, DatabaseInfo Database, List<ProcessInfo> Processes,
    Dictionary<string, RuntimeInfo> Runtimes, ResourcesInfo Resources);
public sealed record BackupInfo(string File, string Name, long Size, DateTime Created);

/// <summary>
/// The background service's local API (http://127.0.0.1:47800, or PENROOK_SERVER_PORT), with the token from its data
/// folder. "Not running" is an ordinary state here, not an error.
/// </summary>
public sealed class ApiClient
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };
    private readonly HttpClient _http;
    private readonly ServerPaths _paths;

    public ApiClient()
    {
        _paths = new ServerPaths();
        var port = int.TryParse(Environment.GetEnvironmentVariable("PENROOK_SERVER_PORT"), out var p) ? p : 47800;
        _http = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}/api/"), Timeout = TimeSpan.FromSeconds(60) };
    }

    public string DataFolder => _paths.Root;

    private void Authorize()
    {
        if (_http.DefaultRequestHeaders.Authorization != null) return;
        if (File.Exists(_paths.ApiToken))
            _http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", File.ReadAllText(_paths.ApiToken).Trim());
    }

    private async Task<T?> Send<T>(HttpMethod method, string path, object? body = null)
    {
        Authorize();
        using var req = new HttpRequestMessage(method, path);
        if (body != null) req.Content = JsonContent.Create(body, options: Json);
        using var res = await _http.SendAsync(req);
        if (!res.IsSuccessStatusCode)
        {
            string message;
            try { message = (await res.Content.ReadFromJsonAsync<JsonElement>(Json)).GetProperty("error").GetString() ?? res.ReasonPhrase ?? "Error"; }
            catch { message = $"{(int)res.StatusCode} {res.ReasonPhrase}"; }
            if (res.StatusCode == System.Net.HttpStatusCode.Unauthorized) _http.DefaultRequestHeaders.Authorization = null;
            throw new ApiException(message);
        }
        return res.Content.Headers.ContentLength == 0 ? default : await res.Content.ReadFromJsonAsync<T>(Json);
    }

    /// <summary>Status, or null when the background service does not answer.</summary>
    public async Task<StatusInfo?> StatusAsync()
    {
        try { return await Send<StatusInfo>(HttpMethod.Get, "status"); }
        catch (HttpRequestException) { return null; }
        catch (TaskCanceledException) { return null; }
    }

    public async Task<List<SiteInfo>> SitesAsync() => await Send<List<SiteInfo>>(HttpMethod.Get, "projects") ?? [];
    public Task<JobInfo?> CreateAsync(object answers) => Send<JobInfo>(HttpMethod.Post, "projects", answers);
    public Task<JobInfo?> JobAsync(string id) => Send<JobInfo>(HttpMethod.Get, $"jobs/{id}");
    public Task<SiteInfo?> StartAsync(string id) => Send<SiteInfo>(HttpMethod.Post, $"projects/{id}/start");
    public Task<SiteInfo?> StopAsync(string id) => Send<SiteInfo>(HttpMethod.Post, $"projects/{id}/stop");
    public Task<SiteInfo?> ChangeAsync(string id, object changes) => Send<SiteInfo>(HttpMethod.Patch, $"projects/{id}", changes);
    public Task<JobInfo?> BackupAsync(string id) => Send<JobInfo>(HttpMethod.Post, $"projects/{id}/backup");
    public async Task<List<BackupInfo>> BackupsAsync(string id) => await Send<List<BackupInfo>>(HttpMethod.Get, $"projects/{id}/backups") ?? [];
    public Task<JobInfo?> RestoreAsync(string id, string file) => Send<JobInfo>(HttpMethod.Post, $"projects/{id}/restore", new { file });
    public Task<JobInfo?> DeleteAsync(string id, bool backup) => Send<JobInfo>(HttpMethod.Delete, $"projects/{id}?backup={(backup ? "true" : "false")}");

    /// <summary>Follow a job until it ends, reporting each step.</summary>
    public async Task<JobInfo> WaitAsync(JobInfo job, Action<JobInfo> onStep)
    {
        var j = job;
        while (j.State == "running")
        {
            onStep(j);
            await Task.Delay(700);
            j = await JobAsync(j.Id) ?? j;
        }
        onStep(j);
        return j;
    }
}

public sealed class ApiException(string message) : Exception(message);
