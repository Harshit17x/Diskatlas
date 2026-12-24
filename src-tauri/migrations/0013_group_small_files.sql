-- DiskAtlas Database Migration: 0013_group_small_files.sql
--
-- One row per file made a full scan cost several gigabytes. Files below 1 MiB are now
-- summarised on their parent directory, so every total stays exact while only files worth
-- acting on (and project marker files) get a row in `files`.

-- Small files located directly in this directory (not in its subdirectories).
ALTER TABLE directories ADD COLUMN small_file_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE directories ADD COLUMN small_file_bytes INTEGER NOT NULL DEFAULT 0;
-- JSON array of [category, subcategory, app_name, file_count, total_bytes, confidence].
ALTER TABLE directories ADD COLUMN small_files TEXT;

-- Session-wide extension totals for the grouped files.
CREATE TABLE IF NOT EXISTS small_file_extensions (
    session_id TEXT NOT NULL,
    extension TEXT NOT NULL,
    file_count INTEGER NOT NULL,
    total_bytes INTEGER NOT NULL,
    PRIMARY KEY (session_id, extension),
    FOREIGN KEY(session_id) REFERENCES scan_sessions(id) ON DELETE CASCADE
) WITHOUT ROWID;

-- Every scanned byte exactly once: listed files plus per-directory groups. A group's `path`
-- is its directory with a trailing separator, so `path LIKE '<dir>/%'` matches both kinds.
CREATE VIEW IF NOT EXISTS file_rollup AS
SELECT session_id, path, parent_path,
       COALESCE(NULLIF(category, ''), 'unknown') AS category,
       subcategory, app_name, 1 AS file_count, size_bytes AS total_bytes,
       confidence, is_hidden, is_system
FROM files
UNION ALL
SELECT d.session_id,
       d.path || CASE WHEN instr(d.path, '\') > 0 AND instr(d.path, '/') = 0 THEN '\' ELSE '/' END,
       d.path,
       json_extract(g.value, '$[0]'), json_extract(g.value, '$[1]'), json_extract(g.value, '$[2]'),
       json_extract(g.value, '$[3]'), json_extract(g.value, '$[4]'), json_extract(g.value, '$[5]'),
       d.is_hidden, d.is_system
FROM directories d, json_each(d.small_files) g
WHERE d.small_files IS NOT NULL;
