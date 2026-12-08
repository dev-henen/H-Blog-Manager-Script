<?php

declare(strict_types=1);

namespace App\Services\Features\Builtin;

use App\Core\Application;

/**
 * Live streaming feature (shared/features/streaming.json): stores the player addresses
 * of the stream and its replay (YouTube, Twitch, Vimeo) as fields.embed_src and
 * fields.recording_embed. HLS streams (.m3u8) play in a <video> element instead.
 */
final class Streaming
{
    public function register(Application $app): void
    {
        $app->hooks()->on('feature_item.saved', function (array $row, array $collection) use ($app) {
            if ($collection['full_id'] === 'streaming.streams') {
                Players::store($app, $row, ['source_url' => 'embed_src', 'recording_url' => 'recording_embed']);
            }
        });
    }
}
