using System.Net;

namespace Penrook.Server.Tests;

public class ProjectTests
{
    [Fact]
    public void Project_ids_are_folder_safe_and_unique()
    {
        var paths = new ServerPaths(Path.Combine(Path.GetTempPath(), "penrook-ids-" + Guid.NewGuid().ToString("n")[..6]));
        var store = new ProjectStore(paths);
        Assert.Equal("my-food-blog", store.NewId("My Food Blog!"));
        Assert.Equal("site-2026", store.NewId("2026"));
        store.Save(new Project { Id = "my-food-blog", Name = "x", Port = 8100, Database = "pk_x", DbUser = "pk_x", DbPassword = "p" });
        Assert.Equal("my-food-blog-2", store.NewId("My food blog"));
    }

    [Fact]
    public void New_project_answers_are_checked()
    {
        Assert.NotNull(ServerCore.Validate(new NewProject("", "A", "a@example.com", "longenough")));
        Assert.NotNull(ServerCore.Validate(new NewProject("Site", "A", "not-an-email", "longenough")));
        Assert.NotNull(ServerCore.Validate(new NewProject("Site", "A", "a@example.com", "short")));
        Assert.NotNull(ServerCore.Validate(new NewProject("Site", "A", "a@example.com", "longenough", Domain: "not a domain")));
        Assert.Null(ServerCore.Validate(new NewProject("Site", "A", "a@example.com", "longenough", Domain: "example.com")));
    }

    [Fact]
    public void Caddy_config_serves_running_projects_and_blocks_private_folders()
    {
        var paths = new ServerPaths(Path.Combine(Path.GetTempPath(), "penrook-caddy-" + Guid.NewGuid().ToString("n")[..6]));
        var caddy = new Caddy(paths, null!, null!);
        var running = new Project { Id = "a", Name = "A", Port = 8100, Database = "d", DbUser = "u", DbPassword = "p", Domain = "example.com" };
        var stopped = new Project { Id = "b", Name = "B", Port = 8101, Database = "d", DbUser = "u", DbPassword = "p", Running = false };
        var cfg = caddy.Config([running, stopped], ["127.0.0.1:9100", "127.0.0.1:9101"]);
        Assert.Contains("http://:8100 {", cfg);
        Assert.Contains("php_fastcgi 127.0.0.1:9100 127.0.0.1:9101", cfg);
        Assert.Contains("(config|engines|shared|storage|docs|desktop|node_modules|\\.git)", cfg);
        Assert.Contains("example.com, www.example.com {", cfg);
        Assert.Contains("This site is stopped", cfg);
    }

    /// <summary>The whole path: runtimes, database, PHP, web server, a Penrook site, backup, stop, start, delete.</summary>
    [E2eFact]
    public async Task A_new_project_is_a_working_site()
    {
        var paths = new ServerPaths(Path.Combine(E2e.Root, "server"));
        await using var core = new ServerCore(paths);
        var progress = new Progress<Progress>(p => Console.WriteLine($"{p.Step} {p.Done}/{p.Total}"));
        var project = await core.CreateProjectAsync(new NewProject("End to end", "Admin", "admin@example.com", "E2e-Password-1", ["blog", "events"]), progress);
        try
        {
            using var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = true });
            var home = await http.GetAsync(project.LocalUrl + "/");
            Assert.Equal(HttpStatusCode.OK, home.StatusCode);
            Assert.Contains("End to end", await home.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync(project.LocalUrl + "/config/config.php")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync(project.LocalUrl + "/engines/php/bin/penrook")).StatusCode);

            // Sign in as the admin.
            await http.GetAsync(project.LocalUrl + "/login");
            var login = new HttpRequestMessage(HttpMethod.Post, project.LocalUrl + "/login")
            {
                Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["email"] = "admin@example.com", ["password"] = "E2e-Password-1", ["login"] = "1" }),
            };
            login.Headers.Add("Origin", project.LocalUrl);
            var signedIn = await http.SendAsync(login);
            Assert.Equal(HttpStatusCode.Found, signedIn.StatusCode);
            Assert.EndsWith("/dashboard", signedIn.Headers.Location?.ToString());

            var backup = await core.BackupAsync(project.Id);
            Assert.True(new FileInfo(backup).Length > 100_000);

            await core.SetRunningAsync(project.Id, false);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, (await http.GetAsync(project.LocalUrl + "/")).StatusCode);
            await core.SetRunningAsync(project.Id, true);
            Assert.Equal(HttpStatusCode.OK, (await http.GetAsync(project.LocalUrl + "/")).StatusCode);
        }
        finally
        {
            await core.DeleteProjectAsync(project.Id);
        }
        Assert.False(Directory.Exists(paths.Project(project.Id)));
    }
}
