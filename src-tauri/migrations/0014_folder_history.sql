-- DiskAtlas Database Migration: 0014_folder_history.sql
--
-- Only the latest scan of a drive keeps its full folder tree. Folders of 5 MB and over are
-- copied here before an older tree is removed, so two scans can still be compared.

CREATE TABLE IF NOT EXISTS folder_history (
    session_id TEXT NOT NULL,
    path TEXT NOT NULL,
    total_size_bytes INTEGER NOT NULL,
    PRIMARY KEY (session_id, path),
    FOREIGN KEY(session_id) REFERENCES scan_sessions(id) ON DELETE CASCADE
) WITHOUT ROWID;
