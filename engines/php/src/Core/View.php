<?php

declare(strict_types=1);

namespace App\Core;

use App\Repositories\PageRepository;
use App\Support\Str;
use Twig\Environment;
use Twig\Extension\CoreExtension;
use Twig\Loader\FilesystemLoader;
use Twig\TwigFilter;
use Twig\TwigFunction;

/**
 * Twig rendering for themes (public site) and core templates (dashboard,
 * installer, maintenance, password reset).
 *
 * Theme lookup order: themes/<active>/templates -> themes/default/templates,
 * so a theme only has to ship the templates it wants to change.
 * Core templates are available in themes as "@core/...".
 */
final class View
{
    private ?Environment $theme = null;
    private ?Environment $core = null;
    private ?array $shared = null;

    public function __construct(private readonly Application $app)
    {
    }

    private ?string $active = null;

    public function activeTheme(): string
    {
        if ($this->active !== null) {
            return $this->active;
        }
        $name = (string) $this->app->setting('theme.active', 'default');
        // Admins can preview any installed theme with ?preview_theme=slug.
        $preview = $this->app->request()->query['preview_theme'] ?? null;
        if (is_string($preview) && $preview !== '' && $this->app->auth()->can('manage_themes')) {
            $name = $preview;
        }
        $name = preg_replace('/[^a-z0-9_-]/i', '', $name) ?? '';
        return $this->active = ($name !== '' && is_dir($this->app->path("themes/$name/templates")) ? $name : 'default');
    }

    /** Templates that keep working in headless mode (sign-in and newsletter links from emails). */
    private const HEADLESS_ALLOWED = ['login', 'login-reset-password', 'newsletters'];

    /** @param array<string, mixed> $context */
    public function render(string $template, array $context = [], int $status = 200): Response
    {
        // Client rendering (site.render_mode = client): the browser asks for the template
        // name and its data, then renders the theme's own Twig templates with Twig.js.
        if ($this->wantsContext()) {
            return $this->contextResponse($template, $context, $status);
        }
        if ($this->app->setting('site.render_mode', 'server') === 'headless' && !in_array($template, self::HEADLESS_ALLOWED, true)) {
            return $this->headless($status);
        }
        return Response::html($this->renderTheme($template, $context), $status);
    }

    /** True when the client router asks for page data instead of HTML. */
    public function wantsContext(): bool
    {
        return $this->app->request()->header('X-Penrook-Render') === 'context';
    }

    /**
     * {template, context, status} for the client renderer. The context is what the
     * template would get on the server (page data + shared site variables).
     *
     * @param array<string, mixed> $context
     */
    public function contextResponse(string $template, array $context, int $status = 200): Response
    {
        $env = $this->themeEnv();
        $context += $this->shared();
        // Same media URLs as the server-rendered page (CDN / image service).
        $delivery = $this->app->get(\App\Services\Media\Delivery::class);
        if ($delivery->enabled()) {
            array_walk_recursive($context, function (&$v) use ($delivery) {
                if (is_string($v)) {
                    $v = $delivery->rewrite($v);
                }
            });
        }
        return Response::json([
            'template' => $this->resolve($env, $template),
            'status' => $status,
            'theme_version' => $this->themeVersion(),
            'context' => $context,
        ], $status)->header('Vary', 'X-Penrook-Render')->header('Cache-Control', 'no-cache');
    }

    /** Headless mode: send visitors to the site's own front end, or explain where the content is. */
    private function headless(int $status): Response
    {
        $frontend = rtrim((string) $this->app->setting('site.frontend_url', ''), '/');
        $request = $this->app->request();
        if ($frontend !== '') { // the front end shows its own pages, including 404s
            $query = $request->query ? '?' . http_build_query($request->query) : '';
            return Response::redirect($frontend . $request->path . $query, 302);
        }
        return Response::html($this->renderCoreString('headless.twig', [
            'status' => $status,
            'frontend' => $frontend,
            'api_enabled' => (bool) $this->app->setting('api.enabled', true),
        ]), $status === 200 ? 200 : $status)->header('X-Robots-Tag', 'noindex');
    }

    /**
     * Every template the active theme can use, keyed by name, for the client
     * renderer: the default theme's files first, overridden by the theme's own.
     *
     * @return array<string, string>
     */
    public function themeSources(): array
    {
        return array_map(fn (string $path) => (string) file_get_contents($path), $this->themeFiles());
    }

    private ?array $themeFiles = null;

    /** @return array<string, string> template name => file path (theme overrides default) */
    private function themeFiles(): array
    {
        if ($this->themeFiles !== null) {
            return $this->themeFiles;
        }
        $out = [];
        $active = $this->activeTheme();
        $dirs = [$this->app->path('themes/default/templates')];
        if ($active !== 'default') {
            $dirs[] = $this->app->path("themes/$active/templates");
        }
        foreach ($dirs as $dir) {
            if (!is_dir($dir)) {
                continue;
            }
            $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS));
            foreach ($it as $file) {
                if ($file->isFile() && $file->getExtension() === 'twig') {
                    $name = substr(str_replace('\\', '/', $file->getPathname()), strlen(str_replace('\\', '/', $dir)) + 1);
                    $out[$name] = $file->getPathname();
                }
            }
        }
        ksort($out);
        return $this->themeFiles = $out;
    }

    /** Changes whenever the active theme or any of its templates changes (cache key for the client). */
    public function themeVersion(): string
    {
        $parts = [Application::VERSION, $this->activeTheme()];
        foreach ($this->themeFiles() as $name => $path) {
            $parts[] = $name . ':' . (int) @filemtime($path) . ':' . (int) @filesize($path);
        }
        return substr(sha1(implode('|', $parts)), 0, 12);
    }

    /** Client mode is on and this request can use it (admins previewing a theme get plain pages). */
    public function clientMode(): bool
    {
        return $this->app->setting('site.render_mode', 'server') === 'client'
            && !isset($this->app->request()->query['preview_theme']);
    }

    /**
     * Settings the client's setting() function may read. Only public, non-secret values:
     * everything else returns the template's fallback in the browser.
     */
    private const CLIENT_SETTINGS = [
        'site.name', 'site.description', 'site.url', 'site.language', 'site.timezone', 'site.date_format', 'site.logo',
        'site.type', 'site.posts_per_page', 'site.cookie_notice', 'social.links', 'theme.active', 'newsletter.enabled',
        'api.enabled', 'seo.noindex',
    ];

    /** Scripts and settings for the client renderer, added before </body>. */
    private function clientScripts(): string
    {
        $settings = [];
        foreach (self::CLIENT_SETTINGS as $key) {
            $settings[$key] = $this->app->setting($key);
        }
        $version = $this->themeVersion();
        $config = [
            'theme' => $this->activeTheme(),
            'version' => $version,
            'templates' => '/_penrook/templates?v=' . $version,
            'site_url' => rtrim($this->app->url('/'), '/'),
            'timezone' => (string) $this->app->setting('site.timezone', 'UTC'),
            'date_format' => (string) $this->app->setting('site.date_format', 'M d, Y'),
            'settings' => $settings,
        ];
        $json = json_encode($config, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_UNICODE);
        $v = rawurlencode(Application::VERSION);
        return '<script id="penrook-client" type="application/json">' . $json . "</script>\n"
            . '<script src="/_penrook/client/vendor/twig.min.js?v=' . $v . '" defer></script>' . "\n"
            . '<script src="/_penrook/client/js/penrook-client.js?v=' . $v . '" defer></script>' . "\n";
    }

    /** @param array<string, mixed> $context */
    public function renderTheme(string $template, array $context = []): string
    {
        $env = $this->themeEnv();
        $name = $this->resolve($env, $template);
        $html = $env->render($name, $context + $this->shared());
        return $this->finalize($html);
    }

    public function exists(string $template): bool
    {
        $env = $this->themeEnv();
        return $env->getLoader()->exists($template . '.twig') || $env->getLoader()->exists($template);
    }

    /** @param array<string, mixed> $context */
    public function renderCore(string $template, array $context = [], int $status = 200): Response
    {
        return Response::html($this->coreEnv()->render($template, $context + $this->coreShared()), $status);
    }

    /**
     * A full-canvas designed page (shared/templates/page-canvas.twig): the design is the whole
     * page. Gets the site's custom head/footer code like theme pages, but not the App-style script.
     *
     * @param array<string, mixed> $context
     */
    public function renderCanvas(array $context): string
    {
        $html = $this->coreEnv()->render('page-canvas.twig', $context + [
            'language' => (string) $this->app->setting('site.language', 'en'),
        ] + $this->coreShared());
        return $this->finalize($html, false);
    }

    /** @param array<string, mixed> $context */
    public function renderCoreString(string $template, array $context = []): string
    {
        return $this->coreEnv()->render($template, $context + $this->coreShared());
    }

    /**
     * Compile every template in a folder (without rendering) and return
     * syntax errors as "file:line" => message. Missing templates may still
     * fall back to the default theme, so includes resolve against it too.
     *
     * @return array<string, string>
     */
    public function lintDirectory(string $dir): array
    {
        if (!is_dir($dir)) {
            return ['templates' => 'Folder not found'];
        }
        $loader = new FilesystemLoader([$dir]);
        $fallback = $this->app->path('themes/default/templates');
        if (is_dir($fallback) && realpath($fallback) !== realpath($dir)) {
            $loader->addPath($fallback);
        }
        $loader->addPath($this->app->path('shared/templates'), 'core');
        $env = $this->makeEnv($loader);
        $env->addFunction(new TwigFunction('asset', fn (string $p) => $p));
        $this->app->hooks()->dispatch('twig.theme', $env, $this->app);

        $errors = [];
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS));
        foreach ($it as $file) {
            if (!$file->isFile() || $file->getExtension() !== 'twig') {
                continue;
            }
            $name = substr(str_replace('\\', '/', $file->getPathname()), strlen(str_replace('\\', '/', $dir)) + 1);
            try {
                $source = new \Twig\Source((string) file_get_contents($file->getPathname()), $name, $file->getPathname());
                $env->compile($env->parse($env->tokenize($source)));
            } catch (\Twig\Error\Error $e) {
                $errors[$name . ':' . $e->getTemplateLine()] = $e->getRawMessage();
            }
        }
        return $errors;
    }

    public function clearCompiled(): void
    {
        $dir = $this->app->path('storage/cache/twig');
        if (!is_dir($dir)) {
            return;
        }
        $it = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($it as $file) {
            $file->isDir() ? @rmdir($file->getPathname()) : @unlink($file->getPathname());
        }
    }

    public function themeEnv(): Environment
    {
        if ($this->theme !== null) {
            return $this->theme;
        }
        $active = $this->activeTheme();
        $loader = new FilesystemLoader();
        $loader->addPath($this->app->path("themes/$active/templates"));
        if ($active !== 'default') {
            $loader->addPath($this->app->path('themes/default/templates'));
        }
        $loader->addPath($this->app->path('shared/templates'), 'core');

        $this->theme = $this->makeEnv($loader);
        $this->theme->addFunction(new TwigFunction(
            'asset',
            fn (string $path) => '/themes/' . $active . '/' . ltrim($path, '/')
        ));
        $this->app->hooks()->dispatch('twig.theme', $this->theme, $this->app);
        return $this->theme;
    }

    public function coreEnv(): Environment
    {
        if ($this->core !== null) {
            return $this->core;
        }
        $loader = new FilesystemLoader($this->app->path('shared/templates'));
        $loader->addPath($this->app->path('shared/templates'), 'core');
        $this->core = $this->makeEnv($loader);
        $this->core->addFunction(new TwigFunction('asset', fn (string $p) => '/' . ltrim($p, '/')));
        $this->app->hooks()->dispatch('twig.core', $this->core, $this->app);
        return $this->core;
    }

    private function makeEnv(FilesystemLoader $loader): Environment
    {
        $env = new Environment($loader, [
            'cache' => $this->app->path('storage/cache/twig'),
            'auto_reload' => true,
            'debug' => $this->app->debug(),
            'strict_variables' => false,
            'autoescape' => 'html',
        ]);

        $timezone = (string) ($this->app->installed() ? $this->app->setting('site.timezone', 'UTC') : 'UTC');
        $dateFormat = (string) ($this->app->installed() ? $this->app->setting('site.date_format', 'M d, Y') : 'M d, Y');
        try {
            $env->getExtension(CoreExtension::class)->setTimezone($timezone);
        } catch (\Exception) {
            $env->getExtension(CoreExtension::class)->setTimezone('UTC');
        }
        $env->getExtension(CoreExtension::class)->setDateFormat($dateFormat);

        $env->addFilter(new TwigFilter('excerpt', fn (?string $html, int $len = 160) => Str::excerpt((string) $html, $len)));
        $env->addFilter(new TwigFilter('short_number', fn ($n) => Str::shortNumber((int) $n)));
        $env->addFilter(new TwigFilter('bytes', fn ($n) => Str::bytes((int) $n)));
        $env->addFunction(new TwigFunction('url', fn (string $p = '/') => $this->app->url($p)));
        $env->addFunction(new TwigFunction('setting', fn (string $k, $d = null) => $this->app->setting($k, $d)));
        $env->addFunction(new TwigFunction('csrf_token', fn () => $this->app->session()->csrfToken()));
        return $env;
    }

    /** Variables every theme template can use. */
    private function shared(): array
    {
        if ($this->shared !== null) {
            return $this->shared;
        }
        $s = $this->app->settings();
        $social = array_values(array_filter(
            (array) $s->get('social.links', []),
            fn ($l) => is_array($l) && !empty($l['url'])
        ));
        $features = $this->app->get(\App\Services\Features\FeatureManager::class);
        return $this->shared = [
            'site' => [
                'name' => (string) $s->get('site.name'),
                'description' => (string) $s->get('site.description'),
                'url' => rtrim($this->app->url('/'), '/'),
                'logo' => (string) $s->get('site.logo'),
                'language' => (string) $s->get('site.language', 'en'),
                'year' => gmdate('Y'),
                'cookie_notice' => (bool) $s->get('site.cookie_notice', true),
                'newsletter' => (bool) $s->get('newsletter.enabled', true),
                'noindex' => (bool) $s->get('seo.noindex', false),
                // What the site is used for: ids of the enabled features ("blog", "recipes"…).
                'features' => $features->enabledIds(),
                'blog' => $features->blogEnabled(),
            ],
            'menu_pages' => $this->app->get(PageRepository::class)->menu(),
            // Enabled features' sections for the main menu, e.g. [{title: 'Downloads', url: '/downloads'}].
            'feature_links' => $features->navLinks(),
            // The owner's menus (Appearance → Menus): lists of {title, url}. The header shows a few and
            // puts the rest under "More" (all of them in the phone menu); the footer shows all.
            'header_links' => $this->app->get(\App\Services\Menus::class)->resolve()['header'],
            'footer_links' => $this->app->get(\App\Services\Menus::class)->resolve()['footer'],
            'social_links' => $social,
            'theme' => ['name' => $this->activeTheme(), 'url' => '/themes/' . $this->activeTheme()],
            'current_path' => $this->app->request()->path,
            'app_version' => Application::VERSION,
        ];
    }

    private function coreShared(): array
    {
        $installed = $this->app->installed();
        return [
            'site' => [
                'name' => $installed ? (string) $this->app->setting('site.name') : 'Penrook',
                'url' => $installed ? rtrim($this->app->url('/'), '/') : '',
            ],
            'app_version' => Application::VERSION,
        ];
    }

    private function resolve(Environment $env, string $template): string
    {
        if (str_ends_with($template, '.twig') || str_starts_with($template, '@')) {
            return $template;
        }
        return $template . '.twig';
    }

    /** Inject the custom head/footer code from Settings and run plugin filters. */
    private function finalize(string $html, bool $client = true): string
    {
        $head = (string) $this->app->setting('seo.head_code', '');
        $foot = (string) $this->app->setting('seo.footer_code', '');
        if ($this->app->setting('seo.noindex')) {
            $head = '<meta name="robots" content="noindex, nofollow">' . $head;
        }
        if ($client && $this->clientMode()) {
            $foot .= $this->clientScripts();
        }
        if ($head !== '' && ($pos = stripos($html, '</head>')) !== false) {
            $html = substr_replace($html, $head . "\n", $pos, 0);
        }
        if ($foot !== '' && ($pos = strripos($html, '</body>')) !== false) {
            $html = substr_replace($html, $foot . "\n", $pos, 0);
        }
        // Serve /uploads files through the configured CDN or image service.
        $html = $this->app->get(\App\Services\Media\Delivery::class)->rewrite($html);
        return (string) $this->app->hooks()->apply('render.html', $html, $this->app);
    }
}
