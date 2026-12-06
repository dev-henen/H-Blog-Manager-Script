<?php

declare(strict_types=1);

namespace App\Services;

/**
 * The .penrook theme package: one plain-text file holding a whole theme.
 *
 *   PENROOK-THEME 1
 *   name: Sunset
 *   version: 1.0.0
 *   author: Jane Doe
 *   description: A warm, minimal theme.
 *
 *   @@@ FILE theme.json @@@
 *   {...}
 *   @@@ FILE templates/base.twig @@@
 *   <!doctype html>...
 *   @@@ FILE assets/img/logo.png base64 @@@
 *   iVBORw0KGgo...
 *   @@@ END @@@
 *
 * Text files are stored as-is (so an AI can write a bundle directly);
 * binary files are base64. Header lines before the first FILE marker are
 * "key: value" metadata merged into theme.json.
 */
final class ThemeBundle
{
    public const MAGIC = 'PENROOK-THEME';
    public const MAX_BYTES = 25 * 1024 * 1024;

    /** Extensions allowed inside a theme, and whether they are text. */
    public const ALLOWED = [
        'twig' => true, 'html' => true, 'css' => true, 'js' => true, 'json' => true, 'txt' => true, 'md' => true,
        'svg' => true, 'png' => false, 'jpg' => false, 'jpeg' => false, 'gif' => false, 'webp' => false,
        'avif' => false, 'ico' => false, 'woff' => false, 'woff2' => false, 'ttf' => false, 'otf' => false, 'eot' => false,
    ];

    public static function looksLikeBundle(string $head): bool
    {
        return str_starts_with(ltrim(self::stripBom($head)), self::MAGIC)
            || str_contains(substr($head, 0, 4096), '@@@ FILE ');
    }

    /**
     * Pack a theme folder into .penrook text.
     *
     * @param list<string> $exclude path prefixes to leave out (e.g. "runtime/")
     */
    public function pack(string $themeDir, array $exclude = []): string
    {
        $themeDir = rtrim(str_replace('\\', '/', $themeDir), '/');
        $meta = json_decode((string) @file_get_contents($themeDir . '/theme.json'), true);
        $meta = is_array($meta) ? $meta : [];
        $out = self::MAGIC . " 1\n";
        foreach (['name', 'version', 'author', 'description'] as $key) {
            if (!empty($meta[$key])) {
                $out .= $key . ': ' . str_replace(["\r", "\n"], ' ', (string) $meta[$key]) . "\n";
            }
        }
        $out .= "\n";
        $files = [];
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($themeDir, \FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) {
            if ($f->isFile()) {
                $files[] = substr(str_replace('\\', '/', $f->getPathname()), strlen($themeDir) + 1);
            }
        }
        sort($files);
        foreach ($files as $rel) {
            $ext = strtolower(pathinfo($rel, PATHINFO_EXTENSION));
            if (!array_key_exists($ext, self::ALLOWED)) {
                continue;
            }
            foreach ($exclude as $prefix) {
                if (str_starts_with($rel, $prefix)) {
                    continue 2;
                }
            }
            $data = (string) file_get_contents($themeDir . '/' . $rel);
            if (self::ALLOWED[$ext] && mb_check_encoding($data, 'UTF-8') && !str_contains($data, "\n@@@ ")) {
                $out .= "@@@ FILE $rel @@@\n" . rtrim($data, "\n") . "\n";
            } else {
                $out .= "@@@ FILE $rel base64 @@@\n" . chunk_split(base64_encode($data), 76, "\n");
            }
        }
        return $out . "@@@ END @@@\n";
    }

    /**
     * Unpack bundle text into $dest. Returns the metadata found in the header.
     *
     * @return array{meta:array<string,string>,files:list<string>,warnings:list<string>}
     */
    public function unpack(string $text, string $dest): array
    {
        if (strlen($text) > self::MAX_BYTES) {
            throw new \RuntimeException('The theme file is larger than 25 MB.');
        }
        $text = str_replace("\r\n", "\n", self::stripBom($text));
        // AIs sometimes wrap the whole answer in a ``` code fence: remove it.
        $text = preg_replace('/^\s*```[a-z]*\n/i', '', $text) ?? $text;
        $text = preg_replace('/\n```\s*$/', "\n", $text) ?? $text;

        $parts = preg_split('/^@@@ (FILE|END)\b ?(.*?) ?@@@[ \t]*$/m', $text, -1, PREG_SPLIT_DELIM_CAPTURE);
        if ($parts === false || count($parts) < 4) {
            throw new \RuntimeException('This is not a valid .penrook theme: no "@@@ FILE path @@@" sections were found.');
        }

        $meta = [];
        foreach (explode("\n", (string) $parts[0]) as $line) {
            if (preg_match('/^\s*(name|version|author|description)\s*:\s*(.+)$/i', $line, $m)) {
                $meta[strtolower($m[1])] = trim($m[2]);
            }
        }

        $files = [];
        $warnings = [];
        @mkdir($dest, 0775, true);
        for ($i = 1; $i + 2 < count($parts) + 1; $i += 3) {
            $kind = $parts[$i] ?? '';
            if ($kind !== 'FILE') {
                break;
            }
            $spec = trim((string) ($parts[$i + 1] ?? ''));
            $body = (string) ($parts[$i + 2] ?? '');
            $isBase64 = (bool) preg_match('/\s+base64$/i', $spec);
            $path = trim((string) preg_replace('/\s+base64$/i', '', $spec));
            $path = ltrim(str_replace('\\', '/', $path), '/');

            if ($path === '' || preg_match('#(^|/)\.\.(/|$)#', $path) || preg_match('#^[a-z]:#i', $path) || str_starts_with(basename($path), '.')) {
                $warnings[] = "Skipped unsafe path \"$path\"";
                continue;
            }
            $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
            if (!array_key_exists($ext, self::ALLOWED)) {
                $warnings[] = "Skipped $path (.$ext files are not allowed in themes)";
                continue;
            }
            $body = preg_replace('/^\n/', '', $body, 1) ?? $body;
            if ($isBase64) {
                $data = base64_decode(preg_replace('/\s+/', '', $body) ?? '', true);
                if ($data === false) {
                    $warnings[] = "Skipped $path (invalid base64 data)";
                    continue;
                }
            } else {
                $data = rtrim($body, "\n") . "\n";
            }
            $target = $dest . '/' . $path;
            @mkdir(dirname($target), 0775, true);
            file_put_contents($target, $data);
            $files[] = $path;
        }
        if ($files === []) {
            throw new \RuntimeException('The theme file contained no usable files.');
        }
        return ['meta' => $meta, 'files' => $files, 'warnings' => $warnings];
    }

    private static function stripBom(string $s): string
    {
        return str_starts_with($s, "\xEF\xBB\xBF") ? substr($s, 3) : $s;
    }
}
