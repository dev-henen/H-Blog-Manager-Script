<?php

declare(strict_types=1);

namespace App\Core;

/**
 * Runs migrations once each, in filename order, merged from two places:
 *
 *   shared/database/migrations/<driver>/*.sql   schema shared by every engine (mysql/, pgsql/)
 *   engines/php/database/migrations/*.php   PHP-only steps (e.g. 1.x upgrade)
 *
 * A .php migration returns `function (Database $db, Application $app): void`.
 * A .sql migration is plain SQL; statements end with ";" at the end of a line.
 */
final class Migrator
{
    public function __construct(private readonly Application $app)
    {
    }

    /** @return list<string> names of the migrations that ran */
    public function migrate(): array
    {
        $db = $this->app->db();
        $db->run($db->driver() === 'pgsql'
            ? 'CREATE TABLE IF NOT EXISTS migrations (name VARCHAR(191) NOT NULL PRIMARY KEY, applied_at TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP)'
            : 'CREATE TABLE IF NOT EXISTS migrations (name VARCHAR(191) NOT NULL PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)
               ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');

        $done = array_flip(array_map('strval', $db->column('SELECT name FROM migrations')));
        $ran = [];
        foreach ($this->files() as $name => $file) {
            if (isset($done[$name])) {
                continue;
            }
            // DDL auto-commits in MySQL, so migrations are written to be re-runnable
            // instead of being wrapped in a transaction.
            if (str_ends_with($file, '.sql')) {
                foreach ($this->statements((string) file_get_contents($file)) as $sql) {
                    $db->pdo()->exec($sql);
                }
            } else {
                $migration = require $file;
                $migration($db, $this->app);
            }
            $db->run('INSERT INTO migrations (name) VALUES (?)', [$name]);
            $ran[] = $name;
        }
        return $ran;
    }

    /** @return list<string> */
    public function pending(): array
    {
        $db = $this->app->db();
        $done = $db->tableExists('migrations')
            ? array_flip(array_map('strval', $db->column('SELECT name FROM migrations')))
            : [];
        return array_values(array_filter(array_keys($this->files()), fn ($n) => !isset($done[$n])));
    }

    /** @return array<string, string> name => file, sorted by name */
    private function files(): array
    {
        $driver = $this->app->db()->driver();
        $files = array_merge(
            glob($this->app->path("shared/database/migrations/$driver/*.sql")) ?: [],
            glob($this->app->path('engines/php/database/migrations/*.php')) ?: []
        );
        $out = [];
        foreach ($files as $file) {
            $out[pathinfo($file, PATHINFO_FILENAME)] = $file;
        }
        ksort($out, SORT_STRING);
        return $out;
    }

    /** @return list<string> */
    private function statements(string $sql): array
    {
        $sql = preg_replace('/^\s*--.*$/m', '', $sql) ?? $sql;
        $parts = preg_split('/;\s*$/m', $sql) ?: [];
        return array_values(array_filter(array_map('trim', $parts), fn ($s) => $s !== ''));
    }
}
