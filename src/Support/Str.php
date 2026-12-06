<?php

declare(strict_types=1);

namespace App\Support;

final class Str
{
    /** URL slug: transliterates accents, keeps a-z0-9 and dashes. */
    public static function slug(string $text, int $max = 120): string
    {
        $text = html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        if (function_exists('transliterator_transliterate')) {
            $converted = transliterator_transliterate('Any-Latin; Latin-ASCII', $text);
            $text = $converted !== false ? $converted : $text;
        } elseif (function_exists('iconv')) {
            $converted = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $text);
            $text = $converted !== false ? $converted : $text;
        }
        $text = strtolower($text);
        $text = preg_replace('/[^a-z0-9]+/', '-', $text) ?? '';
        $text = trim($text, '-');
        if (strlen($text) > $max) {
            $text = rtrim(substr($text, 0, $max), '-');
        }
        return $text;
    }

    /** Plain-text summary of HTML, cut on a word boundary. */
    public static function excerpt(string $html, int $length = 160): string
    {
        // Put spaces between block elements so words don't glue together.
        $html = preg_replace('#<(br|/p|/h[1-6]|/li|/div|/td|/tr)[^>]*>#i', ' ', $html) ?? $html;
        $html = preg_replace('#<(script|style)[^>]*>.*?</\1>#is', ' ', $html) ?? $html;
        $text = html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $text = trim(preg_replace('/\s+/u', ' ', $text) ?? '');
        if (mb_strlen($text) <= $length) {
            return $text;
        }
        $cut = mb_substr($text, 0, $length);
        $space = mb_strrpos($cut, ' ');
        if ($space !== false && $space > $length * 0.6) {
            $cut = mb_substr($cut, 0, $space);
        }
        return rtrim($cut, " ,.;:-") . '…';
    }

    public static function readingTime(string $html): int
    {
        $words = str_word_count(strip_tags($html));
        return max(1, (int) ceil($words / 220));
    }

    public static function shortNumber(int|float $n): string
    {
        $units = ['', 'K', 'M', 'B', 'T'];
        $i = 0;
        while (abs($n) >= 1000 && $i < count($units) - 1) {
            $n /= 1000;
            $i++;
        }
        return ($i === 0 ? (string) (int) $n : rtrim(rtrim(number_format($n, 1), '0'), '.')) . $units[$i];
    }

    public static function bytes(int|float $bytes, int $precision = 1): string
    {
        $units = ['B', 'KB', 'MB', 'GB', 'TB'];
        $i = 0;
        while ($bytes >= 1024 && $i < count($units) - 1) {
            $bytes /= 1024;
            $i++;
        }
        return round($bytes, $precision) . ' ' . $units[$i];
    }

    public static function token(int $bytes = 32): string
    {
        return bin2hex(random_bytes($bytes));
    }

    /** Numeric one-time code, cryptographically random. */
    public static function code(int $digits = 6): string
    {
        $code = '';
        for ($i = 0; $i < $digits; $i++) {
            $code .= (string) random_int(0, 9);
        }
        return $code;
    }

    /** Human-friendly device label from a User-Agent string. */
    public static function device(string $ua): string
    {
        if ($ua === '') {
            return 'Unknown device';
        }
        $browser = match (true) {
            str_contains($ua, 'Edg/') => 'Edge',
            str_contains($ua, 'OPR/') || str_contains($ua, 'Opera') => 'Opera',
            str_contains($ua, 'Firefox/') => 'Firefox',
            str_contains($ua, 'Chrome/') => 'Chrome',
            str_contains($ua, 'Safari/') => 'Safari',
            str_contains($ua, 'curl') => 'curl',
            default => 'Browser',
        };
        $os = match (true) {
            str_contains($ua, 'Windows') => 'Windows',
            str_contains($ua, 'iPhone') || str_contains($ua, 'iPad') => 'iOS',
            str_contains($ua, 'Mac OS X') => 'macOS',
            str_contains($ua, 'Android') => 'Android',
            str_contains($ua, 'Linux') => 'Linux',
            default => '',
        };
        return $os !== '' ? "$browser on $os" : $browser;
    }

    public static function isBot(string $ua): bool
    {
        return $ua === '' || (bool) preg_match('/bot|crawl|spider|slurp|facebookexternalhit|preview|monitor|curl|wget|python|headless/i', $ua);
    }
}
