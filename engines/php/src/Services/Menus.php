<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\HttpException;
use App\Repositories\ActivityRepository;
use App\Services\Features\FeatureManager;

/**
 * The site's header and footer menus. Setting `menu.items` holds the owner's order and,
 * per link, whether it is in the header and/or the footer. Links come from Home, the
 * Blog's featured page, each enabled feature's section, published pages and custom links.
 * Links that appear later (a new page, a feature turned on) are added with defaults;
 * links that no longer exist are left out.
 *
 * Themes get `header_links` and `footer_links`: lists of {title, url}. The header should
 * show a few and put the rest under "More"; on phones, all of them. The footer shows all.
 */
final class Menus
{
    /** @var array{header: list<array{title:string,url:string}>, footer: list<array{title:string,url:string}>}|null */
    private ?array $resolved = null;

    public function __construct(private readonly Application $app)
    {
    }

    /**
     * Every link with its place in the menus, in the owner's order (for the dashboard).
     *
     * @return list<array{key:string,title:string,url:string,kind:string,header:bool,footer:bool}>
     */
    public function items(): array
    {
        $available = $this->available();
        $saved = (array) $this->app->setting('menu.items', []);
        $out = [];
        foreach ($saved as $s) {
            if (!is_array($s) || !isset($s['key'])) {
                continue;
            }
            $key = (string) $s['key'];
            if (str_starts_with($key, 'custom:')) {
                $out[$key] = ['key' => $key, 'title' => (string) ($s['title'] ?? ''), 'url' => (string) ($s['url'] ?? ''), 'kind' => 'custom',
                    'header' => !empty($s['header']), 'footer' => !empty($s['footer'])];
            } elseif (isset($available[$key])) {
                $out[$key] = ['header' => !empty($s['header']), 'footer' => !empty($s['footer'])] + $available[$key];
            }
        }
        foreach ($available as $key => $link) {
            $out[$key] ??= $link; // new since the menus were last saved: defaults
        }
        // Pages keep their own "show in menu" switch in step with the header.
        foreach ($out as $key => $link) {
            if ($link['kind'] === 'page' && isset($available[$key])) {
                $out[$key]['header'] = $available[$key]['in_menu'];
            }
            unset($out[$key]['in_menu']);
        }
        return array_values($out);
    }

    /** @return array{header: list<array{title:string,url:string}>, footer: list<array{title:string,url:string}>} */
    public function resolve(): array
    {
        if ($this->resolved !== null) {
            return $this->resolved;
        }
        $header = $footer = [];
        foreach ($this->items() as $link) {
            $l = ['title' => $link['title'], 'url' => $link['url']];
            if ($link['header']) {
                $header[] = $l;
            }
            if ($link['footer']) {
                $footer[] = $l;
            }
        }
        return $this->resolved = ['header' => $header, 'footer' => $footer];
    }

    /**
     * Save the order and places. Each item: {key, header, footer}, plus title and url for custom links.
     *
     * @param array<int, mixed> $input
     */
    public function save(array $input): void
    {
        $available = $this->available();
        $items = [];
        $errors = [];
        $pagesInHeader = [];
        $n = 0;
        foreach ($input as $i => $row) {
            if (!is_array($row) || !isset($row['key']) || !is_string($row['key'])) {
                continue;
            }
            $key = $row['key'];
            $item = ['key' => $key, 'header' => !empty($row['header']), 'footer' => !empty($row['footer'])];
            if (str_starts_with($key, 'custom:') || $key === 'custom') {
                $title = trim((string) ($row['title'] ?? ''));
                $url = trim((string) ($row['url'] ?? ''));
                if ($title === '' || mb_strlen($title) > 60) {
                    $errors["items.$i.title"] = 'Give the link a short name (up to 60 characters).';
                }
                if (!preg_match('#^(https?://[^\s]+|/[^\s]*|mailto:[^\s@]+@[^\s]+)$#i', $url) || strlen($url) > 500) {
                    $errors["items.$i.url"] = 'Use a full address (https://…), a path on this site (/…) or mailto:.';
                }
                $item['key'] = 'custom:' . (++$n) . '-' . substr(sha1($title . $url), 0, 6);
                $item['title'] = mb_substr($title, 0, 60);
                $item['url'] = $url;
            } elseif (!isset($available[$key])) {
                continue;
            }
            if (str_starts_with($key, 'page:')) {
                $pagesInHeader[(int) substr($key, 5)] = $item['header'];
            }
            $items[] = $item;
        }
        if ($errors !== []) {
            throw HttpException::badRequest('Check the custom links.', $errors);
        }
        if (count($items) > 200) {
            throw HttpException::badRequest('Too many links.');
        }
        $this->app->settings()->set('menu.items', $items);
        foreach ($pagesInHeader as $id => $on) {
            $this->app->db()->run('UPDATE pages SET show_in_menu = ? WHERE id = ?', [$on ? 1 : 0, $id]);
        }
        $this->resolved = null;
        $this->app->cache()->flush();
        $this->app->get(ActivityRepository::class)->log('menus.save');
    }

    /**
     * Links that exist right now, with their default places.
     *
     * @return array<string, array{key:string,title:string,url:string,kind:string,header:bool,footer:bool,in_menu:bool}>
     */
    private function available(): array
    {
        $out = [];
        $add = function (string $key, string $title, string $url, string $kind, bool $header, bool $footer, bool $inMenu = false) use (&$out) {
            $out[$key] = compact('key', 'title', 'url', 'kind', 'header', 'footer') + ['in_menu' => $inMenu];
        };
        $add('home', 'Home', '/', 'site', true, false);
        $features = $this->app->get(FeatureManager::class);
        if ($features->blogEnabled()) {
            $add('featured', 'Featured', '/trends', 'blog', true, false);
        }
        foreach ($features->collections() as $c) {
            if ($c['route'] !== null) {
                $add('feature:' . $c['full_id'], $c['nav'] ?? $c['labels']['items'], $c['route'], 'feature', $c['nav'] !== null, false);
            }
        }
        foreach ($this->app->db()->all("SELECT id, title, slug, show_in_menu FROM pages WHERE status = 'published' ORDER BY menu_order, id") as $p) {
            $inMenu = (bool) $p['show_in_menu'];
            $add('page:' . $p['id'], (string) $p['title'], '/p/' . $p['slug'], 'page', $inMenu, $inMenu || $p['slug'] === 'privacy-policy', $inMenu);
        }
        return $out;
    }
}
