<?php

declare(strict_types=1);

namespace App\Services\Design;

use App\Core\HttpException;

/**
 * Validates and normalises a page design (the page designer's JSON).
 * Everything that reaches the renderer has passed through here, so the
 * renderer can print values without further checks. The format is the
 * engine contract in shared/contract/DESIGN.md.
 */
final class DesignSchema
{
    public const VERSION = 1;
    public const TYPES = ['frame', 'text', 'image', 'button', 'video', 'divider', 'spacer', 'html', 'icon', 'form', 'component'];
    /** Field kinds in a form layer. */
    public const FIELD_KINDS = ['text', 'email', 'tel', 'textarea', 'select', 'checkbox'];
    public const MAX_NODES = 3000;
    public const MAX_DEPTH = 40;

    private const FRAME_TAGS = ['div', 'section', 'header', 'footer', 'nav', 'aside', 'main', 'article'];
    private const TEXT_TAGS = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div'];

    /** Style keys: [kind, min, max] or [kind, list]. */
    private const STYLE = [
        'layout' => ['enum', ['col', 'row', 'grid', 'free']],
        'gap' => ['int', 0, 400],
        'padding' => ['box', 0, 800],
        'ax' => ['enum', ['start', 'center', 'end']],
        'ay' => ['enum', ['start', 'center', 'end']],
        'spread' => ['bool'],
        'wrap' => ['bool'],
        'columns' => ['int', 1, 12],
        'stack' => ['enum', ['never', 'tablet', 'phone']],
        'clip' => ['bool'],
        'w' => ['size'],
        'h' => ['size'],
        'minW' => ['intn', 0, 10000],
        'maxW' => ['intn', 0, 10000],
        'minH' => ['intn', 0, 10000],
        'maxH' => ['intn', 0, 10000],
        'x' => ['int', -10000, 10000],
        'y' => ['int', -10000, 10000],
        'bg' => ['color'],
        'bgImage' => ['src'],
        'bgFit' => ['enum', ['cover', 'contain']],
        'radius' => ['int', 0, 999],
        'borderW' => ['int', 0, 50],
        'borderC' => ['color'],
        'shadow' => ['enum', ['none', 'sm', 'md', 'lg']],
        'opacity' => ['num', 0, 1],
        'color' => ['color'],
        'accent' => ['color'],
        'font' => ['font'],
        'size' => ['intn', 6, 240],
        'weight' => ['enum', [100, 200, 300, 400, 500, 600, 700, 800, 900]],
        'lh' => ['num', 0.5, 4],
        'ls' => ['num', -10, 40],
        'align' => ['enum', ['left', 'center', 'right', 'justify']],
        'italic' => ['bool'],
        'upper' => ['bool'],
        'underline' => ['bool'],
        'fit' => ['enum', ['cover', 'contain', 'fill']],
        'show' => ['bool'],
    ];

    private int $count = 0;
    /** @var array<string, true> */
    private array $ids = [];

    public function __construct(private readonly bool $allowHtml)
    {
    }

    /**
     * @param mixed $raw decoded JSON
     * @return array<string, mixed> the normalised design
     */
    public function validate(mixed $raw): array
    {
        if (!is_array($raw) || !is_array($raw['root'] ?? null)) {
            $this->fail('The design is missing its page frame.');
        }
        $root = $this->node($raw['root'], 0, true);
        $out = ['version' => self::VERSION, 'root' => $root];
        // Library layouts remember the page layout they are made for.
        if (in_array($raw['layout'] ?? null, ['theme', 'canvas'], true)) {
            $out['layout'] = $raw['layout'];
        }
        return $out;
    }

    /** @return array<string, mixed> */
    private function node(mixed $n, int $depth, bool $isRoot = false): array
    {
        if (!is_array($n)) {
            $this->fail('A layer is not valid.');
        }
        if (++$this->count > self::MAX_NODES) {
            $this->fail('The design has too many layers (at most ' . self::MAX_NODES . ').');
        }
        if ($depth > self::MAX_DEPTH) {
            $this->fail('Frames are nested too deeply.');
        }
        $type = (string) ($n['type'] ?? '');
        if (!in_array($type, self::TYPES, true) || ($isRoot && $type !== 'frame')) {
            $this->fail('Unknown layer type "' . mb_substr($type, 0, 20) . '".');
        }
        $id = $isRoot ? 'root' : (string) ($n['id'] ?? '');
        if (!$isRoot && (!preg_match('/^[a-z0-9]{1,16}$/', $id) || $id === 'root')) {
            $this->fail('A layer has an invalid id.');
        }
        if (isset($this->ids[$id])) {
            $this->fail("Two layers share the id \"$id\".");
        }
        $this->ids[$id] = true;

        $out = ['id' => $id, 'type' => $type];
        $name = trim(mb_substr((string) ($n['name'] ?? ''), 0, 80));
        if ($name !== '') {
            $out['name'] = $name;
        }
        foreach (['locked', 'open', 'bleed', 'newTab'] as $flag) {
            if (!empty($n[$flag])) {
                $out[$flag] = true;
            }
        }
        $tag = (string) ($n['tag'] ?? '');
        if ($type === 'frame' && in_array($tag, self::FRAME_TAGS, true) && $tag !== 'div') {
            $out['tag'] = $tag;
        }
        if ($type === 'text') {
            $out['tag'] = in_array($tag, self::TEXT_TAGS, true) ? $tag : 'p';
        }
        if (in_array($type, ['text', 'button'], true)) {
            $out['text'] = str_replace("\r\n", "\n", mb_substr((string) ($n['text'] ?? ''), 0, 20000));
        }
        if ($type === 'image') {
            $out['src'] = $this->src($n['src'] ?? '', 'image') ?? '';
            $out['alt'] = mb_substr((string) ($n['alt'] ?? ''), 0, 300);
        }
        if ($type === 'icon') {
            $name = (string) ($n['icon'] ?? '');
            if (!array_key_exists($name, DesignRenderer::icons())) {
                $this->fail("Unknown icon: $name");
            }
            $out['icon'] = $name;
            $alt = mb_substr(trim((string) ($n['alt'] ?? '')), 0, 300);
            if ($alt !== '') {
                $out['alt'] = $alt;
            }
        }
        if ($type === 'form') {
            $out += $this->form($n);
        }
        if ($type === 'component') {
            // A linked section: drawn from the saved section (library item) each time the page is rendered.
            $ref = $n['ref'] ?? null;
            if (!is_int($ref) && !(is_string($ref) && ctype_digit($ref))) {
                $this->fail('A linked section has no section to show.');
            }
            $out['ref'] = (int) $ref;
        }
        if ($type === 'video') {
            $url = trim((string) ($n['url'] ?? ''));
            if ($url !== '' && !$this->safeUrl($url, true)) {
                $this->fail('A video link must be an http(s) address or an uploaded file.');
            }
            $out['url'] = $url;
        }
        if ($type === 'html') {
            if (!$this->allowHtml) {
                $this->fail('Only administrators can add HTML code blocks.');
            }
            $out['html'] = mb_substr((string) ($n['html'] ?? ''), 0, 100000);
        }
        if (in_array($type, ['frame', 'text', 'image', 'button', 'icon'], true) && isset($n['href']) && trim((string) $n['href']) !== '') {
            $href = trim((string) $n['href']);
            if (!$this->safeUrl($href, false)) {
                $this->fail("A link address is not allowed: $href");
            }
            $out['href'] = $href;
        }
        if ($type === 'text' && is_array($n['marks'] ?? null)) {
            $marks = $this->marks($n['marks'], mb_strlen($out['text']), isset($out['href']));
            if ($marks !== []) {
                $out['marks'] = $marks;
            }
        }
        $out['style'] = $this->style($n['style'] ?? []);
        foreach (['tablet', 'phone'] as $bp) {
            if (is_array($n[$bp] ?? null)) {
                $s = $this->style($n[$bp]);
                if ($s !== []) {
                    $out[$bp] = $s;
                }
            }
        }
        if ($type === 'frame') {
            $children = [];
            foreach (array_values(is_array($n['children'] ?? null) ? $n['children'] : []) as $child) {
                $children[] = $this->node($child, $depth + 1);
            }
            $out['children'] = $children;
        }
        return $out;
    }

    /**
     * Formatting inside a text: ranges [s, e) in characters (Unicode code points) of the text, each bold (b),
     * italic (i) and/or a link (href). Ranges are clamped to the text; empty ones are dropped. A text that is a
     * link as a whole has no links inside.
     *
     * @return list<array<string, mixed>>
     */
    private function marks(array $raw, int $length, bool $linked): array
    {
        $out = [];
        foreach (array_slice(array_values($raw), 0, 500) as $m) {
            if (!is_array($m) || !is_numeric($m['s'] ?? null) || !is_numeric($m['e'] ?? null)) {
                continue;
            }
            $s = max(0, min($length, (int) $m['s']));
            $e = max(0, min($length, (int) $m['e']));
            if ($e <= $s) {
                continue;
            }
            $mark = ['s' => $s, 'e' => $e];
            if (($m['b'] ?? false) === true) {
                $mark['b'] = true;
            }
            if (($m['i'] ?? false) === true) {
                $mark['i'] = true;
            }
            $href = trim((string) ($m['href'] ?? ''));
            if ($href !== '' && !$linked) {
                if (!$this->safeUrl($href, false)) {
                    $this->fail("A link address is not allowed: $href");
                }
                $mark['href'] = $href;
            }
            if (count($mark) > 2) {
                $out[] = $mark;
            }
        }
        return $out;
    }

    /**
     * A form layer: its fields, the send button's label, the message shown after sending, and whether the
     * site's admins get an email for each entry.
     *
     * @return array<string, mixed>
     */
    private function form(array $n): array
    {
        $fields = [];
        $ids = [];
        foreach (array_slice(array_values(is_array($n['fields'] ?? null) ? $n['fields'] : []), 0, 30) as $f) {
            if (!is_array($f)) {
                continue;
            }
            $fid = (string) ($f['id'] ?? '');
            if (!preg_match('/^[a-z0-9]{1,16}$/', $fid) || isset($ids[$fid])) {
                $this->fail('A form field has an invalid or repeated id.');
            }
            $ids[$fid] = true;
            $kind = in_array($f['kind'] ?? '', self::FIELD_KINDS, true) ? (string) $f['kind'] : 'text';
            $field = ['id' => $fid, 'kind' => $kind, 'label' => trim(mb_substr((string) ($f['label'] ?? ''), 0, 120))];
            if (!empty($f['required'])) {
                $field['required'] = true;
            }
            $placeholder = trim(mb_substr((string) ($f['placeholder'] ?? ''), 0, 160));
            if ($placeholder !== '' && $kind !== 'checkbox' && $kind !== 'select') {
                $field['placeholder'] = $placeholder;
            }
            if ($kind === 'select') {
                $options = [];
                foreach (array_slice(is_array($f['options'] ?? null) ? $f['options'] : [], 0, 50) as $o) {
                    $o = trim(mb_substr((string) $o, 0, 120));
                    if ($o !== '' && !in_array($o, $options, true)) {
                        $options[] = $o;
                    }
                }
                $field['options'] = $options;
            }
            $fields[] = $field;
        }
        $out = [
            'fields' => $fields,
            'submit' => trim(mb_substr((string) ($n['submit'] ?? ''), 0, 60)) ?: 'Send',
            'success' => trim(mb_substr((string) ($n['success'] ?? ''), 0, 300)) ?: 'Thank you. Your message has been sent.',
        ];
        if (!empty($n['notify'])) {
            $out['notify'] = true;
        }
        return $out;
    }

    /** @return array<string, mixed> */
    private function style(mixed $raw): array
    {
        if (!is_array($raw)) {
            return [];
        }
        $out = [];
        foreach (self::STYLE as $key => $rule) {
            if (!array_key_exists($key, $raw) || $raw[$key] === null) {
                continue;
            }
            $v = $raw[$key];
            $ok = null;
            switch ($rule[0]) {
                case 'font':
                    $ok = is_string($v) && (in_array($v, ['inherit', 'sans', 'serif', 'mono'], true) || array_key_exists($v, DesignRenderer::fonts())) ? $v : null;
                    break;
                case 'enum':
                    $ok = in_array($v, $rule[1], true) ? $v : (is_numeric($v) && in_array((int) $v, $rule[1], true) ? (int) $v : null);
                    break;
                case 'bool':
                    $ok = (bool) $v;
                    break;
                case 'int':
                case 'intn':
                    $ok = is_numeric($v) ? max($rule[1], min($rule[2], (int) round((float) $v))) : null;
                    break;
                case 'num':
                    $ok = is_numeric($v) ? round(max($rule[1], min($rule[2], (float) $v)), 2) : null;
                    if ($ok !== null && $ok == (int) $ok) {
                        $ok = (int) $ok;
                    }
                    break;
                case 'size':
                    $ok = $v === 'fill' || $v === 'hug' ? $v : (is_numeric($v) ? max(1, min(10000, (int) round((float) $v))) : null);
                    break;
                case 'box':
                    if (is_array($v) && count($v) === 4) {
                        $ok = array_map(fn ($x) => max($rule[1], min($rule[2], (int) round((float) $x))), array_values($v));
                    }
                    break;
                case 'color':
                    $ok = is_string($v) && preg_match('/^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|transparent)$/i', $v) ? strtolower($v) : null;
                    break;
                case 'src':
                    $ok = $this->src($v, 'background');
                    break;
            }
            if ($ok === null) {
                $this->fail('A style value is not valid: ' . $key . '.');
            }
            $out[$key] = $ok;
        }
        return $out;
    }

    /** An image address: http(s) or a site path; no characters that could break out of HTML or CSS. */
    private function src(mixed $v, string $what): ?string
    {
        $v = trim((string) $v);
        if ($v === '') {
            return null;
        }
        if (!preg_match('#^(https?://[^\s"\'<>\\\\()]+|/(?!/)[^\s"\'<>\\\\()]*)$#i', $v)) {
            $this->fail("The $what address is not allowed.");
        }
        return $v;
    }

    private function safeUrl(string $url, bool $mediaOnly): bool
    {
        if (preg_match('/[\s"\'<>\\\\]/', $url)) {
            return false;
        }
        if ($mediaOnly) {
            return (bool) preg_match('#^(https?://|/(?!/))#i', $url);
        }
        return (bool) preg_match('#^(https?://|mailto:|tel:|/(?!/)|\#)#i', $url);
    }

    private function fail(string $message): never
    {
        throw HttpException::badRequest('Design: ' . $message, ['design' => $message]);
    }
}
