<?php

declare(strict_types=1);

namespace App\Core;

/**
 * SQL differences between supported databases (MySQL/MariaDB and PostgreSQL).
 *
 * Everything else is written in portable SQL. Connections always run in UTC,
 * so CURRENT_TIMESTAMP / CURRENT_DATE mean the same thing everywhere, and
 * time windows are computed in PHP and passed as parameters.
 */
final class Dialect
{
    public function __construct(public readonly string $driver)
    {
    }

    public function isPgsql(): bool
    {
        return $this->driver === 'pgsql';
    }

    public function quote(string $identifier): string
    {
        return $this->isPgsql() ? '"' . str_replace('"', '""', $identifier) . '"' : '`' . str_replace('`', '``', $identifier) . '`';
    }

    /** Statements run right after connecting. */
    public function sessionInit(): array
    {
        // A numeric offset (as on MySQL): some PostgreSQL builds ship without time zone data and refuse 'UTC'.
        return $this->isPgsql()
            ? ["SET TIME ZONE INTERVAL '+00:00' HOUR TO MINUTE", "SET client_encoding = 'UTF8'"]
            : ["SET time_zone = '+00:00'"];
    }

    /**
     * INSERT ... or UPDATE on conflict.
     *
     * @param list<string> $columns       inserted columns (bound as :name)
     * @param list<string> $conflict      unique key columns
     * @param array<string, string> $set  column => SQL expression; use excluded('col') for the new value
     */
    public function upsert(string $table, array $columns, array $conflict, array $set): string
    {
        $cols = implode(', ', array_map([$this, 'quote'], $columns));
        $vals = implode(', ', array_map(fn ($c) => ':' . $c, $columns));
        $assign = [];
        foreach ($set as $col => $expr) {
            $assign[] = $this->quote($col) . ' = ' . $expr;
        }
        if ($this->isPgsql()) {
            return sprintf(
                'INSERT INTO %s (%s) VALUES (%s) ON CONFLICT (%s) DO UPDATE SET %s',
                $this->quote($table), $cols, $vals, implode(', ', array_map([$this, 'quote'], $conflict)), implode(', ', $assign)
            );
        }
        return sprintf('INSERT INTO %s (%s) VALUES (%s) ON DUPLICATE KEY UPDATE %s', $this->quote($table), $cols, $vals, implode(', ', $assign));
    }

    /** The value that would have been inserted, inside upsert() SET expressions. */
    public function excluded(string $column): string
    {
        return $this->isPgsql() ? 'EXCLUDED.' . $this->quote($column) : 'VALUES(' . $this->quote($column) . ')';
    }

    /** Existing row value inside upsert() SET expressions. */
    public function current(string $table, string $column): string
    {
        return $this->isPgsql() ? $this->quote($table) . '.' . $this->quote($column) : $this->quote($column);
    }

    /** INSERT that silently skips rows violating a unique key. */
    public function insertIgnore(string $table, array $columns): string
    {
        $cols = implode(', ', array_map([$this, 'quote'], $columns));
        $vals = implode(', ', array_map(fn ($c) => ':' . $c, $columns));
        return $this->isPgsql()
            ? sprintf('INSERT INTO %s (%s) VALUES (%s) ON CONFLICT DO NOTHING', $this->quote($table), $cols, $vals)
            : sprintf('INSERT IGNORE INTO %s (%s) VALUES (%s)', $this->quote($table), $cols, $vals);
    }

    /**
     * Full-text match on posts (alias p) plus a relevance score expression.
     *
     * @param list<string> $words already filtered to 3+ characters
     * @return array{where:string,score:string,param:string}
     */
    public function postSearch(array $words): array
    {
        if ($this->isPgsql()) {
            $clean = array_filter(array_map(fn ($w) => preg_replace('/[^\p{L}\p{N}]/u', '', $w), $words));
            $query = implode(' & ', array_map(fn ($w) => $w . ':*', $clean));
            $doc = "to_tsvector('simple', coalesce(p.title, '') || ' ' || coalesce(p.content, ''))";
            return ['where' => "$doc @@ to_tsquery('simple', :q1)", 'score' => "ts_rank($doc, to_tsquery('simple', :q2))", 'param' => $query];
        }
        $boolean = implode(' ', array_map(fn ($w) => '+' . $w . '*', $words));
        return [
            'where' => 'MATCH(p.title, p.content) AGAINST (:q1 IN BOOLEAN MODE)',
            'score' => 'MATCH(p.title, p.content) AGAINST (:q2 IN BOOLEAN MODE)',
            'param' => $boolean,
        ];
    }

    /** Case-insensitive LIKE. */
    public function like(): string
    {
        return $this->isPgsql() ? 'ILIKE' : 'LIKE';
    }

    public function tableExistsSql(): string
    {
        return $this->isPgsql()
            ? 'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ?'
            : 'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?';
    }

    public function columnsSql(): string
    {
        return $this->isPgsql()
            ? 'SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ?'
            : 'SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?';
    }

    public function databaseSizeSql(): string
    {
        return $this->isPgsql()
            ? 'SELECT pg_database_size(current_database())'
            : 'SELECT COALESCE(SUM(data_length + index_length), 0) FROM information_schema.tables WHERE table_schema = DATABASE()';
    }

    public function versionSql(): string
    {
        return $this->isPgsql() ? 'SHOW server_version' : 'SELECT VERSION()';
    }

    /** After inserting explicit ids (backup restore), move the id sequence past them. */
    public function resetSequenceSql(string $table): ?string
    {
        return $this->isPgsql()
            ? sprintf("SELECT setval(pg_get_serial_sequence('%s', 'id'), COALESCE((SELECT MAX(id) FROM %s), 0) + 1, false)", $table, $this->quote($table))
            : null;
    }

    /** Housekeeping statements for System > Tools > Optimize database. */
    public function optimizeSql(array $tables): array
    {
        if ($this->isPgsql()) {
            return ['VACUUM (ANALYZE)'];
        }
        return ['OPTIMIZE TABLE ' . implode(', ', array_map([$this, 'quote'], $tables))];
    }

    public function dsn(array $c): string
    {
        if ($this->isPgsql()) {
            return sprintf('pgsql:host=%s;port=%d;dbname=%s', $c['host'], (int) ($c['port'] ?? 5432), $c['name']);
        }
        return sprintf('mysql:host=%s;port=%d;dbname=%s;charset=%s', $c['host'], (int) ($c['port'] ?? 3306), $c['name'], $c['charset'] ?? 'utf8mb4');
    }
}
