<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use Symfony\Component\HtmlSanitizer\HtmlSanitizer;
use Symfony\Component\HtmlSanitizer\HtmlSanitizerConfig;

/**
 * Cleans HTML written in the editor.
 *
 * Admins have the "unfiltered_html" capability (like WordPress) so they can
 * paste embeds; content from editors and authors always goes through here,
 * which removes scripts, event handlers and javascript: URLs while keeping
 * normal formatting, tables, images, HTML5 video and YouTube/Vimeo embeds.
 */
final class ContentSanitizer
{
    private ?HtmlSanitizer $sanitizer = null;

    public function __construct(private readonly Application $app)
    {
    }

    public function clean(string $html): string
    {
        return $this->sanitizer()->sanitize($html);
    }

    private function sanitizer(): HtmlSanitizer
    {
        if ($this->sanitizer !== null) {
            return $this->sanitizer;
        }
        $config = (new HtmlSanitizerConfig())
            ->allowSafeElements()
            ->allowRelativeLinks()
            ->allowRelativeMedias()
            ->allowLinkSchemes(['http', 'https', 'mailto', 'tel'])
            ->allowMediaSchemes(['http', 'https'])
            ->allowElement('video', ['src', 'controls', 'poster', 'width', 'height', 'preload', 'loop', 'muted', 'playsinline', 'class'])
            ->allowElement('audio', ['src', 'controls', 'preload', 'loop', 'class'])
            ->allowElement('source', ['src', 'type'])
            ->allowElement('figure', ['class'])
            ->allowElement('figcaption', ['class'])
            ->allowElement('iframe', ['src', 'width', 'height', 'allow', 'allowfullscreen', 'frameborder', 'title'])
            ->allowAttribute('style', '*')
            ->allowAttribute('class', '*')
            ->allowAttribute('id', '*')
            ->allowAttribute('target', ['a'])
            ->allowAttribute('rel', ['a'])
            ->allowAttribute('width', ['img', 'td', 'th', 'table', 'col'])
            ->allowAttribute('height', ['img'])
            ->allowAttribute('colspan', ['td', 'th'])
            ->allowAttribute('rowspan', ['td', 'th'])
            ->withMaxInputLength(5_000_000);

        $sanitizer = new HtmlSanitizer($config);
        $this->sanitizer = $sanitizer;
        return $sanitizer;
    }

    /**
     * Restrict iframes to well-known video hosts after sanitizing.
     */
    public function cleanForRole(string $html, bool $unfiltered): string
    {
        if ($unfiltered) {
            return $html;
        }
        $clean = $this->clean($html);
        return (string) preg_replace_callback(
            '#<iframe\b[^>]*\bsrc="([^"]*)"[^>]*>.*?</iframe>#is',
            static function (array $m): string {
                $host = strtolower((string) parse_url(html_entity_decode($m[1]), PHP_URL_HOST));
                $allowed = ['www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com'];
                return in_array($host, $allowed, true) ? $m[0] : '';
            },
            $clean
        );
    }
}
