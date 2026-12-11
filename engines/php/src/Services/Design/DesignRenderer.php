<?php

declare(strict_types=1);

namespace App\Services\Design;

use App\Support\Embed;

/**
 * Renders a validated design (DesignSchema) to one <style> block and HTML.
 *
 * Frames are flexbox (column / row), CSS grid, or "free" (children placed at x/y).
 * Tablet (<= 1024px) and phone (<= 640px) rules only list what differs from the
 * size above. On phones, rows and free frames stack into a column unless told not
 * to, and grids drop to 2 columns on tablets and 1 on phones unless set.
 *
 * The dashboard's designer has a TypeScript twin (shared/dashboard/src/design/render.ts)
 * that must produce byte-identical output: tests/design-parity-test.ts checks it.
 * Rules: shared/contract/DESIGN.md.
 */
final class DesignRenderer
{
    public const BREAKPOINTS = ['tablet' => 1024, 'phone' => 640];

    public const BASE_CSS = '.pd-root{position:relative}'
        . '.pd-root,.pd-root *,.pd-root *::before,.pd-root *::after{box-sizing:border-box}'
        . '.pd-root.pd-root :is(h1,h2,h3,h4,h5,h6,p,figure,hr){margin:0;padding:0}'
        . '.pd-root.pd-root hr{border:0}'
        . '.pd-root.pd-root :is(img,video,iframe){display:block;max-width:100%;margin:0;border:0}'
        . '.pd-root.pd-root .pd-a{color:inherit;text-decoration:none}'
        . '.pd-root.pd-root .pd-link{color:inherit}'
        . '.pd-root.pd-root .pd-i{display:block;width:1em;height:1em}'
        . '.pd-root.pd-root .pd-form{position:relative}'
        . '.pd-root.pd-root .pd-f{display:flex;flex-direction:column;gap:6px}'
        . '.pd-root.pd-root .pd-f label{font-size:.9em;font-weight:600}'
        . '.pd-root.pd-root .pd-f :is(input,textarea,select){font:inherit;width:100%;margin:0;padding:10px 12px;border:1px solid #c9c9c4;border-radius:8px;background:#ffffff;color:#111111}'
        . '.pd-root.pd-root .pd-f textarea{min-height:120px;resize:vertical}'
        . '.pd-root.pd-root .pd-check{flex-direction:row;align-items:center;gap:8px}'
        . '.pd-root.pd-root .pd-check input{width:auto}'
        . '.pd-root.pd-root .pd-check label{font-weight:400}'
        . '.pd-root.pd-root .pd-submit{align-self:flex-start;padding:12px 22px;border:0;border-radius:8px;background:var(--pd-accent,#111111);color:#ffffff;font:inherit;font-weight:600;cursor:pointer}'
        . '.pd-root.pd-root .pd-hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}'
        . '.pd-root.pd-root .pd-msg{display:none;margin:0}'
        . '.pd-root.pd-root .pd-msg:target{display:block}'
        . '.pd-root.pd-root .pd-form:has(.pd-ok:target)>:not(.pd-ok){display:none}'
        . 'body:has(.pd-bleed){overflow-x:clip}';

    private const DEFAULTS = [
        'frame' => ['layout' => 'col', 'w' => 'fill', 'h' => 'hug', 'gap' => 0, 'ax' => 'start', 'ay' => 'start', 'stack' => 'phone', 'columns' => 3],
        'text' => ['w' => 'fill', 'h' => 'hug'],
        'image' => ['w' => 'fill', 'h' => 'hug', 'fit' => 'cover'],
        'button' => ['w' => 'hug', 'h' => 'hug', 'padding' => [12, 22, 12, 22], 'bg' => '#111111', 'color' => '#ffffff', 'radius' => 8, 'weight' => 600],
        'video' => ['w' => 'fill', 'h' => 'hug'],
        'divider' => ['w' => 'fill', 'h' => 1, 'bg' => '#e4e4e1'],
        'spacer' => ['w' => 'fill', 'h' => 40],
        'html' => ['w' => 'fill', 'h' => 'hug'],
        'icon' => ['w' => 'hug', 'h' => 'hug', 'size' => 32],
        'form' => ['w' => 'fill', 'h' => 'hug', 'gap' => 16],
    ];

    private const FONTS = [
        'sans' => 'ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif',
        'serif' => 'Georgia,"Iowan Old Style","Times New Roman",serif',
        'mono' => 'ui-monospace,"SF Mono",Menlo,Consolas,monospace',
    ];

    private const SHADOWS = [
        'sm' => '0 1px 3px rgb(0 0 0 / .12)',
        'md' => '0 6px 20px -6px rgb(0 0 0 / .25)',
        'lg' => '0 18px 48px -12px rgb(0 0 0 / .35)',
    ];

    /** Values that undo a declaration the size above had but this size does not. */
    private const RESETS = [
        'display' => 'revert', 'position' => 'static', 'left' => 'auto', 'top' => 'auto', 'order' => '0',
        'width' => 'auto', 'height' => 'auto', 'max-width' => 'none', 'min-width' => 'auto', 'max-height' => 'none',
        'min-height' => 'auto', 'flex' => '0 1 auto', 'flex-shrink' => '1', 'align-self' => 'auto', 'flex-wrap' => 'nowrap',
        'flex-direction' => 'row', 'justify-content' => 'normal', 'align-items' => 'normal', 'gap' => 'normal',
        'grid-template-columns' => 'none', 'padding' => '0', 'margin-left' => '0', 'margin-right' => '0',
        'aspect-ratio' => 'auto', 'overflow' => 'visible', 'object-fit' => 'fill',
    ];

    private string $layout = 'theme';
    private string $host = '';

    /**
     * @param array<string, mixed> $design normalised by DesignSchema
     * @param array<int, array<string, mixed>> $components saved sections by id, for linked sections (Components::load)
     */
    public function render(array $design, string $layout = 'theme', string $host = '', array $components = []): string
    {
        $this->layout = $layout === 'canvas' ? 'canvas' : 'theme';
        $this->host = $host;
        $root = self::expand($design['root'], $components);
        $html = '';
        foreach ($root['children'] ?? [] as $child) {
            $html .= $this->html($child, false, true);
        }
        return '<style>' . $this->css($root) . '</style><div class="pd-root">' . $html . '</div>';
    }

    /* ------------------------------------------------------------------ CSS */

    /** @param array<string, mixed> $root */
    public function css(array $root): string
    {
        $maps = [];
        foreach (['desktop', 'tablet', 'phone'] as $bp) {
            $maps[$bp] = [];
            $this->collect($root, null, $bp, $maps[$bp]);
        }
        $out = $this->fontFaces($root) . self::BASE_CSS;
        foreach ($maps['desktop'] as $sel => $decls) {
            if ($decls !== []) {
                $out .= $sel . '{' . $this->decls($decls) . '}';
            }
        }
        // $above: the declarations in effect at the size above (desktop rules, then each media rule applied).
        $above = $maps['desktop'];
        foreach (['tablet', 'phone'] as $bp) {
            $rules = '';
            $next = $above;
            foreach ($maps[$bp] as $sel => $decls) {
                $diff = [];
                if ($decls === ['display' => 'none']) {
                    // Hidden at this size: nothing else matters (the rest stays in effect underneath).
                    if (($above[$sel]['display'] ?? null) !== 'none') {
                        $diff['display'] = 'none';
                    }
                    $next[$sel] = ['display' => 'none'] + ($above[$sel] ?? []);
                    $next[$sel]['display'] = 'none';
                } else {
                    $next[$sel] = $decls;
                    // Undo what the size above set first, so a reset shorthand (flex) can't cancel a new value.
                    foreach ($above[$sel] ?? [] as $p => $v) {
                        if (!array_key_exists($p, $decls)) {
                            $diff[$p] = self::RESETS[$p] ?? 'unset';
                        }
                    }
                    foreach ($decls as $p => $v) {
                        if (($above[$sel][$p] ?? null) !== $v) {
                            $diff[$p] = $v;
                        }
                    }
                }
                if ($diff !== []) {
                    $rules .= $sel . '{' . $this->decls($diff) . '}';
                }
            }
            if ($rules !== '') {
                $out .= '@media (max-width:' . self::BREAKPOINTS[$bp] . 'px){' . $rules . '}';
            }
            $above = $next;
        }
        return $out;
    }

    /** @param array<string, string> $d */
    private function decls(array $d): string
    {
        $parts = [];
        foreach ($d as $p => $v) {
            $parts[] = $p . ':' . $v;
        }
        return implode(';', $parts);
    }

    /**
     * @param array<string, mixed> $node
     * @param array{eff:string,stackedFree:bool,isRoot:bool,ranks:array<string,int>}|null $parent
     * @param array<string, array<string, string>> $maps selector => declarations
     */
    private function collect(array $node, ?array $parent, string $bp, array &$maps): void
    {
        $isRoot = $parent === null;
        $s = $this->merged($node, $bp, $isRoot);
        $own = $this->own($node, $bp);
        $sel = $isRoot ? '.pd-root' : '.pd-root .pd-' . $node['id'] . '.pd-' . $node['id'];
        $eff = $node['type'] === 'frame' ? $this->eff($s, $bp) : '';
        $maps[$sel] = $this->nodeDecls($node, $s, $own, $parent, $bp, $eff);

        if ($node['type'] === 'image') {
            $maps[$sel . '>img'] = ($s['show'] ?? true) === false ? [] : [
                'width' => '100%',
                'height' => $s['h'] === 'hug' ? 'auto' : '100%',
                'object-fit' => (string) ($s['fit'] ?? 'cover'),
            ];
        }
        if ($node['type'] === 'video') {
            $maps[$sel . '>:is(iframe,video)'] = ($s['show'] ?? true) === false ? [] : ['width' => '100%', 'height' => '100%'];
        }
        if ($node['type'] === 'frame') {
            $ranks = [];
            $stackedFree = ($s['layout'] ?? 'col') === 'free' && $eff !== 'free';
            if ($stackedFree) {
                $order = [];
                foreach ($node['children'] as $i => $c) {
                    $cs = $this->merged($c, $bp, false);
                    $order[] = [(int) ($cs['y'] ?? 0), (int) ($cs['x'] ?? 0), $i, $c['id']];
                }
                usort($order, fn ($a, $b) => [$a[0], $a[1], $a[2]] <=> [$b[0], $b[1], $b[2]]);
                foreach ($order as $rank => $o) {
                    $ranks[$o[3]] = $rank;
                }
            }
            $ctx = ['eff' => $eff, 'stackedFree' => $stackedFree, 'isRoot' => $isRoot, 'ranks' => $ranks];
            foreach ($node['children'] as $child) {
                $this->collect($child, $ctx, $bp, $maps);
            }
        }
    }

    /**
     * @param array<string, mixed> $node
     * @param array<string, mixed> $s merged style
     * @param array<string, mixed> $own overrides set for this size (tablet: tablet; phone: tablet + phone)
     * @param array{eff:string,stackedFree:bool,isRoot:bool,ranks:array<string,int>}|null $parent
     * @return array<string, string>
     */
    private function nodeDecls(array $node, array $s, array $own, ?array $parent, string $bp, string $eff): array
    {
        if (($s['show'] ?? true) === false) {
            return ['display' => 'none'];
        }
        $type = $node['type'];
        $isRoot = $parent === null;
        $pl = $parent['eff'] ?? '';
        $d = [];

        // Position inside the parent.
        if ($pl === 'free') {
            $d['position'] = 'absolute';
            $d['left'] = $this->px($s['x'] ?? 0);
            $d['top'] = $this->px($s['y'] ?? 0);
        } elseif ($parent !== null && $parent['stackedFree']) {
            $d['order'] = (string) ($parent['ranks'][$node['id']] ?? 0);
        }

        // A frame's own layout.
        if ($type === 'frame') {
            if ($eff === 'free') {
                if (!isset($d['position'])) {
                    $d['position'] = 'relative';
                }
                $d['display'] = 'block';
            } elseif ($eff === 'grid') {
                $d['display'] = 'grid';
                $d['grid-template-columns'] = 'repeat(' . $this->columns($node, $bp) . ',minmax(0,1fr))';
                if (($s['gap'] ?? 0) > 0) {
                    $d['gap'] = $this->px($s['gap']);
                }
                $d['align-items'] = $this->align((string) $s['ay'], false);
            } else {
                $row = $eff === 'row';
                $d['display'] = 'flex';
                $d['flex-direction'] = $row ? 'row' : 'column';
                if ($row && !empty($s['wrap'])) {
                    $d['flex-wrap'] = 'wrap';
                }
                $d['justify-content'] = !empty($s['spread']) ? 'space-between' : $this->align((string) ($row ? $s['ax'] : $s['ay']), true);
                $d['align-items'] = $this->align((string) ($row ? $s['ay'] : $s['ax']), true);
                if (($s['gap'] ?? 0) > 0) {
                    $d['gap'] = $this->px($s['gap']);
                }
            }
        }
        if ($type === 'form') {
            $d['display'] = 'flex';
            $d['flex-direction'] = 'column';
            if (($s['gap'] ?? 0) > 0) {
                $d['gap'] = $this->px($s['gap']);
            }
        }
        if (in_array($type, ['frame', 'text', 'button', 'form'], true) && isset($s['padding']) && max($s['padding']) > 0) {
            $d['padding'] = implode(' ', array_map(fn ($v) => $this->px($v), $s['padding']));
        }

        // Size.
        $w = $s['w'];
        $h = $s['h'];
        if ($type === 'frame' && ($s['layout'] ?? 'col') === 'free' && $eff !== 'free' && !array_key_exists('h', $own)) {
            $h = 'hug'; // a free frame that stacks grows with its content
        }
        $bleed = !empty($node['bleed']) && $this->layout === 'theme' && ($parent['isRoot'] ?? false);
        if ($bleed) {
            $d['width'] = '100vw';
            $d['max-width'] = '100vw';
            $d['margin-left'] = 'calc(50% - 50vw)';
        } elseif ($isRoot) {
            $d['width'] = '100%';
        } elseif (is_int($w)) {
            $d['width'] = $this->px($w);
            if ($pl === 'row') {
                $d['flex'] = 'none';
            }
        } elseif ($w === 'fill') {
            if ($pl === 'row') {
                $d['flex'] = '1 1 0';
                $d['min-width'] = '0';
            } elseif ($pl === 'col') {
                $d['align-self'] = 'stretch';
            } elseif ($pl === 'free') {
                $d['width'] = 'calc(100% - ' . $this->px($s['x'] ?? 0) . ')';
            }
        } elseif ($pl === 'row') {
            $d['flex'] = 'none';
        }
        if (is_int($h)) {
            $d['height'] = $this->px($h);
            if ($pl === 'col') {
                $d['flex-shrink'] = '0';
            }
        } elseif ($h === 'fill') {
            if ($pl === 'col') {
                $d['flex'] = '1 1 0';
                $d['min-height'] = '0';
            } elseif ($pl === 'row' || $pl === 'grid') {
                $d['align-self'] = 'stretch';
            } elseif ($pl === 'free') {
                $d['height'] = 'calc(100% - ' . $this->px($s['y'] ?? 0) . ')';
            } elseif ($isRoot) {
                $d['min-height'] = '100vh';
            }
        } elseif ($type === 'video') {
            $d['aspect-ratio'] = '16/9';
        }
        if (!$bleed) {
            if (isset($s['maxW'])) {
                $d['max-width'] = $this->px($s['maxW']);
                if ($isRoot) {
                    $d['margin-left'] = 'auto';
                    $d['margin-right'] = 'auto';
                }
            } elseif (is_int($w)) {
                $d['max-width'] = '100%';
            }
        }
        if (isset($s['minW'])) {
            $d['min-width'] = $this->px($s['minW']);
        }
        if (isset($s['minH'])) {
            $d['min-height'] = $this->px($s['minH']);
        }
        if (isset($s['maxH'])) {
            $d['max-height'] = $this->px($s['maxH']);
        }

        // Appearance.
        if (isset($s['bg'])) {
            $d['background-color'] = $s['bg'];
        }
        if (isset($s['bgImage'])) {
            $d['background-image'] = 'url("' . $s['bgImage'] . '")';
            $d['background-size'] = (string) ($s['bgFit'] ?? 'cover');
            $d['background-position'] = 'center';
            $d['background-repeat'] = 'no-repeat';
        }
        if (($s['radius'] ?? 0) > 0) {
            $d['border-radius'] = $this->px($s['radius']);
        }
        if (($s['borderW'] ?? 0) > 0) {
            $d['border'] = $this->px($s['borderW']) . ' solid ' . ($s['borderC'] ?? '#000000');
        }
        if (isset($s['shadow']) && $s['shadow'] !== 'none') {
            $d['box-shadow'] = self::SHADOWS[$s['shadow']];
        }
        if (isset($s['opacity']) && $s['opacity'] < 1) {
            $d['opacity'] = $this->num($s['opacity']);
        }
        if (!empty($s['clip']) || ($type === 'image' && ($s['radius'] ?? 0) > 0)) {
            $d['overflow'] = 'hidden';
        }

        // Text.
        if (in_array($type, ['text', 'button'], true)) {
            if (isset($s['color'])) {
                $d['color'] = $s['color'];
            }
            if (isset($s['font']) && $s['font'] !== 'inherit') {
                $d['font-family'] = self::fontFamily((string) $s['font']);
            }
            if (isset($s['size'])) {
                $d['font-size'] = $this->px($s['size']);
            }
            if (isset($s['weight'])) {
                $d['font-weight'] = (string) $s['weight'];
            }
            if (isset($s['lh'])) {
                $d['line-height'] = $this->num($s['lh']);
            }
            if (isset($s['ls'])) {
                $d['letter-spacing'] = $this->num($s['ls']) . 'px';
            }
            if (isset($s['align'])) {
                $d['text-align'] = $s['align'];
            }
            if (!empty($s['italic'])) {
                $d['font-style'] = 'italic';
            }
            if (!empty($s['upper'])) {
                $d['text-transform'] = 'uppercase';
            }
            if (!empty($s['underline'])) {
                $d['text-decoration'] = 'underline';
            }
        }
        if ($type === 'form') {
            if (isset($s['color'])) {
                $d['color'] = $s['color'];
            }
            if (isset($s['accent'])) {
                $d['--pd-accent'] = $s['accent'];
            }
        }
        if ($type === 'icon') {
            if (isset($s['color'])) {
                $d['color'] = $s['color'];
            }
            $d['font-size'] = $this->px($s['size']);
        }
        if ($type === 'button') {
            if (!isset($d['display'])) {
                $d['display'] = 'inline-flex';
            }
            $d['align-items'] = 'center';
            $d['justify-content'] = 'center';
        }
        return $d;
    }

    /** @return array<string, mixed> */
    private function merged(array $node, string $bp, bool $isRoot): array
    {
        $s = self::DEFAULTS[$node['type']] + [];
        foreach ($node['style'] ?? [] as $k => $v) {
            $s[$k] = $v;
        }
        if ($bp !== 'desktop') {
            foreach ($node['tablet'] ?? [] as $k => $v) {
                $s[$k] = $v;
            }
        }
        if ($bp === 'phone') {
            foreach ($node['phone'] ?? [] as $k => $v) {
                $s[$k] = $v;
            }
        }
        return $s;
    }

    /** @return array<string, mixed> */
    private function own(array $node, string $bp): array
    {
        if ($bp === 'desktop') {
            return $node['style'] ?? [];
        }
        $own = $node['tablet'] ?? [];
        if ($bp === 'phone') {
            foreach ($node['phone'] ?? [] as $k => $v) {
                $own[$k] = $v;
            }
        }
        return $own;
    }

    /** The layout a frame uses at a size: rows and free frames stack into a column on small screens. */
    private function eff(array $s, string $bp): string
    {
        $l = (string) ($s['layout'] ?? 'col');
        if ($l === 'row' || $l === 'free') {
            $stack = $s['stack'] ?? 'phone';
            if (($stack === 'tablet' && $bp !== 'desktop') || ($stack === 'phone' && $bp === 'phone')) {
                return 'col';
            }
        }
        return $l;
    }

    private function columns(array $node, string $bp): int
    {
        $cols = (int) ($node['style']['columns'] ?? 3);
        if ($bp === 'tablet') {
            return (int) ($node['tablet']['columns'] ?? min($cols, 2));
        }
        if ($bp === 'phone') {
            return (int) ($node['phone']['columns'] ?? 1);
        }
        return $cols;
    }

    private function align(string $v, bool $flex): string
    {
        if ($v === 'center') {
            return 'center';
        }
        return $flex ? ($v === 'end' ? 'flex-end' : 'flex-start') : ($v === 'end' ? 'end' : 'start');
    }

    private function px(int|float $v): string
    {
        return $this->num($v) . 'px';
    }

    private function num(int|float $v): string
    {
        return $v == (int) $v ? (string) (int) $v : (string) $v;
    }

    /* ----------------------------------------------------------------- HTML */

    /** @param array<string, mixed> $n */
    private function html(array $n, bool $inLink, bool $rootChild = false): string
    {
        $id = $n['id'];
        $cls = 'pd-' . $id;
        $link = isset($n['href']) && !$inLink;
        $a = $link ? ' href="' . self::esc($n['href']) . '"' . (!empty($n['newTab']) ? ' target="_blank" rel="noopener"' : '') : '';
        switch ($n['type']) {
            case 'frame':
                $kids = '';
                foreach ($n['children'] as $c) {
                    $kids .= $this->html($c, $inLink || $link);
                }
                if ($link) {
                    return '<a class="' . $cls . ' pd-a"' . $a . '>' . $kids . '</a>';
                }
                $tag = $n['tag'] ?? 'div';
                $bleed = $rootChild && !empty($n['bleed']) && $this->layout === 'theme' ? ' pd-bleed' : '';
                return '<' . $tag . ' class="' . $cls . $bleed . '">' . $kids . '</' . $tag . '>';
            case 'text':
                $text = self::rich($n['text'] ?? '', $n['marks'] ?? [], !$link);
                $tag = $n['tag'] ?? 'p';
                return '<' . $tag . ' class="' . $cls . '">' . ($link ? '<a class="pd-link"' . $a . '>' . $text . '</a>' : $text) . '</' . $tag . '>';
            case 'image':
                if (($n['src'] ?? '') === '') {
                    return '<div class="' . $cls . '"></div>';
                }
                $img = '<img src="' . self::esc($n['src']) . '" alt="' . self::esc($n['alt'] ?? '') . '" loading="lazy" decoding="async">';
                return $link ? '<a class="' . $cls . ' pd-a"' . $a . '>' . $img . '</a>' : '<figure class="' . $cls . '">' . $img . '</figure>';
            case 'button':
                $label = self::text($n['text'] ?? '');
                return $link ? '<a class="' . $cls . ' pd-a"' . $a . '>' . $label . '</a>' : '<span class="' . $cls . '">' . $label . '</span>';
            case 'video':
                $url = (string) ($n['url'] ?? '');
                if ($url !== '' && preg_match('/\.(mp4|webm|ogv|mov|m4v)(\?.*)?$/i', $url)) {
                    return '<div class="' . $cls . '"><video src="' . self::esc($url) . '" controls preload="metadata" playsinline></video></div>';
                }
                $embed = $url !== '' ? Embed::src($url, $this->host) : null;
                if ($embed !== null) {
                    return '<div class="' . $cls . '"><iframe src="' . self::esc($embed) . '" title="Video" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe></div>';
                }
                return '<div class="' . $cls . '"></div>';
            case 'icon':
                $svg = '<svg class="pd-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"'
                    . (isset($n['alt']) ? ' role="img" aria-label="' . self::esc($n['alt']) . '"' : ' aria-hidden="true"') . '>'
                    . (self::icons()[$n['icon']] ?? '') . '</svg>';
                return $link ? '<a class="' . $cls . ' pd-a"' . $a . '>' . $svg . '</a>' : '<span class="' . $cls . '">' . $svg . '</span>';
            case 'form':
                return $this->formHtml($n, $cls, '');
            case 'divider':
                return '<hr class="' . $cls . '">';
            case 'spacer':
                return '<div class="' . $cls . '" aria-hidden="true"></div>';
            case 'html':
                return '<div class="' . $cls . '">' . ($n['html'] ?? '') . '</div>';
        }
        return '';
    }

    /**
     * A form layer: its fields, a hidden field bots fill in, the send button, and the messages shown (with
     * :target) when the server sends the visitor back after sending.
     *
     * @param array<string, mixed> $n
     */
    private function formHtml(array $n, string $cls, string $data): string
    {
        $id = $n['id'];
        $html = '<form class="' . $cls . ' pd-form"' . $data . ' id="pdf-' . $id . '" method="post" action="/forms/' . $id . '">';
        foreach ($n['fields'] ?? [] as $f) {
            $fid = 'pdf-' . $id . '-' . $f['id'];
            $req = !empty($f['required']) ? ' required' : '';
            $label = self::esc((string) $f['label']) . (!empty($f['required']) ? '<span class="pd-req" aria-hidden="true"> *</span>' : '');
            $ph = isset($f['placeholder']) ? ' placeholder="' . self::esc($f['placeholder']) . '"' : '';
            $name = ' id="' . $fid . '" name="' . $f['id'] . '"';
            if ($f['kind'] === 'checkbox') {
                $html .= '<div class="pd-f pd-check"><input type="checkbox"' . $name . ' value="yes"' . $req . '><label for="' . $fid . '">' . $label . '</label></div>';
                continue;
            }
            if ($f['kind'] === 'textarea') {
                $control = '<textarea' . $name . ' rows="5"' . $ph . $req . '></textarea>';
            } elseif ($f['kind'] === 'select') {
                $control = '<select' . $name . $req . '><option value="">Choose…</option>';
                foreach ($f['options'] ?? [] as $o) {
                    $control .= '<option>' . self::esc($o) . '</option>';
                }
                $control .= '</select>';
            } else {
                $control = '<input type="' . $f['kind'] . '"' . $name . $ph . $req . '>';
            }
            $html .= '<div class="pd-f"><label for="' . $fid . '">' . $label . '</label>' . $control . '</div>';
        }
        return $html . '<div class="pd-hp" aria-hidden="true"><label>Leave this empty <input name="_hp" tabindex="-1" autocomplete="off"></label></div>'
            . '<button type="submit" class="pd-submit">' . self::esc((string) ($n['submit'] ?? 'Send')) . '</button>'
            . '<p class="pd-msg pd-ok" id="pdf-' . $id . '-ok" role="status">' . self::esc((string) ($n['success'] ?? '')) . '</p>'
            . '<p class="pd-msg pd-err" id="pdf-' . $id . '-err" role="alert">The form could not be sent. Please check it and try again.</p></form>';
    }

    /**
     * Linked sections drawn in: each component layer becomes a frame (its own id, style and sizes) holding the saved
     * section's layers, whose ids get the component's id in front ("<component>-<layer>"), so a section used twice
     * on a page stays apart. A section that links back to itself, or is missing, comes out empty.
     *
     * @param array<string, mixed> $node
     * @param array<int, array<string, mixed>> $components
     * @param list<int> $stack sections being drawn (to stop loops)
     * @return array<string, mixed>
     */
    public static function expand(array $node, array $components, array $stack = [], string $prefix = '', bool $inner = false): array
    {
        $id = $prefix !== '' ? $prefix . '-' . $node['id'] : (string) $node['id'];
        if (($node['type'] ?? '') === 'component') {
            $ref = (int) ($node['ref'] ?? 0);
            $out = ['id' => $id, 'type' => 'frame', 'style' => $node['style'] ?? []];
            foreach (['tablet', 'phone'] as $bp) {
                if (isset($node[$bp])) {
                    $out[$bp] = $node[$bp];
                }
            }
            $children = [];
            $section = $components[$ref] ?? null;
            if (is_array($section) && !in_array($ref, $stack, true)) {
                foreach ($section['root']['children'] ?? [] as $child) {
                    $children[] = self::expand($child, $components, [...$stack, $ref], $id, true);
                }
            }
            $out['children'] = $children;
            if ($inner) {
                $out['_in'] = true;
            }
            return $out;
        }
        $out = $node;
        $out['id'] = $id;
        if ($inner) {
            $out['_in'] = true;
        }
        if (isset($node['children'])) {
            $out['children'] = [];
            foreach ($node['children'] as $child) {
                $out['children'][] = self::expand($child, $components, $stack, $prefix, $inner);
            }
        }
        return $out;
    }

    /**
     * The saved sections a design links to, directly.
     *
     * @param array<string, mixed> $node
     * @return list<int>
     */
    public static function refs(array $node): array
    {
        $out = ($node['type'] ?? '') === 'component' ? [(int) ($node['ref'] ?? 0)] : [];
        foreach ($node['children'] ?? [] as $child) {
            if (is_array($child)) {
                array_push($out, ...self::refs($child));
            }
        }
        return array_values(array_unique($out));
    }

    /**
     * @font-face rules for the bundled fonts (shared/contract/design-fonts.json, files in /fonts) the design uses, in
     * the order they first appear (each layer: desktop, tablet, phone).
     *
     * @param array<string, mixed> $root
     */
    private function fontFaces(array $root): string
    {
        $used = [];
        $walk = function (array $n) use (&$walk, &$used): void {
            foreach (['style', 'tablet', 'phone'] as $k) {
                $font = $n[$k]['font'] ?? null;
                if (is_string($font) && isset(self::fonts()[$font]) && !in_array($font, $used, true)) {
                    $used[] = $font;
                }
            }
            foreach ($n['children'] ?? [] as $c) {
                $walk($c);
            }
        };
        $walk($root);
        $css = '';
        foreach ($used as $id) {
            $f = self::fonts()[$id];
            $css .= '@font-face{font-family:"' . $f['name'] . '";src:url("/fonts/' . $f['file'] . '") format("woff2");font-weight:' . $f['weight'] . ';font-style:normal;font-display:swap}';
        }
        return $css;
    }

    /** The CSS font stack for a font setting: a system stack, or a bundled font with the stack of its kind. */
    private static function fontFamily(string $font): string
    {
        $web = self::fonts()[$font] ?? null;
        return $web !== null ? '"' . $web['name'] . '",' . self::FONTS[$web['kind']] : self::FONTS[$font];
    }

    /** @var array<string, array{name: string, kind: string, file: string, weight: string}>|null */
    private static ?array $fonts = null;

    /**
     * The fonts bundled for designs (shared/contract/design-fonts.json; files in /fonts).
     *
     * @return array<string, array{name: string, kind: string, file: string, weight: string}>
     */
    public static function fonts(): array
    {
        if (self::$fonts === null) {
            $file = dirname(__DIR__, 5) . '/shared/contract/design-fonts.json';
            $data = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
            self::$fonts = is_array($data) ? $data : [];
        }
        return self::$fonts;
    }

    /** @var array<string, string>|null */
    private static ?array $icons = null;

    /**
     * The icon set for icon layers (shared/contract/design-icons.json): name => SVG shapes on a 24 x 24 grid.
     *
     * @return array<string, string>
     */
    public static function icons(): array
    {
        if (self::$icons === null) {
            $file = dirname(__DIR__, 5) . '/shared/contract/design-icons.json';
            $data = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
            self::$icons = is_array($data) ? $data : [];
        }
        return self::$icons;
    }

    public static function esc(string $s): string
    {
        return strtr($s, ['&' => '&amp;', '<' => '&lt;', '>' => '&gt;', '"' => '&quot;', "'" => '&#39;']);
    }

    private static function text(string $s): string
    {
        return str_replace("\n", '<br>', self::esc($s));
    }

    /**
     * Text with its formatting (marks). The text is cut where any mark starts or ends; each piece is bold when a
     * bold mark covers it, italic likewise, and a link to the last covering mark's address. Tags nest in a fixed
     * order (a, strong, em): from the first level that changes between pieces, open tags are closed and opened
     * again.
     *
     * @param list<array<string, mixed>> $marks
     */
    private static function rich(string $text, array $marks, bool $links): string
    {
        if ($marks === []) {
            return self::text($text);
        }
        $chars = mb_str_split($text);
        $n = count($chars);
        $cuts = [0 => true, $n => true];
        foreach ($marks as $m) {
            $cuts[min($n, (int) $m['s'])] = true;
            $cuts[min($n, (int) $m['e'])] = true;
        }
        $cuts = array_keys($cuts);
        sort($cuts);
        $out = '';
        $cur = [null, false, false];
        for ($k = 0; $k + 1 < count($cuts); $k++) {
            $a = $cuts[$k];
            $b = $cuts[$k + 1];
            $st = [null, false, false];
            foreach ($marks as $m) {
                if ($m['s'] <= $a && $m['e'] >= $b) {
                    if ($links && isset($m['href'])) {
                        $st[0] = $m['href'];
                    }
                    if (!empty($m['b'])) {
                        $st[1] = true;
                    }
                    if (!empty($m['i'])) {
                        $st[2] = true;
                    }
                }
            }
            $out .= self::switchTags($cur, $st) . self::text(implode('', array_slice($chars, $a, $b - $a)));
            $cur = $st;
        }
        return $out . self::switchTags($cur, [null, false, false]);
    }

    /** Closing and opening tags to go from one formatting state [href, bold, italic] to another. */
    private static function switchTags(array $from, array $to): string
    {
        $level = 0;
        while ($level < 3 && $from[$level] === $to[$level]) {
            $level++;
        }
        if ($level === 3) {
            return '';
        }
        $html = '';
        for ($l = 2; $l >= $level; $l--) {
            if ($from[$l] !== null && $from[$l] !== false) {
                $html .= ['</a>', '</strong>', '</em>'][$l];
            }
        }
        for ($l = $level; $l < 3; $l++) {
            if ($to[$l] !== null && $to[$l] !== false) {
                $html .= $l === 0 ? '<a class="pd-link" href="' . self::esc($to[0]) . '">' : ['', '<strong>', '<em>'][$l];
            }
        }
        return $html;
    }
}
