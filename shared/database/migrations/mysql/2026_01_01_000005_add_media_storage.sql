-- Which storage driver holds each file (local, s3, cloudinary).
ALTER TABLE media ADD COLUMN storage VARCHAR(20) NOT NULL DEFAULT 'local';
