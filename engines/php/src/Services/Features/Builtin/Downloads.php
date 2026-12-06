<?php

declare(strict_types=1);

namespace App\Services\Features\Builtin;

use App\Core\Application;
use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Core\Router;
use App\Services\Features\FeatureItems;
use App\Services\Media\Delivery;
use App\Support\Fields;
use App\Support\Str;

/**
 * Downloads feature (shared/features/downloads.json): counted download links and
 * file details for uploaded releases.
 *
 *   GET /downloads/{app}/get/{release id}   counts the download and redirects to the file
 */
final class Downloads
{
    public function register(Application $app): void
    {
        $app->hooks()->on('routes.register', function (Router $r) use ($app) {
            $r->get('/downloads/{app}/get/{id:\d+}', fn (Request $req) => $this->download($app, $req));
        });
        $app->hooks()->on('feature_item.saved', function (array $row, array $collection) use ($app) {
            if ($collection['full_id'] === 'downloads.releases') {
                $this->fileDetails($app, $row);
            }
        });
    }

    private function download(Application $app, Request $req): Response
    {
        $items = $app->get(FeatureItems::class);
        $release = $items->find((int) $req->param('id'));
        $parent = $release !== null && $release['parent_id'] ? $items->find((int) $release['parent_id']) : null;
        if ($release === null || $parent === null || $release['collection'] !== 'downloads.releases'
            || $release['status'] !== 'published' || $parent['status'] !== 'published' || $parent['slug'] !== $req->param('app')) {
            throw HttpException::notFound('Download not found');
        }
        $fields = Fields::decode($release['fields'] ?? null);
        $url = (string) ($fields['file'] ?? '') ?: (string) ($fields['external_url'] ?? '');
        if ($url === '') {
            throw HttpException::notFound('This release has no file yet');
        }
        $items->bump((int) $release['id']);
        return Response::redirect($app->get(Delivery::class)->rewrite($url), 302)
            ->header('Cache-Control', 'no-store')
            ->header('X-Robots-Tag', 'noindex');
    }

    /** Fill in size and SHA-256 for files uploaded to this site. */
    private function fileDetails(Application $app, array $row): void
    {
        $fields = Fields::decode($row['fields'] ?? null);
        $file = (string) ($fields['file'] ?? '');
        if (!str_starts_with($file, '/uploads/') || (!empty($fields['size']) && !empty($fields['sha256']))) {
            return;
        }
        $rel = rawurldecode((string) parse_url($file, PHP_URL_PATH));
        $uploads = realpath($app->path('uploads'));
        $path = realpath($app->path(ltrim($rel, '/')));
        $changed = false;
        if ($uploads !== false && $path !== false && str_starts_with($path, $uploads . DIRECTORY_SEPARATOR) && is_file($path)) {
            if (empty($fields['size'])) {
                $fields['size'] = Str::bytes((int) filesize($path));
                $changed = true;
            }
            if (empty($fields['sha256']) && filesize($path) <= 2 * 1024 ** 3) {
                $fields['sha256'] = (string) hash_file('sha256', $path);
                $changed = true;
            }
        } elseif (empty($fields['size'])) {
            // Moved to cloud storage: the media library still knows the size.
            $size = $app->db()->value('SELECT size FROM media WHERE path = ?', [substr($rel, strlen('/uploads/'))]);
            if ($size) {
                $fields['size'] = Str::bytes((int) $size);
                $changed = true;
            }
        }
        if ($changed) {
            $app->db()->update('feature_items', ['fields' => json_encode($fields, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)], ['id' => (int) $row['id']]);
        }
    }
}
