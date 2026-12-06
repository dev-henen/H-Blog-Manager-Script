<?php

declare(strict_types=1);

namespace App\Http\Controllers\Site;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Services\Features\FeatureItems;
use App\Services\Features\FeatureManager;
use App\Support\Presenter;

/**
 * Public pages of feature collections: <route> lists the items, <route>/{slug} shows one.
 * Templates come from the collection's manifest; themes can override them and the
 * feature's own templates (or the Default theme's feature-index/feature-item) are the fallback.
 *
 * Context: `collection` (id, labels, route), `feature` (id, name), and either
 * `items` + `pagination`, or `item` (with `content`) + `children` + `parent`.
 */
final class FeatureController extends SiteController
{
    public function index(Request $request, string $collectionId): Response
    {
        return $this->cached($request, function () use ($request, $collectionId) {
            $items = $this->items();
            $c = $items->collectionOrFail($collectionId);
            $page = max(1, (int) ($request->query['page'] ?? 1));
            $byDate = $c['order'] === 'date';
            // Date-ordered collections (events): upcoming first; the newest past ones below on page 1.
            $list = $items->list($c, ['published' => true, 'page' => $page] + ($byDate ? ['when' => 'upcoming'] : []));
            if ($page > 1 && $page > $list['pages']) {
                throw HttpException::notFound('Page not found');
            }
            $past = $byDate && $page === 1 ? $items->list($c, ['published' => true, 'when' => 'past', 'per_page' => 12])['items'] : [];
            $title = $c['labels']['items'];
            return $this->render($c['templates']['index'], [
                'page_title' => $title . ' – ' . $this->app->setting('site.name'),
                'collection' => $this->collectionContext($c),
                'feature' => $this->featureContext($c),
                'items' => array_map(fn ($r) => $items->present($r), $list['items']),
                'past_items' => array_map(fn ($r) => $items->present($r), $past),
                'pagination' => Presenter::pagination($list['page'], $list['pages'], $list['total'], (string) $c['route']),
                'og' => $this->og($title, $c['description'] ?: (string) $this->app->setting('site.description'), null, $c['route']),
            ]);
        }, ['page']);
    }

    public function item(Request $request, string $collectionId): Response
    {
        return $this->cached($request, function () use ($request, $collectionId) {
            $items = $this->items();
            $c = $items->collectionOrFail($collectionId);
            $row = $items->findBySlug($collectionId, $request->param('slug'));
            if ($row === null) {
                throw HttpException::notFound('Page not found');
            }
            $item = $items->present($row, true);
            return $this->render($c['templates']['item'], [
                'page_title' => $item['title'] . ' – ' . $this->app->setting('site.name'),
                'collection' => $this->collectionContext($c),
                'feature' => $this->featureContext($c),
                'item' => $item,
                'children' => $items->children($row),
                'parent' => $items->parent($row),
                'og' => $this->og($item['title'], $item['excerpt'], $item['has_image'] ? $item['image'] : null, $item['url'], 'article'),
            ]);
        });
    }

    private function items(): FeatureItems
    {
        return $this->app->get(FeatureItems::class);
    }

    /** @return array<string, mixed> */
    private function collectionContext(array $c): array
    {
        return [
            'id' => $c['id'],
            'full_id' => $c['full_id'],
            'labels' => $c['labels'],
            'description' => $c['description'],
            'route' => $c['route'],
            'counter' => $c['counter'],
            'order' => $c['order'],
            'date_field' => $c['date_field'],
            'display' => $c['display'],
            'fields' => $c['fields'],
        ];
    }

    /** @return array<string, string> */
    private function featureContext(array $c): array
    {
        $f = $this->app->get(FeatureManager::class)->get($c['feature']);
        return ['id' => $c['feature'], 'name' => (string) ($f['name'] ?? $c['feature'])];
    }
}
