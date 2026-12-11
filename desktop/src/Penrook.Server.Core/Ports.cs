using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace Penrook.Server;

/// <summary>Finding free local ports.</summary>
public static class Ports
{
    /// <summary>The first port from <paramref name="start"/> that nothing listens on and is not in <paramref name="taken"/>.</summary>
    public static int Free(int start, IEnumerable<int>? taken = null)
    {
        var used = IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Select(e => e.Port).ToHashSet();
        if (taken != null) used.UnionWith(taken);
        for (var p = start; p < 65000; p++)
        {
            if (used.Contains(p)) continue;
            if (CanBind(p)) return p;
        }
        throw new InvalidOperationException("No free port found.");
    }

    public static bool CanBind(int port)
    {
        try
        {
            var l = new TcpListener(IPAddress.Loopback, port);
            l.Start();
            l.Stop();
            return true;
        }
        catch (SocketException) { return false; }
    }
}
