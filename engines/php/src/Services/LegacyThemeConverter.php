<?php

declare(strict_types=1);

namespace App\Services;

/**
 * Converts an H-Blog-Manager-Script 1.x theme (tmpl/*.tpl with
 * <!--[var]-->, <!--forEach[x]-->, <!--include[x]--> markers) into a
 * Penrook Twig theme (templates/*.twig + theme.json).
 *
 * Asset URLs are rewritten so the theme's own folders are served from
 * /themes/<slug>/..., and old core script paths point at /assets/site/.
 */
final class LegacyThemeConverter
{
    /** Simple variables: legacy name => Twig output. */
    private const VARS = [
        'page.title' => '{{ page_title }}',
        'application.name' => '{{ site.name|upper }}',
        'application.description' => '{{ site.description|upper }}',
        'application.copyright' => '{{ site.year }}',
        'og.title' => '{{ og.title }}',
        'og.description' => '{{ og.description }}',
        'og.image' => '{{ og.image }}',
        'og.url' => '{{ og.url }}',
        'host.addr' => '{{ site.url|url_encode }}',
        'feature.post.status' => '{% if featured_posts is empty %} style="display:none;"{% endif %}',
        'popular.post.status' => '{% if popular_post is empty %} style="display:none;"{% endif %}',
        'search.query.string' => '{{ query }}',
        'empty.search.result' => '{% if results is not empty %} style="display:none;"{% endif %}',
        'empty.search.result.message' => '{% if results is empty %}No match found{% endif %}',
        'newsletter.message' => '{{ message }}',
        'login.error' => '{{ error }}',
        'login.email' => '{{ email }}',
        'login.otp.visibility' => '{% if not otp_sent %} style="display:none;"{% endif %}',
    ];

    /** Loops: legacy name => Twig expression producing a list. */
    private const LOOPS = [
        'feature_post' => 'featured_posts',
        'trending_posts' => 'featured_posts',
        'popular_post' => '(popular_post ? [popular_post] : [])',
        'latest_posts' => 'posts',
        'recent_posts' => 'recent_posts',
        'search_result' => 'results',
        'list_pages' => 'menu_pages',
        'header_social_links' => 'social_links',
        'footer_social_links' => 'social_links',
        'post' => '[post]',
        'page' => '[page]',
    ];

    /**
     * Old core script paths => files in the theme's own runtime/ folder
     * (copied from shared/theme-runtime so every theme is self-contained).
     */
    private const RUNTIME_PATHS = [
        '/application_js/player.js' => 'runtime/player.js',
        '/application_js/cookies.js' => 'runtime/cookies.js',
        '/application_js/application-home-post-loader.js' => 'runtime/load-more.js',
    ];

    public static function runtimeDir(): string
    {
        return dirname(__DIR__, 4) . '/shared/theme-runtime';
    }

    /** Copy shared/theme-runtime into <theme>/runtime. */
    public static function copyRuntime(string $themeDir): void
    {
        $src = self::runtimeDir();
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($src, \FilesystemIterator::SKIP_DOTS));
        foreach ($it as $file) {
            if ($file->isFile()) {
                $rel = str_replace('\\', '/', substr($file->getPathname(), strlen($src) + 1));
                // TypeScript sources and their config are for developers, not themes.
                if (str_starts_with($rel, 'src/') || $rel === 'tsconfig.json') {
                    continue;
                }
                $target = $themeDir . '/runtime/' . $rel;
                @mkdir(dirname($target), 0775, true);
                copy($file->getPathname(), $target);
            }
        }
    }

    /**
     * @return list<string> warnings
     */
    public function convert(string $source, string $dest, string $slug, string $title): array
    {
        $warnings = [];
        $tmpl = $source . '/tmpl';
        if (!is_dir($tmpl)) {
            throw new \RuntimeException('Not a legacy theme: tmpl/ folder missing.');
        }
        @mkdir($dest . '/templates', 0775, true);

        // Top-level folders/files of the theme are its assets.
        $rewrites = [];
        foreach (scandir($source) ?: [] as $entry) {
            if ($entry === '.' || $entry === '..' || $entry === 'tmpl') {
                continue;
            }
            $rewrites[] = $entry;
        }

        $this->copyAssets($source, $dest, $slug, $rewrites, $warnings);
        self::copyRuntime($dest);

        foreach (glob($tmpl . '/*.tpl') ?: [] as $file) {
            $name = basename($file, '.tpl');
            if (str_starts_with($name, 'dashboard') || str_starts_with($name, 'media-')) {
                continue; // dashboard templates are not part of themes any more
            }
            $twig = $this->convertTemplate((string) file_get_contents($file));
            $twig = $this->rewritePaths($twig, $slug, $rewrites);
            file_put_contents($dest . '/templates/' . $name . '.twig', $twig);
        }

        $meta = [
            'name' => $title,
            'version' => '1.0.0',
            'description' => 'Converted automatically from an H-Blog-Manager 1.x theme.',
            'converted_from_legacy' => true,
        ];
        foreach (glob($source . '/*preview*.{png,jpg,jpeg,webp}', GLOB_BRACE) ?: [] as $shot) {
            $meta['screenshot'] = basename($shot);
            break;
        }
        file_put_contents($dest . '/theme.json', json_encode($meta, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n");
        return $warnings;
    }

    public function convertTemplate(string $tpl): string
    {
        // Protect any literal Twig delimiters already in the HTML/JS.
        $tpl = strtr($tpl, ['{{' => "\x01", '{%' => "\x02", '{#' => "\x03"]);

        $tpl = preg_replace_callback(
            '/<!--forEach\[([A-Za-z0-9_.\-]+)\]-->(.*?)<!--end\[\1\]-->/s',
            function (array $m): string {
                $source = self::LOOPS[$m[1]] ?? '[]';
                $body = $this->convertKeys($m[2], $m[1]);
                return "{% for item in $source %}" . $body . '{% endfor %}';
            },
            $tpl
        ) ?? $tpl;

        $tpl = preg_replace_callback(
            '/<!--include\[([A-Za-z0-9_.\-]+)\]-->/',
            fn (array $m) => "{% include '" . $m[1] . ".twig' %}",
            $tpl
        ) ?? $tpl;

        $tpl = preg_replace_callback(
            '/<!--\[([A-Za-z0-9.]+)\]-->/',
            fn (array $m) => self::VARS[$m[1]] ?? '',
            $tpl
        ) ?? $tpl;

        // The 1.x engine removed every HTML comment when rendering; do the same.
        $tpl = preg_replace('/<!--(?!\[if).*?-->/s', '', $tpl) ?? $tpl;

        // Icon fonts become inline SVG icons from the Default theme's partials/icons.twig.
        $tpl = preg_replace('#\s*<link[^>]*(font-awesome|bootstrap-icons)[^>]*>#i', '', $tpl) ?? $tpl;
        $tpl = preg_replace_callback('#<i class="(?:fa fa|bi bi)-([a-z0-9-]+)"[^>]*>\s*</i>#i', function (array $m): string {
            $name = ['navicon' => 'menu', 'bars' => 'menu', 'list' => 'menu', 'times' => 'close', 'x-lg' => 'close'][$m[1]] ?? $m[1];
            return "{{ icons.icon('" . $name . "') }}";
        }, $tpl) ?? $tpl;
        if (str_contains($tpl, 'icons.icon(')) {
            $tpl = "{% import 'partials/icons.twig' as icons %}\n" . $tpl;
        }

        // Use the site's language, and make 1.x relative links ("read/slug") absolute so they
        // work on nested pages and in client rendering mode.
        $tpl = preg_replace('/<html\s+lang="[^"]*"/i', '<html lang="{{ site.language|default(\'en\') }}"', $tpl) ?? $tpl;
        $tpl = preg_replace('/\b(href|action)="(read|p|tag)\//', '$1="/$2/', $tpl) ?? $tpl;

        return strtr($tpl, [
            "\x01" => "{{ '{{' }}",
            "\x02" => "{{ '{%' }}",
            "\x03" => "{{ '{#' }}",
        ]);
    }

    private function convertKeys(string $body, string $loop): string
    {
        $full = in_array($loop, ['post', 'page'], true);
        return preg_replace_callback('/<!--\{([A-Za-z.]+)\}-->/', function (array $m) use ($full): string {
            return match ($m[1]) {
                'Title' => '{{ item.title }}',
                'URI' => '{{ item.slug }}',
                'FeatureImage' => '{{ item.image }}',
                'PostTime' => '{{ item.date }}',
                'Content' => $full ? '{{ item.content|raw }}' : '{{ item.excerpt }}',
                'Labels' => '{% for tag in item.tags %}<li><a href="{{ tag.url }}" style="color:inherit;text-decoration:none">{{ tag.name }}</a></li>{% endfor %}',
                'Views' => '{{ item.views|short_number }}',
                'ID' => '{{ item.id }}',
                'name' => '{{ item.name }}',
                'URL' => '{{ item.url }}',
                default => '',
            };
        }, $body) ?? $body;
    }

    /** @param list<string> $themeEntries */
    private function rewritePaths(string $text, string $slug, array $themeEntries): string
    {
        foreach ($themeEntries as $entry) {
            $quoted = preg_quote($entry, '#');
            $text = preg_replace('#(?<![A-Za-z0-9_.\-/])/' . $quoted . '(?=[/"\'?)\s]|$)#', '/themes/' . $slug . '/' . $entry, $text) ?? $text;
        }
        $runtime = [];
        foreach (self::RUNTIME_PATHS as $old => $new) {
            $runtime[$old] = '/themes/' . $slug . '/' . $new;
        }
        return strtr($text, $runtime);
    }

    /**
     * @param list<string> $entries
     * @param list<string> $warnings
     */
    private function copyAssets(string $source, string $dest, string $slug, array $entries, array &$warnings): void
    {
        $textExt = ['css', 'js', 'html', 'htm', 'svg', 'json', 'txt', 'md'];
        foreach ($entries as $entry) {
            $from = $source . '/' . $entry;
            $paths = is_dir($from) ? $this->files($from) : [$from];
            foreach ($paths as $file) {
                $rel = substr(str_replace('\\', '/', $file), strlen(str_replace('\\', '/', $source)) + 1);
                $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
                if (in_array($ext, ThemeManager::FORBIDDEN_EXT, true) || basename($file) === '.htaccess') {
                    $warnings[] = "Skipped $rel (not allowed in themes)";
                    continue;
                }
                $target = $dest . '/' . $rel;
                @mkdir(dirname($target), 0775, true);
                if (in_array($ext, $textExt, true)) {
                    file_put_contents($target, $this->rewritePaths((string) file_get_contents($file), $slug, $entries));
                } else {
                    copy($file, $target);
                }
            }
        }
    }

    /** @return list<string> */
    private function files(string $dir): array
    {
        $out = [];
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) {
            if ($f->isFile()) {
                $out[] = $f->getPathname();
            }
        }
        return $out;
    }
}
