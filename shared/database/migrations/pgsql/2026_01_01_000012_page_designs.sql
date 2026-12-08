-- Designed pages (page designer): the design as JSON (rendered to HTML into content on save), and the layout:
-- 'theme' (inside the theme's header and footer) or 'canvas' (the design is the whole page).
ALTER TABLE pages ADD COLUMN IF NOT EXISTS design TEXT NULL;
ALTER TABLE pages ADD COLUMN IF NOT EXISTS layout VARCHAR(10) NOT NULL DEFAULT 'theme';
