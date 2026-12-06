<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\ActivityRepository;
use App\Services\ThemeBundle;
use App\Services\ThemeManager;

/** Themes (install/export/AI kit) and plugins. */
final class AppearanceController extends AdminController
{
    public function themes(): Response
    {
        $this->authorize('manage_themes');
        return $this->ok(['items' => $this->themesService()->all()]);
    }

    public function activate(Request $request): Response
    {
        $this->authorize('manage_themes');
        $this->themesService()->activate($request->param('slug'));
        return $this->ok(['message' => 'Theme activated']);
    }

    /** Upload a .penrook or .zip file (field "theme"), or paste .penrook text (field "bundle"). */
    public function install(Request $request): Response
    {
        $this->authorize('manage_themes');
        $text = (string) $request->input('bundle', '');
        if (trim($text) !== '') {
            $result = $this->themesService()->installBundle($text, 'ai-theme');
        } else {
            $file = $request->file('theme');
            if ($file === null || ($file['error'] ?? 1) !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) {
                throw HttpException::badRequest('Choose a .penrook or .zip theme file.');
            }
            if ($file['size'] > ThemeBundle::MAX_BYTES) {
                throw HttpException::badRequest('Theme files can be at most 25 MB.');
            }
            $result = $this->themesService()->install($file['tmp_name'], (string) $file['name']);
        }
        $message = $result['converted']
            ? "Installed \"{$result['name']}\" (converted from a 1.x theme)."
            : "Installed \"{$result['name']}\".";
        return $this->ok($result + ['message' => $message], 201);
    }

    public function export(Request $request): Response
    {
        $this->authorize('manage_themes');
        $slug = $request->param('slug');
        return Response::download($this->themesService()->export($slug), $slug . '.penrook', 'text/plain; charset=UTF-8');
    }

    public function destroy(Request $request): Response
    {
        $this->authorize('manage_themes');
        $this->themesService()->delete($request->param('slug'));
        return $this->ok(['message' => 'Theme deleted']);
    }

    /**
     * The "build a theme with AI" kit: one Markdown file with the rules, the
     * full template contract and the default theme as a worked example.
     */
    public function aiKit(): Response
    {
        $this->authorize('manage_themes');
        $guide = (string) @file_get_contents($this->app->path('docs/penrook-theme-kit.md'));
        if ($guide === '') {
            throw new HttpException(500, 'docs/penrook-theme-kit.md is missing.');
        }
        // runtime/ is added to every theme on install, so the example leaves it out.
        $example = $this->app->get(ThemeBundle::class)->pack($this->app->path('themes/default'), ['runtime/']);
        $kit = strtr($guide, [
            '{{SITE_NAME}}' => (string) $this->app->setting('site.name'),
            '{{VERSION}}' => \App\Core\Application::VERSION,
            '{{FEATURES}}' => $this->featureList(),
            '{{DEFAULT_THEME_BUNDLE}}' => $example,
        ]);
        return Response::download($kit, 'penrook-theme-kit.md', 'text/markdown; charset=UTF-8');
    }

    /** Enabled features with their collections and fields, for the AI theme kit. */
    private function featureList(): string
    {
        $enabled = $this->app->get(\App\Services\Features\FeatureManager::class)->enabled();
        if ($enabled === []) {
            return '_None yet. The theme may still include feature pages; they are used when a feature is turned on._';
        }
        $out = [];
        foreach ($enabled as $f) {
            $out[] = '### ' . $f['name'] . ' (`' . $f['id'] . '`)';
            foreach ($f['collections'] as $c) {
                $where = $c['route'] !== null
                    ? 'pages `' . $c['route'] . '` (`' . $c['templates']['index'] . '`) and `' . $c['route'] . '/{slug}` (`' . $c['templates']['item'] . '`)'
                    : 'no pages of its own' . ($c['parent'] ? '; shown on its parent\'s page as `children.' . $c['id'] . '`' : '');
                $out[] = '';
                $out[] = '**' . $c['labels']['items'] . '** (`' . $c['id'] . '`): ' . $where . '.';
                $out[] = '';
                $out[] = $this->fieldTable(['fields' => $c['fields']]);
            }
            $out[] = '';
        }
        return implode("\n", $out);
    }

    /** Markdown table of a collection's fields, for the AI theme kit. */
    private function fieldTable(array $type): string
    {
        if ($type['fields'] === []) {
            return '_No extra fields._';
        }
        $rows = ["| Key | Label | Type | Notes |", "|---|---|---|---|"];
        foreach ($type['fields'] as $f) {
            $notes = [];
            if ($f['type'] === 'select') {
                $notes[] = 'one of: ' . implode(', ', $f['options']);
            }
            if (in_array($f['type'], ['media', 'gallery'], true)) {
                $notes[] = 'accepts ' . $f['accept'];
            }
            if ($f['type'] === 'relation') {
                $notes[] = 'id of an item in ' . $f['collection'] . ($f['parent'] ? ' (its parent)' : '');
            }
            if ($f['required']) {
                $notes[] = 'required when published';
            }
            $rows[] = sprintf('| `%s` | %s | %s | %s |', $f['key'], str_replace('|', '/', $f['label']), $f['type'], implode('; ', $notes));
        }
        return implode("\n", $rows);
    }

    /** Header and footer menus: every link, in order, with its places. */
    public function menus(): Response
    {
        $this->authorize('manage_themes');
        return $this->ok(['items' => $this->app->get(\App\Services\Menus::class)->items()]);
    }

    public function saveMenus(Request $request): Response
    {
        $this->authorize('manage_themes');
        $menus = $this->app->get(\App\Services\Menus::class);
        $menus->save((array) $request->input('items', []));
        return $this->ok(['message' => 'Menus saved', 'items' => $menus->items()]);
    }

    public function plugins(): Response
    {
        $this->authorize('manage_plugins');
        $enabled = (array) $this->app->setting('plugins.enabled', []);
        $items = [];
        foreach (glob($this->app->path('plugins/*/plugin.php')) ?: [] as $file) {
            $slug = basename(dirname($file));
            $meta = json_decode((string) @file_get_contents(dirname($file) . '/plugin.json'), true);
            $meta = is_array($meta) ? $meta : [];
            $items[] = [
                'slug' => $slug,
                'name' => (string) ($meta['name'] ?? $slug),
                'description' => (string) ($meta['description'] ?? ''),
                'version' => (string) ($meta['version'] ?? ''),
                'author' => (string) ($meta['author'] ?? ''),
                'settings' => $meta['settings'] ?? [],
                'enabled' => in_array($slug, $enabled, true),
            ];
        }
        return $this->ok(['items' => $items]);
    }

    public function togglePlugin(Request $request): Response
    {
        $this->authorize('manage_plugins');
        $slug = preg_replace('/[^a-z0-9_-]/i', '', $request->param('slug')) ?? '';
        if (!is_file($this->app->path("plugins/$slug/plugin.php"))) {
            throw HttpException::notFound('Plugin not found');
        }
        $enabled = array_values(array_filter((array) $this->app->setting('plugins.enabled', []), fn ($p) => $p !== $slug));
        $on = $request->bool('enabled');
        if ($on) {
            $enabled[] = $slug;
        }
        $this->app->settings()->set('plugins.enabled', $enabled);
        $this->app->cache()->flush();
        $this->app->get(ActivityRepository::class)->log($on ? 'plugin.enable' : 'plugin.disable', $slug);
        return $this->ok(['message' => $on ? 'Plugin enabled' : 'Plugin disabled']);
    }

    private function themesService(): ThemeManager
    {
        return $this->app->get(ThemeManager::class);
    }
}
