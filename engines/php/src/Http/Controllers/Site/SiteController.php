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
        $parts = [];
        foreach ($params as $p) {
            if (isset($request->query[$p]) && is_scalar($request->query[$p])) {
                $parts[$p] = (string) $request->query[$p];
            }
        }
        $cache = $this->app->cache();
        $key = $cache->key('page:' . $request->path . '?' . http_build_query($parts));
        $hit = $cache->get($key);
        if (is_array($hit) && isset($hit['body'])) {
            return Response::html((string) $hit['body'])->header('X-Cache', 'HIT');
        }
        $response = $render();
        if ($response->status() === 200) {
            $cache->set($key, ['body' => $response->body()], $ttl);
        }
        return $response->header('X-Cache', 'MISS');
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
