<?php

declare(strict_types=1);

namespace App\Repositories;

use App\Core\Application;

final class MediaRepository
{
    public function __construct(private readonly Application $app)
    {
    }

    /** @return array{items:list<array<string,mixed>>,total:int,page:int,per_page:int,pages:int} */
    public function paginate(string $type, string $q, int $page, int $perPage): array
    {
        $where = ['1 = 1'];
        $params = [];
        if (in_array($type, ['image', 'video', 'audio', 'file'], true)) {
            $where[] = 'type = :type';
            $params['type'] = $type;
        }
        if ($q !== '') {
            $where[] = '(original_name LIKE :q1 OR alt LIKE :q2)';
            $params['q1'] = $params['q2'] = '%' . addcslashes($q, '%_\\') . '%';
        }
        $whereSql = implode(' AND ', $where);
        $db = $this->app->db();
        $total = (int) $db->value("SELECT COUNT(*) FROM media WHERE $whereSql", $params);
        $page = max(1, $page);
        $items = $db->all(
            "SELECT * FROM media WHERE $whereSql ORDER BY id DESC LIMIT :limit OFFSET :offset",
            $params + ['limit' => $perPage, 'offset' => ($page - 1) * $perPage]
        );
        return [
            'items' => array_map([$this, 'present'], $items),
            'total' => $total,
            'page' => $page,
            'per_page' => $perPage,
            'pages' => (int) max(1, ceil($total / $perPage)),
        ];
    }

    /** @return array<string, mixed>|null */
    public function find(int $id): ?array
    {
        $row = $this->app->db()->one('SELECT * FROM media WHERE id = ?', [$id]);
        return $row ? $this->present($row) : null;
    }

    public function create(array $data): int
    {
        return $this->app->db()->insert('media', $data);
    }

    public function update(int $id, array $data): void
    {
        $this->app->db()->update('media', $data, ['id' => $id]);
    }

    public function delete(int $id): void
    {
        $this->app->db()->delete('media', ['id' => $id]);
    }

    /** @return array{count:int,size:int} */
    public function totals(): array
    {
        $row = $this->app->db()->one('SELECT COUNT(*) AS c, COALESCE(SUM(size), 0) AS s FROM media');
        return ['count' => (int) ($row['c'] ?? 0), 'size' => (int) ($row['s'] ?? 0)];
    }

    /** @param array<string, mixed> $row */
    public function present(array $row): array
    {
        $row['storage'] = (string) ($row['storage'] ?? 'local');
        $row['url'] = $this->app->get(\App\Services\Media\MediaStorage::class)
            ->driver($row['storage'])->url((string) $row['path'], (string) ($row['mime'] ?? ''));
        return $row;
    }
}
