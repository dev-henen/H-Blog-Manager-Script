<?php

/**
 * Webhook notify: an example Penrook plugin.
 *
 * Listens to hooks and POSTs a small JSON document to the URL set in
 * Appearance > Plugins > Webhook notify > Settings:
 *
 *   {"event": "post.published", "site": {"name": "...", "url": "..."},
 *    "data": {...}, "sent_at": "2026-12-07T10:00:00+00:00"}
 *
 * Requests are sent once the page has been delivered (at shutdown), with a
 * short timeout, so a slow receiver never slows the dashboard down much.
 * Failures are written to the PHP error log and otherwise ignored.
 */

declare(strict_types=1);

use App\Core\Application;

if (!function_exists('webhook_notify_post')) {
    /** @param list<string> $headers */
    function webhook_notify_post(string $url, string $body, array $headers): void
    {
        if (!preg_match('#^https?://#i', $url)) {
            return;
        }
        if (function_exists('curl_init')) {
            $ch = curl_init($url);
            curl_setopt_array($ch, [
                CURLOPT_POST => true,
                CURLOPT_POSTFIELDS => $body,
                CURLOPT_HTTPHEADER => $headers,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => 5,
                CURLOPT_CONNECTTIMEOUT => 3,
                CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            ]);
            $ok = curl_exec($ch);
            $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            $error = curl_error($ch);
            curl_close($ch);
        } else {
            $ctx = stream_context_create(['http' => [
                'method' => 'POST', 'header' => implode("\r\n", $headers), 'content' => $body, 'timeout' => 5, 'ignore_errors' => true,
            ]]);
            $ok = @file_get_contents($url, false, $ctx);
            $code = 0;
            if (isset($http_response_header[0]) && preg_match('#\s(\d{3})\s#', $http_response_header[0], $m)) {
                $code = (int) $m[1];
            }
            $error = 'request failed';
        }
        if ($ok === false || $code >= 400) {
            error_log('[penrook] webhook-notify: ' . ($ok === false ? $error : "HTTP $code") . " from $url");
        }
    }
}

return function (Application $app): void {
    $setting = fn (string $key, mixed $default = null) => $app->setting('plugin.webhook-notify.' . $key, $default);
    if (trim((string) $setting('url', '')) === '') {
        return;
    }

    $absolute = function (?string $path) use ($app): ?string {
        if ($path === null || $path === '') {
            return null;
        }
        try {
            return $app->url($path);
        } catch (\Throwable) {
            return $path; // no request (CLI) and no site URL set
        }
    };

    // Collected during the request, sent together at shutdown.
    $queue = [];
    $registered = false;
    $send = function (string $event, array $data) use (&$queue, &$registered, $app, $setting): void {
        $queue[] = ['event' => $event, 'data' => $data];
        if ($registered) {
            return;
        }
        $registered = true;
        register_shutdown_function(function () use (&$queue, $app, $setting): void {
            $url = (string) $setting('url', '');
            $secret = (string) $setting('secret', '');
            foreach ($queue as $item) {
                $body = (string) json_encode([
                    'event' => $item['event'],
                    'site' => ['name' => (string) $app->setting('site.name', ''), 'url' => (string) $app->setting('site.url', '')],
                    'data' => $item['data'],
                    'sent_at' => gmdate('c'),
                ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
                $headers = [
                    'Content-Type: application/json',
                    'User-Agent: Penrook-Webhook/1.0',
                    'X-Penrook-Event: ' . $item['event'],
                ];
                if ($secret !== '') {
                    $headers[] = 'X-Penrook-Signature: sha256=' . hash_hmac('sha256', $body, $secret);
                }
                webhook_notify_post($url, $body, $headers);
            }
        });
    };

    if ($setting('post_published', true)) {
        $app->hooks()->on('post.published', function (array $post) use ($send, $absolute): void {
            $send('post.published', [
                'id' => (int) ($post['id'] ?? 0),
                'title' => (string) ($post['title'] ?? ''),
                'slug' => (string) ($post['slug'] ?? ''),
                'url' => $absolute('/read/' . ($post['slug'] ?? '')),
                'published_at' => $post['published_at'] ?? null,
            ]);
        });
    }

    if ($setting('item_published', true)) {
        $app->hooks()->on('feature_item.saved', function (array $row, array $collection) use ($send, $absolute): void {
            if (($row['status'] ?? '') !== 'published') {
                return;
            }
            $send('item.published', [
                'id' => (int) ($row['id'] ?? 0),
                'collection' => (string) ($collection['full_id'] ?? ''),
                'title' => (string) ($row['title'] ?? ''),
                'slug' => (string) ($row['slug'] ?? ''),
                'url' => $collection['route'] !== null ? $absolute($collection['route'] . '/' . ($row['slug'] ?? '')) : null,
                'published_at' => $row['published_at'] ?? null,
            ]);
        });
    }

    if ($setting('subscriber_added', false)) {
        $app->hooks()->on('subscriber.added', function (string $email) use ($send): void {
            $send('subscriber.added', ['email' => $email]);
        });
    }
};
