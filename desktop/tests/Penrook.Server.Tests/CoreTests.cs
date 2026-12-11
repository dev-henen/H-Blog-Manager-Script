using Penrook.Server;

// The end-to-end tests start real servers: one at a time.
[assembly: CollectionBehavior(DisableTestParallelization = true)]

namespace Penrook.Server.Tests;

public class CatalogueTests
{
    [Fact]
    public void Every_component_has_a_checked_file_for_every_system()
    {
        var c = Catalogue.Load();
        foreach (var name in new[] { "php", "caddy", "postgres", "cloudflared" })
        {
            foreach (var rid in new[] { "win-x64", "win-arm64", "osx-x64", "osx-arm64", "linux-x64", "linux-arm64" })
            {
                var files = c.Files(name, rid);
                Assert.NotEmpty(files);
                Assert.All(files, f => Assert.Matches("^[0-9a-f]{64}$", f.Sha256));
                Assert.All(files, f => Assert.StartsWith("https://", f.Url));
            }
        }
    }

    [Fact]
    public void Free_ports_are_free()
    {
        var p = Ports.Free(20000);
        Assert.True(Ports.CanBind(p));
        Assert.NotEqual(p, Ports.Free(20000, [p]));
    }
}

/// <summary>
/// End-to-end checks that download and run the real runtimes. They need the network and take minutes, so they run
/// only with PENROOK_SERVER_E2E=1 (and PENROOK_HELPER pointing at a built penrook-helper).
/// </summary>
public sealed class E2eFactAttribute : FactAttribute
{
    public E2eFactAttribute()
    {
        if (Environment.GetEnvironmentVariable("PENROOK_SERVER_E2E") != "1") Skip = "Set PENROOK_SERVER_E2E=1 to run end-to-end tests.";
    }
}

public class PostgresTests
{
    [E2eFact]
    public async Task Database_starts_and_projects_get_their_own_database()
    {
        var paths = new ServerPaths(Path.Combine(E2e.Root, "pg"));
        var runtimes = new Runtimes(paths, Catalogue.Load(), new Helper());
        var pg = new Postgres(paths, runtimes);
        try
        {
            await pg.StartAsync();
            Assert.True(await pg.IsReadyAsync());
            await pg.DropDatabaseAsync("site_test", "site_test");
            await pg.CreateDatabaseAsync("site_test", "site_test", "pw-" + Postgres.Secret(8));
            var dump = Path.Combine(paths.Backups, "site_test.sql");
            await pg.DumpAsync("site_test", dump);
            Assert.True(File.Exists(dump));
            await pg.DropDatabaseAsync("site_test", "site_test");
        }
        finally { await pg.StopAsync(); }
        Assert.False(await pg.IsReadyAsync());
    }
}

internal static class E2e
{
    /// <summary>A data folder kept between runs (so runtimes are downloaded once): PENROOK_E2E_ROOT or the temp folder.</summary>
    public static string Root => Environment.GetEnvironmentVariable("PENROOK_E2E_ROOT") ?? Path.Combine(Path.GetTempPath(), "penrook-server-e2e");
}
