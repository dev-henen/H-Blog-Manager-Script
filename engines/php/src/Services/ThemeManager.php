<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\HttpException;
use App\Repositories\ActivityRepository;
use App\Support\Str;

final class ThemeManager
{
    /** Never extracted from a theme zip: themes are templates and static assets only. */
    public const FORBIDDEN_EXT = ['php', 'phtml', 'phar', 'php3', 'php4', 'php5', 'php7', 'php8', 'pht', 'phps', 'cgi', 'pl', 'py', 'sh', 'exe', 'htaccess'];

    public function __construct(private readonly Application $app)
    {
    }

    /** @return list<array<string, mixed>> */
    public function all(): array
    {
        $active = $this->app->view()->activeTheme();
        $features = $this->app->get(\App\Services\Features\FeatureManager::class);
        $enabled = $features->enabled();
        $themes = [];
        foreach (glob($this->app->path('themes/*'), GLOB_ONLYDIR) ?: [] as $dir) {
            if (!is_dir($dir . '/templates')) {
                continue;
            }
            $slug = basename($dir);
            $meta = json_decode((string) @file_get_contents($dir . '/theme.json'), true);
            $meta = is_array($meta) ? $meta : [];
            $themes[] = [
                'slug' => $slug,
                'name' => (string) ($meta['name'] ?? ucfirst($slug)),
                'version' => (string) ($meta['version'] ?? ''),
                'author' => (string) ($meta['author'] ?? ''),
                'description' => (string) ($meta['description'] ?? ''),
                'screenshot' => !empty($meta['screenshot']) ? "/themes/$slug/" . ltrim((string) $meta['screenshot'], '/') : null,
                'active' => $slug === $active,
                'protected' => $slug === 'default' || !empty($meta['bundled']),
                'features' => array_values(array_map('strval', (array) ($meta['features'] ?? []))),
                'legacy' => (bool) ($meta['converted_from_legacy'] ?? false) && empty($meta['bundled']),
                // Enabled features this theme has no pages for (they use the Default theme's pages).
                'missing_features' => $slug === 'default' ? [] : array_values(array_map(
                    fn ($f) => $f['name'],
                    array_filter($enabled, fn ($f) => !$this->supports($dir, $meta, $f['id']))
                )),
            ];
        }
        usort($themes, fn ($a, $b) => [$b['active'], $a['name']] <=> [$a['active'], $b['name']]);
        return $themes;
    }

    /**
     * Copy the current shared/theme-runtime into every installed theme's runtime/
     * folder and remove files Penrook no longer ships there. Run after an update or
     * rollback (and by `migrate`), so uploaded themes never keep a stale runtime.
     *
     * @return list<string> slugs of the themes that changed
     */
    public function refreshRuntimes(): array
    {
        $src = LegacyThemeConverter::runtimeDir();
        if (!is_dir($src)) {
            return [];
        }
        $shipped = [];
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($src, \FilesystemIterator::SKIP_DOTS));
        foreach ($it as $file) {
            if (!$file->isFile()) {
                continue;
            }
            $rel = str_replace('\\', '/', substr($file->getPathname(), strlen($src) + 1));
            // TypeScript sources and their config are for developers, not themes.
            if (str_starts_with($rel, 'src/') || $rel === 'tsconfig.json') {
                continue;
            }
            $shipped[$rel] = $file->getPathname();
        }

        $changed = [];
        foreach (glob($this->app->path('themes/*'), GLOB_ONLYDIR) ?: [] as $dir) {
            if (!is_dir($dir . '/templates')) {
                continue;
            }
            $runtime = $dir . '/runtime';
            $touched = false;
            foreach ($shipped as $rel => $from) {
                $to = $runtime . '/' . $rel;
                if (is_file($to) && hash_file('sha256', $to) === hash_file('sha256', $from)) {
                    continue;
                }
                @mkdir(dirname($to), 0775, true);
                if (@copy($from, $to)) {
                    $touched = true;
                }
            }
            if (is_dir($runtime)) {
                $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($runtime, \FilesystemIterator::SKIP_DOTS));
                foreach ($it as $file) {
                    $rel = str_replace('\\', '/', substr($file->getPathname(), strlen($runtime) + 1));
                    if ($file->isFile() && !isset($shipped[$rel]) && @unlink($file->getPathname())) {
                        $touched = true;
                    }
                }
            }
            if ($touched) {
                $changed[] = basename($dir);
            }
        }
        return $changed;
    }

    /**
     * A theme supports a feature when theme.json lists it in "features", or when it
     * has every template the feature's pages use.
     */
    private function supports(string $dir, array $meta, string $featureId): bool
    {
        if (in_array($featureId, array_map('strval', (array) ($meta['features'] ?? [])), true)) {
            return true;
        }
        $templates = $this->app->get(\App\Services\Features\FeatureManager::class)->templatesOf($featureId);
        foreach ($templates as $name) {
            if (!is_file($dir . '/templates/' . $name)) {
                return false;
            }
        }
        return $templates !== [];
    }

    public function activate(string $slug): void
    {
        $slug = $this->cleanSlug($slug);
        if (!is_dir($this->app->path("themes/$slug/templates"))) {
            throw HttpException::notFound('Theme not found');
        }
        $this->app->settings()->set('theme.active', $slug);
        $this->app->cache()->flush();
        $this->app->get(ActivityRepository::class)->log('theme.activate', $slug);
    }

    public function delete(string $slug): void
    {
        $slug = $this->cleanSlug($slug);
        if ($slug === 'default') {
            throw HttpException::badRequest('The default theme cannot be deleted.');
        }
        if ($slug === $this->app->view()->activeTheme()) {
            throw HttpException::badRequest('Activate another theme before deleting this one.');
        }
        $dir = $this->app->path("themes/$slug");
        if (!is_dir($dir)) {
            throw HttpException::notFound('Theme not found');
        }
        $meta = json_decode((string) @file_get_contents($dir . '/theme.json'), true);
        if (is_array($meta) && !empty($meta['bundled'])) {
            throw HttpException::badRequest('Built-in themes cannot be deleted. They are kept up to date by Penrook updates.');
        }
        $this->rrmdir($dir);
        $this->app->get(ActivityRepository::class)->log('theme.delete', $slug);
    }

    /**
     * Install from an uploaded file: a .penrook bundle or a .zip.
     *
     * @return array{slug:string,name:string,converted:bool,warnings:list<string>}
     */
    public function install(string $path, string $originalName): array
    {
        $head = (string) @file_get_contents($path, false, null, 0, 8192);
        if (ThemeBundle::looksLikeBundle($head)) {
            return $this->installBundle((string) file_get_contents($path), pathinfo($originalName, PATHINFO_FILENAME));
        }
        return $this->installZip($path, $originalName);
    }

    /**
     * Install from .penrook text (uploaded or pasted from an AI chat).
     *
     * @return array{slug:string,name:string,converted:bool,warnings:list<string>}
     */
    public function installBundle(string $text, string $fallbackName = 'theme'): array
    {
        $tmp = $this->app->path('storage/tmp/theme-' . bin2hex(random_bytes(6)));
        try {
            try {
                $result = $this->app->get(ThemeBundle::class)->unpack($text, $tmp);
            } catch (\RuntimeException $e) {
                throw HttpException::badRequest($e->getMessage());
            }
            $meta = json_decode((string) @file_get_contents($tmp . '/theme.json'), true);
            $meta = array_merge(is_array($meta) ? $meta : [], $result['meta']);
            if (!is_dir($tmp . '/templates')) {
                throw HttpException::badRequest('The bundle has no templates/ files.');
            }
            file_put_contents($tmp . '/theme.json', json_encode($meta + ['name' => $fallbackName, 'version' => '1.0.0'], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n");
            return $this->finalize($tmp, (string) ($meta['name'] ?? $fallbackName), false, $result['warnings']);
        } finally {
            $this->rrmdir($tmp);
        }
    }

    /** Export an installed theme as .penrook text. */
    public function export(string $slug): string
    {
        $slug = $this->cleanSlug($slug);
        $dir = $this->app->path("themes/$slug");
        if ($slug === '' || !is_dir($dir . '/templates')) {
            throw HttpException::notFound('Theme not found');
        }
        return $this->app->get(ThemeBundle::class)->pack($dir);
    }

    /**
     * Move a prepared theme folder into themes/, after checking that every
     * template compiles. Broken themes are rejected with readable errors.
     *
     * @param list<string> $warnings
     * @return array{slug:string,name:string,converted:bool,warnings:list<string>}
     */
    private function finalize(string $root, string $baseName, bool $converted, array $warnings): array
    {
        $errors = $this->app->view()->lintDirectory($root . '/templates');
        if ($errors !== []) {
            throw HttpException::badRequest(
                'The theme has template errors, so it was not installed. Fix these (or send them back to your AI) and import again.',
                $errors
            );
        }
        // Only themes shipped with Penrook are "bundled" (protected from deletion);
        // an uploaded theme copied from the default one must not inherit that.
        $metaFile = $root . '/theme.json';
        $meta = json_decode((string) @file_get_contents($metaFile), true);
        if (is_array($meta) && array_key_exists('bundled', $meta)) {
            unset($meta['bundled']);
            file_put_contents($metaFile, json_encode($meta, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n");
        }
        // Every theme gets the current shared runtime (cookie notice, media player,
        // infinite scroll) in runtime/, so themes never ship it.
        LegacyThemeConverter::copyRuntime($root);

        $slug = $this->uniqueSlug(Str::slug($baseName, 40) ?: 'theme');
        $dest = $this->app->path("themes/$slug");
        if (!@rename($root, $dest)) {
            throw new HttpException(500, 'Could not move the theme into themes/. Check folder permissions.');
        }
        $this->app->get(ActivityRepository::class)->log('theme.install', $slug);
        return ['slug' => $slug, 'name' => $this->title($baseName), 'converted' => $converted, 'warnings' => $warnings];
    }

    /**
     * Install a theme from a zip. Accepts Penrook themes (theme.json +
     * templates/) and 1.x themes (tmpl/*.tpl), which are converted to Twig.
     *
     * @return array{slug:string,name:string,converted:bool,warnings:list<string>}
     */
    public function installZip(string $zipPath, string $originalName): array
    {
        if (!class_exists(\ZipArchive::class)) {
            throw HttpException::badRequest('The PHP zip extension is required to install themes.');
        }
        $zip = new \ZipArchive();
        if ($zip->open($zipPath) !== true) {
            throw HttpException::badRequest('That file is not a valid zip archive.');
        }
        $tmp = $this->app->path('storage/tmp/theme-' . bin2hex(random_bytes(6)));
        @mkdir($tmp, 0775, true);
        $warnings = [];
        try {
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = str_replace('\\', '/', (string) $zip->getNameIndex($i));
                if ($name === '' || str_starts_with($name, '/') || preg_match('#(^|/)\.\.(/|$)#', $name)) {
                    throw HttpException::badRequest('The zip contains unsafe paths.');
                }
                if (str_ends_with($name, '/') || str_starts_with(basename($name), '.') || str_contains($name, '__MACOSX')) {
                    continue;
                }
                $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
                if (in_array($ext, self::FORBIDDEN_EXT, true)) {
                    $warnings[] = "Skipped $name (not allowed in themes)";
                    continue;
                }
                $target = $tmp . '/' . $name;
                @mkdir(dirname($target), 0775, true);
                file_put_contents($target, (string) $zip->getFromIndex($i));
            }
            $zip->close();

            $root = $this->locateRoot($tmp);
            $legacy = is_dir($root . '/tmpl') && !is_dir($root . '/templates');
            $meta = json_decode((string) @file_get_contents($root . '/theme.json'), true);
            $baseName = is_array($meta) && !empty($meta['name'])
                ? (string) $meta['name']
                : preg_replace('/(-main|-master)$/i', '', basename($root === $tmp ? pathinfo($originalName, PATHINFO_FILENAME) : $root));
            if ($legacy) {
                // Convert into a sibling folder; asset URLs need the final slug.
                $slug = $this->uniqueSlug(Str::slug((string) $baseName, 40) ?: 'theme');
                $converted = $tmp . '-converted';
                $warnings = array_merge($warnings, $this->app->get(LegacyThemeConverter::class)->convert($root, $converted, $slug, $this->title((string) $baseName)));
                try {
                    return $this->finalize($converted, $slug, true, $warnings);
                } finally {
                    $this->rrmdir($converted);
                }
            }
            if (!is_dir($root . '/templates')) {
                throw HttpException::badRequest('This zip is not a theme: no templates/ (or legacy tmpl/) folder found.');
            }
            if (!is_file($root . '/theme.json')) {
                file_put_contents($root . '/theme.json', json_encode(['name' => $this->title((string) $baseName), 'version' => '1.0.0'], JSON_PRETTY_PRINT));
            }
            return $this->finalize($root, (string) $baseName, false, $warnings);
        } finally {
            $this->rrmdir($tmp);
        }
    }

    private function locateRoot(string $dir): string
    {
        if (is_dir($dir . '/templates') || is_dir($dir . '/tmpl')) {
            return $dir;
        }
        $subs = glob($dir . '/*', GLOB_ONLYDIR) ?: [];
        foreach ($subs as $sub) {
            if (is_dir($sub . '/templates') || is_dir($sub . '/tmpl')) {
                return $sub;
            }
        }
        throw HttpException::badRequest('This zip is not a theme: no templates/ (or legacy tmpl/) folder found.');
    }

    private function uniqueSlug(string $base): string
    {
        $slug = $base;
        $i = 2;
        while (is_dir($this->app->path("themes/$slug"))) {
            $slug = $base . '-' . $i++;
        }
        return $slug;
    }

    private function title(string $name): string
    {
        return ucwords(str_replace(['-', '_'], ' ', $name));
    }

    private function cleanSlug(string $slug): string
    {
        return preg_replace('/[^a-z0-9_-]/i', '', $slug) ?? '';
    }

    private function rrmdir(string $dir): void
    {
        if (!is_dir($dir)) {
            return;
        }
        $it = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($it as $f) {
            $f->isDir() ? @rmdir($f->getPathname()) : @unlink($f->getPathname());
        }
        @rmdir($dir);
    }
}
