# Penrook Server

Penrook Server runs Penrook sites on your own computer or server, without setting anything up by hand. It brings the
database, PHP and the web server, keeps them running, starts with the computer, and can put a site online with a free
address. One computer can run several sites; each has its own folder, database and address.

## Installing

Download it from the [releases](https://github.com/dev-henen/penrook/releases) (look for "Penrook Server"):

- **Windows:** run `penrook-server-windows-x64.msi`. Penrook Server is installed in Program Files and starts with the
  computer.
- **macOS:** unzip `penrook-server-osx-arm64.zip` (Apple silicon) or `penrook-server-osx-x64.zip` (Intel), move
  *Penrook Server* to Applications and open it. It starts its background service when it opens.
- **Linux:** run `curl -fsSL <release>/penrook-server-install.sh | sudo sh`, then sign out and in again and open
  *Penrook Server* from the applications menu. On a server without a desktop, the same command sets up the service.

The installers are not code-signed yet: Windows may warn before running it ("More info", then "Run anyway"), and on
macOS right-click the app and choose Open the first time.

## Your sites

**New site** asks for the site's name, your name, email and password (to sign in to the site's dashboard) and what the
site is for. Penrook Server then downloads what it needs the first time (PHP, the web server and the database, about
150 MB), makes the site's database, installs Penrook and opens it at an address such as `http://localhost:8100`.

For each site:

- **Open site** and **Dashboard** open it in your browser.
- **Stop** and **Start**: a stopped site answers with a short notice.
- **Put online** gives it a public `https://…trycloudflare.com` address through a Cloudflare tunnel, without opening
  ports on your router and without an account. The address changes when the tunnel restarts.
- **Back up** saves the site's database and files (not caches) into one file; **Restore** puts the site back as it was
  in a backup (a backup of now is made first).
- **Delete** removes the site, its files and its database, after an optional last backup.

The **Server** page shows the database, the programs Penrook Server uses and their versions, what is running, and the
free disk space and memory, with a warning when they run low.

## Where things are

| | Windows | macOS | Linux |
|---|---|---|---|
| The app and service | Program Files\Penrook Server | Penrook Server.app | /opt/penrook-server |
| Sites, databases, backups | %ProgramData%\Penrook Server | ~/Library/Application Support/Penrook Server | /var/lib/penrook-server |

Removing Penrook Server keeps that data folder; delete it as well to remove the sites.

## How it works

The background service (`penrook-server`) runs a PostgreSQL database for all sites (each site has its own database and
user), a pool of PHP workers, and the Caddy web server in front of them; it restarts any of them that stops. The app
talks to the service on this computer only. Runtimes are downloaded from their publishers and checked against pinned
checksums before use. Penrook's background jobs run every five minutes for each running site.
