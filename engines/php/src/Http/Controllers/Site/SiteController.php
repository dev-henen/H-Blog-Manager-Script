<?php

declare(strict_types=1);

namespace App\Http\Controllers\Site;

use App\Core\Application;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\PostRepository;
use App\Support\Presenter;

abstract class SiteController
{
    public function __construct(protected readonly Application $app)
    {
        Presenter::configure((string) $app->setting('site.date_format', 'M j, Y'), (string) $app->setting('site.timezone', 'UTC'));
    }

    protected function posts(): PostRepository
    {
        return $this->app->get(PostRepository::class);
    }

    /** @param array<string, mixed> $context */
    protected function render(string $template, array $context = [], int $status = 200): Response
    {
        return $this->app->view()->render($template, $context, $status);
    }

    /**
     * Full-page cache for anonymous-safe pages. Only the path and the listed
     * query parameters form the key, so random query strings can't flood it.
     *
     * @param callable(): Response $render
     * @param list<string> $params
     */
    protected function cached(Request $request, callable $render, array $params = []): Response
    {
        $ttl = (int) $this->app->setting('cache.page_ttl', 300);
        if ($ttl <= 0 || $request->method !== 'GET' || isset($request->query['preview_theme']) || $this->app->debug()) {
            return $render();
        }
        // The client renderer's JSON and the HTML page must not share a cache entry.
        $parts = $this->app->view()->wantsContext() ? ['__context' => '1'] : [];
        foreach ($params as $p) {
            if (isset($request->query[$p]) && is_scalar($request->query[$p])) {
                $parts[$p] = (string) $request->query[$p];
            }
        }
        $cache = $this->app->cache();
        // Pages hold absolute links, so the address they were asked for (scheme and host) is part of the key.
        $key = $cache->key('page:' . $request->baseUrl() . $request->path . '?' . http_build_query($parts));
        $hit = $cache->get($key);
        if (is_array($hit) && isset($hit['body'])) {
            $etag = (string) ($hit['etag'] ?? self::etag((string) $hit['body']));
            $cachedResponse = new Response((string) $hit['body'], 200, ['Content-Type' => (string) ($hit['type'] ?? 'text/html; charset=UTF-8')]);
            return $this->conditional($request, $cachedResponse, $etag)->header('X-Cache', 'HIT')->header('Vary', 'X-Penrook-Render');
        }
        $response = $render();
        if ($response->status() !== 200) {
            return $response;
        }
        $etag = self::etag($response->body());
        $cache->set($key, ['body' => $response->body(), 'etag' => $etag, 'type' => $response->getHeader('Content-Type')], $ttl);
        return $this->conditional($request, $response, $etag)->header('X-Cache', 'MISS')->header('Vary', 'X-Penrook-Render');
    }

    private static function etag(string $body): string
    {
        return '"' . substr(sha1($body), 0, 24) . '"';
    }

    /**
     * Browsers and CDNs revalidate with If-None-Match and get an empty 304 while
     * the page is unchanged; any edit flushes the cache and changes the ETag.
     */
    private function conditional(Request $request, Response $response, string $etag): Response
    {
        $sent = (string) $request->header('If-None-Match');
        $matches = $sent !== '' && in_array($etag, array_map(fn ($t) => trim(preg_replace('/^W\//', '', trim($t)) ?? ''), explode(',', $sent)), true);
        if ($matches) {
            $response = new Response('', 304);
        }
        return $response->header('ETag', $etag)->header('Cache-Control', 'public, max-age=0, must-revalidate');
    }

    protected function perPage(): int
    {
        return max(1, min(100, (int) $this->app->setting('site.posts_per_page', 20)));
    }

    protected function pageNumber(Request $request): int
    {
        return max(1, min(10000, $request->int('page', 1)));
    }

    /** Sidebar/common blocks used by most legacy-style themes. */
    protected function common(): array
    {
        if (!$this->app->get(\App\Services\Features\FeatureManager::class)->blogEnabled()) {
            return ['featured_posts' => [], 'recent_posts' => []];
        }
        return [
            'featured_posts' => Presenter::posts($this->posts()->list(['visible' => true, 'featured' => true, 'order' => 'featured'], 6)),
            'recent_posts' => Presenter::posts($this->posts()->list(['visible' => true], 8)),
        ];
    }

    /** Open Graph / meta values. */
    protected function og(string $title, string $description, ?string $image = null, ?string $path = null, string $type = 'website'): array
    {
        $absolute = function (?string $url): string {
            if ($url === null || $url === '') {
                return '';
            }
            return preg_match('#^https?://#i', $url) ? $url : $this->app->url($url);
        };
        return [
            'title' => $title,
            'description' => $description,
            'image' => $absolute($image ?: (string) $this->app->setting('site.logo', '')),
            'url' => $this->app->url($path ?? $this->app->request()->path),
            'type' => $type,
        ];
    }
}
