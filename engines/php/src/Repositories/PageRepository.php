<?php

declare(strict_types=1);

namespace App\Repositories;

use App\Core\Application;
use App\Support\Str;

class PageRepository
{
    private ?array $menu = null;

    public function __construct(protected readonly Application $app)
    {
    }

    /** Published pages shown in navigation, memoised per request. */
    public function menu(): array
    {
        return $this->menu ??= array_map(
            fn ($p) => $p + ['url' => '/p/' . $p['slug']],
            $this->app->db()->all(
                "SELECT id, title, slug FROM pages WHERE status = 'published' AND show_in_menu = 1 ORDER BY menu_order, id"
            )
        );
    }

    /** @return list<array<string, mixed>> */
    public function all(string $q = ''): array
    {
        $sql = 'SELECT id, title, slug, status, show_in_menu, menu_order, is_system, updated_at, created_at, layout,'
            . ' CASE WHEN design IS NULL THEN 0 ELSE 1 END AS designed FROM pages';
        $params = [];
        if ($q !== '') {
            $sql .= ' WHERE title LIKE ? OR slug LIKE ?';
            $params = ['%' . $q . '%', '%' . $q . '%'];
        }
        return $this->app->db()->all($sql . ' ORDER BY menu_order, id', $params);
    }

    /** @return array<string, mixed>|null */
    public function find(int $id): ?array
    {
        return $this->app->db()->one('SELECT * FROM pages WHERE id = ?', [$id]);
    }

    /** @return array<string, mixed>|null */
    public function findBySlug(string $slug, bool $publishedOnly = true): ?array
    {
        $sql = 'SELECT * FROM pages WHERE slug = ?' . ($publishedOnly ? " AND status = 'published'" : '');
        return $this->app->db()->one($sql, [$slug]);
    }

    public function uniqueSlug(string $base, ?int $ignoreId = null): string
    {
        $base = Str::slug($base) ?: 'page';
        $slug = $base;
        $i = 2;
        while ((bool) $this->app->db()->value('SELECT COUNT(*) FROM pages WHERE slug = ? AND id <> ?', [$slug, $ignoreId ?? 0])) {
            $slug = $base . '-' . $i++;
        }
        return $slug;
    }

    public function create(array $data): int
    {
        if (!isset($data['menu_order'])) {
            $data['menu_order'] = (int) $this->app->db()->value('SELECT COALESCE(MAX(menu_order), 0) + 1 FROM pages');
        }
        return $this->app->db()->insert('pages', $data);
    }

    public function update(int $id, array $data): void
    {
        $this->app->db()->update('pages', $data + ['updated_at' => gmdate('Y-m-d H:i:s')], ['id' => $id]);
    }

    public function delete(int $id): void
    {
        $this->app->db()->delete('pages', ['id' => $id]);
    }

    /** @param list<int> $ids pages in their new menu order */
    public function reorder(array $ids): void
    {
        $this->app->db()->transaction(function ($db) use ($ids) {
            foreach (array_values($ids) as $i => $id) {
                $db->run('UPDATE pages SET menu_order = ? WHERE id = ?', [$i, (int) $id]);
            }
        });
    }

    public function count(): int
    {
        return (int) $this->app->db()->value('SELECT COUNT(*) FROM pages');
    }
}
