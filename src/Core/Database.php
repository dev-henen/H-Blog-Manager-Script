<?php

declare(strict_types=1);

namespace App\Core;

use PDO;
use PDOStatement;

/**
 * Thin PDO wrapper. Every query goes through prepared statements;
 * the connection is opened lazily so cached pages never touch MySQL.
 */
final class Database
{
    private ?PDO $pdo = null;

    /** @param array{host:string,port?:int,name:string,user:string,pass:string,charset?:string} $config */
    public function __construct(private readonly array $config)
    {
    }

    public function pdo(): PDO
    {
        if ($this->pdo === null) {
            $c = $this->config;
            $dsn = sprintf(
                'mysql:host=%s;port=%d;dbname=%s;charset=%s',
                $c['host'],
                (int) ($c['port'] ?? 3306),
                $c['name'],
                $c['charset'] ?? 'utf8mb4'
            );
            $this->pdo = new PDO($dsn, $c['user'], $c['pass'], [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
                PDO::ATTR_STRINGIFY_FETCHES => false,
            ]);
            // All timestamps are stored in UTC; display conversion happens in PHP.
            $this->pdo->exec("SET time_zone = '+00:00'");
        }
        return $this->pdo;
    }

    /** @param array<int|string, mixed> $params */
    public function run(string $sql, array $params = []): PDOStatement
    {
        $stmt = $this->pdo()->prepare($sql);
        foreach ($params as $key => $value) {
            $name = is_int($key) ? $key + 1 : (str_starts_with($key, ':') ? $key : ':' . $key);
            $type = match (true) {
                is_int($value) => PDO::PARAM_INT,
                is_bool($value) => PDO::PARAM_INT,
                $value === null => PDO::PARAM_NULL,
                default => PDO::PARAM_STR,
            };
            $stmt->bindValue($name, is_bool($value) ? (int) $value : $value, $type);
        }
        $stmt->execute();
        return $stmt;
    }

    /** @return list<array<string, mixed>> */
    public function all(string $sql, array $params = []): array
    {
        return $this->run($sql, $params)->fetchAll();
    }

    /** @return array<string, mixed>|null */
    public function one(string $sql, array $params = []): ?array
    {
        $row = $this->run($sql, $params)->fetch();
        return $row === false ? null : $row;
    }

    public function value(string $sql, array $params = []): mixed
    {
        $value = $this->run($sql, $params)->fetchColumn();
        return $value === false ? null : $value;
    }

    /** @return list<mixed> */
    public function column(string $sql, array $params = []): array
    {
        return $this->run($sql, $params)->fetchAll(PDO::FETCH_COLUMN);
    }

    /** @param array<string, mixed> $data */
    public function insert(string $table, array $data): int
    {
        $cols = array_keys($data);
        $sql = sprintf(
            'INSERT INTO `%s` (%s) VALUES (%s)',
            $table,
            implode(', ', array_map(fn ($c) => "`$c`", $cols)),
            implode(', ', array_map(fn ($c) => ":$c", $cols))
        );
        $this->run($sql, $data);
        return (int) $this->pdo()->lastInsertId();
    }

    /**
     * @param array<string, mixed> $data
     * @param array<string, mixed> $where column => value (ANDed)
     */
    public function update(string $table, array $data, array $where): int
    {
        if ($data === []) {
            return 0;
        }
        $set = [];
        $params = [];
        foreach ($data as $col => $value) {
            $set[] = "`$col` = :s_$col";
            $params["s_$col"] = $value;
        }
        [$whereSql, $whereParams] = $this->where($where);
        $sql = sprintf('UPDATE `%s` SET %s WHERE %s', $table, implode(', ', $set), $whereSql);
        return $this->run($sql, $params + $whereParams)->rowCount();
    }

    /** @param array<string, mixed> $where */
    public function delete(string $table, array $where): int
    {
        [$whereSql, $params] = $this->where($where);
        return $this->run("DELETE FROM `$table` WHERE $whereSql", $params)->rowCount();
    }

    /**
     * Builds "a IN (:p0, :p1)" placeholders for a list of values.
     *
     * @param list<int|string> $values
     * @return array{0:string,1:array<string,int|string>}
     */
    public function in(string $column, array $values, string $prefix = 'in'): array
    {
        if ($values === []) {
            return ['1 = 0', []];
        }
        $params = [];
        foreach (array_values($values) as $i => $v) {
            $params["{$prefix}{$i}"] = $v;
        }
        $placeholders = implode(', ', array_map(fn ($k) => ":$k", array_keys($params)));
        return ["$column IN ($placeholders)", $params];
    }

    /**
     * @template T
     * @param callable(self): T $callback
     * @return T
     */
    public function transaction(callable $callback): mixed
    {
        $pdo = $this->pdo();
        if ($pdo->inTransaction()) {
            return $callback($this);
        }
        $pdo->beginTransaction();
        try {
            $result = $callback($this);
            $pdo->commit();
            return $result;
        } catch (\Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
    }

    public function tableExists(string $table): bool
    {
        return (bool) $this->value(
            'SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?',
            [$table]
        );
    }

    public function columnExists(string $table, string $column): bool
    {
        return (bool) $this->value(
            'SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?',
            [$table, $column]
        );
    }

    /** @return array{0:string,1:array<string,mixed>} */
    private function where(array $where): array
    {
        $parts = [];
        $params = [];
        foreach ($where as $col => $value) {
            if ($value === null) {
                $parts[] = "`$col` IS NULL";
                continue;
            }
            $parts[] = "`$col` = :w_$col";
            $params["w_$col"] = $value;
        }
        return [$parts === [] ? '1 = 1' : implode(' AND ', $parts), $params];
    }
}
