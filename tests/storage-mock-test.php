<?php

/**
 * Cloudinary and Bunny Storage drivers against a local mock of their APIs
 * (tests/mocks/storage-mock.php). No accounts needed; checks URLs, auth headers,
 * Cloudinary signatures, uploads, deletes and error handling.
 *
 *   php tests/storage-mock-test.php      (starts and stops the mock on 127.0.0.1:8010)
 */

declare(strict_types=1);

$root = dirname(__DIR__);
require $root . '/engines/php/vendor/autoload.php';

use App\Services\Media\BunnyStorage;
use App\Services\Media\CloudinaryStorage;

$port = 8010;
$base = "http://127.0.0.1:$port";
$store = sys_get_temp_dir() . '/penrook-storage-mock';
$rrm = function (string $dir) use (&$rrm): void {
    foreach (glob($dir . '/{,.}[!.,!..]*', GLOB_BRACE) ?: [] as $f) {
        is_dir($f) ? $rrm($f) : unlink($f);
    }
    @rmdir($dir);
};
$rrm($store);

$server = proc_open(
    [PHP_BINARY, '-S', "127.0.0.1:$port", $root . '/tests/mocks/storage-mock.php'],
    [['pipe', 'r'], ['file', PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null', 'w'], ['file', PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null', 'w']],
    $pipes
);
for ($i = 0; $i < 50 && @fsockopen('127.0.0.1', $port) === false; $i++) {
    usleep(100000);
}

$pass = 0;
$fail = 0;
$check = function (string $name, bool $ok, string $detail = '') use (&$pass, &$fail): void {
    $ok ? $pass++ : $fail++;
    printf("  %s %-46s %s\n", $ok ? 'ok  ' : 'FAIL', $name, $ok ? '' : $detail);
};
$throws = function (callable $fn): string {
    try {
        $fn();
        return '';
    } catch (Throwable $e) {
        return $e->getMessage();
    } finally {
        clearstatcache(); // the mock changed files behind PHP's stat cache
    }
};
$lastCall = fn () => json_decode((string) (array_slice(file($store . '/calls.log') ?: [''], -1)[0]), true);

$img = tempnam(sys_get_temp_dir(), 'pk') . '.png';
file_put_contents($img, base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='));
$pdf = tempnam(sys_get_temp_dir(), 'pk') . '.pdf';
file_put_contents($pdf, "%PDF-1.4\n% test\n");

try {
    // ---- Cloudinary ---------------------------------------------------------
    $cfg = ['cloud_name' => 'demo-cloud', 'api_key' => '123456789012345', 'api_secret' => 'mock-cloud-secret', 'folder' => 'site', 'api_base' => $base];
    $c = new CloudinaryStorage($cfg);

    $err = $throws(fn () => $c->put($img, '2026/12/photo one.png', 'image/png'));
    $call = $lastCall();
    $check('cloudinary: image upload accepted', $err === '', $err);
    $check('cloudinary: image endpoint + public id', ($call['path'] ?? '') === '/v1_1/demo-cloud/image/upload'
        && ($call['post']['public_id'] ?? '') === 'site/2026/12/photo one', json_encode($call));
    $check('cloudinary: file sent as multipart', ($call['files']['file']['size'] ?? 0) === filesize($img), json_encode($call['files'] ?? null));
    $check('cloudinary: stored', is_file("$store/cloudinary/image/site__2026__12__photo one"));
    $check('cloudinary: image URL', $c->url('2026/12/photo one.png') === 'https://res.cloudinary.com/demo-cloud/image/upload/f_auto,q_auto/site/2026/12/photo%20one.png', $c->url('2026/12/photo one.png'));

    $err = $throws(fn () => $c->put($pdf, 'docs/manual.pdf', 'application/pdf'));
    $call = $lastCall();
    $check('cloudinary: raw upload keeps extension', $err === '' && ($call['path'] ?? '') === '/v1_1/demo-cloud/raw/upload'
        && ($call['post']['public_id'] ?? '') === 'site/docs/manual.pdf', $err . json_encode($call));
    $check('cloudinary: raw URL', $c->url('docs/manual.pdf') === 'https://res.cloudinary.com/demo-cloud/raw/upload/site/docs/manual.pdf', $c->url('docs/manual.pdf'));
    $check('cloudinary: audio is a video resource', str_contains($c->url('a/song.mp3'), '/video/upload/site/a/song.mp3'), $c->url('a/song.mp3'));

    $err = $throws(fn () => $c->delete('2026/12/photo one.png'));
    $call = $lastCall();
    $check('cloudinary: delete (destroy, signed)', $err === '' && ($call['path'] ?? '') === '/v1_1/demo-cloud/image/destroy'
        && !is_file("$store/cloudinary/image/site__2026__12__photo one"), $err . json_encode($call));
    $check('cloudinary: delete of missing file is fine', $throws(fn () => $c->delete('nope.png')) === '');

    $bad = new CloudinaryStorage(['api_secret' => 'wrong'] + $cfg);
    $err = $throws(fn () => $bad->put($img, 'x.png', 'image/png'));
    $check('cloudinary: wrong secret reported', str_starts_with($err, 'Cloudinary: Invalid Signature'), $err);
    $bad = new CloudinaryStorage(['api_key' => '999'] + $cfg);
    $err = $throws(fn () => $bad->put($img, 'x.png', 'image/png'));
    $check('cloudinary: wrong key reported', str_starts_with($err, 'Cloudinary: Unknown API key'), $err);
    $err = $throws(fn () => new CloudinaryStorage(['api_secret' => ''] + $cfg));
    $check('cloudinary: missing secret refused', $err !== '', $err);

    // ---- Bunny Storage ------------------------------------------------------
    $cfg = ['zone' => 'demo-zone', 'key' => 'mock-zone-password', 'region' => 'ny', 'public_url' => 'https://demo.b-cdn.net/', 'prefix' => 'site', 'endpoint' => $base];
    $b = new BunnyStorage($cfg);

    $err = $throws(fn () => $b->put($img, '2026/12/photo one.png', 'image/png'));
    $call = $lastCall();
    $check('bunny: upload accepted (201)', $err === '', $err);
    $check('bunny: PUT path and AccessKey header', ($call['method'] ?? '') === 'PUT' && ($call['path'] ?? '') === '/demo-zone/site/2026/12/photo one.png'
        && ($call['headers']['HTTP_ACCESSKEY'] ?? '') === 'mock-zone-password', json_encode($call));
    $check('bunny: file content stored', @file_get_contents("$store/bunny/site/2026/12/photo one.png") === file_get_contents($img));
    $check('bunny: public URL', $b->url('2026/12/photo one.png') === 'https://demo.b-cdn.net/site/2026/12/photo%20one.png', $b->url('2026/12/photo one.png'));

    $err = $throws(fn () => $b->delete('2026/12/photo one.png'));
    $check('bunny: delete', $err === '' && !is_file("$store/bunny/site/2026/12/photo one.png"), $err);
    $check('bunny: delete of missing file is fine (404)', $throws(fn () => $b->delete('nope.png')) === '');

    $bad = new BunnyStorage(['key' => 'wrong'] + $cfg);
    $err = $throws(fn () => $bad->put($img, 'x.png', 'image/png'));
    $check('bunny: wrong password reported', $err === 'Bunny Storage: Unauthorized', $err);
    $bad = new BunnyStorage(['zone' => 'other'] + $cfg);
    $err = $throws(fn () => $bad->put($img, 'x.png', 'image/png'));
    $check('bunny: unknown zone reported', $err === 'Bunny Storage: Storage zone not found', $err);
    $err = $throws(fn () => new BunnyStorage(['public_url' => ''] + $cfg));
    $check('bunny: missing pull zone refused', $err !== '', $err);
} finally {
    @unlink($img);
    @unlink($pdf);
    proc_terminate($server);
    proc_close($server);
    $rrm($store);
}

echo "passed=$pass failed=$fail\n";
exit($fail ? 1 : 0);
