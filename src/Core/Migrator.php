<?php

declare(strict_types=1);

namespace App\Core;

/**
 * Runs database/migrations/*.php in filename order, once each.
 * A migration file returns `function (Database $db, Application $app): void`.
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
        $db->run('CREATE TABLE IF NOT EXISTS migrations (
            name VARCHAR(191) NOT NULL PRIMARY KEY,
            applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');

        $done = array_flip(array_map('strval', $db->column('SELECT name FROM migrations')));
        $ran = [];
        foreach ($this->files() as $name => $file) {
            if (isset($done[$name])) {
                continue;
            }
            $migration = require $file;
            // DDL auto-commits in MySQL, so migrations are not wrapped in a transaction;
            // each one is written to be safely re-runnable instead.
            $migration($db, $this->app);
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

    /** @return array<string, string> */
    private function files(): array
    {
        $files = glob($this->app->path('database/migrations/*.php')) ?: [];
        sort($files);
        $out = [];
        foreach ($files as $file) {
            $out[basename($file, '.php')] = $file;
        }
        return $out;
    }
}
