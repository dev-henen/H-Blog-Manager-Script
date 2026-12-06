<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\Request;
use App\Repositories\PageRepository;
use App\Repositories\PostRepository;

/**
 * Re-renders the most visited public pages after the cache is invalidated,
 * so the first visitor after an edit doesn't pay for rendering.
 *
 * Cache::flush() leaves a marker file; runIfPending() (called after the
 * response on PHP-FPM, by the scheduler and by cron) renders each page in a
 * fresh Application instance with an anonymous request, which stores it in
 * the page cache exactly as a real visit would.
 */
final class CacheWarmer
{
    public const MARKER = 'storage/cache/warm.pending';
    private const ORIGIN = 'storage/cache/site-origin';
    private const USER_AGENT = 'Penrook cache warm-up bot';

    public function __construct(private readonly Application $app)
    {
    }

    /** Remember how visitors reach the site (used when site.url is not set). */
    public function rememberOrigin(Request $request): void
    {
        $origin = $request->baseUrl();
        $file = $this->app->path(self::ORIGIN);
        if (@file_get_contents($file) !== $origin) {
            @file_put_contents($file, $origin);
        }
    }

    /** @return array{warmed:int,paths:list<string>,seconds:float}|null null when nothing was pending */
    public function runIfPending(float $budget = 5.0): ?array
    {
        $marker = $this->app->path(self::MARKER);
        if (!is_file($marker) || (int) $this->app->setting('cache.page_ttl', 300) <= 0) {
            return null;
        }
        @unlink($marker);
        return $this->warm($budget);
    }

    /** @return array{warmed:int,paths:list<string>,seconds:float} */
    public function warm(float $budget = 5.0): array
    {
        $start = microtime(true);
        $origin = rtrim((string) $this->app->setting('site.url', ''), '/') ?: (string) @file_get_contents($this->app->path(self::ORIGIN));
        $parts = parse_url($origin ?: 'http://localhost');
        $server = [
            'REQUEST_METHOD' => 'GET',
            'HTTP_HOST' => ($parts['host'] ?? 'localhost') . (isset($parts['port']) ? ':' . $parts['port'] : ''),
            'HTTPS' => ($parts['scheme'] ?? 'http') === 'https' ? 'on' : '',
            'HTTP_USER_AGENT' => self::USER_AGENT,
            'HTTP_ACCEPT' => 'text/html',
            'REMOTE_ADDR' => '127.0.0.1',
        ];
        $warmed = [];
        foreach ($this->paths() as $path) {
            if (microtime(true) - $start > $budget) {
                break;
            }
            try {
                $app = new Application($this->app->root);
                $response = $app->handle(new Request('GET', $path, [], [], $server + ['REQUEST_URI' => $path], [], []));
                if ($response->status() === 200) {
                    $warmed[] = $path;
                }
            } catch (\Throwable $e) {
                $this->app->report($e);
            }
        }
        return ['warmed' => count($warmed), 'paths' => $warmed, 'seconds' => round(microtime(true) - $start, 2)];
    }

    /** Home, feed, featured, menu pages and the newest posts. @return list<string> */
    public function paths(): array
    {
        $paths = ['/', '/view-more-posts', '/trends'];
        foreach ($this->app->get(PageRepository::class)->menu() as $page) {
            $paths[] = (string) $page['url'];
        }
        foreach ($this->app->get(PostRepository::class)->list(['visible' => true], 10) as $post) {
            $paths[] = '/read/' . $post['slug'];
        }
        return array_values(array_unique($paths));
    }
}
