-- Content of opt-in features (Downloads, Video, Music, Images, Streaming and installed packages).
-- One row per item; `collection` is "<feature>.<collection>", e.g. "downloads.releases".
CREATE TABLE IF NOT EXISTS feature_items (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    collection VARCHAR(80) NOT NULL,
    parent_id INT UNSIGNED NULL,
    title VARCHAR(255) NOT NULL,
    slug VARCHAR(191) NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'draft',
    content_md LONGTEXT NULL,
    content LONGTEXT NULL,
    image VARCHAR(1000) NULL,
    fields MEDIUMTEXT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    counter BIGINT NOT NULL DEFAULT 0,
    author_id INT UNSIGNED NULL,
    published_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY feature_items_slug (collection, slug),
    KEY feature_items_list (collection, status, published_at),
    KEY feature_items_parent (collection, parent_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
