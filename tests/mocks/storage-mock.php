<?php

/**
 * Local stand-in for the Cloudinary Upload API and Bunny Storage API, used by
 * tests/storage-mock-test.php. Run: php -S 127.0.0.1:8010 tests/mocks/storage-mock.php
 *
 * It checks requests the way the real services document them:
 *  - Cloudinary (https://cloudinary.com/documentation/authentication_signatures):
 *    POST /v1_1/<cloud>/<image|video|raw>/<upload|destroy>, multipart or form fields,
 *    api_key + timestamp + signature, where signature = SHA-1 hex of all other
 *    parameters except file, cloud_name, resource_type and api_key, sorted by name,
 *    joined as "a=1&b=2", followed by the API secret. Timestamps older than an hour fail.
 *  - Bunny (https://docs.bunny.net/reference/storage-api): PUT/DELETE
 *    /<zone>/<path> with the zone password in the AccessKey header; PUT returns 201.
 *
 * Uploaded files are kept in the system temp folder (penrook-storage-mock/).
 */

declare(strict_types=1);

const CLOUD = 'demo-cloud';
const CLOUD_KEY = '123456789012345';
const CLOUD_SECRET = 'mock-cloud-secret';
const ZONE = 'demo-zone';
const ZONE_KEY = 'mock-zone-password';

$store = sys_get_temp_dir() . '/penrook-storage-mock';
@mkdir($store, 0777, true);
$method = $_SERVER['REQUEST_METHOD'];
$path = rawurldecode((string) parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH));

function reply(int $status, array $body): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    echo json_encode($body, JSON_UNESCAPED_SLASHES);
}

// Log every call so the test can inspect what was sent.
file_put_contents($store . '/calls.log', json_encode([
    'method' => $method, 'path' => $path,
    'headers' => array_filter($_SERVER, fn ($k) => str_starts_with($k, 'HTTP_') || $k === 'CONTENT_TYPE', ARRAY_FILTER_USE_KEY),
    'post' => $_POST, 'files' => array_map(fn ($f) => ['name' => $f['name'], 'type' => $f['type'], 'size' => $f['size']], $_FILES),
]) . "\n", FILE_APPEND);

// ---- Cloudinary ----------------------------------------------------------
if (preg_match('#^/v1_1/([^/]+)/(image|video|raw)/(upload|destroy)$#', $path, $m)) {
    [, $cloud, $type, $action] = $m;
    if ($method !== 'POST') {
        reply(405, ['error' => ['message' => 'Method not allowed']]);
        return;
    }
    if ($cloud !== CLOUD) {
        reply(404, ['error' => ['message' => 'Invalid cloud_name ' . $cloud]]);
        return;
    }
    $p = $_POST;
    if (($p['api_key'] ?? '') !== CLOUD_KEY) {
        reply(401, ['error' => ['message' => 'Unknown API key ' . ($p['api_key'] ?? '')]]);
        return;
    }
    $ts = (int) ($p['timestamp'] ?? 0);
    if ($ts < time() - 3600 || $ts > time() + 3600) {
        reply(401, ['error' => ['message' => 'Stale request - reported time is ' . $ts]]);
        return;
    }
    $signed = $p;
    unset($signed['file'], $signed['cloud_name'], $signed['resource_type'], $signed['api_key'], $signed['signature']);
    ksort($signed);
    $toSign = implode('&', array_map(fn ($k, $v) => "$k=$v", array_keys($signed), $signed));
    if (!hash_equals(sha1($toSign . CLOUD_SECRET), (string) ($p['signature'] ?? ''))) {
        reply(401, ['error' => ['message' => "Invalid Signature. String to sign - '$toSign'."]]);
        return;
    }
    $publicId = (string) ($p['public_id'] ?? '');
    $file = $store . '/cloudinary/' . $type . '/' . str_replace('/', '__', $publicId);
    if ($action === 'upload') {
        if (!isset($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK) {
            reply(400, ['error' => ['message' => 'Missing required parameter - file']]);
            return;
        }
        @mkdir(dirname($file), 0777, true);
        move_uploaded_file($_FILES['file']['tmp_name'], $file);
        reply(200, [
            'public_id' => $publicId, 'resource_type' => $type, 'bytes' => filesize($file),
            'secure_url' => "https://res.cloudinary.com/$cloud/$type/upload/v1/$publicId",
        ]);
        return;
    }
    $existed = is_file($file);
    @unlink($file);
    reply(200, ['result' => $existed ? 'ok' : 'not found']);
    return;
}

// ---- Bunny Storage -------------------------------------------------------
if (preg_match('#^/([^/]+)/(.+)$#', $path, $m)) {
    [, $zone, $key] = $m;
    if ($zone !== ZONE) {
        reply(404, ['HttpCode' => 404, 'Message' => 'Storage zone not found']);
        return;
    }
    if (($_SERVER['HTTP_ACCESSKEY'] ?? '') !== ZONE_KEY) {
        reply(401, ['HttpCode' => 401, 'Message' => 'Unauthorized']);
        return;
    }
    $file = $store . '/bunny/' . $key;
    if ($method === 'PUT') {
        @mkdir(dirname($file), 0777, true);
        file_put_contents($file, file_get_contents('php://input'));
        reply(201, ['HttpCode' => 201, 'Message' => 'File uploaded.']);
        return;
    }
    if ($method === 'DELETE') {
        if (!is_file($file)) {
            reply(404, ['HttpCode' => 404, 'Message' => 'Object Not Found']);
            return;
        }
        unlink($file);
        reply(200, ['HttpCode' => 200, 'Message' => 'File deleted successfuly.']);
        return;
    }
    if ($method === 'GET' && is_file($file)) {
        header('Content-Type: application/octet-stream');
        readfile($file);
        return;
    }
    reply(404, ['HttpCode' => 404, 'Message' => 'Object Not Found']);
    return;
}

reply(404, ['error' => 'unknown endpoint']);
