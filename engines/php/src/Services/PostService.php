<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\HttpException;
use App\Repositories\ActivityRepository;
use App\Repositories\PostRepository;
use App\Support\Str;

/**
 * Create/update/delete posts with validation, sanitising, scheduling,
 * tags, newsletter announcements, cache invalidation and hooks.
 */
final class PostService
{
    public function __construct(private readonly Application $app)
    {
    }

    /**
     * @param array<string, mixed> $input
     * @return array<string, mixed> the saved post
     */
    public function save(array $input, ?int $id = null): array
    {
        $repo = $this->app->get(PostRepository::class);
        $auth = $this->app->auth();
        $existing = $id !== null ? $repo->find($id) : null;
        if ($id !== null && $existing === null) {
            throw HttpException::notFound('Post not found');
        }
        if ($existing !== null) {
            $auth->authorize('edit_post', $existing);
        } else {
            $auth->authorize('publish_posts');
        }

        $errors = [];
        $title = trim((string) ($input['title'] ?? ''));
        if ($title === '') {
            $errors['title'] = 'Give the post a title.';
        } elseif (mb_strlen($title) > 255) {
            $errors['title'] = 'Keep the title under 255 characters.';
        }

        $status = (string) ($input['status'] ?? 'draft');
        if (!in_array($status, ['draft', 'published', 'scheduled'], true)) {
            $errors['status'] = 'Unknown status.';
        }

        // `content` is Markdown (raw HTML inside it is allowed).
        $markdown = str_replace("\r\n", "\n", (string) ($input['content'] ?? ''));
        if ($status !== 'draft' && trim($markdown) === '') {
            $errors['content'] = 'Write something before publishing.';
        }

        $publishedAt = $existing['published_at'] ?? null;
        if ($status === 'scheduled') {
            $when = $this->parseLocalDate((string) ($input['published_at'] ?? ''));
            if ($when === null) {
                $errors['published_at'] = 'Pick a date and time to publish.';
            } else {
                $publishedAt = gmdate('Y-m-d H:i:s', $when);
                if ($when <= time()) {
                    $status = 'published';
                }
            }
        } elseif ($status === 'published') {
            $custom = $this->parseLocalDate((string) ($input['published_at'] ?? ''));
            $publishedAt = $custom !== null ? gmdate('Y-m-d H:i:s', $custom) : ($publishedAt ?? gmdate('Y-m-d H:i:s'));
        }

        $meta = trim((string) ($input['meta_description'] ?? ''));
        if (mb_strlen($meta) > 320) {
            $errors['meta_description'] = 'Keep the description under 320 characters.';
        }

        $tags = $input['tags'] ?? [];
        if (is_string($tags)) {
            $tags = explode(',', $tags);
        }
        $tags = array_values(array_unique(array_filter(array_map(fn ($t) => trim((string) $t), (array) $tags))));
        if (count($tags) > 20) {
            $errors['tags'] = 'Use at most 20 tags.';
        }

        // Site-type fields: validated for the active type, merged over the stored
        // values so fields from a previously used type are kept.
        $fields = self::decodeFields($existing['fields'] ?? null);
        if (array_key_exists('fields', $input) && is_array($input['fields'])) {
            $siteTypes = $this->app->get(SiteTypes::class);
            $siteType = $siteTypes->current();
            [$cleanFields, $fieldErrors] = $siteTypes->validate($input['fields'], $siteType);
            if ($status === 'draft') {
                // Drafts may be incomplete.
                $fieldErrors = array_filter($fieldErrors, fn ($e) => !str_ends_with($e, ' is required.'));
            }
            $errors += $fieldErrors;
            foreach ($siteType['fields'] as $f) {
                unset($fields[$f['key']]);
            }
            $fields = $cleanFields + $fields;
        }

        if ($errors !== []) {
            throw HttpException::badRequest('Please fix the highlighted fields.', $errors);
        }

        $content = $this->app->get(Markdown::class)->toHtml($markdown);
        $content = $this->app->get(ContentSanitizer::class)->cleanForRole($content, $auth->can('unfiltered_html'));
        $content = (string) $this->app->hooks()->apply('post.content', $content);

        $slugInput = trim((string) ($input['slug'] ?? ''));
        $slug = $repo->uniqueSlug($slugInput !== '' ? $slugInput : $title, $id);

        $image = trim((string) ($input['image'] ?? ''));
        if ($image === '' && preg_match('/<img[^>]+src="([^"]+)"/i', $content, $m)) {
            $image = html_entity_decode($m[1]);
        }
        if ($image !== '' && !preg_match('#^(https?://|/)#i', $image)) {
            $image = '/' . ltrim($image, '/');
        }

        $data = [
            'title' => $title,
            'slug' => $slug,
            'content_md' => $markdown,
            'content' => $content,
            'excerpt' => trim((string) ($input['excerpt'] ?? '')) ?: null,
            'image' => $image !== '' ? mb_substr($image, 0, 500) : null,
            'status' => $status,
            'meta_description' => $meta !== '' ? $meta : null,
            'published_at' => $status === 'draft' ? ($existing['published_at'] ?? null) : $publishedAt,
            'fields' => $fields !== [] ? json_encode($fields, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null,
            'notify_subscribers' => !empty($input['notify_subscribers']) ? 1 : (int) ($existing['notify_subscribers'] ?? 0),
        ];

        $db = $this->app->db();
        $postId = $db->transaction(function () use ($repo, $data, $id, $tags, $existing, $auth, $input) {
            if ($id === null) {
                $data['author_id'] = $auth->id();
                $newId = $repo->create($data);
            } else {
                $repo->update($id, $data);
                $newId = $id;
            }
            $repo->syncTags($newId, $tags);
            if (array_key_exists('featured', $input) && $auth->can('edit_others_posts')) {
                $featured = (bool) $input['featured'];
                if ($featured !== (bool) ($existing['featured'] ?? false)) {
                    $repo->setFeatured($newId, $featured);
                }
            }
            return $newId;
        });

        $post = (array) $repo->find($postId);
        $this->afterChange();
        $this->app->get(ActivityRepository::class)->log($id === null ? 'post.create' : 'post.update', $title);
        $this->app->hooks()->dispatch('post.saved', $post, $existing);

        $wasVisible = $existing !== null && $this->isVisible($existing);
        if (!$wasVisible && $this->isVisible($post)) {
            $this->published($post);
        }
        return (array) $repo->find($postId);
    }

    /** Side effects when a post becomes public (now, or later via the scheduler). */
    public function published(array $post): void
    {
        if (!empty($post['notify_subscribers']) && empty($post['notified_at'])
            && $this->app->setting('newsletter.enabled', true)) {
            $this->app->db()->run('UPDATE posts SET notified_at = CURRENT_TIMESTAMP WHERE id = ?', [(int) $post['id']]);
            $this->app->get(Newsletter::class)->announcePost($post);
        }
        $this->app->hooks()->dispatch('post.published', $post);
        $this->afterChange();
    }

    public function delete(int $id): void
    {
        $repo = $this->app->get(PostRepository::class);
        $post = $repo->find($id);
        if ($post === null) {
            throw HttpException::notFound('Post not found');
        }
        $this->app->auth()->authorize('edit_post', $post);
        $repo->delete($id);
        $this->afterChange();
        $this->app->get(ActivityRepository::class)->log('post.delete', (string) $post['title']);
        $this->app->hooks()->dispatch('post.deleted', $post);
    }

    /**
     * @param list<int> $ids
     * @return int affected posts
     */
    public function bulk(string $action, array $ids): int
    {
        $repo = $this->app->get(PostRepository::class);
        $auth = $this->app->auth();
        $count = 0;
        foreach (array_unique(array_map('intval', $ids)) as $id) {
            $post = $repo->find($id);
            if ($post === null || !$auth->can('edit_post', $post)) {
                continue;
            }
            switch ($action) {
                case 'delete':
                    $repo->delete($id);
                    $this->app->hooks()->dispatch('post.deleted', $post);
                    break;
                case 'publish':
                    $repo->update($id, ['status' => 'published', 'published_at' => $post['published_at'] ?? gmdate('Y-m-d H:i:s')]);
                    $fresh = (array) $repo->find($id);
                    if (!$this->isVisible($post) && $this->isVisible($fresh)) {
                        $this->published($fresh);
                    }
                    break;
                case 'draft':
                    $repo->update($id, ['status' => 'draft']);
                    break;
                case 'feature':
                case 'unfeature':
                    if (!$auth->can('edit_others_posts')) {
                        continue 2;
                    }
                    $repo->setFeatured($id, $action === 'feature');
                    break;
                default:
                    throw HttpException::badRequest('Unknown bulk action');
            }
            $count++;
        }
        if ($count > 0) {
            $this->afterChange();
            $this->app->get(ActivityRepository::class)->log('post.bulk_' . $action, $count . ' posts');
        }
        return $count;
    }

    public function toggleFeatured(int $id): bool
    {
        $this->app->auth()->authorize('edit_others_posts');
        $repo = $this->app->get(PostRepository::class);
        $post = $repo->find($id) ?? throw HttpException::notFound('Post not found');
        $featured = !$post['featured'];
        $repo->setFeatured($id, $featured);
        $this->afterChange();
        return $featured;
    }

    /** @param array<string, mixed> $post */
    public function isVisible(array $post): bool
    {
        return in_array($post['status'] ?? '', ['published', 'scheduled'], true)
            && !empty($post['published_at'])
            && strtotime($post['published_at'] . ' UTC') <= time();
    }

    /** Decode the posts.fields JSON column. @return array<string, mixed> */
    public static function decodeFields(mixed $json): array
    {
        if (is_array($json)) {
            return $json;
        }
        $data = is_string($json) && $json !== '' ? json_decode($json, true) : null;
        return is_array($data) ? $data : [];
    }

    private function afterChange(): void
    {
        $this->app->cache()->flush();
    }

    /** Parse "2026-03-01T09:30" in the site timezone into a UTC timestamp. */
    private function parseLocalDate(string $value): ?int
    {
        $value = trim($value);
        if ($value === '') {
            return null;
        }
        try {
            $tz = new \DateTimeZone((string) $this->app->setting('site.timezone', 'UTC'));
        } catch (\Exception) {
            $tz = new \DateTimeZone('UTC');
        }
        try {
            return (new \DateTimeImmutable($value, $tz))->getTimestamp();
        } catch (\Exception) {
            return null;
        }
    }
}
