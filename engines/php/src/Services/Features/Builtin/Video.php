<?php

declare(strict_types=1);

namespace App\Services\Features\Builtin;

use App\Core\Application;

/**
 * Video feature (shared/features/video.json): stores the player address of a
 * YouTube, Vimeo or Twitch link as fields.embed_src, so themes can show it in an iframe.
 */
final class Video
{
    public function register(Application $app): void
    {
        $app->hooks()->on('feature_item.saved', function (array $row, array $collection) use ($app) {
            if ($collection['full_id'] === 'video.videos') {
                Players::store($app, $row, ['embed_url' => 'embed_src']);
            }
        });
    }
}
