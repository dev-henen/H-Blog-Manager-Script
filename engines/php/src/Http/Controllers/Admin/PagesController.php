<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\ActivityRepository;
use App\Repositories\PageRepository;
use App\Services\ContentSanitizer;
use App\Services\Design\DesignRenderer;
use App\Services\Design\DesignSchema;
use App\Services\Markdown;

final class PagesController extends AdminController
{
    public function index(Request $request): Response
    {
        $this->authorize('manage_pages');
        return $this->ok(['items' => $this->repo()->all(mb_substr($request->string('q'), 0, 100))]);
    }

    public function show(Request $request): Response
    {
        $this->authorize('manage_pages');
        $page = $this->repo()->find($this->id($request)) ?? throw HttpException::notFound('Page not found');
        $page['editor_content'] = $page['content_md'] ?? $page['content'];
        $page['design'] = $page['design'] !== null ? json_decode((string) $page['design'], true) : null;
        return $this->ok(['page' => $page]);
    }

    /** POST /pages/design/render: a design's HTML (the designer's "copy HTML" and checks). */
    public function renderDesign(Request $request): Response
    {
        $this->authorize('manage_pages');
        $layout = $request->string('layout') === 'canvas' ? 'canvas' : 'theme';
        $design = (new DesignSchema($this->auth()->can('unfiltered_html')))->validate($this->designInput($request));
        return $this->ok(['html' => $this->app->get(DesignRenderer::class)->render($design, $layout, $this->host())]);
    }

    public function store(Request $request): Response
    {
        $this->authorize('manage_pages');
        $data = $this->validated($request, null);
        $id = $this->repo()->create($data);
        $this->changed('page.create', $data['title']);
        return $this->ok(['page' => $this->repo()->find($id), 'message' => 'Page created'], 201);
    }

    public function update(Request $request): Response
    {
        $this->authorize('manage_pages');
        $id = $this->id($request);
        $existing = $this->repo()->find($id) ?? throw HttpException::notFound('Page not found');
        $data = $this->validated($request, $existing);
        $this->repo()->update($id, $data);
        $this->changed('page.update', $data['title']);
        return $this->ok(['page' => $this->repo()->find($id), 'message' => 'Page saved']);
    }

    public function destroy(Request $request): Response
    {
        $this->authorize('manage_pages');
        $page = $this->repo()->find($this->id($request)) ?? throw HttpException::notFound('Page not found');
        if ($page['is_system']) {
            throw HttpException::badRequest('Built-in pages (About, Contact, Privacy Policy) can be hidden from the menu or set to draft, but not deleted.');
        }
        $this->repo()->delete((int) $page['id']);
        $this->changed('page.delete', (string) $page['title']);
        return $this->ok(['message' => 'Page deleted']);
    }

    public function reorder(Request $request): Response
    {
        $this->authorize('manage_pages');
        $this->repo()->reorder(array_map('intval', (array) $request->input('ids', [])));
        $this->app->cache()->flush();
        return $this->ok(['message' => 'Menu order saved']);
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, ?array $existing): array
    {
        $title = mb_substr($request->string('title'), 0, 255);
        $errors = [];
        if ($title === '') {
            $errors['title'] = 'Give the page a title.';
        }
        $status = $request->string('status', 'published');
        if (!in_array($status, ['draft', 'published'], true)) {
            $errors['status'] = 'Unknown status.';
        }
        if ($errors !== []) {
            throw HttpException::badRequest('Please fix the highlighted fields.', $errors);
        }
        $layout = $request->has('layout') ? $request->string('layout') : (string) ($existing['layout'] ?? 'theme');
        if (!in_array($layout, ['theme', 'canvas'], true)) {
            throw HttpException::badRequest('Unknown layout.', ['layout' => 'Choose inside the theme or full canvas.']);
        }
        if ($request->has('design') && $request->input('design') !== null) {
            // A designed page: the design is validated and rendered to HTML now.
            $design = (new DesignSchema($this->auth()->can('unfiltered_html')))->validate($this->designInput($request));
            $markdown = null;
            $content = $this->app->get(DesignRenderer::class)->render($design, $layout, $this->host());
            $designJson = json_encode($design, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        } elseif (!$request->has('design') && $existing !== null && $existing['design'] !== null) {
            // Saved without the design (e.g. "show in menu" from the list): keep it; re-render for the layout.
            $design = json_decode((string) $existing['design'], true);
            $markdown = null;
            $content = $this->app->get(DesignRenderer::class)->render($design, $layout, $this->host());
            $designJson = (string) $existing['design'];
        } elseif (!$request->has('content') && $existing !== null) {
            // Settings only (Pages is page management): the written content stays as it is.
            $markdown = $existing['content_md'];
            $content = (string) $existing['content'];
            $designJson = null;
            $layout = 'theme';
        } else {
            $markdown = str_replace("\r\n", "\n", (string) $request->input('content', ''));
            $content = $this->app->get(ContentSanitizer::class)->cleanForRole(
                $this->app->get(Markdown::class)->toHtml($markdown),
                $this->auth()->can('unfiltered_html')
            );
            $designJson = null;
            $layout = 'theme';
        }
        $slugInput = $request->string('slug');
        $id = $existing !== null ? (int) $existing['id'] : null;
        // System pages keep their URL so theme links (/p/about, /p/contact) never break.
        $slug = $existing !== null && $existing['is_system']
            ? $existing['slug']
            : $this->repo()->uniqueSlug($slugInput !== '' ? $slugInput : $title, $id);
        $meta = mb_substr($request->string('meta_description'), 0, 320);
        return [
            'title' => $title,
            'slug' => $slug,
            'content_md' => $markdown,
            'content' => $content,
            'status' => $status,
            'show_in_menu' => $request->bool('show_in_menu') ? 1 : 0,
            'meta_description' => $meta !== '' ? $meta : null,
            'design' => $designJson,
            'layout' => $layout,
        ];
    }

    private function designInput(Request $request): mixed
    {
        $raw = $request->input('design');
        return is_string($raw) ? json_decode($raw, true) : $raw;
    }

    /** The site's host name (video embeds that need it, e.g. Twitch). */
    private function host(): string
    {
        return (string) parse_url($this->app->url('/'), PHP_URL_HOST);
    }

    private function repo(): PageRepository
    {
        return $this->app->get(PageRepository::class);
    }

    private function changed(string $action, string $subject): void
    {
        $this->app->cache()->flush();
        $this->app->get(ActivityRepository::class)->log($action, $subject);
        $this->app->hooks()->dispatch('page.saved', $subject);
    }
}
