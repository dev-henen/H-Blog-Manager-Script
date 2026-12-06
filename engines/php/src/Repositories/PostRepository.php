<?php

declare(strict_types=1);

namespace App\Repositories;

use App\Core\Application;
use App\Core\Database;
use App\Support\Str;

final class PostRepository
{
    /** A post is public once published (or scheduled) and its date has passed. */
    public const VISIBLE = "p.status IN ('published','scheduled') AND p.published_at <= CURRENT_TIMESTAMP";

    private const LIST_COLUMNS = 'p.id, p.author_id, p.title, p.slug, p.excerpt, p.image, p.status, p.featured,
        p.featured_at, p.views, p.published_at, p.created_at, p.updated_at, p.meta_description,
        p.notify_subscribers, p.fields, SUBSTRING(p.content, 1, 4000) AS content_head, u.name AS author_name';

    public function __construct(private readonly Application $app)
    {
    }

    private function db(): Database
    {
        return $this->app->db();
    }

    /**
     * Filters: visible(bool), status, q, tag (slug), tag_id, featured(bool),
     * author_id, exclude_id, ids(list), order (newest|oldest|views|featured|updated|title).
     *
     * @return list<array<string, mixed>>
     */
    public function list(array $filters = [], int $limit = 20, int $offset = 0): array
    {
        [$where, $params] = $this->filters($filters);
        $order = $this->order((string) ($filters['order'] ?? 'newest'));
        $params['limit'] = max(1, min($limit, 500));
        $params['offset'] = max(0, $offset);
        $rows = $this->db()->all(
            'SELECT ' . self::LIST_COLUMNS . ' FROM posts p LEFT JOIN users u ON u.id = p.author_id
             WHERE ' . $where . ' ORDER BY ' . $order . ' LIMIT :limit OFFSET :offset',
            $params
        );
        return $this->attachTags($rows);
    }

    public function count(array $filters = []): int
    {
        [$where, $params] = $this->filters($filters);
        return (int) $this->db()->value("SELECT COUNT(*) FROM posts p WHERE $where", $params);
    }

    /** @return array{items:list<array<string,mixed>>,total:int,page:int,per_page:int,pages:int} */
    public function paginate(array $filters, int $page, int $perPage): array
    {
        $page = max(1, $page);
        $total = $this->count($filters);
        return [
            'items' => $this->list($filters, $perPage, ($page - 1) * $perPage),
            'total' => $total,
            'page' => $page,
            'per_page' => $perPage,
            'pages' => (int) max(1, ceil($total / max(1, $perPage))),
        ];
    }

    /** @return array<string, mixed>|null */
    public function find(int $id): ?array
    {
        $row = $this->db()->one(
            'SELECT p.*, u.name AS author_name FROM posts p LEFT JOIN users u ON u.id = p.author_id WHERE p.id = ?',
            [$id]
        );
        return $row ? $this->attachTags([$row])[0] : null;
    }

    /** @return array<string, mixed>|null */
    public function findBySlug(string $slug, bool $visibleOnly = true): ?array
    {
        $sql = 'SELECT p.*, u.name AS author_name FROM posts p LEFT JOIN users u ON u.id = p.author_id WHERE p.slug = ?';
        if ($visibleOnly) {
            $sql .= ' AND ' . self::VISIBLE;
        }
        $row = $this->db()->one($sql, [$slug]);
        return $row ? $this->attachTags([$row])[0] : null;
    }

    public function visibleIdBySlug(string $slug): ?int
    {
        $id = $this->db()->value('SELECT p.id FROM posts p WHERE p.slug = ? AND ' . self::VISIBLE, [$slug]);
        return $id === null ? null : (int) $id;
    }

    /**
     * Full-text search over published posts; falls back to LIKE for short terms
     * (InnoDB ignores words under 3 characters).
     *
     * @return list<array<string, mixed>>
     */
    public function search(string $query, int $limit = 30, int $offset = 0): array
    {
        $query = trim(mb_substr($query, 0, 100));
        if ($query === '') {
            return [];
        }
        $words = array_filter(preg_split('/[^\p{L}\p{N}]+/u', $query) ?: [], fn ($w) => mb_strlen($w) >= 3);
        $dialect = $this->db()->dialect();
        if ($words !== []) {
            $fts = $dialect->postSearch(array_values($words));
            $rows = $this->db()->all(
                'SELECT ' . self::LIST_COLUMNS . ', ' . $fts['score'] . ' AS score
                 FROM posts p LEFT JOIN users u ON u.id = p.author_id
                 WHERE ' . self::VISIBLE . ' AND ' . $fts['where'] . '
                 ORDER BY score DESC, p.published_at DESC LIMIT :limit OFFSET :offset',
                ['q1' => $fts['param'], 'q2' => $fts['param'], 'limit' => $limit, 'offset' => $offset]
            );
            if ($rows !== []) {
                return $this->attachTags($rows);
            }
        }
        $like = '%' . addcslashes($query, '%_\\') . '%';
        $op = $dialect->like();
        $rows = $this->db()->all(
            'SELECT ' . self::LIST_COLUMNS . ' FROM posts p LEFT JOIN users u ON u.id = p.author_id
             WHERE ' . self::VISIBLE . " AND (p.title $op :l1 OR p.content $op :l2)
             ORDER BY p.published_at DESC LIMIT :limit OFFSET :offset",
            ['l1' => $like, 'l2' => $like, 'limit' => $limit, 'offset' => $offset]
        );
        return $this->attachTags($rows);
    }

    /** @return list<array<string, mixed>> posts sharing tags with $post */
    public function related(array $post, int $limit = 4): array
    {
        $tagIds = array_column($post['tags'] ?? [], 'id');
        if ($tagIds === []) {
            return $this->list(['visible' => true, 'exclude_id' => (int) $post['id']], $limit);
        }
        [$in, $params] = $this->db()->in('pt.tag_id', $tagIds, 't');
        $params['id'] = (int) $post['id'];
        $params['limit'] = $limit;
        $rows = $this->db()->all(
            'SELECT ' . self::LIST_COLUMNS . ', COUNT(*) AS shared FROM posts p
             JOIN post_tags pt ON pt.post_id = p.id LEFT JOIN users u ON u.id = p.author_id
             WHERE ' . $in . ' AND p.id <> :id AND ' . self::VISIBLE . '
             GROUP BY p.id, u.name ORDER BY shared DESC, p.published_at DESC LIMIT :limit',
            $params
        );
        return $this->attachTags($rows);
    }

    /** @return array{previous:?array,next:?array} */
    public function adjacent(array $post): array
    {
        $date = $post['published_at'];
        $prev = $this->db()->one(
            'SELECT p.id, p.title, p.slug, p.image FROM posts p WHERE ' . self::VISIBLE
            . ' AND (p.published_at < ? OR (p.published_at = ? AND p.id < ?)) ORDER BY p.published_at DESC, p.id DESC LIMIT 1',
            [$date, $date, (int) $post['id']]
        );
        $next = $this->db()->one(
            'SELECT p.id, p.title, p.slug, p.image FROM posts p WHERE ' . self::VISIBLE
            . ' AND (p.published_at > ? OR (p.published_at = ? AND p.id > ?)) ORDER BY p.published_at ASC, p.id ASC LIMIT 1',
            [$date, $date, (int) $post['id']]
        );
        return ['previous' => $prev, 'next' => $next];
    }

    public function slugExists(string $slug, ?int $ignoreId = null): bool
    {
        return (bool) $this->db()->value(
            'SELECT COUNT(*) FROM posts WHERE slug = ? AND id <> ?',
            [$slug, $ignoreId ?? 0]
        );
    }

    public function uniqueSlug(string $base, ?int $ignoreId = null): string
    {
        $base = Str::slug($base) ?: 'post';
        $slug = $base;
        $i = 2;
        while ($this->slugExists($slug, $ignoreId)) {
            $slug = $base . '-' . $i++;
        }
        return $slug;
    }

    /** @param array<string, mixed> $data */
    public function create(array $data): int
    {
        return $this->db()->insert('posts', $data);
    }

    /** @param array<string, mixed> $data */
    public function update(int $id, array $data): void
    {
        $this->db()->update('posts', $data + ['updated_at' => gmdate('Y-m-d H:i:s')], ['id' => $id]);
    }

    public function delete(int $id): void
    {
        $this->db()->delete('posts', ['id' => $id]);
    }

    /** @param list<string> $names */
    public function syncTags(int $postId, array $names): void
    {
        $tags = $this->app->get(TagRepository::class);
        $ids = [];
        foreach ($names as $name) {
            $id = $tags->findOrCreate($name);
            if ($id !== null) {
                $ids[$id] = $id;
            }
        }
        $db = $this->db();
        $db->delete('post_tags', ['post_id' => $postId]);
        foreach ($ids as $tagId) {
            $db->insertIgnore('post_tags', ['post_id' => $postId, 'tag_id' => $tagId]);
        }
    }

    public function setFeatured(int $id, bool $featured): void
    {
        $this->db()->run(
            'UPDATE posts SET featured = ?, featured_at = ? WHERE id = ?',
            [$featured ? 1 : 0, $featured ? gmdate('Y-m-d H:i:s') : null, $id]
        );
    }

    public function recordView(int $id): void
    {
        $db = $this->db();
        $db->run('UPDATE posts SET views = views + 1 WHERE id = ?', [$id]);
        $d = $db->dialect();
        $db->run(
            $d->upsert('post_views_daily', ['post_id', 'day', 'views'], ['post_id', 'day'], ['views' => $d->current('post_views_daily', 'views') . ' + 1']),
            ['post_id' => $id, 'day' => gmdate('Y-m-d'), 'views' => 1]
        );
    }

    /** Scheduled posts whose time has come and still need their "published" side effects. */
    public function dueForNotification(): array
    {
        return $this->db()->all(
            "SELECT p.* FROM posts p WHERE " . self::VISIBLE . " AND p.notify_subscribers = 1 AND p.notified_at IS NULL"
        );
    }

    /**
     * @param list<array<string, mixed>> $rows
     * @return list<array<string, mixed>>
     */
    public function attachTags(array $rows): array
    {
        if ($rows === []) {
            return [];
        }
        [$in, $params] = $this->db()->in('pt.post_id', array_map(fn ($r) => (int) $r['id'], $rows), 'p');
        $byPost = [];
        foreach ($this->db()->all(
            "SELECT pt.post_id, t.id, t.name, t.slug FROM post_tags pt JOIN tags t ON t.id = pt.tag_id WHERE $in ORDER BY t.name",
            $params
        ) as $tag) {
            $byPost[(int) $tag['post_id']][] = ['id' => (int) $tag['id'], 'name' => $tag['name'], 'slug' => $tag['slug']];
        }
        foreach ($rows as &$row) {
            $row['tags'] = $byPost[(int) $row['id']] ?? [];
        }
        return $rows;
    }

    /** @return array{0:string,1:array<string,mixed>} */
    private function filters(array $f): array
    {
        $where = ['1 = 1'];
        $params = [];
        if (!empty($f['visible'])) {
            $where[] = self::VISIBLE;
        }
        if (!empty($f['status']) && in_array($f['status'], ['draft', 'published', 'scheduled'], true)) {
            $where[] = 'p.status = :status';
            $params['status'] = $f['status'];
        }
        if (!empty($f['q'])) {
            $like = $this->db()->dialect()->like();
            $where[] = "(p.title $like :q1 OR p.slug $like :q2)";
            $params['q1'] = $params['q2'] = '%' . addcslashes((string) $f['q'], '%_\\') . '%';
        }
        if (!empty($f['tag'])) {
            $where[] = 'EXISTS (SELECT 1 FROM post_tags ft JOIN tags tt ON tt.id = ft.tag_id WHERE ft.post_id = p.id AND tt.slug = :tag)';
            $params['tag'] = (string) $f['tag'];
        }
        if (!empty($f['tag_id'])) {
            $where[] = 'EXISTS (SELECT 1 FROM post_tags ft WHERE ft.post_id = p.id AND ft.tag_id = :tag_id)';
            $params['tag_id'] = (int) $f['tag_id'];
        }
        if (isset($f['featured']) && $f['featured'] !== '' && $f['featured'] !== null) {
            $where[] = 'p.featured = :featured';
            $params['featured'] = $f['featured'] ? 1 : 0;
        }
        if (!empty($f['author_id'])) {
            $where[] = 'p.author_id = :author_id';
            $params['author_id'] = (int) $f['author_id'];
        }
        if (!empty($f['exclude_id'])) {
            $where[] = 'p.id <> :exclude_id';
            $params['exclude_id'] = (int) $f['exclude_id'];
        }
        if (isset($f['ids']) && is_array($f['ids'])) {
            [$in, $inParams] = $this->db()->in('p.id', array_map('intval', $f['ids']), 'id');
            $where[] = $in;
            $params += $inParams;
        }
        return [implode(' AND ', $where), $params];
    }

    private function order(string $order): string
    {
        return match ($order) {
            'oldest' => 'COALESCE(p.published_at, p.created_at) ASC, p.id ASC',
            'views' => 'p.views DESC, p.id DESC',
            'featured' => 'p.featured_at DESC, p.id DESC',
            'updated' => 'p.updated_at DESC, p.id DESC',
            'title' => 'p.title ASC',
            default => 'COALESCE(p.published_at, p.created_at) DESC, p.id DESC',
        };
    }
}
