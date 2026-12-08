<?php

declare(strict_types=1);

namespace App\Services\Features;

use App\Core\Application;
use App\Core\HttpException;
use App\Core\Router;
use App\Http\Controllers\Site\FeatureController;
use App\Repositories\ActivityRepository;
use App\Support\Fields;

/**
 * Features: what the site is used for (Blog, Recipes, Events, Jobs, Downloads,
 * Images…). Part of Penrook itself: the owner picks them in the installer or on
 * the Features page, several at once; setting `features.enabled` lists them.
 * The Blog feature ("kind": "posts") is the classic posts system; every other
 * feature has collections of items with their own fields and pages.
 *
 *   shared/features/<id>.json    definition (collections of items, their fields,
 *                                public routes, template names); shared by every engine
 *   Services/Features/Builtin/   PHP logic a feature needs beyond the generic pages
 *   themes/<theme>/templates/    the pages (a theme lists the features it supports
 *                                in theme.json; the Default theme supports all of them)
 *
 * Plugins can add or change definitions with the `features` filter. Disabling a
 * feature keeps its data; uninstall() deletes the data.
 */
final class FeatureManager
{
    /** Extra PHP behaviour of built-in features. */
    private const BUILTIN = [
        'downloads' => Builtin\Downloads::class,
        'images' => Builtin\Images::class,
        'video' => Builtin\Video::class,
        'streaming' => Builtin\Streaming::class,
    ];

    /** @var array<string, array<string, mixed>>|null */
    private ?array $all = null;
    private bool $booted = false;

    public function __construct(private readonly Application $app)
    {
    }

    /** Every available feature, keyed by id, sorted by name. @return array<string, array<string, mixed>> */
    public function all(): array
    {
        if ($this->all !== null) {
            return $this->all;
        }
        $defs = [];
        foreach (glob($this->app->path('shared/features/*.json')) ?: [] as $file) {
            $raw = json_decode((string) file_get_contents($file), true);
            if (is_array($raw)) {
                $defs[pathinfo($file, PATHINFO_FILENAME)] = $raw;
            }
        }
        $defs = (array) $this->app->hooks()->apply('features', $defs);
        $out = [];
        foreach ($defs as $id => $raw) {
            if (!is_array($raw) || !preg_match('/^[a-z][a-z0-9-]{0,39}$/', (string) $id)) {
                continue;
            }
            try {
                $out[(string) $id] = $this->normalize((string) $id, $raw);
            } catch (HttpException $e) {
                $this->app->report($e);
            }
        }
        uasort($out, fn ($a, $b) => strcasecmp($a['name'], $b['name']));
        return $this->all = $out;
    }

    /** @return array<string, mixed>|null */
    public function get(string $id): ?array
    {
        return $this->all()[$id] ?? null;
    }

    /** @return list<string> */
    public function enabledIds(): array
    {
        $on = array_map('strval', (array) $this->app->setting('features.enabled', []));
        return array_values(array_filter($on, fn ($id) => isset($this->all()[$id])));
    }

    public function isEnabled(string $id): bool
    {
        return in_array($id, $this->enabledIds(), true);
    }

    /** @return array<string, array<string, mixed>> enabled features */
    public function enabled(): array
    {
        return array_intersect_key($this->all(), array_flip($this->enabledIds()));
    }

    /**
     * Collections of enabled features keyed by full id ("downloads.releases").
     *
     * @return array<string, array<string, mixed>>
     */
    public function collections(): array
    {
        $out = [];
        foreach ($this->enabled() as $feature) {
            foreach ($feature['collections'] as $c) {
                $out[$c['full_id']] = $c;
            }
        }
        return $out;
    }

    /** @return array<string, mixed>|null a collection of an enabled feature */
    public function collection(string $fullId): ?array
    {
        return $this->collections()[$fullId] ?? null;
    }

    /** Menu links for the public site: [{title, url}] of enabled collections marked "nav". @return list<array{title:string,url:string}> */
    public function navLinks(): array
    {
        $out = [];
        foreach ($this->collections() as $c) {
            if ($c['nav'] !== null) {
                $out[] = ['title' => $c['nav'], 'url' => (string) $c['route']];
            }
        }
        return $out;
    }

    /** Register the extra behaviour (routes, hooks) of enabled built-in features, once per request. */
    public function boot(): void
    {
        if ($this->booted) {
            return;
        }
        $this->booted = true;
        foreach ($this->enabledIds() as $id) {
            $class = self::BUILTIN[$id] ?? null;
            if ($class === null) {
                continue;
            }
            try {
                (new $class())->register($this->app);
            } catch (\Throwable $e) {
                $this->app->report($e);
            }
        }
    }

    /** Public pages of enabled features: <route> (list) and <route>/{slug} (item). */
    public function routes(Router $r): void
    {
        foreach ($this->collections() as $c) {
            if ($c['route'] === null) {
                continue;
            }
            $id = $c['full_id'];
            $r->get($c['route'], fn ($req) => $this->app->get(FeatureController::class)->index($req, $id));
            $r->get($c['route'] . '/{slug}', fn ($req) => $this->app->get(FeatureController::class)->item($req, $id));
        }
    }

    /** Whether posts (the Blog feature) are in use: Posts section, /read pages, tags, RSS. */
    public function blogEnabled(): bool
    {
        return $this->isEnabled('blog');
    }

    /**
     * Turn a feature on or off. Turning one on creates its starter pages (About, Contact…)
     * that don't exist yet. Returns the titles of the pages created.
     *
     * @return list<string>
     */
    public function setEnabled(string $id, bool $on): array
    {
        $feature = $this->get($id) ?? throw HttpException::notFound('Feature not found');
        $list = array_values(array_filter($this->enabledIds(), fn ($x) => $x !== $id));
        $created = [];
        if ($on) {
            $this->assertRoutesFree($feature);
            $list[] = $id;
            $created = $this->createPages($feature);
        }
        $this->setEnabledList($list);
        $this->app->get(ActivityRepository::class)->log($on ? 'feature.enable' : 'feature.disable', $feature['name']);
        return $created;
    }

    /** Save the whole list (installer). @param list<string> $ids */
    public function setEnabledList(array $ids): void
    {
        $ids = array_values(array_unique(array_filter($ids, fn ($id) => isset($this->all()[$id]))));
        $this->app->settings()->set('features.enabled', $ids);
        $this->all = null;
        $this->app->cache()->flush();
    }

    /**
     * A feature's starter pages that don't exist yet (matched by slug).
     *
     * @return list<string> titles created
     */
    public function createPages(array $feature): array
    {
        $pages = $this->app->get(\App\Repositories\PageRepository::class);
        $md = $this->app->get(\App\Services\Markdown::class);
        $created = [];
        foreach ($feature['pages'] as $page) {
            if ($pages->findBySlug($page['slug'], false) !== null) {
                continue;
            }
            $pages->create([
                'title' => $page['title'],
                'slug' => $page['slug'],
                'content_md' => $page['content'],
                'content' => $md->toHtml($page['content']),
            ]);
            $created[] = $page['title'];
        }
        return $created;
    }

    /** Number of items each feature holds. @return array<string, int> */
    public function itemCounts(): array
    {
        $out = [];
        foreach ($this->app->db()->all('SELECT collection, COUNT(*) AS n FROM feature_items GROUP BY collection') as $row) {
            $feature = explode('.', (string) $row['collection'])[0];
            $out[$feature] = ($out[$feature] ?? 0) + (int) $row['n'];
        }
        return $out;
    }

    /** Delete a (disabled) feature's items. It stays available to enable again, empty. */
    public function uninstall(string $id): void
    {
        $feature = $this->get($id) ?? throw HttpException::notFound('Feature not found');
        if ($this->isEnabled($id)) {
            throw HttpException::badRequest('Turn the feature off before deleting its content.');
        }
        $this->app->db()->run('DELETE FROM feature_items WHERE collection LIKE ?', [$id . '.%']);
        $this->app->cache()->flush();
        $this->app->get(ActivityRepository::class)->log('feature.delete_content', $feature['name']);
    }

    /** All of a feature's items as JSON-ready data (the backup offered before deleting). */
    public function export(string $id): array
    {
        $feature = $this->get($id) ?? throw HttpException::notFound('Feature not found');
        $rows = $this->app->db()->all('SELECT * FROM feature_items WHERE collection LIKE ? ORDER BY collection, id', [$id . '.%']);
        foreach ($rows as &$row) {
            $row['fields'] = Fields::decode($row['fields'] ?? null);
        }
        return [
            'penrook' => Application::VERSION,
            'feature' => ['id' => $id, 'name' => $feature['name']],
            'exported_at' => gmdate('c'),
            'items' => $rows,
        ];
    }

    /**
     * Template names a theme needs to fully support a feature (its collections' index/item templates).
     *
     * @return list<string>
     */
    public function templatesOf(string $id): array
    {
        $out = [];
        foreach ($this->get($id)['collections'] ?? [] as $c) {
            if ($c['route'] !== null) {
                $out[] = $c['templates']['index'];
                $out[] = $c['templates']['item'];
            }
        }
        return array_values(array_unique($out));
    }

    /** Collection by short id ("albums") within a feature, or a full id ("music.albums"). */
    public function resolve(string $ref, string $featureId): string
    {
        return str_contains($ref, '.') ? $ref : $featureId . '.' . $ref;
    }

    /** @param array<string, mixed> $raw */
    private function normalize(string $id, array $raw): array
    {
        $collections = [];
        $used = [];
        foreach ((array) ($raw['collections'] ?? []) as $c) {
            if (!is_array($c) || !preg_match('/^[a-z][a-z0-9_-]{0,39}$/', (string) ($c['id'] ?? '')) || isset($used[$c['id']])) {
                continue;
            }
            $cid = (string) $c['id'];
            $used[$cid] = true;
            $labels = (array) ($c['labels'] ?? []);
            $route = isset($c['route']) && is_string($c['route']) && preg_match('#^(/[a-z0-9-]+)+$#', $c['route']) ? $c['route'] : null;
            $fields = Fields::normalize((array) ($c['fields'] ?? []));
            $parent = null;
            foreach ($fields as &$f) {
                if ($f['type'] === 'relation') {
                    $f['collection'] = $this->resolve($f['collection'], $id);
                    if ($f['parent'] && $parent === null) {
                        $parent = ['key' => $f['key'], 'collection' => $f['collection']];
                    }
                }
            }
            unset($f);
            $templates = (array) ($c['templates'] ?? []);
            $keys = array_column($fields, 'type', 'key');
            // A date or datetime field copied into sort_date (listing by date, upcoming/past).
            $dateField = isset($c['date_field']) && in_array($keys[$c['date_field']] ?? null, ['date', 'datetime'], true) ? (string) $c['date_field'] : null;
            // How themes should present fields: card (on list cards), facts (strip on the item page),
            // buttons (url fields as buttons), player (a media field shown as a player). Unknown keys dropped.
            $display = [];
            foreach (['card', 'facts', 'buttons', 'player'] as $part) {
                $want = array_values(array_filter(array_map('strval', (array) (($c['display'] ?? [])[$part] ?? [])), fn ($k) => isset($keys[$k])));
                if ($part === 'buttons') {
                    $want = array_values(array_filter($want, fn ($k) => $keys[$k] === 'url'));
                }
                if ($part === 'player') {
                    $want = array_values(array_filter($want, fn ($k) => $keys[$k] === 'media'));
                }
                $display[$part] = $want;
            }
            $collections[] = [
                'id' => $cid,
                'full_id' => $id . '.' . $cid,
                'feature' => $id,
                'labels' => [
                    'item' => (string) ($labels['item'] ?? ucfirst($cid)),
                    'items' => (string) ($labels['items'] ?? ucfirst($cid)),
                ],
                'description' => (string) ($c['description'] ?? ''),
                'icon' => (string) ($c['icon'] ?? ($raw['icon'] ?? 'layers')),
                'route' => $route,
                // Label for the site navigation (themes list these in `feature_links`); null = not in the menu.
                'nav' => $route !== null && !empty($c['nav']) ? (is_string($c['nav']) ? $c['nav'] : (string) ($labels['items'] ?? ucfirst($cid))) : null,
                // Fields joined into the title when the editor leaves it empty (e.g. version + platform).
                'title_from' => array_values(array_filter(array_map('strval', (array) ($c['title_from'] ?? [])))),
                // Theme templates for the list and item pages (the Default theme has all of them).
                'templates' => [
                    'index' => is_string($templates['index'] ?? null) ? $templates['index'] : 'feature-index.twig',
                    'item' => is_string($templates['item'] ?? null) ? $templates['item'] : 'feature-item.twig',
                ],
                'body' => array_key_exists('body', $c) ? (is_string($c['body']) ? $c['body'] : ($c['body'] ? 'Description' : null)) : 'Description',
                'image' => array_key_exists('image', $c) ? (is_string($c['image']) ? $c['image'] : ($c['image'] ? 'Image' : null)) : 'Image',
                'counter' => is_string($c['counter'] ?? null) ? $c['counter'] : null,
                // newest (publish date), sort (Position), title, or date (date_field: upcoming first, past below).
                'order' => in_array($c['order'] ?? '', ['newest', 'sort', 'title', 'date'], true) && ($c['order'] !== 'date' || $dateField !== null) ? $c['order'] : 'newest',
                'date_field' => $dateField,
                'display' => $display,
                'per_page' => max(1, min(100, (int) ($c['per_page'] ?? 24))),
                'parent' => $parent,
                'fields' => $fields,
            ];
        }
        $kind = ($raw['kind'] ?? '') === 'posts' ? 'posts' : 'items';
        if ($collections === [] && $kind === 'items') {
            throw HttpException::badRequest("Feature \"$id\" defines no collections.");
        }
        $pages = [];
        foreach ((array) ($raw['pages'] ?? []) as $p) {
            if (is_array($p) && !empty($p['title']) && preg_match('/^[a-z0-9-]{1,120}$/', (string) ($p['slug'] ?? ''))) {
                $pages[] = ['title' => (string) $p['title'], 'slug' => (string) $p['slug'], 'content' => (string) ($p['content'] ?? '')];
            }
        }
        return [
            'id' => $id,
            'name' => (string) ($raw['name'] ?? ucfirst($id)),
            'description' => (string) ($raw['description'] ?? ''),
            'icon' => (string) ($raw['icon'] ?? 'layers'),
            'kind' => $kind,
            'pages' => $pages,
            'collections' => $collections,
        ];
    }

    /** Two features must not claim the same public URL. */
    private function assertRoutesFree(array $feature): void
    {
        $reserved = ['/read', '/p', '/tag', '/search', '/trends', '/view-more-posts', '/subscribe', '/login', '/logout',
            '/reset-password', '/dashboard', '/api', '/uploads', '/themes', '/images', '/preview', '/cron', '/feed', '/install', '/_penrook'];
        $taken = [];
        foreach ($this->collections() as $c) {
            if ($c['route'] !== null && $c['feature'] !== $feature['id']) {
                $taken[$c['route']] = $c['feature'];
            }
        }
        foreach ($feature['collections'] as $c) {
            if ($c['route'] === null) {
                continue;
            }
            $first = '/' . explode('/', ltrim($c['route'], '/'))[0];
            if (in_array($first, $reserved, true)) {
                throw HttpException::badRequest("The address {$c['route']} is used by Penrook itself.");
            }
            if (isset($taken[$c['route']])) {
                throw HttpException::badRequest("The address {$c['route']} is already used by the {$taken[$c['route']]} feature.");
            }
        }
    }
}
