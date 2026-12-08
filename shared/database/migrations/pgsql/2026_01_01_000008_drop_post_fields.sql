-- Site types became features: the site-type fields stored on posts are no longer used.
ALTER TABLE posts DROP COLUMN IF EXISTS fields;
