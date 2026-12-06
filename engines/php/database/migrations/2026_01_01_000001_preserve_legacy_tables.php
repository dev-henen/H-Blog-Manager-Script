<?php

declare(strict_types=1);

use App\Core\Database;

/*
 * Upgrading from H-Blog-Manager-Script 1.x: the old tables share names with
 * the new schema, so move them aside as legacy_* (they are kept as a backup
 * and imported by a later migration).
 */
return function (Database $db): void {
    if ($db->driver() !== 'mysql') {
        return; // 1.x only ever ran on MySQL/MariaDB
    }
    $isLegacy = $db->tableExists('posts') && $db->columnExists('posts', 'URI');
    if (!$isLegacy) {
        return;
    }
    $tables = ['feature_post', 'login_devices', 'medias', 'newsletters', 'pages', 'posts', 'users', 'views'];
    foreach ($tables as $table) {
        if ($db->tableExists($table) && !$db->tableExists("legacy_$table")) {
            $db->run("RENAME TABLE `$table` TO `legacy_$table`");
        }
    }
};
