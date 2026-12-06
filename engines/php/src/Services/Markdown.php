<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use League\CommonMark\Environment\Environment;
use League\CommonMark\Extension\Autolink\AutolinkExtension;
use League\CommonMark\Extension\CommonMark\CommonMarkCoreExtension;
use League\CommonMark\Extension\DisallowedRawHtml\DisallowedRawHtmlExtension;
use League\CommonMark\Extension\Footnote\FootnoteExtension;
use League\CommonMark\Extension\Strikethrough\StrikethroughExtension;
use League\CommonMark\Extension\Table\TableExtension;
use League\CommonMark\Extension\TaskList\TaskListExtension;
use League\CommonMark\MarkdownConverter;

/**
 * Markdown -> HTML for posts and pages (CommonMark + GitHub-flavoured
 * tables, task lists, strikethrough, autolinks, footnotes).
 *
 * Penrook extras, applied after conversion:
 *   ![caption](/uploads/clip.mp4)          -> <video controls>
 *   ![caption](/uploads/song.mp3)          -> <audio controls>
 *   a YouTube or Vimeo URL alone on a line -> responsive embed
 *
 * Raw HTML is allowed (so 1.x posts and hand-written embeds keep working);
 * output for non-admin authors is sanitised afterwards by ContentSanitizer.
 * The Node engine must follow the same rules: see shared/contract/MARKDOWN.md.
 */
final class Markdown
{
    private ?MarkdownConverter $converter = null;

    public function __construct(private readonly Application $app)
    {
    }

    public function toHtml(string $markdown): string
    {
        $html = $this->converter()->convert($markdown)->getContent();
        return $this->enhance($html);
    }

    private function converter(): MarkdownConverter
    {
        if ($this->converter !== null) {
            return $this->converter;
        }
        $env = new Environment([
            'html_input' => 'allow',
            'allow_unsafe_links' => false,
            'max_nesting_level' => 50,
            'disallowed_raw_html' => ['disallowed_tags' => ['title', 'textarea', 'style', 'xmp', 'noembed', 'noframes', 'plaintext']],
            'footnote' => ['backref_symbol' => '↩'],
        ]);
        $env->addExtension(new CommonMarkCoreExtension());
        $env->addExtension(new TableExtension());
        $env->addExtension(new TaskListExtension());
        $env->addExtension(new StrikethroughExtension());
        $env->addExtension(new AutolinkExtension());
        $env->addExtension(new FootnoteExtension());
        $env->addExtension(new DisallowedRawHtmlExtension());
        $this->app->hooks()->dispatch('markdown.environment', $env);
        return $this->converter = new MarkdownConverter($env);
    }

    private function enhance(string $html): string
    {
        // Images that point at video/audio files become players.
        $html = preg_replace_callback(
            '#<img src="([^"]+\.(mp4|webm|ogv|mov|mp3|ogg|wav|m4a))(\?[^"]*)?" alt="([^"]*)"\s*/?>#i',
            function (array $m): string {
                $src = $m[1] . ($m[3] ?? '');
                $alt = $m[4];
                $isAudio = in_array(strtolower($m[2]), ['mp3', 'ogg', 'wav', 'm4a'], true);
                $player = $isAudio
                    ? '<audio controls preload="metadata" src="' . $src . '"></audio>'
                    : '<video controls preload="metadata" playsinline src="' . $src . '"></video>';
                return $alt !== '' ? '<figure class="media">' . $player . '<figcaption>' . $alt . '</figcaption></figure>' : $player;
            },
            $html
        ) ?? $html;

        // A paragraph that is only a YouTube/Vimeo link becomes an embed.
        $html = preg_replace_callback(
            '#<p>(?:<a href="([^"]+)">[^<]*</a>|(https?://[^\s<]+))</p>#i',
            function (array $m): string {
                $url = html_entity_decode($m[1] !== '' ? $m[1] : $m[2]);
                $embed = $this->embedUrl($url);
                if ($embed === null) {
                    return $m[0];
                }
                return '<div class="embed"><iframe src="' . htmlspecialchars($embed, ENT_QUOTES)
                    . '" title="Embedded video" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe></div>';
            },
            $html
        ) ?? $html;

        // Lazy-load images.
        $html = preg_replace('#<img (?![^>]*loading=)#i', '<img loading="lazy" ', $html) ?? $html;

        return (string) $this->app->hooks()->apply('markdown.html', $html);
    }

    private function embedUrl(string $url): ?string
    {
        if (preg_match('#^https?://(?:www\.|m\.)?(?:youtube\.com/watch\?(?:[^ ]*&)?v=|youtu\.be/|youtube\.com/shorts/)([A-Za-z0-9_-]{11})#', $url, $m)) {
            return 'https://www.youtube-nocookie.com/embed/' . $m[1];
        }
        if (preg_match('#^https?://(?:www\.)?vimeo\.com/(\d+)#', $url, $m)) {
            return 'https://player.vimeo.com/video/' . $m[1];
        }
        return null;
    }
}
