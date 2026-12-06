<?php

declare(strict_types=1);

namespace App\Services\Media;

use App\Core\Application;

/**
 * Rewrites links to files in the local uploads/ folder when the public site
 * is rendered, so they are served by a CDN or an image service:
 *
 *   cdn         https://cdn.example.com/uploads/2026/12/a.jpg   (any pull CDN: Cloudflare, BunnyCDN, KeyCDN, CloudFront…)
 *   cloudinary  https://res.cloudinary.com/<cloud>/image/fetch/f_auto,q_auto/https://site/uploads/…
 *   imgix       https://<source>.imgix.net/2026/12/a.jpg?auto=format,compress   (Web Folder source → site/uploads/)
 *   imagekit    https://ik.imagekit.io/<id>/2026/12/a.jpg   (origin → site/uploads/)
 *   cloudflare  /cdn-cgi/image/format=auto,quality=85/uploads/…   (Cloudflare Image Resizing on the site's own zone)
 *
 * Image services only receive images; other files keep their normal URL.
 * Files already stored in the cloud (S3, Cloudinary) have absolute URLs and
 * are left alone. Only public output is rewritten: never stored content.
 */
final class Delivery
{
    public const PROVIDERS = ['none', 'cdn', 'cloudinary', 'imgix', 'imagekit', 'cloudflare'];
    private const IMAGE = '/\.(jpe?g|png|gif|webp|avif)$/i';

    private ?string $provider = null;

    public function __construct(private readonly Application $app)
    {
    }

    public function enabled(): bool
    {
        return $this->provider() !== 'none';
    }

    /** Rewrite every local uploads URL in a string (HTML, JSON value or a bare URL). */
    public function rewrite(string $text): string
    {
        if (!$this->enabled() || !str_contains($text, '/uploads/')) {
            return $text;
        }
        $site = preg_quote(rtrim($this->app->url('/'), '/'), '#');
        return (string) preg_replace_callback(
            '#(?<![\w/.-])(?:' . $site . ')?/uploads/([A-Za-z0-9_./%-]+)#',
            fn (array $m) => str_contains($m[1], '..') ? $m[0] : $this->url($m[1]),
            $text
        );
    }

    /** Delivery URL for a path inside uploads/. */
    public function url(string $path): string
    {
        $isImage = (bool) preg_match(self::IMAGE, $path);
        $base = rtrim((string) $this->app->setting('delivery.base_url', ''), '/');
        $local = '/uploads/' . $path;
        return match ($this->provider()) {
            'cdn' => $base !== '' ? $base . $local : $local,
            'imgix' => $isImage && $base !== '' ? $base . '/' . $path . '?auto=format,compress' : $local,
            'imagekit' => $isImage && $base !== '' ? $base . '/' . $path : $local,
            'cloudflare' => $isImage ? '/cdn-cgi/image/format=auto,quality=85' . $local : $local,
            'cloudinary' => $isImage && ($cloud = trim((string) $this->app->setting('delivery.cloudinary_cloud', ''))) !== ''
                ? 'https://res.cloudinary.com/' . rawurlencode($cloud) . '/image/fetch/f_auto,q_auto/' . $this->app->url($local)
                : $local,
            default => $local,
        };
    }

    private function provider(): string
    {
        if ($this->provider === null) {
            $p = (string) $this->app->setting('delivery.provider', 'none');
            $this->provider = in_array($p, self::PROVIDERS, true) ? $p : 'none';
        }
        return $this->provider;
    }
}
