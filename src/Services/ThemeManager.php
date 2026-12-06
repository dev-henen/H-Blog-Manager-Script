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
                'protected' => $slug === 'default',
                'legacy' => (bool) ($meta['converted_from_legacy'] ?? false),
            ];
        }
        usort($themes, fn ($a, $b) => [$b['active'], $a['name']] <=> [$a['active'], $b['name']]);
        return $themes;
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
        $this->rrmdir($dir);
        $this->app->get(ActivityRepository::class)->log('theme.delete', $slug);
    }

    /**
     * Install a theme from an uploaded zip. Accepts Penrook themes
     * (theme.json + templates/) and 1.x themes (tmpl/*.tpl), which are
     * converted to Twig automatically.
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
            $slug = $this->uniqueSlug(Str::slug((string) $baseName, 40) ?: 'theme');
            $dest = $this->app->path("themes/$slug");

            if ($legacy) {
                $warnings = array_merge($warnings, $this->app->get(LegacyThemeConverter::class)->convert($root, $dest, $slug, $this->title((string) $baseName)));
            } else {
                if (!is_dir($root . '/templates')) {
                    throw HttpException::badRequest('This zip is not a theme: no templates/ (or legacy tmpl/) folder found.');
                }
                if (!@rename($root, $dest)) {
                    throw new HttpException(500, 'Could not move the theme into themes/. Check folder permissions.');
                }
                if (!is_file($dest . '/theme.json')) {
                    file_put_contents($dest . '/theme.json', json_encode(['name' => $this->title((string) $baseName), 'version' => '1.0.0'], JSON_PRETTY_PRINT));
                }
            }
            $this->app->get(ActivityRepository::class)->log('theme.install', $slug);
            return ['slug' => $slug, 'name' => $this->title((string) $baseName), 'converted' => $legacy, 'warnings' => $warnings];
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
