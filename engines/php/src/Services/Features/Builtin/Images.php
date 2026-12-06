<?php

declare(strict_types=1);

namespace App\Services\Features\Builtin;

use App\Core\Application;
use App\Support\Fields;

/**
 * Images feature (shared/features/images.json): fills an album's camera, lens and
 * date from its first photo, using the camera details the media library saved when
 * the photo was uploaded (media.exif; read before optimisation strips them).
 */
final class Images
{
    public function register(Application $app): void
    {
        $app->hooks()->on('feature_item.saved', function (array $row, array $collection) use ($app) {
            if ($collection['full_id'] === 'images.albums') {
                $this->fillFromExif($app, $row);
            }
        });
    }

    private function fillFromExif(Application $app, array $row): void
    {
        $fields = Fields::decode($row['fields'] ?? null);
        $first = (string) (((array) ($fields['photos'] ?? []))[0] ?? '');
        if (!str_starts_with($first, '/uploads/') || (!empty($fields['camera']) && !empty($fields['lens']) && !empty($fields['taken_on']))) {
            return;
        }
        $path = substr(rawurldecode((string) parse_url($first, PHP_URL_PATH)), strlen('/uploads/'));
        $exif = Fields::decode($app->db()->value('SELECT exif FROM media WHERE path = ?', [$path]));
        $changed = false;
        foreach (['camera', 'lens', 'taken_on'] as $key) {
            if (empty($fields[$key]) && !empty($exif[$key])) {
                $fields[$key] = (string) $exif[$key];
                $changed = true;
            }
        }
        if ($changed) {
            $app->db()->update('feature_items', ['fields' => json_encode($fields, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)], ['id' => (int) $row['id']]);
        }
    }
}
