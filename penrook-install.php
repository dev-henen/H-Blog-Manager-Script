<?php

/**
 * Penrook one-file installer.
 *
 * Upload this single file to an empty folder on your web server and open it in a
 * browser. It downloads the latest Penrook release from GitHub, checks it,
 * unpacks it into this folder, deletes itself and opens the Penrook installer.
 */

declare(strict_types=1);

const PENROOK_REPO = 'dev-henen/penrook';
const PENROOK_MIN_PHP = '8.1.0';

session_start();
header('Content-Type: text/html; charset=utf-8');
header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');

$dir = str_replace('\\', '/', __DIR__);
$self = basename(__FILE__);

/** @return array<string, array{ok:bool, detail:string}> */
function pi_checks(string $dir): array
{
    return [
        'PHP ' . PENROOK_MIN_PHP . ' or newer' => [
            'ok' => version_compare(PHP_VERSION, PENROOK_MIN_PHP, '>='),
            'detail' => 'This server runs PHP ' . PHP_VERSION . '.',
        ],
        'Zip support (ZipArchive)' => [
            'ok' => class_exists(ZipArchive::class),
            'detail' => 'Enable the PHP "zip" extension.',
        ],
        'Downloads (cURL or allow_url_fopen)' => [
            'ok' => function_exists('curl_init') || (bool) ini_get('allow_url_fopen'),
            'detail' => 'Enable the PHP "curl" extension.',
        ],
        'HTTPS (OpenSSL)' => [
            'ok' => extension_loaded('openssl'),
            'detail' => 'Enable the PHP "openssl" extension.',
        ],
        'Database driver (pdo_mysql or pdo_pgsql)' => [
            'ok' => extension_loaded('pdo_mysql') || extension_loaded('pdo_pgsql'),
            'detail' => 'Enable "pdo_mysql" (MySQL/MariaDB) or "pdo_pgsql" (PostgreSQL).',
        ],
        'mbstring and fileinfo' => [
            'ok' => extension_loaded('mbstring') && extension_loaded('fileinfo'),
            'detail' => 'Enable the PHP "mbstring" and "fileinfo" extensions.',
        ],
        'This folder is writable' => [
            'ok' => is_writable($dir),
            'detail' => 'Let PHP write to ' . $dir . '.',
        ],
    ];
}

/** Files already here that a Penrook package would overwrite. */
function pi_conflicts(string $dir): array
{
    $found = [];
    foreach (['index.php', '.htaccess', 'engines', 'shared', 'themes', 'config/config.php'] as $rel) {
        if (file_exists($dir . '/' . $rel)) {
            $found[] = $rel;
        }
    }
    return $found;
}

function pi_http(string $url, string $accept, int $timeout = 30, ?string $saveTo = null): string
{
    $headers = ['User-Agent: Penrook-Installer', 'Accept: ' . $accept];
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        $opts = [
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 5,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_CONNECTTIMEOUT => 15,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
        ];
        $fh = null;
        if ($saveTo !== null) {
            $fh = fopen($saveTo, 'wb');
            $opts[CURLOPT_FILE] = $fh;
        } else {
            $opts[CURLOPT_RETURNTRANSFER] = true;
        }
        curl_setopt_array($ch, $opts);
        $body = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $error = curl_error($ch);
        curl_close($ch);
        if ($fh) {
            fclose($fh);
        }
        if ($body === false) {
            throw new RuntimeException('Network error: ' . $error);
        }
    } else {
        $ctx = stream_context_create(['http' => [
            'header' => implode("\r\n", $headers), 'timeout' => $timeout, 'follow_location' => 1, 'ignore_errors' => true,
        ]]);
        $body = @file_get_contents($url, false, $ctx);
        $code = 0;
        foreach ($http_response_header ?? [] as $line) {
            if (preg_match('#^HTTP/\S+\s(\d{3})#', $line, $m)) {
                $code = (int) $m[1]; // the last status line wins (after redirects)
            }
        }
        if ($body === false) {
            throw new RuntimeException('Network error while contacting GitHub.');
        }
        if ($saveTo !== null) {
            file_put_contents($saveTo, $body);
        }
    }
    if ($code === 404) {
        throw new RuntimeException('No Penrook release was found on GitHub.');
    }
    if ($code >= 400) {
        throw new RuntimeException("GitHub responded with HTTP $code.");
    }
    return $saveTo !== null ? '' : (string) $body;
}

/** @return array{version:string, url:string, digest:string, size:int} */
function pi_latest(): array
{
    $data = json_decode(pi_http('https://api.github.com/repos/' . PENROOK_REPO . '/releases/latest', 'application/vnd.github+json'), true);
    if (!is_array($data) || empty($data['tag_name'])) {
        throw new RuntimeException('GitHub returned an unexpected answer.');
    }
    foreach ((array) ($data['assets'] ?? []) as $asset) {
        if (preg_match('/^penrook-.*\.zip$/i', (string) ($asset['name'] ?? ''))) {
            return [
                'version' => ltrim((string) $data['tag_name'], 'vV'),
                'url' => (string) $asset['browser_download_url'],
                'digest' => (string) ($asset['digest'] ?? ''),
                'size' => (int) ($asset['size'] ?? 0),
            ];
        }
    }
    throw new RuntimeException('The latest release has no Penrook package attached yet.');
}

/** Extract while refusing absolute paths and "../" entries. */
function pi_extract(ZipArchive $zip, string $dest): void
{
    for ($i = 0; $i < $zip->numFiles; $i++) {
        $raw = (string) $zip->getNameIndex($i);
        $name = str_replace('\\', '/', $raw);
        if ($name === '' || str_starts_with($name, '/') || preg_match('#(^|/)\.\.(/|$)#', $name) || preg_match('#^[a-z]:#i', $name)) {
            throw new RuntimeException("Unsafe path in the package: $name");
        }
        $target = $dest . '/' . $name;
        if (str_ends_with($name, '/')) {
            @mkdir($target, 0775, true);
            continue;
        }
        @mkdir(dirname($target), 0775, true);
        $in = $zip->getStream($raw);
        $out = @fopen($target, 'wb');
        if ($in === false || $out === false) {
            throw new RuntimeException("Could not unpack $name.");
        }
        stream_copy_to_stream($in, $out);
        fclose($in);
        fclose($out);
    }
}

function pi_root(string $dir): string
{
    if (is_file($dir . '/engines/php/src/Core/Application.php')) {
        return $dir;
    }
    foreach (glob($dir . '/*', GLOB_ONLYDIR) ?: [] as $sub) {
        if (is_file($sub . '/engines/php/src/Core/Application.php')) {
            return $sub;
        }
    }
    throw new RuntimeException('The download does not look like a Penrook package.');
}

/** Move everything in $from into $to (same filesystem, so rename is cheap). */
function pi_move(string $from, string $to): void
{
    foreach (scandir($from) ?: [] as $entry) {
        if ($entry === '.' || $entry === '..') {
            continue;
        }
        $src = $from . '/' . $entry;
        $dst = $to . '/' . $entry;
        if (is_dir($src) && is_dir($dst)) {
            pi_move($src, $dst); // e.g. an existing uploads/ folder
            @rmdir($src);
        } elseif (!@rename($src, $dst)) {
            throw new RuntimeException("Could not move $entry into place.");
        }
    }
}

function pi_rrmdir(string $dir): void
{
    if (!is_dir($dir)) {
        return;
    }
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($it as $f) {
        $f->isDir() ? @rmdir($f->getPathname()) : @unlink($f->getPathname());
    }
    @rmdir($dir);
}

function pi_e(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
}

$checks = pi_checks($dir);
$ready = !in_array(false, array_column($checks, 'ok'), true);
$conflicts = pi_conflicts($dir);
$error = null;
$_SESSION['pi_token'] ??= bin2hex(random_bytes(16));

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    try {
        if (!hash_equals($_SESSION['pi_token'], (string) ($_POST['token'] ?? ''))) {
            throw new RuntimeException('The form expired. Reload the page and try again.');
        }
        if (!$ready) {
            throw new RuntimeException('Fix the server requirements first.');
        }
        if ($conflicts !== []) {
            throw new RuntimeException('This folder already has a site in it.');
        }
        @set_time_limit(600);
        ignore_user_abort(true);

        $release = pi_latest();
        $work = $dir . '/.penrook-install-' . bin2hex(random_bytes(4));
        @mkdir($work, 0775, true);
        try {
            $zipFile = $work . '/package.zip';
            pi_http($release['url'], 'application/octet-stream', 600, $zipFile);
            if (preg_match('/^sha256:([a-f0-9]{64})$/i', $release['digest'], $m)
                && !hash_equals(strtolower($m[1]), (string) hash_file('sha256', $zipFile))) {
                throw new RuntimeException('Checksum mismatch: the download is damaged or was changed. Try again.');
            }
            $zip = new ZipArchive();
            if ($zip->open($zipFile) !== true) {
                throw new RuntimeException('The download is not a valid zip file.');
            }
            pi_extract($zip, $work . '/files');
            $zip->close();
            $root = pi_root($work . '/files');
            if (!is_file($root . '/engines/php/vendor/autoload.php')) {
                throw new RuntimeException('The package is incomplete (engines/php/vendor is missing).');
            }
            pi_move($root, $dir);
        } finally {
            pi_rrmdir($work);
        }
        @unlink(__FILE__);
        unset($_SESSION['pi_token']);
        $base = rtrim(str_replace('\\', '/', dirname((string) ($_SERVER['SCRIPT_NAME'] ?? '/'))), '/');
        header('Location: ' . $base . '/install', true, 303);
        exit;
    } catch (Throwable $e) {
        $error = $e->getMessage();
    }
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Install Penrook</title>
<style>
:root { color-scheme: light dark; --bg: #f6f6f6; --card: #fff; --text: #1a1a1a; --muted: #666; --accent: #16d8f5; --accent-ink: #0d1426; --bad: #b42318; --good: #1a7f37; }
@media (prefers-color-scheme: dark) { :root { --bg: #111; --card: #1b1b1b; --text: #eee; --muted: #999; --bad: #f97066; --good: #4ade80; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 560px; margin: 8vh auto; padding: 32px; background: var(--card); border-radius: 12px; }
h1 { margin: 0 0 4px; font-size: 22px; }
p.lead { margin: 0 0 24px; color: var(--muted); }
ul { list-style: none; padding: 0; margin: 0 0 24px; }
li { display: flex; gap: 10px; padding: 8px 0; align-items: flex-start; }
li svg { flex: none; margin-top: 3px; }
li small { display: block; color: var(--muted); }
.ok { color: var(--good); } .bad { color: var(--bad); }
.note { padding: 12px 14px; border-radius: 8px; background: color-mix(in srgb, var(--bad) 12%, transparent); margin: 0 0 20px; }
.btn { display: inline-flex; gap: 8px; align-items: center; border: 0; border-radius: 8px; padding: 11px 18px; font: inherit; font-weight: 600; background: var(--accent); color: var(--accent-ink); cursor: pointer; }
.btn[disabled] { opacity: .5; cursor: not-allowed; }
.btn.busy { opacity: .7; pointer-events: none; }
footer { margin-top: 20px; color: var(--muted); font-size: 13px; }
</style>
</head>
<body>
<main>
  <h1>Install Penrook</h1>
  <p class="lead">Downloads the latest release from GitHub into this folder, then opens the setup.</p>

  <?php if ($error !== null): ?>
    <p class="note" role="alert"><?= pi_e($error) ?></p>
  <?php endif; ?>
  <?php if ($conflicts !== []): ?>
    <p class="note">This folder already contains <?= pi_e(implode(', ', $conflicts)) ?>. Use an empty folder so nothing is overwritten.</p>
  <?php endif; ?>

  <ul>
    <?php foreach ($checks as $label => $c): ?>
      <li>
        <?php if ($c['ok']): ?>
          <svg class="ok" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-label="OK"><path d="M20 6 9 17l-5-5"/></svg>
        <?php else: ?>
          <svg class="bad" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-label="Missing"><path d="M18 6 6 18M6 6l12 12"/></svg>
        <?php endif; ?>
        <span><?= pi_e($label) ?><?php if (!$c['ok']): ?><small><?= pi_e($c['detail']) ?></small><?php endif; ?></span>
      </li>
    <?php endforeach; ?>
  </ul>

  <form method="post" onsubmit="var b=this.querySelector('button');b.classList.add('busy');b.lastChild.textContent=' Downloading…';">
    <input type="hidden" name="token" value="<?= pi_e($_SESSION['pi_token']) ?>">
    <button class="btn" type="submit"<?= $ready && $conflicts === [] ? '' : ' disabled' ?>>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>
      <span> Download and install</span>
    </button>
  </form>
  <footer>This file deletes itself when it is done. Source: github.com/<?= pi_e(PENROOK_REPO) ?></footer>
</main>
</body>
</html>
