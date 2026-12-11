<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\ActivityRepository;
use App\Services\Design\Components;
use App\Services\Design\DesignSchema;

/**
 * The Design section's library: reusable sections and page layouts (starting points for pages).
 * Designed pages themselves are pages (PagesController).
 */
final class DesignController extends AdminController
{
    private const KINDS = ['section', 'layout'];

    public function index(Request $request): Response
    {
        $this->authorize('manage_pages');
        $kind = $request->string('kind');
        $sql = 'SELECT id, kind, name, description, design, created_at, updated_at FROM designs';
        $params = [];
        if (in_array($kind, self::KINDS, true)) {
            $sql .= ' WHERE kind = ?';
            $params[] = $kind;
        }
        $rows = $this->app->db()->all($sql . ' ORDER BY name, id', $params);
        return $this->ok(['items' => array_map([$this, 'present'], $rows)]);
    }

    /**
     * GET /design/theme-look: the active theme's stylesheets (links and inline styles from the head of its pages),
     * so the designer's canvas shows designs in the theme's fonts and colours.
     */
    public function themeLook(Request $request): Response
    {
        $this->authorize('manage_pages');
        $links = [];
        $styles = [];
        try {
            $html = $this->app->view()->renderTheme('404', ['page_title' => (string) $this->app->setting('site.name'), 'message' => '']);
            $head = preg_match('#<head\b[^>]*>(.*?)</head>#is', $html, $m) ? $m[1] : '';
            if (preg_match_all('#<link\b[^>]*>#i', $head, $tags)) {
                foreach ($tags[0] as $tag) {
                    if (preg_match('#\brel=["\']?stylesheet#i', $tag) && preg_match('#\bhref=["\']([^"\']+)#i', $tag, $h)) {
                        $links[] = html_entity_decode($h[1], ENT_QUOTES | ENT_HTML5);
                    }
                }
            }
            if (preg_match_all('#<style\b[^>]*>(.*?)</style>#is', $head, $blocks)) {
                $styles = $blocks[1];
            }
        } catch (\Throwable) {
            // A theme that cannot render its 404 page: the canvas stays plain.
        }
        return $this->ok(['links' => $links, 'styles' => $styles]);
    }

    public function show(Request $request): Response
    {
        $this->authorize('manage_pages');
        return $this->ok(['item' => $this->present($this->find($request))]);
    }

    public function store(Request $request): Response
    {
        $this->authorize('manage_pages');
        $data = $this->validated($request, true);
        $id = $this->app->db()->insert('designs', $data);
        $this->app->get(ActivityRepository::class)->log('design.create', $data['name']);
        return $this->ok(['item' => $this->present($this->findId((int) $id)), 'message' => ucfirst($data['kind']) . ' saved'], 201);
    }

    public function update(Request $request): Response
    {
        $this->authorize('manage_pages');
        $row = $this->find($request);
        $data = $this->validated($request, false);
        $this->app->db()->update('designs', $data + ['updated_at' => gmdate('Y-m-d H:i:s')], ['id' => (int) $row['id']]);
        $this->app->get(ActivityRepository::class)->log('design.update', $data['name']);
        // Pages that show this section linked are drawn again with the new version.
        $pages = $row['kind'] === 'section' ? $this->app->get(Components::class)->refreshPagesUsing((int) $row['id']) : 0;
        $message = ucfirst((string) $row['kind']) . ' saved' . ($pages > 0 ? ' and ' . $pages . ' page' . ($pages > 1 ? 's' : '') . ' updated' : '');
        return $this->ok(['item' => $this->present($this->findId((int) $row['id'])), 'message' => $message, 'pages_updated' => $pages]);
    }

    public function destroy(Request $request): Response
    {
        $this->authorize('manage_pages');
        $row = $this->find($request);
        if ($row['kind'] === 'section') {
            // Pages and other designs that link to it keep a copy of its layers.
            $this->app->get(Components::class)->unlinkEverywhere((int) $row['id']);
        }
        $this->app->db()->run('DELETE FROM designs WHERE id = ?', [(int) $row['id']]);
        $this->app->get(ActivityRepository::class)->log('design.delete', (string) $row['name']);
        return $this->ok(['message' => ucfirst((string) $row['kind']) . ' deleted']);
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, bool $creating): array
    {
        $name = trim(mb_substr($request->string('name'), 0, 120));
        if ($name === '') {
            throw HttpException::badRequest('Give it a name.', ['name' => 'Give it a name.']);
        }
        $raw = $request->input('design');
        $design = (new DesignSchema($this->auth()->can('unfiltered_html')))->validate(is_string($raw) ? json_decode($raw, true) : $raw);
        $description = trim(mb_substr($request->string('description'), 0, 300));
        $data = [
            'name' => $name,
            'description' => $description !== '' ? $description : null,
            'design' => json_encode($design, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        ];
        if ($creating) {
            $kind = $request->string('kind');
            if (!in_array($kind, self::KINDS, true)) {
                throw HttpException::badRequest('Unknown kind.', ['kind' => 'A section or a layout.']);
            }
            $data['kind'] = $kind;
        }
        return $data;
    }

    /** @return array<string, mixed> */
    private function present(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'kind' => (string) $row['kind'],
            'name' => (string) $row['name'],
            'description' => (string) ($row['description'] ?? ''),
            'design' => json_decode((string) $row['design'], true),
            'updated_at' => $row['updated_at'],
        ];
    }

    /** @return array<string, mixed> */
    private function find(Request $request): array
    {
        return $this->findId((int) $request->param('id'));
    }

    /** @return array<string, mixed> */
    private function findId(int $id): array
    {
        return $this->app->db()->one('SELECT * FROM designs WHERE id = ?', [$id]) ?? throw HttpException::notFound('Not found');
    }
}
