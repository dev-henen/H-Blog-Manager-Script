<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Application;
use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\PageRepository;
use App\Repositories\PostRepository;
use App\Repositories\TagRepository;
use App\Support\Presenter;

/**
 * Read-only JSON API (/api/v1/...) for headless use: mobile apps, static
 * site generators, other front-ends. Only published content is exposed.
 * Toggle in Settings > Advanced.
 */
final class PublicApiController
{
    public function __construct(private readonly Application $app)
    {
        Presenter::configure((string) $app->setting('site.date_format', 'M j, Y'), (string) $app->setting('site.timezone', 'UTC'));
    }

    public function site(): Response
    {
        return $this->json([
            'name' => $this->app->setting('site.name'),
            'description' => $this->app->setting('site.description'),
            'url' => rtrim($this->app->url('/'), '/'),
            'language' => $this->app->setting('site.language'),
            'menu' => array_map(fn ($p) => ['title' => $p['title'], 'slug' => $p['slug'], 'url' => $p['url']], $this->app->get(PageRepository::class)->menu()),
            'social_links' => $this->app->setting('social.links', []),
            'type' => array_diff_key($this->app->get(\App\Services\SiteTypes::class)->current(), ['pages' => true]),
            'generator' => 'Penrook ' . Application::VERSION,
        ]);
    }

    public function posts(Request $request): Response
    {
        $page = max(1, $request->int('page', 1));
        $perPage = max(1, min(50, $request->int('per_page', 10)));
        $q = mb_substr($request->string('q'), 0, 100);
        $repo = $this->app->get(PostRepository::class);
        if ($q !== '') {
            $items = $repo->search($q, $perPage, ($page - 1) * $perPage);
            return $this->json(['data' => Presenter::posts($items), 'meta' => ['page' => $page, 'per_page' => $perPage]]);
        }
        $filters = ['visible' => true];
        if ($request->string('tag') !== '') {
            $filters['tag'] = $request->string('tag');
        }
        if ($request->has('featured')) {
            $filters['featured'] = $request->bool('featured');
            $filters['order'] = 'featured';
        }
        if ($request->string('order') === 'popular') {
            $filters['order'] = 'views';
        }
        $result = $repo->paginate($filters, $page, $perPage);
        return $this->json([
            'data' => Presenter::posts($result['items']),
            'meta' => ['page' => $result['page'], 'per_page' => $perPage, 'total' => $result['total'], 'pages' => $result['pages']],
        ]);
    }

    public function post(Request $request): Response
    {
        $row = $this->app->get(PostRepository::class)->findBySlug($request->param('slug'));
        if ($row === null) {
            throw HttpException::notFound('Post not found');
        }
        return $this->json(['data' => Presenter::post($row, true)]);
    }

    public function pages(): Response
    {
        $rows = $this->app->db()->all("SELECT * FROM pages WHERE status = 'published' ORDER BY menu_order, id");
        return $this->json(['data' => array_map(fn ($r) => Presenter::page($r, false), $rows)]);
    }

    public function page(Request $request): Response
    {
        $row = $this->app->get(PageRepository::class)->findBySlug($request->param('slug'));
        if ($row === null) {
            throw HttpException::notFound('Page not found');
        }
        return $this->json(['data' => Presenter::page($row)]);
    }

    /** Published items of an enabled feature collection, e.g. /api/v1/items/downloads.apps?parent=12 */
    public function items(Request $request): Response
    {
        $service = $this->app->get(\App\Services\Features\FeatureItems::class);
        $c = $service->collectionOrFail($request->param('collection'));
        $parent = $request->string('parent');
        $list = $service->list($c, [
            'published' => true,
            'page' => max(1, $request->int('page', 1)),
            'per_page' => max(1, min(50, $request->int('per_page', $c['per_page']))),
            'parent' => ctype_digit($parent) ? (int) $parent : null,
            'q' => mb_substr($request->string('q'), 0, 100),
        ]);
        return $this->json([
            'data' => array_map(fn ($r) => $service->present($r), $list['items']),
            'meta' => ['page' => $list['page'], 'pages' => $list['pages'], 'total' => $list['total']],
        ]);
    }

    /** One published item with its content, linked children and parent. */
    public function item(Request $request): Response
    {
        $service = $this->app->get(\App\Services\Features\FeatureItems::class);
        $c = $service->collectionOrFail($request->param('collection'));
        $row = $service->findBySlug($c['full_id'], $request->param('slug'));
        if ($row === null) {
            throw HttpException::notFound('Item not found');
        }
        return $this->json(['data' => $service->present($row, true) + [
            'children' => $service->children($row),
            'parent' => $service->parent($row),
        ]]);
    }

    public function tags(): Response
    {
        return $this->json(['data' => array_map(
            fn ($t) => ['name' => $t['name'], 'slug' => $t['slug'], 'posts' => (int) $t['posts'], 'url' => '/tag/' . $t['slug']],
            $this->app->get(TagRepository::class)->all(true)
        )]);
    }

    private function json(array $data): Response
    {
        // Serve /uploads files through the configured CDN or image service
        // (before `fields` become objects, which array_walk_recursive skips).
        $delivery = $this->app->get(\App\Services\Media\Delivery::class);
        if ($delivery->enabled()) {
            array_walk_recursive($data, function (&$v) use ($delivery) {
                if (is_string($v)) {
                    $v = $delivery->rewrite($v);
                }
            });
        }
        // Post `fields` is a map: send {} rather than [] when empty.
        $fix = function (array $post): array {
            if (isset($post['fields']) && is_array($post['fields'])) {
                $post['fields'] = (object) $post['fields'];
            }
            return $post;
        };
        if (isset($data['data']['id'])) {
            $data['data'] = $fix($data['data']);
        } elseif (isset($data['data']) && is_array($data['data']) && array_is_list($data['data'])) {
            $data['data'] = array_map(fn ($p) => is_array($p) ? $fix($p) : $p, $data['data']);
        }
        $response = Response::json($data)->header('Cache-Control', 'public, max-age=60');
        // api.cors_origins: empty = any site may read the API; otherwise only the listed origins.
        $allowed = array_filter(array_map('trim', explode(',', (string) $this->app->setting('api.cors_origins', ''))));
        if ($allowed === []) {
            return $response->header('Access-Control-Allow-Origin', '*');
        }
        $origin = strtolower(rtrim((string) $this->app->request()->header('Origin'), '/'));
        if ($origin !== '' && in_array($origin, $allowed, true)) {
            $response->header('Access-Control-Allow-Origin', $origin);
        }
        return $response->header('Vary', 'Origin');
    }
}
