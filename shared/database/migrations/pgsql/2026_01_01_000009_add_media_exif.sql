-- Camera details read from a photo before optimisation removes them (JSON: camera, lens, taken_on, exposure).
ALTER TABLE media ADD COLUMN IF NOT EXISTS exif TEXT NULL;
