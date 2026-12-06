<?php

declare(strict_types=1);

namespace App\Services\Features;

use App\Core\Application;
use App\Core\HttpException;
use App\Services\Markdown;
use App\Support\Fields;
use App\Support\Presenter;
use App\Support\Str;

/**
 * Items of feature collections (table feature_items): listing, saving with
 * field validation, parent/child links, counters, and the shape templates
 * and the public API see.
 */
final class FeatureItems
{
    public function __construct(private readonly Application $app)
    {
    }

    private function features(): FeatureManager
    {
        return $this->app->get(FeatureManager::class);
    }

    /** @return array<string, mixed> */
    public function collectionOrFail(string $fullId): array
    {
        return $this->features()->collection($fullId) ?? throw HttpException::notFound('Unknown or disabled collection');
    }

    /**
     * @param array{q?: string, parent?: int|null, status?: string, page?: int, per_page?: int, published?: bool} $opts
     * @return array{items: list<array<string, mixed>>, total: int, page: int, pages: int}
     */
    public function list(array $collection, array $opts = []): array
    {
        $where = ['collection = :c'];
        $params = ['c' => $collection['full_id']];
        if (!empty($opts['published'])) {
            $where[] = "status = 'published' AND (published_at IS NULL OR published_at <= :now)";
            $params['now'] = gmdate('Y-m-d H:i:s');
        } elseif (!empty($opts['status']) && in_array($opts['status'], ['draft', 'published'], true)) {
            $where[] = 'status = :s';
            $params['s'] = $opts['status'];
        }
        if (isset($opts['parent']) && $opts['parent'] !== null) {
            $where[] = 'parent_id = :p';
            $params['p'] = (int) $opts['parent'];
        }
        // Listing by date: upcoming (from today on, soonest first) or past (most recent first).
        if (in_array($opts['when'] ?? '', ['upcoming', 'past'], true) && $collection['date_field'] !== null) {
            $today = $this->localNow()->format('Y-m-d 00:00:00');
            $where[] = $opts['when'] === 'upcoming' ? '(sort_date IS NULL OR sort_date >= :today)' : 'sort_date < :today';
            $params['today'] = $today;
        }
        if (($opts['q'] ?? '') !== '') {
            $where[] = '(title LIKE :q1 OR slug LIKE :q2)';
            $params['q1'] = $params['q2'] = '%' . $opts['q'] . '%';
        }
        $sqlWhere = implode(' AND ', $where);
        $db = $this->app->db();
        $total = (int) $db->value("SELECT COUNT(*) FROM feature_items WHERE $sqlWhere", $params);
        $per = max(1, min(100, (int) ($opts['per_page'] ?? $collection['per_page'])));
        $pages = max(1, (int) ceil($total / $per));
        $page = max(1, min($pages, (int) ($opts['page'] ?? 1)));
        $order = match (true) {
            ($opts['when'] ?? '') === 'upcoming' => 'sort_date IS NULL, sort_date, id',
            ($opts['when'] ?? '') === 'past' => 'sort_date DESC, id DESC',
            $collection['order'] === 'date' => 'sort_date DESC, id DESC',
            $collection['order'] === 'sort' => 'sort_order, id',
            $collection['order'] === 'title' => 'title, id',
            default => 'COALESCE(published_at, created_at) DESC, id DESC',
        };
        $rows = $db->all(
            "SELECT * FROM feature_items WHERE $sqlWhere ORDER BY $order LIMIT $per OFFSET " . (($page - 1) * $per),
            $params
        );
        return ['items' => $rows, 'total' => $total, 'page' => $page, 'pages' => $pages];
    }

    /** @return array<string, mixed>|null */
    public function find(int $id): ?array
    {
        return $this->app->db()->one('SELECT * FROM feature_items WHERE id = ?', [$id]);
    }

    /** @return array<string, mixed>|null */
    public function findBySlug(string $collection, string $slug, bool $publishedOnly = true): ?array
    {
        $sql = 'SELECT * FROM feature_items WHERE collection = ? AND slug = ?';
        $params = [$collection, $slug];
        if ($publishedOnly) {
            $sql .= " AND status = 'published' AND (published_at IS NULL OR published_at <= ?)";
            $params[] = gmdate('Y-m-d H:i:s');
        }
        return $this->app->db()->one($sql, $params);
    }

    /** id + title of a collection's items, for relation pickers. @return list<array{id:int,title:string}> */
    public function options(string $collection): array
    {
        return array_map(
            fn ($r) => ['id' => (int) $r['id'], 'title' => (string) $r['title']],
            $this->app->db()->all('SELECT id, title FROM feature_items WHERE collection = ? ORDER BY title LIMIT 1000', [$collection])
        );
    }

    /**
     * Create or update an item from dashboard input.
     *
     * @param array<string, mixed> $input title, slug, status, content (Markdown), image, sort_order, published_at, fields
     * @return array<string, mixed> the saved row
     */
    public function save(array $collection, ?int $id, array $input, int $userId): array
    {
        $existing = null;
        if ($id !== null) {
            $existing = $this->find($id);
            if ($existing === null || $existing['collection'] !== $collection['full_id']) {
                throw HttpException::notFound('Item not found');
            }
        }
        $errors = [];
        $title = trim((string) ($input['title'] ?? ''));
        if ($title === '' && $collection['title_from'] !== []) {
            $inputFields = (array) ($input['fields'] ?? []);
            $title = trim(implode(' ', array_filter(array_map(
                fn ($k) => is_scalar($inputFields[$k] ?? null) ? trim((string) $inputFields[$k]) : '',
                $collection['title_from']
            ))));
        }
        if ($title === '') {
            $errors['title'] = 'Give it a title.';
        }
        $status = (string) ($input['status'] ?? 'draft');
        if (!in_array($status, ['draft', 'published'], true)) {
            $errors['status'] = 'Choose draft or published.';
        }
        $image = trim((string) ($input['image'] ?? ''));
        if ($image !== '') {
            try {
                $image = Fields::cleanUrl($image, true);
            } catch (\InvalidArgumentException $e) {
                $errors['image'] = $e->getMessage();
            }
        }
        $publishedAt = $existing['published_at'] ?? null;
        $when = trim((string) ($input['published_at'] ?? ''));
        if ($when !== '') {
            try {
                $tz = new \DateTimeZone((string) $this->app->setting('site.timezone', 'UTC'));
                $publishedAt = (new \DateTimeImmutable(str_replace('T', ' ', $when), $tz))
                    ->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s');
            } catch (\Exception) {
                $errors['published_at'] = 'Pick a date and time.';
            }
        }
        if ($status === 'published' && $publishedAt === null) {
            $publishedAt = gmdate('Y-m-d H:i:s');
        }
        [$fields, $fieldErrors] = Fields::validate(
            $collection['fields'],
            (array) ($input['fields'] ?? []),
            'fields.',
            function (array $field, int $target) use ($id): bool {
                $row = $this->find($target);
                return $row !== null && $row['collection'] === $field['collection'] && $target !== $id;
            }
        );
        $errors += $fieldErrors;
        if ($errors !== []) {
            throw HttpException::badRequest(reset($errors) ?: 'Check the highlighted fields.', $errors);
        }

        $md = (string) ($input['content'] ?? '');
        $html = $md === '' ? '' : $this->app->get(\App\Services\ContentSanitizer::class)->cleanForRole(
            $this->app->get(Markdown::class)->toHtml($md),
            $this->app->auth()->can('unfiltered_html')
        );
        $html = (string) $this->app->hooks()->apply('feature_item.content', $html, $collection);
        $slugSource = trim((string) ($input['slug'] ?? '')) ?: $title;
        $data = [
            'title' => mb_substr($title, 0, 255),
            'slug' => $this->uniqueSlug($collection['full_id'], $slugSource, $id),
            'status' => $status,
            'content_md' => $md,
            'content' => $html,
            'image' => $collection['image'] !== null && $image !== '' ? $image : null,
            'fields' => $fields === [] ? null : json_encode($fields, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            'parent_id' => $collection['parent'] !== null ? ($fields[$collection['parent']['key']] ?? null) : null,
            'sort_order' => (int) ($input['sort_order'] ?? ($existing['sort_order'] ?? 0)),
            // Site-local date of the collection's date_field (events: the start), for listing by date.
            'sort_date' => $collection['date_field'] !== null && isset($fields[$collection['date_field']])
                ? str_replace('T', ' ', (string) $fields[$collection['date_field']]) . (strlen((string) $fields[$collection['date_field']]) === 10 ? ' 00:00:00' : ':00')
                : null,
            'published_at' => $publishedAt,
        ];
        $db = $this->app->db();
        if ($existing === null) {
            $id = $db->insert('feature_items', $data + ['collection' => $collection['full_id'], 'author_id' => $userId]);
        } else {
            $db->update('feature_items', $data + ['updated_at' => gmdate('Y-m-d H:i:s')], ['id' => $id]);
        }
        $row = $this->find((int) $id) ?? throw new \RuntimeException('Saved item not found');
        $this->app->hooks()->dispatch('feature_item.saved', $row, $collection, $this->app);
        $this->app->cache()->flush();
        return $row;
    }

    public function delete(array $collection, int $id): void
    {
        $row = $this->find($id);
        if ($row === null || $row['collection'] !== $collection['full_id']) {
            throw HttpException::notFound('Item not found');
        }
        $children = (int) $this->app->db()->value('SELECT COUNT(*) FROM feature_items WHERE parent_id = ?', [$id]);
        if ($children > 0) {
            throw HttpException::badRequest("It still has $children linked item(s). Delete or move them first.");
        }
        $this->app->db()->delete('feature_items', ['id' => $id]);
        $this->app->hooks()->dispatch('feature_item.deleted', $row, $collection, $this->app);
        $this->app->cache()->flush();
    }

    /**
     * Newest published items of every enabled collection that has pages, for the home page:
     * [{collection: {id, full_id, labels, route}, items: [...]}].
     *
     * @return list<array<string, mixed>>
     */
    public function sections(int $perCollection = 6): array
    {
        $out = [];
        foreach ($this->features()->collections() as $c) {
            if ($c['route'] === null) {
                continue;
            }
            $list = $this->list($c, ['published' => true, 'per_page' => $perCollection] + ($c['order'] === 'date' ? ['when' => 'upcoming'] : []));
            if ($list['items'] === []) {
                continue;
            }
            $out[] = [
                'collection' => ['id' => $c['id'], 'full_id' => $c['full_id'], 'labels' => $c['labels'], 'route' => $c['route']],
                'items' => array_map(fn ($r) => $this->present($r), $list['items']),
            ];
        }
        return $out;
    }

    /**
     * Published items with pages whose title or text matches, newest first; each gets `collection` labels.
     *
     * @return list<array<string, mixed>>
     */
    public function search(string $query, int $limit = 30): array
    {
        $routed = array_filter($this->features()->collections(), fn ($c) => $c['route'] !== null);
        if ($routed === [] || trim($query) === '') {
            return [];
        }
        $db = $this->app->db();
        [$in, $params] = $db->in('collection', array_keys($routed));
        $params += ['q1' => '%' . $query . '%', 'q2' => '%' . $query . '%', 'now' => gmdate('Y-m-d H:i:s')];
        $rows = $db->all(
            "SELECT * FROM feature_items WHERE $in AND status = 'published' AND (published_at IS NULL OR published_at <= :now)
             AND (title LIKE :q1 OR content_md LIKE :q2) ORDER BY COALESCE(published_at, created_at) DESC LIMIT " . max(1, min(100, $limit)),
            $params
        );
        return array_map(function ($r) use ($routed) {
            $c = $routed[$r['collection']];
            return $this->present($r) + ['collection_labels' => $c['labels']];
        }, $rows);
    }

    /** Now in the site's time zone (date fields are stored site-local). */
    private function localNow(): \DateTimeImmutable
    {
        try {
            return new \DateTimeImmutable('now', new \DateTimeZone((string) $this->app->setting('site.timezone', 'UTC')));
        } catch (\Exception) {
            return new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
        }
    }

    /** Count a download, view or play. */
    public function bump(int $id): void
    {
        $this->app->db()->run('UPDATE feature_items SET counter = counter + 1 WHERE id = ?', [$id]);
    }

    /**
     * Item as themes and the API see it.
     *
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    public function present(array $row, bool $full = false): array
    {
        $collection = $this->features()->collections()[$row['collection']] ?? null;
        $content = (string) ($row['content'] ?? '');
        $published = $row['published_at'] ?? $row['created_at'] ?? null;
        $iso = fn ($v) => $v ? gmdate('Y-m-d\TH:i:s\Z', (int) strtotime($v . ' UTC')) : null;
        $out = [
            'id' => (int) $row['id'],
            'collection' => (string) $row['collection'],
            'title' => (string) $row['title'],
            'slug' => (string) $row['slug'],
            'url' => $collection && $collection['route'] !== null ? $collection['route'] . '/' . $row['slug'] : null,
            'excerpt' => Str::excerpt($content, 200),
            'image' => (string) ($row['image'] ?? '') ?: Presenter::PLACEHOLDER_IMAGE,
            'has_image' => !empty($row['image']),
            'date' => Presenter::date($published),
            'published_at' => $iso($published),
            'updated_at' => $iso($row['updated_at'] ?? null),
            'counter' => (int) ($row['counter'] ?? 0),
            'sort_order' => (int) ($row['sort_order'] ?? 0),
            'parent_id' => $row['parent_id'] !== null ? (int) $row['parent_id'] : null,
            'fields' => Fields::decode($row['fields'] ?? null),
        ];
        if ($full) {
            $out['content'] = $content;
        }
        return $out;
    }

    /**
     * Published items of other collections that link to this item as their parent,
     * keyed by the child collection's short id (e.g. "releases").
     *
     * @return array<string, list<array<string, mixed>>>
     */
    public function children(array $row): array
    {
        $out = [];
        foreach ($this->features()->collections() as $c) {
            if (($c['parent']['collection'] ?? null) !== $row['collection']) {
                continue;
            }
            $order = $c['order'] === 'sort' ? 'sort_order, id' : ($c['order'] === 'title' ? 'title, id' : 'COALESCE(published_at, created_at) DESC, id DESC');
            $rows = $this->app->db()->all(
                "SELECT * FROM feature_items WHERE collection = ? AND parent_id = ? AND status = 'published'
                 AND (published_at IS NULL OR published_at <= ?) ORDER BY $order LIMIT 500",
                [$c['full_id'], (int) $row['id'], gmdate('Y-m-d H:i:s')]
            );
            $out[$c['id']] = array_map(fn ($r) => $this->present($r, true), $rows);
        }
        return $out;
    }

    /** The published parent item, if the collection has one. @return array<string, mixed>|null */
    public function parent(array $row): ?array
    {
        if (empty($row['parent_id'])) {
            return null;
        }
        $parent = $this->find((int) $row['parent_id']);
        return $parent !== null && $parent['status'] === 'published' ? $this->present($parent) : null;
    }

    private function uniqueSlug(string $collection, string $source, ?int $ignoreId): string
    {
        $base = Str::slug($source) ?: 'item';
        $slug = $base;
        $i = 2;
        while ((bool) $this->app->db()->value('SELECT COUNT(*) FROM feature_items WHERE collection = ? AND slug = ? AND id <> ?', [$collection, $slug, $ignoreId ?? 0])) {
            $slug = $base . '-' . $i++;
        }
        return $slug;
    }
}
