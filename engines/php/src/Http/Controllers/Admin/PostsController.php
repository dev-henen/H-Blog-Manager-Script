<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\PostRepository;
use App\Repositories\TagRepository;
use App\Services\ContentSanitizer;
use App\Services\Markdown;
use App\Services\PostService;

final class PostsController extends AdminController
{
    public function index(Request $request): Response
    {
        $this->authorize('access_dashboard');
        $filters = [
            'q' => mb_substr($request->string('q'), 0, 100),
            'status' => $request->string('status'),
            'tag' => $request->string('tag'),
            'order' => $request->string('order', 'newest'),
        ];
        if ($request->string('featured') !== '') {
            $filters['featured'] = $request->bool('featured');
        }
        if (!$this->auth()->can('edit_others_posts') || $request->bool('mine')) {
            $filters['author_id'] = (int) $this->user()['id'];
        }
        $result = $this->app->get(PostRepository::class)->paginate($filters, $this->page($request), $this->perPage($request));
        $result['items'] = array_map(fn ($p) => $this->row($p), $result['items']);
        return $this->ok($result);
    }

    public function show(Request $request): Response
    {
        $post = $this->app->get(PostRepository::class)->find($this->id($request));
        if ($post === null) {
            throw HttpException::notFound('Post not found');
        }
        $this->authorize('edit_post', $post);
        $post['published_at_local'] = $this->toLocal($post['published_at']);
        // The editor edits Markdown; 1.x posts have only HTML, which is valid Markdown input.
        $post['editor_content'] = $post['content_md'] ?? $post['content'];
        $post['fields'] = (object) PostService::decodeFields($post['fields'] ?? null);
        return $this->ok(['post' => $post]);
    }

    public function store(Request $request): Response
    {
        $post = $this->app->get(PostService::class)->save($request->json());
        return $this->ok(['post' => $post, 'message' => $this->savedMessage($post)], 201);
    }

    public function update(Request $request): Response
    {
        $post = $this->app->get(PostService::class)->save($request->json(), $this->id($request));
        $post['published_at_local'] = $this->toLocal($post['published_at']);
        $post['fields'] = (object) PostService::decodeFields($post['fields'] ?? null);
        return $this->ok(['post' => $post, 'message' => $this->savedMessage($post)]);
    }

    public function destroy(Request $request): Response
    {
        $this->app->get(PostService::class)->delete($this->id($request));
        return $this->ok(['message' => 'Post deleted']);
    }

    public function bulk(Request $request): Response
    {
        $ids = array_map('intval', (array) $request->input('ids', []));
        $count = $this->app->get(PostService::class)->bulk($request->string('action'), $ids);
        return $this->ok(['count' => $count, 'message' => "$count post(s) updated"]);
    }

    public function feature(Request $request): Response
    {
        $featured = $this->app->get(PostService::class)->toggleFeatured($this->id($request));
        return $this->ok(['featured' => $featured, 'message' => $featured ? 'Added to featured posts' : 'Removed from featured posts']);
    }

    /** Live preview for the Markdown editor: same renderer and sanitiser as saving. */
    public function preview(Request $request): Response
    {
        $this->authorize('access_dashboard');
        $markdown = (string) $request->input('content', '');
        if (strlen($markdown) > 2_000_000) {
            throw HttpException::badRequest('The text is too long to preview.');
        }
        $html = $this->app->get(Markdown::class)->toHtml($markdown);
        $html = $this->app->get(ContentSanitizer::class)->cleanForRole($html, $this->auth()->can('unfiltered_html'));
        return $this->ok(['html' => $html, 'words' => str_word_count(strip_tags($html))]);
    }

    public function tags(): Response
    {
        $this->authorize('access_dashboard');
        return $this->ok(['items' => $this->app->get(TagRepository::class)->all()]);
    }

    public function renameTag(Request $request): Response
    {
        $this->authorize('manage_tags');
        $this->app->get(TagRepository::class)->rename($this->id($request), $request->string('name'));
        $this->app->cache()->flush();
        return $this->ok(['message' => 'Tag updated']);
    }

    public function deleteTag(Request $request): Response
    {
        $this->authorize('manage_tags');
        $this->app->get(TagRepository::class)->delete($this->id($request));
        $this->app->cache()->flush();
        return $this->ok(['message' => 'Tag deleted']);
    }

    public function cleanTags(): Response
    {
        $this->authorize('manage_tags');
        $n = $this->app->get(TagRepository::class)->deleteUnused();
        return $this->ok(['message' => "$n unused tag(s) removed"]);
    }

    private function row(array $p): array
    {
        return [
            'id' => (int) $p['id'],
            'title' => $p['title'],
            'slug' => $p['slug'],
            'status' => $p['status'],
            'featured' => (bool) $p['featured'],
            'views' => (int) $p['views'],
            'image' => $p['image'],
            'author' => $p['author_name'],
            'author_id' => $p['author_id'] !== null ? (int) $p['author_id'] : null,
            'tags' => array_column($p['tags'], 'name'),
            'published_at' => $p['published_at'],
            'updated_at' => $p['updated_at'],
            'can_edit' => $this->auth()->can('edit_post', $p),
        ];
    }

    private function savedMessage(array $post): string
    {
        return match ($post['status']) {
            'published' => 'Post published',
            'scheduled' => 'Post scheduled',
            default => 'Draft saved',
        };
    }

    private function toLocal(?string $utc): ?string
    {
        if (!$utc) {
            return null;
        }
        try {
            $tz = new \DateTimeZone((string) $this->app->setting('site.timezone', 'UTC'));
        } catch (\Exception) {
            $tz = new \DateTimeZone('UTC');
        }
        return (new \DateTimeImmutable($utc, new \DateTimeZone('UTC')))->setTimezone($tz)->format('Y-m-d\TH:i');
    }
}
