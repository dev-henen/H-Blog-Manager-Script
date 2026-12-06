<?php

declare(strict_types=1);

namespace App\Support;

/**
 * Camera details from a photo's EXIF data: camera, lens, taken_on (YYYY-MM-DD) and
 * exposure (e.g. "1/250 s · f/2.8 · ISO 200"). Location (GPS) is never read.
 * Read at upload time, before image optimisation strips the metadata.
 */
final class Exif
{
    /** @return array<string, string> empty when the file has no usable EXIF data */
    public static function read(string $path): array
    {
        if (!function_exists('exif_read_data') || !preg_match('/\.(jpe?g|tiff?)$/i', $path) || !is_file($path)) {
            return [];
        }
        $exif = @exif_read_data($path, null, true);
        if (!is_array($exif)) {
            return [];
        }
        $out = [];
        $make = trim((string) ($exif['IFD0']['Make'] ?? ''));
        $model = trim((string) ($exif['IFD0']['Model'] ?? ''));
        // Many models already start with the maker's name ("Canon EOS R6").
        $brand = (string) strtok($make, ' ');
        $camera = $make !== '' && ($brand === '' || stripos($model, $brand) !== 0) ? trim("$make $model") : $model;
        if ($camera !== '') {
            $out['camera'] = mb_substr($camera, 0, 120);
        }
        $lens = trim((string) ($exif['EXIF']['UndefinedTag:0xA434'] ?? $exif['EXIF']['LensModel'] ?? ''));
        if ($lens !== '') {
            $out['lens'] = mb_substr($lens, 0, 120);
        }
        if (preg_match('/^(\d{4}):(\d{2}):(\d{2})/', (string) ($exif['EXIF']['DateTimeOriginal'] ?? ''), $m)) {
            $out['taken_on'] = "$m[1]-$m[2]-$m[3]";
        }
        $parts = [];
        if (!empty($exif['EXIF']['ExposureTime'])) {
            $parts[] = self::exposure((string) $exif['EXIF']['ExposureTime']) . ' s';
        }
        if (!empty($exif['EXIF']['FNumber'])) {
            $parts[] = 'f/' . rtrim(rtrim(number_format(self::ratio((string) $exif['EXIF']['FNumber']), 1), '0'), '.');
        }
        $iso = $exif['EXIF']['ISOSpeedRatings'] ?? null;
        if (is_array($iso)) {
            $iso = $iso[0] ?? null;
        }
        if (is_numeric($iso)) {
            $parts[] = 'ISO ' . (int) $iso;
        }
        if ($parts !== []) {
            $out['exposure'] = implode(' · ', $parts);
        }
        return $out;
    }

    private static function ratio(string $v): float
    {
        if (str_contains($v, '/')) {
            [$a, $b] = array_map('floatval', explode('/', $v, 2));
            return $b > 0 ? $a / $b : 0.0;
        }
        return (float) $v;
    }

    /** 0.004 s → "1/250"; 2 s → "2". */
    private static function exposure(string $v): string
    {
        $t = self::ratio($v);
        if ($t <= 0) {
            return $v;
        }
        return $t >= 1 ? rtrim(rtrim(number_format($t, 1), '0'), '.') : '1/' . (int) round(1 / $t);
    }
}
