-- Entries sent with forms made in the page designer (form layers, shared/contract/DESIGN.md).
CREATE TABLE IF NOT EXISTS form_submissions (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    page_id INT UNSIGNED NULL,
    form_id VARCHAR(120) NOT NULL,
    form_name VARCHAR(160) NOT NULL,
    data LONGTEXT NOT NULL,
    read_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY form_submissions_created (created_at),
    KEY form_submissions_form (form_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
