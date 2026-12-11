<?php

declare(strict_types=1);

namespace App\Services\Design;

use App\Core\Application;

/**
 * Linked sections ("component" layers): pages that show a saved section by reference. Loads the sections a design
 * needs, re-renders the pages that use a section after it changes, and turns links into copies before a section is
 * deleted, so no page loses content.
 */
final class Components
{
    public function __construct(private readonly Application $app)
    {
    }

    /**
     * The saved sections a design links to, and the sections those link to, by id.
     *
     * @param array<string, mixed> $design
     * @return array<int, array<string, mixed>>
     */
    public function load(array $design): array
    {
        $found = [];
        $todo = DesignRenderer::refs($design['root'] ?? []);
        while ($todo !== []) {
            $ids = array_values(array_diff($todo, array_keys($found)));
            $todo = [];
            if ($ids === []) {
                break;
            }
            $marks = implode(',', array_fill(0, count($ids), '?'));
            foreach ($this->app->db()->all("SELECT id, design FROM designs WHERE kind = 'section' AND id IN ($marks)", $ids) as $row) {
                $d = json_decode((string) $row['design'], true);
                if (is_array($d) && isset($d['root'])) {
                    $found[(int) $row['id']] = $d;
                    array_push($todo, ...DesignRenderer::refs($d['root']));
                }
            }
            foreach ($ids as $id) {
                $found[$id] ??= null;
            }
        }
        return array_filter($found, static fn ($d) => $d !== null);
    }

    /** Render a page's design with the sections it links to. */
    public function render(array $design, string $layout): string
    {
        return $this->app->get(DesignRenderer::class)->render($design, $layout, $this->host(), $this->load($design));
    }

    /** After a saved section changed: render every page that shows it again. Returns how many. */
    public function refreshPagesUsing(int $sectionId): int
    {
        $count = 0;
        foreach ($this->pagesUsing($sectionId) as $row) {
            $design = json_decode((string) $row['design'], true);
            if (!is_array($design)) {
                continue;
            }
            $content = $this->render($design, (string) $row['layout']);
            $this->app->db()->update('pages', ['content' => $content], ['id' => (int) $row['id']]);
            $count++;
        }
        if ($count > 0) {
            $this->app->cache()->flush();
        }
        return $count;
    }

    /**
     * Before a saved section is deleted: every link to it, in pages and in other saved sections and layouts, becomes
     * a copy of its layers (with the ids they were shown with), so nothing disappears.
     */
    public function unlinkEverywhere(int $sectionId): void
    {
        $section = $this->load(['root' => ['type' => 'frame', 'children' => [['type' => 'component', 'ref' => $sectionId]]]])[$sectionId] ?? null;
        $pattern = '%"ref":' . $sectionId . '%';
        foreach ($this->app->db()->all('SELECT id, design, layout FROM pages WHERE design LIKE ?', [$pattern]) as $row) {
            $design = json_decode((string) $row['design'], true);
            if (!is_array($design)) {
                continue;
            }
            $design['root'] = $this->detach($design['root'], $sectionId, $section);
            $this->app->db()->update('pages', [
                'design' => json_encode($design, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                'content' => $this->render($design, (string) $row['layout']),
            ], ['id' => (int) $row['id']]);
        }
        foreach ($this->app->db()->all('SELECT id, design FROM designs WHERE id <> ? AND design LIKE ?', [$sectionId, $pattern]) as $row) {
            $design = json_decode((string) $row['design'], true);
            if (is_array($design)) {
                $design['root'] = $this->detach($design['root'], $sectionId, $section);
                $this->app->db()->update('designs', ['design' => json_encode($design, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)], ['id' => (int) $row['id']]);
            }
        }
        $this->app->cache()->flush();
    }

    /** @return list<array<string, mixed>> pages whose design links to the section, directly or through another section */
    private function pagesUsing(int $sectionId): array
    {
        $rows = $this->app->db()->all("SELECT id, design, layout FROM pages WHERE design LIKE '%\"type\":\"component\"%'");
        return array_values(array_filter($rows, function (array $row) use ($sectionId): bool {
            $design = json_decode((string) $row['design'], true);
            return is_array($design) && array_key_exists($sectionId, $this->load($design));
        }));
    }

    /**
     * A copy of the section's layers in place of each link to it. Ids are made new in the way linked layers are
     * shown, joined without the dash so they stay valid layer ids (cut to 16 characters).
     *
     * @param array<string, mixed> $node
     * @param array<string, mixed>|null $section
     * @return array<string, mixed>
     */
    private function detach(array $node, int $sectionId, ?array $section): array
    {
        if (($node['type'] ?? '') === 'component' && (int) ($node['ref'] ?? 0) === $sectionId) {
            $frame = ['id' => $node['id'], 'type' => 'frame', 'style' => $node['style'] ?? []];
            foreach (['tablet', 'phone', 'name'] as $k) {
                if (isset($node[$k])) {
                    $frame[$k] = $node[$k];
                }
            }
            $frame['children'] = [];
            foreach ($section['root']['children'] ?? [] as $child) {
                $frame['children'][] = $this->renumber($child);
            }
            return $frame;
        }
        if (isset($node['children'])) {
            foreach ($node['children'] as $i => $child) {
                $node['children'][$i] = $this->detach($child, $sectionId, $section);
            }
        }
        return $node;
    }

    /** @param array<string, mixed> $node */
    private function renumber(array $node): array
    {
        $node['id'] = substr(bin2hex(random_bytes(8)), 0, 12);
        if (isset($node['children'])) {
            foreach ($node['children'] as $i => $child) {
                $node['children'][$i] = $this->renumber($child);
            }
        }
        return $node;
    }

    private function host(): string
    {
        return (string) parse_url($this->app->url('/'), PHP_URL_HOST);
    }
}
