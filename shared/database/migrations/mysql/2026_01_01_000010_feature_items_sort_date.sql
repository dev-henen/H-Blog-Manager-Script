-- Sort date of feature items (e.g. an event's start), copied from the field the feature names as date_field.
ALTER TABLE feature_items ADD COLUMN sort_date DATETIME NULL;
CREATE INDEX feature_items_date ON feature_items (collection, sort_date);
