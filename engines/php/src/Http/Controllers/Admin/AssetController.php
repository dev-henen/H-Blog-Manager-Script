<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\Application;
use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;

/**
 * Serves built front-end files shared by every engine:
 *  - the dashboard (shared/dashboard) at /dashboard/assets/*
 *  - the client renderer (shared/client: js/ and vendor/) at /_penrook/client/*
 * URLs carry ?v=<version> so they can be cached for a year, and ETags make
 * revalidation cheap. TypeScript sources and compiler configs stay private.
 */
final class AssetController
{
    private const TYPES = [
        'css' => 'text/css; charset=UTF-8',
        'js' => 'text/javascript; charset=UTF-8',
        'mjs' => 'text/javascript; charset=UTF-8',
        'svg' => 'image/svg+xml',
        'png' => 'image/png',
        'woff2' => 'font/woff2',
        'json' => 'application/json',
        'txt' => 'text/plain; charset=UTF-8',
        'jpg' => 'image/jpeg',
        'webp' => 'image/webp',
    ];

    public function __construct(private readonly Application $app)
    {
    }

    /**
     * Dashboard files. The shell links them under /dashboard/assets/b<build>/…, where the build id
     * changes whenever any file changes (see buildId()); modules import each other with relative
     * paths, so they all inherit it. Those URLs are cached for good; plain URLs are revalidated.
     */
    public function dashboard(Request $request): Response
    {
        $path = $request->param('path');
        $versioned = (bool) preg_match('#^b[0-9a-f]{6,40}/#', $path);
        if ($versioned) {
            $request->params['path'] = (string) preg_replace('#^b[0-9a-f]{6,40}/#', '', $path);
        }
        return $this->serve($request, 'shared/dashboard', null, $versioned);
    }

    /** Changes whenever a dashboard file changes (built JS, CSS, vendor files). */
    public static function buildId(string $dir): string
    {
        $parts = [];
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) {
            $rel = str_replace('\\', '/', substr($f->getPathname(), strlen($dir) + 1));
            if ($f->isFile() && !str_starts_with($rel, 'src/')) {
                $parts[] = $rel . ':' . $f->getMTime() . ':' . $f->getSize();
            }
        }
        sort($parts);
        return substr(md5(implode('|', $parts)), 0, 12);
    }

    public function client(Request $request): Response
    {
        return $this->serve($request, 'shared/client', ['js/', 'vendor/'], isset($request->query['v']));
    }

    /** @param list<string>|null $only allowed folder prefixes (null = any built file) */
    private function serve(Request $request, string $folder, ?array $only, bool $versioned): Response
    {
        $base = realpath($this->app->path($folder));
        $file = realpath($this->app->path($folder . '/' . $request->param('path')));
        if ($base === false || $file === false || !is_file($file) || !str_starts_with($file, $base . DIRECTORY_SEPARATOR)) {
            throw HttpException::notFound();
        }
        $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
        $rel = str_replace('\\', '/', substr($file, strlen($base) + 1));
        $allowed = $only === null || array_filter($only, fn ($p) => str_starts_with($rel, $p)) !== [];
        if (!$allowed || !isset(self::TYPES[$ext]) || str_starts_with($rel, 'src/') || $rel === 'tsconfig.json') {
            throw HttpException::notFound();
        }
        $etag = '"' . dechex((int) filemtime($file)) . '-' . dechex((int) filesize($file)) . '"';
        // Versioned URLs never change; others are checked with the server every time (cheap 304s),
        // so a browser never mixes files from two builds.
        $cache = $versioned ? 'public, max-age=31536000, immutable' : 'no-cache';
        if (trim((string) $request->header('If-None-Match')) === $etag) {
            return (new Response('', 304))->header('ETag', $etag)->header('Cache-Control', $cache);
        }
        return Response::file($file, self::TYPES[$ext], $versioned ? 31536000 : 0)
            ->header('ETag', $etag)
            ->header('Cache-Control', $cache);
    }
}
