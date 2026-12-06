<?php

declare(strict_types=1);

namespace App\Support;

/**
 * Structured fields shared by site types (extra post fields) and feature
 * collections (e.g. a release's version and file): definition clean-up and
 * value validation. Values are stored as JSON keyed by field key.
 *
 * Types: text, textarea, number(min/max), url, date, datetime (site-local
 * YYYY-MM-DDTHH:MM), select(options), list, bool, media / gallery (accept
 * image|video|audio|any), relation (an item of another collection; features only).
 */
final class Fields
{
    public const TYPES = ['text', 'textarea', 'number', 'url', 'date', 'datetime', 'select', 'list', 'bool', 'media', 'gallery', 'relation'];

    /**
     * @param array<int, mixed> $defs raw definitions from JSON
     * @param list<string> $allowed field types this owner may use
     * @return list<array<string, mixed>>
     */
    public static function normalize(array $defs, array $allowed = self::TYPES): array
    {
        $fields = [];
        foreach ($defs as $f) {
            if (!is_array($f) || !preg_match('/^[a-z][a-z0-9_]{0,39}$/', (string) ($f['key'] ?? ''))) {
                continue;
            }
            $type = in_array($f['type'] ?? 'text', $allowed, true) ? (string) ($f['type'] ?? 'text') : 'text';
            $field = [
                'key' => (string) $f['key'],
                'label' => (string) ($f['label'] ?? $f['key']),
                'type' => $type,
                'help' => (string) ($f['help'] ?? ''),
                'required' => !empty($f['required']),
            ];
            if ($type === 'select') {
                $field['options'] = array_values(array_map('strval', (array) ($f['options'] ?? [])));
            }
            if ($type === 'number') {
                foreach (['min', 'max'] as $k) {
                    if (isset($f[$k]) && is_numeric($f[$k])) {
                        $field[$k] = $f[$k] + 0;
                    }
                }
            }
            if (in_array($type, ['media', 'gallery'], true)) {
                $accept = (string) ($f['accept'] ?? 'image');
                $field['accept'] = in_array($accept, ['image', 'video', 'audio', 'any'], true) ? $accept : 'image';
            }
            if ($type === 'relation') {
                // "collection" is the target ("albums", or "music.albums" for another feature);
                // "parent": true links the item under its parent (one per collection).
                if (!preg_match('/^[a-z0-9_-]+(\.[a-z0-9_-]+)?$/', (string) ($f['collection'] ?? ''))) {
                    continue;
                }
                $field['collection'] = (string) $f['collection'];
                $field['parent'] = !empty($f['parent']);
            }
            if (array_key_exists('default', $f)) {
                $field['default'] = $f['default'];
            }
            $fields[] = $field;
        }
        return $fields;
    }

    /**
     * Validate values against field definitions. Values for unknown keys are dropped.
     *
     * @param list<array<string, mixed>> $fields
     * @param array<string, mixed> $input
     * @param (callable(array<string, mixed>, int): bool)|null $relationExists checks a relation target
     * @return array{0: array<string, mixed>, 1: array<string, string>} [clean values, errors keyed "<prefix><key>"]
     */
    public static function validate(array $fields, array $input, string $prefix = 'fields.', ?callable $relationExists = null): array
    {
        $clean = [];
        $errors = [];
        foreach ($fields as $field) {
            $key = $field['key'];
            try {
                $value = self::cleanValue($field, $input[$key] ?? null);
                if ($value !== null && $field['type'] === 'relation' && $relationExists !== null && !$relationExists($field, (int) $value)) {
                    throw new \InvalidArgumentException('Choose an existing item.');
                }
            } catch (\InvalidArgumentException $e) {
                $errors[$prefix . $key] = $e->getMessage();
                continue;
            }
            if (!empty($field['required']) && ($value === null || $value === '' || $value === [])) {
                $errors[$prefix . $key] = $field['label'] . ' is required.';
                continue;
            }
            if ($value !== null) {
                $clean[$key] = $value;
            }
        }
        return [$clean, $errors];
    }

    /** @param array<string, mixed> $field */
    public static function cleanValue(array $field, mixed $raw): mixed
    {
        $type = $field['type'];
        if ($type === 'bool') {
            return $raw === null ? null : filter_var($raw, FILTER_VALIDATE_BOOLEAN);
        }
        if ($type === 'list' || $type === 'gallery') {
            $items = is_array($raw) ? $raw : preg_split('/\r?\n/', (string) $raw);
            $items = array_values(array_filter(array_map(fn ($v) => trim(is_scalar($v) ? (string) $v : ''), $items ?: []), fn ($v) => $v !== ''));
            if ($items === []) {
                return null;
            }
            if (count($items) > 200) {
                throw new \InvalidArgumentException('Use at most 200 items.');
            }
            if ($type === 'gallery') {
                return array_map(fn ($u) => self::cleanUrl($u, true), $items);
            }
            return array_map(fn ($v) => mb_substr($v, 0, 500), $items);
        }
        if (is_array($raw) || is_object($raw)) {
            throw new \InvalidArgumentException('Unexpected value.');
        }
        $value = trim((string) $raw);
        if ($value === '') {
            return null;
        }
        switch ($type) {
            case 'textarea':
                return mb_substr(str_replace("\r\n", "\n", $value), 0, 10000);
            case 'number':
                if (!is_numeric($value)) {
                    throw new \InvalidArgumentException('Enter a number.');
                }
                $n = $value + 0;
                if (isset($field['min']) && $n < $field['min']) {
                    throw new \InvalidArgumentException('Must be at least ' . $field['min'] . '.');
                }
                if (isset($field['max']) && $n > $field['max']) {
                    throw new \InvalidArgumentException('Must be at most ' . $field['max'] . '.');
                }
                return $n;
            case 'url':
                return self::cleanUrl($value, false);
            case 'media':
                return self::cleanUrl($value, true);
            case 'relation':
                if (!ctype_digit($value) || (int) $value < 1) {
                    throw new \InvalidArgumentException('Choose an item.');
                }
                return (int) $value;
            case 'date':
                $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $value);
                if ($d === false || $d->format('Y-m-d') !== $value) {
                    throw new \InvalidArgumentException('Use the format YYYY-MM-DD.');
                }
                return $value;
            case 'datetime':
                // Stored as entered, in the site's timezone (YYYY-MM-DDTHH:MM).
                $value = substr(str_replace(' ', 'T', $value), 0, 16);
                $d = \DateTimeImmutable::createFromFormat('!Y-m-d\TH:i', $value);
                if ($d === false || $d->format('Y-m-d\TH:i') !== $value) {
                    throw new \InvalidArgumentException('Pick a date and time.');
                }
                return $value;
            case 'select':
                if (!in_array($value, $field['options'], true)) {
                    throw new \InvalidArgumentException('Choose one of: ' . implode(', ', $field['options']) . '.');
                }
                return $value;
            default: // text
                return mb_substr(preg_replace('/\s+/u', ' ', $value) ?? $value, 0, 500);
        }
    }

    public static function cleanUrl(string $value, bool $allowRelative): string
    {
        $value = trim($value);
        $ok = preg_match('#^https?://[^\s/]+#i', $value)
            || ($allowRelative && preg_match('#^/[^/\s]#', $value))
            || preg_match('#^mailto:\S+@\S+$#i', $value) && !$allowRelative;
        if (!$ok) {
            throw new \InvalidArgumentException($allowRelative ? 'Pick a file from Media or enter a full URL.' : 'Start the link with https://');
        }
        return mb_substr($value, 0, 1000);
    }

    /** Decode a stored JSON fields column. @return array<string, mixed> */
    public static function decode(mixed $json): array
    {
        if (is_array($json)) {
            return $json;
        }
        $data = json_decode((string) $json, true);
        return is_array($data) ? $data : [];
    }
}
