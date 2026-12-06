<?php

declare(strict_types=1);

namespace App\Http\Controllers\Site;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\PageRepository;
use App\Repositories\TagRepository;
use App\Services\Scheduler;
use App\Support\Presenter;

/** RSS, XML sitemap, robots.txt and the cron endpoint. All generated on demand and cached. */
final class FeedController extends SiteController
{
    public function rss(): Response
    {
        $xml = $this->app->cache()->remember($this->app->cache()->key('rss'), 900, function () {
            $e = fn (string $s) => htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
            $site = $e((string) $this->app->setting('site.name'));
            $base = rtrim($this->app->url('/'), '/');
            $items = '';
            foreach ($this->posts()->list(['visible' => true], 20) as $row) {
                $post = Presenter::post($row);
                $link = $e($base . $post['url']);
                $enclosure = '';
                if ($post['has_image']) {
                    $img = preg_match('#^https?://#', $post['image']) ? $post['image'] : $base . $post['image'];
                    $enclosure = '<enclosure url="' . $e($img) . '" length="0" type="image/jpeg"/>';
                }
                $categories = implode('', array_map(fn ($t) => '<category>' . $e($t['name']) . '</category>', $post['tags']));
                $items .= "<item><title>{$e($post['title'])}</title><link>$link</link><guid isPermaLink=\"true\">$link</guid>"
                    . '<pubDate>' . gmdate(DATE_RSS, (int) strtotime((string) $post['published_at'])) . '</pubDate>'
                    . "<description>{$e($post['excerpt'])}</description>$categories$enclosure</item>\n";
            }
            return '<?xml version="1.0" encoding="UTF-8"?>' . "\n"
                . '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'
                . "<title>$site</title><link>{$e($base)}/</link>"
                . '<description>' . $e((string) $this->app->setting('site.description')) . '</description>'
                . '<language>' . $e((string) $this->app->setting('site.language', 'en')) . '</language>'
                . '<lastBuildDate>' . gmdate(DATE_RSS) . '</lastBuildDate>'
                . '<atom:link href="' . $e($base) . '/rss.xml" rel="self" type="application/rss+xml"/>' . "\n"
                . $items . '</channel></rss>';
        });
        return Response::text($xml, 200, 'application/rss+xml')->header('Cache-Control', 'public, max-age=900');
    }

    public function sitemap(): Response
    {
        $xml = $this->app->cache()->remember($this->app->cache()->key('sitemap'), 3600, function () {
            $base = rtrim($this->app->url('/'), '/');
            $e = fn (string $s) => htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
            $urls = ["<url><loc>{$e($base)}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>"];
            $rows = $this->app->db()->all(
                'SELECT slug, updated_at FROM posts p WHERE ' . \App\Repositories\PostRepository::VISIBLE . ' ORDER BY published_at DESC LIMIT 45000'
            );
            foreach ($rows as $r) {
                $urls[] = '<url><loc>' . $e($base . '/read/' . $r['slug']) . '</loc><lastmod>'
                    . gmdate('Y-m-d', (int) strtotime($r['updated_at'] . ' UTC')) . '</lastmod></url>';
            }
            foreach ($this->app->db()->all("SELECT slug, updated_at FROM pages WHERE status = 'published'") as $r) {
                $urls[] = '<url><loc>' . $e($base . '/p/' . $r['slug']) . '</loc><lastmod>'
                    . gmdate('Y-m-d', (int) strtotime($r['updated_at'] . ' UTC')) . '</lastmod></url>';
            }
            foreach ($this->app->get(TagRepository::class)->all(true) as $t) {
                $urls[] = '<url><loc>' . $e($base . '/tag/' . $t['slug']) . '</loc></url>';
            }
            // Pages of enabled features (e.g. /downloads and each app).
            foreach ($this->app->get(\App\Services\Features\FeatureManager::class)->collections() as $c) {
                if ($c['route'] === null) {
                    continue;
                }
                $urls[] = '<url><loc>' . $e($base . $c['route']) . '</loc><changefreq>weekly</changefreq></url>';
                $rows = $this->app->db()->all(
                    "SELECT slug, updated_at FROM feature_items WHERE collection = ? AND status = 'published' AND (published_at IS NULL OR published_at <= ?) LIMIT 45000",
                    [$c['full_id'], gmdate('Y-m-d H:i:s')]
                );
                foreach ($rows as $r) {
                    $urls[] = '<url><loc>' . $e($base . $c['route'] . '/' . $r['slug']) . '</loc><lastmod>'
                        . gmdate('Y-m-d', (int) strtotime($r['updated_at'] . ' UTC')) . '</lastmod></url>';
                }
            }
            return '<?xml version="1.0" encoding="UTF-8"?>' . "\n"
                . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . implode("\n", $urls) . '</urlset>';
        });
        return Response::text($xml, 200, 'application/xml')->header('Cache-Control', 'public, max-age=3600');
    }

    /** Plain-text sitemaps kept for sites that submitted the 1.x URLs to search engines. */
    public function legacySitemap(Request $request): Response
    {
        $base = rtrim($this->app->url('/'), '/');
        $lines = str_contains($request->path, 'pages')
            ? array_map(fn ($p) => $base . '/p/' . $p['slug'], $this->app->get(PageRepository::class)->menu())
            : array_map(fn ($p) => $base . '/read/' . $p['slug'], $this->posts()->list(['visible' => true], 500));
        return Response::text(implode("\n", $lines) . "\n");
    }

    public function robots(): Response
    {
        $base = rtrim($this->app->url('/'), '/');
        $body = $this->app->setting('seo.noindex')
            ? "User-agent: *\nDisallow: /\n"
            : "User-agent: *\nDisallow: /dashboard\nDisallow: /login\nDisallow: /reset-password\nDisallow: /search\nDisallow: /preview\n\nSitemap: $base/sitemap.xml\n";
        return Response::text($body);
    }

    /** Real cron: curl https://example.com/cron/<key> every few minutes. */
    public function cron(Request $request): Response
    {
        $key = (string) ($this->app->config['app']['key'] ?? '');
        $expected = substr(hash_hmac('sha256', 'cron', $key), 0, 32);
        if ($key === '' || !hash_equals($expected, $request->param('key'))) {
            throw HttpException::notFound();
        }
        $summary = $this->app->get(Scheduler::class)->tick(true);
        return Response::json(['ok' => true, 'summary' => $summary]);
    }
}
