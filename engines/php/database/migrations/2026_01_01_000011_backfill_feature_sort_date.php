<?php

declare(strict_types=1);

use App\Core\Application;
use App\Core\Database;
use App\Services\Features\FeatureManager;
use App\Support\Fields;

/*
 * Fill feature_items.sort_date (added by the previous migration) for items saved before it,
 * from the field each feature names as its date_field (e.g. an event's start).
 */
return function (Database $db, Application $app): void {
    if (!$db->tableExists('feature_items')) {
        return;
    }
    foreach ($app->get(FeatureManager::class)->all() as $feature) {
        foreach ($feature['collections'] as $c) {
            if ($c['date_field'] === null) {
                continue;
            }
            foreach ($db->all('SELECT id, fields FROM feature_items WHERE collection = ? AND sort_date IS NULL', [$c['full_id']]) as $row) {
                $value = (string) (Fields::decode($row['fields'])[$c['date_field']] ?? '');
                if ($value === '') {
                    continue;
                }
                $date = str_replace('T', ' ', $value) . (strlen($value) === 10 ? ' 00:00:00' : ':00');
                $db->run('UPDATE feature_items SET sort_date = ? WHERE id = ?', [$date, (int) $row['id']]);
            }
        }
    }
};
