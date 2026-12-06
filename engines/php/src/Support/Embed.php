<?php

declare(strict_types=1);

namespace App\Support;

/**
 * Player addresses for video links: YouTube (videos, shorts, live), Vimeo and Twitch
 * (channels and videos). Used by Markdown (a link alone on a line becomes an embed)
 * and by the Video and Streaming features.
 */
final class Embed
{
    /**
     * The iframe src for a link, or null when it is not a supported service.
     * Twitch needs the site's host name as `parent`.
     */
    public static function src(string $url, string $host = ''): ?string
    {
        $url = trim($url);
        if (preg_match('#^https?://(?:www\.|m\.)?(?:youtube\.com/(?:watch\?(?:[^ ]*&)?v=|shorts/|live/|embed/)|youtu\.be/)([A-Za-z0-9_-]{11})#', $url, $m)) {
            return 'https://www.youtube-nocookie.com/embed/' . $m[1];
        }
        if (preg_match('#^https?://(?:www\.)?vimeo\.com/(\d+)#', $url, $m)) {
            return 'https://player.vimeo.com/video/' . $m[1];
        }
        if (preg_match('#^https?://(?:www\.|m\.)?twitch\.tv/videos/(\d+)#', $url, $m)) {
            return 'https://player.twitch.tv/?video=' . $m[1] . '&parent=' . rawurlencode($host ?: 'localhost');
        }
        if (preg_match('#^https?://(?:www\.|m\.)?twitch\.tv/([A-Za-z0-9_]{3,25})/?$#', $url, $m)) {
            return 'https://player.twitch.tv/?channel=' . $m[1] . '&parent=' . rawurlencode($host ?: 'localhost');
        }
        return null;
    }
}
