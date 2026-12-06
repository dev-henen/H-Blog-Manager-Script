-- Custom fields defined by the site type (JSON object keyed by field key).
ALTER TABLE posts ADD COLUMN IF NOT EXISTS fields TEXT NULL;
