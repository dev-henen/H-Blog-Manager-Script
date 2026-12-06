-- Which storage driver holds each file (local, s3, cloudinary).
ALTER TABLE media ADD COLUMN IF NOT EXISTS storage VARCHAR(20) NOT NULL DEFAULT 'local';
