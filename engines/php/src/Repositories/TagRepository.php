<?php

declare(strict_types=1);

namespace App\Repositories;

use App\Core\Application;
use App\Support\Str;

final class TagRepository
{
    public function __construct(private readonly Application $app)
    {
    }

    /** @return list<array{id:int,name:string,slug:string,posts:int}> */
    public function all(bool $visibleOnly = false): array
    {
        $join = $visibleOnly
            ? 'JOIN post_tags pt ON pt.tag_id = t.id JOIN posts p ON p.id = pt.post_id AND ' . PostRepository::VISIBLE
            : 'LEFT JOIN post_tags pt ON pt.tag_id = t.id';
        return $this->app->db()->all(
            "SELECT t.id, t.name, t.slug, COUNT(pt.post_id) AS posts FROM tags t $join GROUP BY t.id ORDER BY t.name"
        );
    }

    /** @return array<string, mixed>|null */
    public function findBySlug(string $slug): ?array
    {
        return $this->app->db()->one('SELECT * FROM tags WHERE slug = ?', [$slug]);
    }

    public function findOrCreate(string $name): ?int
    {
        $name = trim(preg_replace('/\s+/u', ' ', strip_tags($name)) ?? '');
        $name = mb_substr($name, 0, 60);
        $slug = Str::slug($name, 80);
        if ($slug === '') {
            return null;
        }
        $db = $this->app->db();
        $id = $db->value('SELECT id FROM tags WHERE slug = ?', [$slug]);
        if ($id !== null) {
            return (int) $id;
        }
        $db->insertIgnore('tags', ['name' => $name, 'slug' => $slug]);
        return (int) $db->value('SELECT id FROM tags WHERE slug = ?', [$slug]);
    }

    public function rename(int $id, string $name): void
    {
        $name = mb_substr(trim($name), 0, 60);
        $slug = Str::slug($name, 80);
        if ($slug === '') {
            throw \App\Core\HttpException::badRequest('Tag name is required');
        }
        $clash = $this->app->db()->value('SELECT id FROM tags WHERE slug = ? AND id <> ?', [$slug, $id]);
        if ($clash !== null) {
            // Merge into the existing tag.
            $db = $this->app->db();
            foreach ($db->column('SELECT post_id FROM post_tags WHERE tag_id = ?', [$id]) as $postId) {
                $db->insertIgnore('post_tags', ['post_id' => (int) $postId, 'tag_id' => (int) $clash]);
            }
            $this->delete($id);
            return;
        }
        $this->app->db()->update('tags', ['name' => $name, 'slug' => $slug], ['id' => $id]);
    }

    public function delete(int $id): void
    {
        $this->app->db()->delete('tags', ['id' => $id]);
    }

    public function deleteUnused(): int
    {
        return $this->app->db()->run('DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM post_tags)')->rowCount();
    }
}
