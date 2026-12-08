<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\ActivityRepository;
use App\Services\Features\FeatureItems;
use App\Services\Features\FeatureManager;

/**
 * Dashboard API for features: the Features page (list, turn on/off, export, delete
 * content) and the items of each enabled collection.
 */
final class FeaturesController extends AdminController
{
    public function index(): Response
    {
        $this->authorize('manage_features');
        $manager = $this->manager();
        $counts = $manager->itemCounts();
        $items = [];
        foreach ($manager->all() as $f) {
            $items[] = [
                'id' => $f['id'],
                'name' => $f['name'],
                'description' => $f['description'],
                'icon' => $f['icon'],
                'enabled' => $manager->isEnabled($f['id']),
                'kind' => $f['kind'],
                'items' => $counts[$f['id']] ?? 0,
                'collections' => array_map(fn ($c) => ['id' => $c['id'], 'labels' => $c['labels'], 'route' => $c['route']], $f['collections']),
            ];
        }
        return $this->ok(['items' => $items]);
    }

    public function toggle(Request $request): Response
    {
        $this->authorize('manage_features');
        $on = $request->bool('enabled');
        $created = $this->manager()->setEnabled($request->param('id'), $on);
        $message = $on ? 'Feature turned on' : 'Feature turned off';
        if ($created !== []) {
            $message .= '. Pages added: ' . implode(', ', $created);
        }
        return $this->ok(['message' => $message, 'pages_created' => $created]);
    }

    public function export(Request $request): Response
    {
        $this->authorize('manage_features');
        $id = $request->param('id');
        $json = json_encode($this->manager()->export($id), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        return (new Response((string) $json, 200, ['Content-Type' => 'application/json; charset=UTF-8']))
            ->header('Content-Disposition', 'attachment; filename="penrook-' . $id . '-' . gmdate('Y-m-d') . '.json"');
    }

    public function uninstall(Request $request): Response
    {
        $this->authorize('manage_features');
        $this->manager()->uninstall($request->param('id'));
        return $this->ok(['message' => 'Content deleted']);
    }

    // ---- Items -----------------------------------------------------------------

    public function items(Request $request): Response
    {
        $this->authorize('edit_feature_items');
        $c = $this->itemService()->collectionOrFail($request->param('collection'));
        $parent = $request->string('parent');
        $list = $this->itemService()->list($c, [
            'q' => mb_substr($request->string('q'), 0, 100),
            'status' => $request->string('status'),
            'parent' => ctype_digit($parent) ? (int) $parent : null,
            'page' => $this->page($request),
            'per_page' => $this->perPage($request, 20),
        ]);
        $titles = $this->parentTitles($list['items']);
        return $this->ok([
            'items' => array_map(fn ($r) => $this->row($r) + ['parent_title' => $titles[(int) $r['parent_id']] ?? null], $list['items']),
            'meta' => ['page' => $list['page'], 'pages' => $list['pages'], 'total' => $list['total']],
        ]);
    }

    public function options(Request $request): Response
    {
        $this->authorize('edit_feature_items');
        $full = $request->param('collection');
        if ($this->manager()->collection($full) === null) {
            throw HttpException::notFound('Unknown or disabled collection');
        }
        return $this->ok(['items' => $this->itemService()->options($full)]);
    }

    public function show(Request $request): Response
    {
        $this->authorize('edit_feature_items');
        $c = $this->itemService()->collectionOrFail($request->param('collection'));
        $row = $this->itemService()->find($this->id($request));
        if ($row === null || $row['collection'] !== $c['full_id']) {
            throw HttpException::notFound('Item not found');
        }
        return $this->ok(['item' => $this->row($row, true)]);
    }

    public function store(Request $request): Response
    {
        return $this->save($request, null);
    }

    public function update(Request $request): Response
    {
        return $this->save($request, $this->id($request));
    }

    public function destroy(Request $request): Response
    {
        $this->authorize('edit_feature_items');
        $c = $this->itemService()->collectionOrFail($request->param('collection'));
        $id = $this->id($request);
        $title = (string) ($this->itemService()->find($id)['title'] ?? '');
        $this->itemService()->delete($c, $id);
        $this->app->get(ActivityRepository::class)->log('feature_item.delete', $c['labels']['item'] . ': ' . $title);
        return $this->ok(['message' => $c['labels']['item'] . ' deleted']);
    }

    private function save(Request $request, ?int $id): Response
    {
        $this->authorize('edit_feature_items');
        $c = $this->itemService()->collectionOrFail($request->param('collection'));
        $row = $this->itemService()->save($c, $id, $request->all(), (int) $this->user()['id']);
        $this->app->get(ActivityRepository::class)->log($id === null ? 'feature_item.create' : 'feature_item.update', $c['labels']['item'] . ': ' . $row['title']);
        return $this->ok(['item' => $this->row($row, true), 'message' => $c['labels']['item'] . ' saved'], $id === null ? 201 : 200);
    }

    /** Dashboard shape: the public one plus editing data. @return array<string, mixed> */
    private function row(array $row, bool $full = false): array
    {
        $out = $this->itemService()->present($row, false) + [
            'status' => (string) $row['status'],
            'image_raw' => (string) ($row['image'] ?? ''),
        ];
        $out['fields'] = (object) $out['fields'];
        if ($full) {
            $out['editor_content'] = (string) ($row['content_md'] ?? '');
            $out['published_at_local'] = $this->localTime($row['published_at'] ?? null);
        }
        return $out;
    }

    /** @return array<int, string> */
    private function parentTitles(array $rows): array
    {
        $ids = array_values(array_unique(array_filter(array_map(fn ($r) => (int) $r['parent_id'], $rows))));
        if ($ids === []) {
            return [];
        }
        [$in, $params] = $this->app->db()->in('id', $ids);
        $out = [];
        foreach ($this->app->db()->all("SELECT id, title FROM feature_items WHERE $in", $params) as $r) {
            $out[(int) $r['id']] = (string) $r['title'];
        }
        return $out;
    }

    private function localTime(?string $utc): string
    {
        if ($utc === null || $utc === '') {
            return '';
        }
        try {
            $tz = new \DateTimeZone((string) $this->app->setting('site.timezone', 'UTC'));
        } catch (\Exception) {
            $tz = new \DateTimeZone('UTC');
        }
        return (new \DateTimeImmutable($utc, new \DateTimeZone('UTC')))->setTimezone($tz)->format('Y-m-d\TH:i');
    }

    private function manager(): FeatureManager
    {
        return $this->app->get(FeatureManager::class);
    }

    private function itemService(): FeatureItems
    {
        return $this->app->get(FeatureItems::class);
    }
}
