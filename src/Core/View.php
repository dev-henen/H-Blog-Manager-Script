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

    public function activeTheme(): string
    {
        $name = preg_replace('/[^a-z0-9_-]/i', '', (string) $this->app->setting('theme.active', 'default'));
        return $name !== '' && is_dir($this->app->path("themes/$name/templates")) ? $name : 'default';
    }

    /** @param array<string, mixed> $context */
    public function render(string $template, array $context = [], int $status = 200): Response
    {
        return Response::html($this->renderTheme($template, $context), $status);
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

    /** @param array<string, mixed> $context */
    public function renderCoreString(string $template, array $context = []): string
    {
        return $this->coreEnv()->render($template, $context + $this->coreShared());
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
        $loader->addPath($this->app->path('core/templates'), 'core');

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
        $loader = new FilesystemLoader($this->app->path('core/templates'));
        $loader->addPath($this->app->path('core/templates'), 'core');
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
            ],
            'menu_pages' => $this->app->get(PageRepository::class)->menu(),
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
                'name' => $installed ? (string) $this->app->setting('site.name') : 'H-Blog-Manager',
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
    private function finalize(string $html): string
    {
        $head = (string) $this->app->setting('seo.head_code', '');
        $foot = (string) $this->app->setting('seo.footer_code', '');
        if ($this->app->setting('seo.noindex')) {
            $head = '<meta name="robots" content="noindex, nofollow">' . $head;
        }
        if ($head !== '' && ($pos = stripos($html, '</head>')) !== false) {
            $html = substr_replace($html, $head . "\n", $pos, 0);
        }
        if ($foot !== '' && ($pos = strripos($html, '</body>')) !== false) {
            $html = substr_replace($html, $foot . "\n", $pos, 0);
        }
        return (string) $this->app->hooks()->apply('render.html', $html, $this->app);
    }
}
