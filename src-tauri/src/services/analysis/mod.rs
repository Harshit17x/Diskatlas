use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};
use tracing::{info, warn};

use crate::error::Result;
use crate::models::analysis::*;
use crate::storage::DbPool;

pub struct AnalysisService;

impl AnalysisService {
    /// 1. LARGE FILES MODULE: Query largest files with configurable thresholds, extension, and path filters
    pub fn get_large_files(
        conn: &Connection,
        query: LargeFilesQuery,
    ) -> Result<LargeFilesResponse> {
        let session_id = crate::storage::resolve_session_id(conn, query.session_id.as_deref())?;

        let min_size = query.min_size_bytes.unwrap_or(50 * 1024 * 1024); // default 50 MB
        let page = query.page.max(1);
        let page_size = query.page_size.clamp(1, 200);
        let offset = (page - 1) * page_size;

        // Build base condition
        let mut conditions = vec![
            "session_id = ?1".to_string(),
            "size_bytes >= ?2".to_string(),
        ];

        let mut param_index = 3;
        let mut params_vec: Vec<rusqlite::types::Value> = vec![
            rusqlite::types::Value::Text(session_id.clone()),
            rusqlite::types::Value::Integer(min_size),
        ];

        if let Some(ext) = &query.extension {
            let clean_ext = ext.trim().trim_start_matches('.').to_lowercase();
            if !clean_ext.is_empty() {
                conditions.push(format!("LOWER(extension) = ?{}", param_index));
                params_vec.push(rusqlite::types::Value::Text(clean_ext));
                param_index += 1;
            }
        }

        if let Some(path_filter) = &query.path_filter {
            let clean_path = path_filter.trim();
            if !clean_path.is_empty() {
                let escaped = crate::storage::escape_like_pattern(clean_path);
                conditions.push(format!("path LIKE ?{} ESCAPE '\\'", param_index));
                params_vec.push(rusqlite::types::Value::Text(format!("{}%", escaped)));
            }
        }

        let where_clause = conditions.join(" AND ");

        // Determine sorting
        let order_clause = match query.sort_by.as_deref() {
            Some("size_asc") => "size_bytes ASC",
            Some("modified_desc") => "modified_at DESC",
            Some("name_asc") => "name ASC",
            _ => "size_bytes DESC",
        };

        // Aggregation query: count and total bytes
        let count_sql = format!(
            "SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM files WHERE {}",
            where_clause
        );
        let mut count_stmt = conn.prepare(&count_sql)?;
        let (total_items, total_bytes): (i64, i64) = count_stmt.query_row(
            rusqlite::params_from_iter(params_vec.iter()),
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;

        // Paginated item query
        let query_sql = format!(
            "SELECT id, session_id, path, name, extension, size_bytes, category, modified_at, is_hidden, is_system
             FROM files
             WHERE {}
             ORDER BY {}
             LIMIT {} OFFSET {}",
            where_clause, order_clause, page_size, offset
        );

        let mut stmt = conn.prepare(&query_sql)?;
        let items_iter = stmt.query_map(
            rusqlite::params_from_iter(params_vec.iter()),
            |row| {
                Ok(LargeFileItem {
                    id: row.get(0)?,
                    session_id: row.get(1)?,
                    path: row.get(2)?,
                    name: row.get(3)?,
                    extension: row.get(4)?,
                    size_bytes: row.get(5)?,
                    category: row.get(6)?,
                    modified_at: row.get(7)?,
                    is_hidden: row.get::<_, i64>(8)? != 0,
                    is_system: row.get::<_, i64>(9)? != 0,
                })
            },
        )?;

        let mut items = Vec::new();
        for item in items_iter {
            items.push(item?);
        }

        let total_pages = if total_items == 0 {
            1
        } else {
            ((total_items as f64) / (page_size as f64)).ceil() as u32
        };

        Ok(LargeFilesResponse {
            items,
            total_items,
            total_bytes,
            page,
            page_size,
            total_pages,
        })
    }

    /// 2. HIDDEN & SYSTEM FILES MODULE: Distinguishes system-protected from user-hidden and dotfiles
    pub fn get_hidden_files(
        conn: &Connection,
        query: HiddenFilesQuery,
    ) -> Result<HiddenFilesResponse> {
        let session_id = crate::storage::resolve_session_id(conn, query.session_id.as_deref())?;

        let page = query.page.max(1);
        let page_size = query.page_size.clamp(1, 200);
        let offset = (page - 1) * page_size;

        // Shared SQL classification expression matching `classify_hidden_item`.
        // Uses `instr` instead of `LIKE` for Windows backslashes to avoid escape ambiguity.
        let hidden_type_expr = "CASE
            WHEN is_system = 1
              OR instr(lower(path), 'system volume information') > 0
              OR instr(lower(path), '$recycle.bin') > 0
              OR instr(lower(path), 'windows\\system32') > 0
              OR instr(lower(path), 'windows/system32') > 0
              OR lower(path) LIKE '/system%'
              OR lower(path) LIKE '/private%'
              OR lower(path) LIKE '/usr%'
            THEN 'system_protected'
            WHEN instr(lower(path), 'appdata') > 0
              OR instr(lower(path), '/library/caches') > 0
              OR instr(lower(path), '.cache') > 0
            THEN 'app_hidden'
            WHEN name LIKE '.%'
            THEN 'dotfile'
            ELSE 'user_hidden'
        END";

        let base_cond = "session_id = ?1 AND (
            is_hidden = 1 OR is_system = 1 OR name LIKE '.%' OR
            instr(lower(path), 'appdata') > 0 OR instr(lower(path), '.cache') > 0 OR instr(lower(path), '/library/') > 0
        )";

        // Compute overall tier byte totals in SQL
        let totals_sql = format!(
            "SELECT
                COALESCE(SUM(CASE WHEN ({t}) = 'system_protected' THEN total_bytes ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN ({t}) = 'dotfile' THEN total_bytes ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN ({t}) NOT IN ('system_protected', 'dotfile') THEN total_bytes ELSE 0 END), 0)
             FROM (
                 SELECT *, CASE WHEN file_count = 1 THEN replace(path, rtrim(path, replace(path, '/', '')), '') ELSE '' END AS name
                 FROM file_rollup WHERE session_id = ?1
             )
             WHERE {base}",
            t = hidden_type_expr,
            base = base_cond
        );
        let (system_protected_bytes, dotfiles_bytes, user_hidden_bytes): (i64, i64, i64) =
            conn.query_row(&totals_sql, [&session_id], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?))
            })?;

        // Build filtered WHERE clause for pagination & filtered totals
        let mut conditions = vec![base_cond.to_string()];
        let mut params_vec: Vec<rusqlite::types::Value> =
            vec![rusqlite::types::Value::Text(session_id)];
        let mut p_idx = 2;

        if let Some(filter) = &query.filter_type {
            if filter != "all" {
                conditions.push(format!("({}) = ?{}", hidden_type_expr, p_idx));
                params_vec.push(rusqlite::types::Value::Text(filter.clone()));
                p_idx += 1;
            }
        }

        if let Some(search) = &query.search {
            let term = search.trim().to_lowercase();
            if !term.is_empty() {
                conditions.push(format!(
                    "(instr(lower(name), ?{p}) > 0 OR instr(lower(path), ?{p}) > 0)",
                    p = p_idx
                ));
                params_vec.push(rusqlite::types::Value::Text(term));
            }
        }

        let where_clause = conditions.join(" AND ");
        let count_sql = format!(
            "SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM files WHERE {}",
            where_clause
        );
        let (total_items, total_bytes): (i64, i64) = conn.query_row(
            &count_sql,
            rusqlite::params_from_iter(params_vec.iter()),
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;

        let total_pages = if total_items == 0 {
            1
        } else {
            ((total_items as f64) / (page_size as f64)).ceil() as u32
        };

        let page_sql = format!(
            "SELECT id, path, name, size_bytes, modified_at, is_hidden, is_system
             FROM files
             WHERE {}
             ORDER BY size_bytes DESC
             LIMIT {} OFFSET {}",
            where_clause, page_size, offset
        );

        let mut stmt = conn.prepare(&page_sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(params_vec.iter()), |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, Option<i64>>(4)?,
                row.get::<_, i64>(5)? != 0,
                row.get::<_, i64>(6)? != 0,
            ))
        })?;

        let mut paginated_items = Vec::new();
        for r in rows {
            let (id, path, name, size_bytes, modified_at, is_hidden, is_system) = r?;
            let (hidden_type, protection_level, safety_note) =
                Self::classify_hidden_item(&path, &name, is_system, is_hidden);

            paginated_items.push(HiddenItem {
                id,
                path,
                name,
                is_directory: false,
                size_bytes,
                modified_at,
                hidden_type,
                protection_level,
                safety_note,
            });
        }

        Ok(HiddenFilesResponse {
            items: paginated_items,
            total_items,
            total_bytes,
            system_protected_bytes,
            user_hidden_bytes,
            dotfiles_bytes,
            page,
            page_size,
            total_pages,
        })
    }

    /// 3. Files with the same contents. Only files of the same size are compared: first their ends,
    /// then everything. The database is not locked while files are read.
    pub fn find_duplicates_pool(
        db_pool: &DbPool,
        query: DuplicateSearchQuery,
    ) -> Result<DuplicateSearchResponse> {
        let limit_groups = query.limit_groups.unwrap_or(100) as usize;
        let (candidates, cached) =
            db_pool.with_read_conn(|conn| Self::duplicate_candidates_for(conn, &query))?;
        let groups = Self::group_by_contents(candidates, cached, |hashes| {
            let conn = db_pool.lock_conn();
            let tx = conn.unchecked_transaction()?;
            Self::cache_computed_hashes(&tx, hashes)?;
            Ok(tx.commit()?)
        })?;
        Ok(Self::build_duplicate_response(groups, limit_groups))
    }

    /// Ends a running search. It then shows what it has found so far.
    pub fn stop_duplicate_search() {
        STOP_COMPARING.store(true, Ordering::Relaxed);
    }

    fn duplicate_candidates_for(
        conn: &Connection,
        query: &DuplicateSearchQuery,
    ) -> Result<(Vec<DuplicateFileItem>, Vec<Option<String>>)> {
        let session_id = crate::storage::resolve_session_id(conn, query.session_id.as_deref())?;
        let min_size = query.min_size_bytes.unwrap_or(1024 * 1024);
        let extension = query
            .extension
            .as_ref()
            .map(|ext| ext.trim().trim_start_matches('.').to_lowercase())
            .filter(|ext| !ext.is_empty());
        info!(session_id = %session_id, min_size = min_size, "Starting staged duplicate detection");
        Self::load_duplicate_candidates(conn, &session_id, min_size, extension.as_deref())
    }

    /// `save` is called now and then, so that a stopped search does not start over next time.
    fn group_by_contents(
        candidates: Vec<DuplicateFileItem>,
        cached: Vec<Option<String>>,
        mut save: impl FnMut(&[(String, i64, i64, String)]) -> Result<()>,
    ) -> Result<HashMap<String, Vec<DuplicateFileItem>>> {
        const SAVE_AFTER_BYTES: i64 = 2_000_000_000;
        STOP_COMPARING.store(false, Ordering::Relaxed);

        // Files that changed or are gone since the scan are no use here.
        let mut by_ends: HashMap<(i64, String), Vec<(DuplicateFileItem, i64, Option<String>)>> = HashMap::new();
        for (item, hash) in candidates.into_iter().zip(cached) {
            if STOP_COMPARING.load(Ordering::Relaxed) {
                break;
            }
            let path = Path::new(&item.path);
            let Some((size, modified)) = current_version(path) else { continue };
            if size != item.size_bytes {
                continue;
            }
            let hash = hash.filter(|_| item.modified_at.unwrap_or(0) == modified);
            if let Some(ends) = hash_ends(path, size) {
                by_ends.entry((size, ends)).or_default().push((item, modified, hash));
            }
        }
        let mut same_ends: Vec<_> = by_ends.into_values().filter(|files| files.len() > 1).collect();
        // The most space first, in case the search is stopped.
        same_ends.sort_by_key(|files| std::cmp::Reverse(files[0].0.size_bytes * (files.len() as i64 - 1)));

        let mut groups: HashMap<String, Vec<DuplicateFileItem>> = HashMap::new();
        let mut new_hashes = Vec::new();
        let mut unsaved_bytes = 0;
        'all: for files in same_ends {
            for (item, modified, hash) in files {
                let hash = match hash {
                    Some(hash) => hash,
                    None => {
                        let Some(hash) = hash_file(Path::new(&item.path)) else {
                            if STOP_COMPARING.load(Ordering::Relaxed) {
                                break 'all;
                            }
                            continue;
                        };
                        new_hashes.push((item.path.clone(), item.size_bytes, modified, hash.clone()));
                        unsaved_bytes += item.size_bytes;
                        if unsaved_bytes > SAVE_AFTER_BYTES {
                            save(&new_hashes)?;
                            new_hashes.clear();
                            unsaved_bytes = 0;
                        }
                        hash
                    }
                };
                groups.entry(hash).or_default().push(item);
            }
        }
        if !new_hashes.is_empty() {
            save(&new_hashes)?;
        }
        Ok(groups)
    }

    fn load_duplicate_candidates(
        conn: &Connection,
        session_id: &str,
        min_size: i64,
        clean_ext: Option<&str>,
    ) -> Result<(Vec<DuplicateFileItem>, Vec<Option<String>>)> {
        let size_buckets: Vec<i64> = if let Some(ext) = clean_ext {
            let mut stmt = conn.prepare(
                "SELECT size_bytes
                 FROM files
                 WHERE session_id = ?1 AND size_bytes >= ?2 AND LOWER(extension) = ?3
                 GROUP BY size_bytes
                 HAVING COUNT(*) > 1
                 ORDER BY size_bytes DESC",
            )?;
            let rows = stmt.query_map(params![session_id, min_size, ext], |row| row.get(0))?;
            rows.filter_map(|r| r.ok()).collect()
        } else {
            let mut stmt = conn.prepare(
                "SELECT size_bytes
                 FROM files
                 WHERE session_id = ?1 AND size_bytes >= ?2
                 GROUP BY size_bytes
                 HAVING COUNT(*) > 1
                 ORDER BY size_bytes DESC",
            )?;
            let rows = stmt.query_map(params![session_id, min_size], |row| row.get(0))?;
            rows.filter_map(|r| r.ok()).collect()
        };

        info!(buckets_count = size_buckets.len(), "Stage 1 complete: candidate size buckets identified");

        let mut file_stmt = conn.prepare(
            "SELECT f.id, f.path, f.name, f.size_bytes, f.modified_at, f.created_at, fh.sha256
             FROM files f
             LEFT JOIN file_hashes fh
               ON f.path = fh.path
              AND f.size_bytes = fh.size_bytes
              AND COALESCE(f.modified_at, 0) = fh.modified_at
             WHERE f.session_id = ?1 AND f.size_bytes = ?2",
        )?;

        let mut candidates = Vec::new();
        let mut cached = Vec::new();
        for size in size_buckets {
            let rows = file_stmt.query_map(params![session_id, size], |row| {
                Ok((
                    DuplicateFileItem {
                        id: row.get(0)?,
                        path: row.get(1)?,
                        name: row.get(2)?,
                        size_bytes: row.get(3)?,
                        modified_at: row.get(4)?,
                        created_at: row.get(5)?,
                    },
                    row.get::<_, Option<String>>(6)?,
                ))
            })?;
            for r in rows {
                if let Ok((item, sha)) = r {
                    candidates.push(item);
                    cached.push(sha);
                }
            }
        }

        Ok((candidates, cached))
    }

    fn cache_computed_hashes(
        conn: &Connection,
        entries: &[(String, i64, i64, String)],
    ) -> Result<()> {
        let mut stmt = conn.prepare_cached(
            "INSERT INTO file_hashes (path, size_bytes, modified_at, sha256)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(path) DO UPDATE SET
                size_bytes = excluded.size_bytes,
                modified_at = excluded.modified_at,
                sha256 = excluded.sha256",
        )?;
        for (path, size_bytes, modified_at, hash) in entries {
            let _ = stmt.execute(params![path, size_bytes, modified_at, hash]);
        }
        Ok(())
    }

    fn build_duplicate_response(
        hash_to_files: HashMap<String, Vec<DuplicateFileItem>>,
        limit_groups: usize,
    ) -> DuplicateSearchResponse {
        let mut duplicate_groups: Vec<DuplicateGroup> = Vec::new();
        let mut total_duplicate_files = 0usize;
        let mut total_wasted_bytes = 0i64;

        for (hash, files) in hash_to_files {
            if files.len() >= 2 {
                let unit_size = files[0].size_bytes;
                let copies_count = files.len();
                let wasted = (copies_count as i64 - 1) * unit_size;
                let sample_name = files[0].name.clone();

                total_duplicate_files += copies_count;
                total_wasted_bytes += wasted;

                duplicate_groups.push(DuplicateGroup {
                    hash,
                    unit_size_bytes: unit_size,
                    copies_count,
                    wasted_bytes: wasted,
                    sample_name,
                    files,
                });
            }
        }

        duplicate_groups.sort_by(|a, b| b.wasted_bytes.cmp(&a.wasted_bytes));
        // Counted before the list is shortened, like the other totals.
        let groups_count = duplicate_groups.len();
        duplicate_groups.truncate(limit_groups);

        DuplicateSearchResponse {
            groups: duplicate_groups,
            total_duplicate_files,
            total_wasted_bytes,
            groups_count,
            hashing_algorithm: "SHA-256".to_string(),
        }
    }

    /// 4. FORGOTTEN FILES MODULE: Heuristically identify old downloads, installers, archives, backups, and stale build outputs
    pub fn get_forgotten_files(
        conn: &Connection,
        query: ForgottenFilesQuery,
    ) -> Result<ForgottenFilesResponse> {
        let session_id = crate::storage::resolve_session_id(conn, query.session_id.as_deref())?;

        let min_age_days = query.min_age_days.unwrap_or(90);
        let page = query.page.max(1);
        let page_size = query.page_size.clamp(1, 200);
        let offset = (page - 1) * page_size;

        let now_epoch = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);

        let threshold_epoch = now_epoch - (min_age_days * 86400);

        let signal_expr = "CASE
            WHEN COALESCE(category, '') = 'downloads'
              OR instr(lower(path), 'downloads') > 0
            THEN 'old_download'
            WHEN lower(COALESCE(extension, '')) IN ('exe', 'msi', 'dmg', 'pkg', 'iso', 'deb', 'rpm')
            THEN 'old_installer'
            WHEN lower(COALESCE(extension, '')) IN ('zip', 'tar', 'gz', 'tgz', '7z', 'rar', 'bz2', 'xz')
              OR COALESCE(category, '') = 'archives'
            THEN 'old_archive'
            WHEN lower(COALESCE(extension, '')) IN ('bak', 'backup', 'old', 'orig', 'tmp')
              OR instr(lower(name), 'copy') > 0
              OR instr(name, ' - Copy') > 0
            THEN 'old_backup'
            WHEN instr(lower(replace(path, '\\', '/')), '/target/') > 0
              OR instr(lower(replace(path, '\\', '/')), '/build/') > 0
              OR instr(lower(replace(path, '\\', '/')), '/dist/') > 0
              OR instr(lower(path), 'node_modules') > 0
            THEN 'stale_build_artifact'
            ELSE NULL
        END";

        let mut conditions = vec![
            "session_id = ?1".to_string(),
            "modified_at IS NOT NULL".to_string(),
            "modified_at < ?2".to_string(),
            "size_bytes > 1024".to_string(),
            format!("({}) IS NOT NULL", signal_expr),
        ];
        let mut params_vec: Vec<rusqlite::types::Value> = vec![
            rusqlite::types::Value::Text(session_id),
            rusqlite::types::Value::Integer(threshold_epoch),
        ];

        if let Some(target_signal) = &query.signal_type {
            let trimmed = target_signal.trim();
            if !trimmed.is_empty() && trimmed != "all" {
                conditions.push(format!("({}) = ?3", signal_expr));
                params_vec.push(rusqlite::types::Value::Text(trimmed.to_string()));
            }
        }

        let where_clause = conditions.join(" AND ");
        let count_sql = format!(
            "SELECT COUNT(*), COALESCE(SUM(size_bytes), 0) FROM files WHERE {}",
            where_clause
        );
        let (total_items, total_bytes): (i64, i64) = conn.query_row(
            &count_sql,
            rusqlite::params_from_iter(params_vec.iter()),
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;

        let total_pages = if total_items == 0 {
            1
        } else {
            ((total_items as f64) / (page_size as f64)).ceil() as u32
        };

        let page_sql = format!(
            "SELECT id, path, name, extension, size_bytes, modified_at, ({}) AS signal_type
             FROM files
             WHERE {}
             ORDER BY size_bytes DESC
             LIMIT {} OFFSET {}",
            signal_expr, where_clause, page_size, offset
        );

        let mut stmt = conn.prepare(&page_sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(params_vec.iter()), |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, i64>(4)?,
                row.get::<_, Option<i64>>(5)?,
                row.get::<_, String>(6)?,
            ))
        })?;

        let mut paginated_items = Vec::new();
        for r in rows {
            let (id, path, name, extension, size_bytes, modified_at, signal_type) = r?;
            let mod_time = modified_at.unwrap_or(0);
            let age_days = if mod_time > 0 {
                (now_epoch - mod_time) / 86400
            } else {
                min_age_days
            };
            let safety_heuristic = Self::forgotten_safety_note(&signal_type).to_string();

            paginated_items.push(ForgottenFileItem {
                id,
                path,
                name,
                extension,
                size_bytes,
                modified_at,
                age_days,
                signal_type,
                safety_heuristic,
            });
        }

        Ok(ForgottenFilesResponse {
            items: paginated_items,
            total_items,
            total_bytes,
            page,
            page_size,
            total_pages,
        })
    }

    fn forgotten_safety_note(signal_type: &str) -> &'static str {
        match signal_type {
            "old_download" => "Downloaded months ago and not changed since.",
            "old_installer" => "An installer. You may have installed it already.",
            "old_archive" => "An old archive. You may have unpacked it already.",
            "old_backup" => "A backup or copy. Check that you still have the main version.",
            "stale_build_artifact" => "Build output of an old project. It can be built again.",
            _ => "Not changed for a long time.",
        }
    }

    /// 5. UNKNOWN STORAGE MODULE: Identify unclassified files and directory rollups with confidence tracking
    pub fn get_unknown_storage(
        conn: &Connection,
        session_id: Option<&str>,
    ) -> Result<UnknownStorageResponse> {
        let sid = crate::storage::resolve_session_id(conn, session_id)?;

        // Top unknown files
        let sql = "SELECT path, size_bytes, extension, modified_at, confidence
                   FROM files
                   WHERE session_id = ?1 AND (category = 'unknown' OR confidence < 0.6)
                   ORDER BY size_bytes DESC
                   LIMIT 100";

        let mut stmt = conn.prepare(sql)?;
        let items_iter = stmt.query_map([&sid], |row| {
            Ok(UnknownStorageItem {
                path: row.get(0)?,
                is_directory: false,
                size_bytes: row.get(1)?,
                file_count: 1,
                extension: row.get(2)?,
                modified_at: row.get(3)?,
                confidence: row.get(4)?,
            })
        })?;

        let mut items = Vec::new();
        for item in items_iter {
            items.push(item?);
        }

        // Directory aggregation: roll up unknown storage by parent_path
        let dir_sql = "SELECT parent_path, SUM(total_bytes) as total_sz, SUM(file_count) as file_cnt,
                              SUM(confidence * file_count) / SUM(file_count) as avg_conf
                       FROM file_rollup
                       WHERE session_id = ?1 AND (category = 'unknown' OR confidence < 0.6)
                       GROUP BY parent_path
                       ORDER BY total_sz DESC
                       LIMIT 25";

        let mut dir_stmt = conn.prepare(dir_sql)?;
        let dir_iter = dir_stmt.query_map([&sid], |row| {
            Ok(UnknownStorageItem {
                path: row.get(0)?,
                is_directory: true,
                size_bytes: row.get(1)?,
                file_count: row.get(2)?,
                extension: None,
                modified_at: None,
                confidence: row.get(3)?,
            })
        })?;

        let mut top_dirs = Vec::new();
        for d in dir_iter {
            top_dirs.push(d?);
        }

        // Total unknown metrics
        let total_sql = "SELECT COALESCE(SUM(file_count), 0), COALESCE(SUM(total_bytes), 0)
                         FROM file_rollup
                         WHERE session_id = ?1 AND (category = 'unknown' OR confidence < 0.6)";
        let (total_unknown_files, total_unknown_bytes): (i64, i64) = conn.query_row(
            total_sql,
            [&sid],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;

        Ok(UnknownStorageResponse {
            items,
            total_unknown_bytes,
            total_unknown_files,
            top_unknown_directories: top_dirs,
        })
    }

    // --- Internal Helpers ---

    /// Classifies hidden item into safety and ownership tier
    fn classify_hidden_item(
        path: &str,
        name: &str,
        is_system: bool,
        is_hidden: bool,
    ) -> (String, String, String) {
        let p_lower = path.to_lowercase();
        let n_lower = name.to_lowercase();

        if is_system
            || p_lower.contains("system volume information")
            || p_lower.contains("$recycle.bin")
            || p_lower.contains("windows\\system32")
            || p_lower.contains("windows/system32")
            || p_lower.starts_with("/system")
            || p_lower.starts_with("/private")
            || p_lower.starts_with("/usr")
        {
            (
                "system_protected".to_string(),
                "system_protected".to_string(),
                "Part of the system. DiskAtlas will not remove it.".to_string(),
            )
        } else if p_lower.contains("appdata") || p_lower.contains("/library/caches") || p_lower.contains(".cache") {
            (
                "app_hidden".to_string(),
                "app_managed".to_string(),
                "Settings or data of an installed app.".to_string(),
            )
        } else if name.starts_with('.') || n_lower.starts_with('.') {
            (
                "dotfile".to_string(),
                "user_managed".to_string(),
                "Settings of a tool or shell.".to_string(),
            )
        } else if is_hidden {
            (
                "user_hidden".to_string(),
                "user_managed".to_string(),
                "Marked as hidden.".to_string(),
            )
        } else {
            (
                "user_hidden".to_string(),
                "user_managed".to_string(),
                "Hidden item.".to_string(),
            )
        }
    }
}

static STOP_COMPARING: AtomicBool = AtomicBool::new(false);

/// Size and time of the last change. `None` for a missing file, and for one that is only in the
/// cloud: reading that would download it.
pub fn current_version(path: &Path) -> Option<(i64, i64)> {
    let meta = path.symlink_metadata().ok().filter(|meta| meta.is_file())?;
    if crate::services::preview::is_only_in_cloud(&meta) {
        return None;
    }
    let modified = meta.modified().ok().and_then(|time| time.duration_since(UNIX_EPOCH).ok());
    Some((meta.len() as i64, modified.map_or(0, |d| d.as_secs() as i64)))
}

/// Tells most different files apart without reading all of them.
fn hash_ends(path: &Path, size: i64) -> Option<String> {
    const END: usize = 64 * 1024;
    let mut file = File::open(path).ok()?;
    let mut end = Vec::with_capacity(END);
    let mut hasher = Sha256::new();
    file.by_ref().take(END as u64).read_to_end(&mut end).ok()?;
    hasher.update(&end);
    if size as usize > 2 * END {
        end.clear();
        file.seek(SeekFrom::End(-(END as i64))).ok()?;
        file.take(END as u64).read_to_end(&mut end).ok()?;
        hasher.update(&end);
    }
    Some(hex::encode(hasher.finalize()))
}

/// `None` when the file cannot be read or the search was stopped.
fn hash_file(path: &Path) -> Option<String> {
    let mut file = File::open(path)
        .inspect_err(|e| warn!(path = %path.display(), error = %e, "Could not open a possible duplicate"))
        .ok()?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1024 * 1024];
    loop {
        if STOP_COMPARING.load(Ordering::Relaxed) {
            return None;
        }
        match file.read(&mut buffer) {
            Ok(0) => return Some(hex::encode(hasher.finalize())),
            Ok(n) => hasher.update(&buffer[..n]),
            Err(e) => {
                warn!(path = %path.display(), error = %e, "Failed to read file during duplicate hashing");
                return None;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::migrator::Migrator;

    #[test]
    fn duplicate_totals_count_groups_left_out_of_the_list() {
        let file = |id: i64, size_bytes: i64| DuplicateFileItem {
            id,
            path: format!("/f{id}"),
            name: format!("f{id}"),
            size_bytes,
            modified_at: None,
            created_at: None,
        };
        let groups = (1..=5).map(|n| (format!("h{n}"), vec![file(n * 2, n * 10), file(n * 2 + 1, n * 10)])).collect();
        let found = AnalysisService::build_duplicate_response(groups, 2);
        assert_eq!((found.groups.len(), found.groups_count), (2, 5));
        assert_eq!((found.total_duplicate_files, found.total_wasted_bytes), (10, 150));
        assert_eq!(found.groups[0].wasted_bytes, 50, "largest first");
    }

    fn setup_test_db() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        Migrator::run(&mut conn).unwrap();

        // Insert mock drive first for foreign key constraint
        conn.execute(
            "INSERT INTO drives (id, label, mount_point, filesystem, total_bytes, available_bytes)
             VALUES ('DRIVE_C', 'Local Disk', 'C:\\', 'NTFS', 500000000000, 250000000000)",
            [],
        )
        .unwrap();

        // Insert mock session
        conn.execute(
            "INSERT INTO scan_sessions (id, drive_id, root_path, started_at, status)
             VALUES ('sess-adv-1', 'DRIVE_C', 'C:\\', CURRENT_TIMESTAMP, 'completed')",
            [],
        )
        .unwrap();

        conn
    }

    #[test]
    fn test_large_files_filtering_and_pagination() {
        let conn = setup_test_db();

        conn.execute(
            "INSERT INTO files (session_id, path, name, extension, parent_path, size_bytes, modified_at)
             VALUES ('sess-adv-1', 'C:\\large_iso.iso', 'large_iso.iso', 'iso', 'C:\\', 1073741824, 1000000),
                    ('sess-adv-1', 'C:\\video.mp4', 'video.mp4', 'mp4', 'C:\\', 524288000, 1000000),
                    ('sess-adv-1', 'C:\\doc.pdf', 'doc.pdf', 'pdf', 'C:\\', 1048576, 1000000)",
            [],
        )
        .unwrap();

        // Query files > 100MB
        let query = LargeFilesQuery {
            session_id: Some("sess-adv-1".to_string()),
            min_size_bytes: Some(104857600), // 100MB
            extension: None,
            path_filter: None,
            sort_by: Some("size_desc".to_string()),
            page: 1,
            page_size: 10,
        };

        let res = AnalysisService::get_large_files(&conn, query).unwrap();
        assert_eq!(res.total_items, 2);
        assert_eq!(res.items[0].name, "large_iso.iso");
        assert_eq!(res.items[1].name, "video.mp4");
        assert_eq!(res.total_bytes, 1073741824 + 524288000);
    }

    #[test]
    fn test_hidden_and_system_differentiation() {
        let conn = setup_test_db();

        conn.execute(
            "INSERT INTO files (session_id, path, name, extension, parent_path, size_bytes, is_hidden, is_system)
             VALUES ('sess-adv-1', 'C:\\Windows\\System32\\ntoskrnl.exe', 'ntoskrnl.exe', 'exe', 'C:\\Windows\\System32', 100000, 1, 1),
                    ('sess-adv-1', 'C:\\Users\\User\\.gitconfig', '.gitconfig', 'gitconfig', 'C:\\Users\\User', 2048, 1, 0),
                    ('sess-adv-1', 'C:\\Users\\User\\AppData\\Local\\Temp\\log.tmp', 'log.tmp', 'tmp', 'C:\\Users\\User\\AppData\\Local\\Temp', 4096, 1, 0)",
            [],
        )
        .unwrap();

        let query = HiddenFilesQuery {
            session_id: Some("sess-adv-1".to_string()),
            filter_type: Some("all".to_string()),
            search: None,
            page: 1,
            page_size: 10,
        };

        let res = AnalysisService::get_hidden_files(&conn, query).unwrap();
        assert_eq!(res.total_items, 3);

        let system_file = res.items.iter().find(|i| i.name == "ntoskrnl.exe").unwrap();
        assert_eq!(system_file.hidden_type, "system_protected");
        assert_eq!(system_file.protection_level, "system_protected");

        let dotfile = res.items.iter().find(|i| i.name == ".gitconfig").unwrap();
        assert_eq!(dotfile.hidden_type, "dotfile");

        let app_file = res.items.iter().find(|i| i.name == "log.tmp").unwrap();
        assert_eq!(app_file.hidden_type, "app_hidden");
    }

    #[test]
    fn duplicates_are_compared_as_they_are_on_disk_now() {
        let dir = std::env::temp_dir().join(format!("diskatlas_dup_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // Longer than both ends together, so that a difference in the middle counts too.
        let contents = |middle: u8| {
            let mut bytes = vec![7u8; 300_000];
            bytes[150_000] = middle;
            bytes
        };
        for (name, middle) in [("a", 1), ("b", 1), ("other middle", 2), ("edited", 1)] {
            std::fs::write(dir.join(name), contents(middle)).unwrap();
        }
        let item = |name: &str| DuplicateFileItem {
            id: 0,
            path: dir.join(name).to_string_lossy().to_string(),
            name: name.to_string(),
            size_bytes: 300_000,
            modified_at: current_version(&dir.join(name)).map(|(_, modified)| modified),
            created_at: None,
        };
        let names = ["a", "b", "other middle", "edited", "gone"];
        let items: Vec<_> = names.iter().map(|name| item(name)).collect();
        std::fs::write(dir.join("edited"), "shorter now").unwrap();

        // An old hash of a file that is gone must not make it a copy.
        let cached = vec![None, None, None, None, Some("old".to_string())];
        let mut saved = Vec::new();
        let groups = AnalysisService::group_by_contents(items, cached, |hashes| {
            saved.extend(hashes.iter().map(|h| h.0.clone()));
            Ok(())
        })
        .unwrap();
        let found = AnalysisService::build_duplicate_response(groups, 10);
        assert_eq!(found.groups_count, 1);
        assert_eq!(found.groups[0].copies_count, 2);
        assert_eq!(found.total_wasted_bytes, 300_000);
        assert_eq!(saved.len(), 3);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn test_forgotten_files_and_unknown_storage() {
        let conn = setup_test_db();

        let past_time = 100000; // Far in the past
        conn.execute(
            "INSERT INTO files (session_id, path, name, extension, parent_path, size_bytes, modified_at, category, confidence)
             VALUES ('sess-adv-1', 'C:\\Users\\User\\Downloads\\old_tool.zip', 'old_tool.zip', 'zip', 'C:\\Users\\User\\Downloads', 100000, ?1, 'downloads', 0.9),
                    ('sess-adv-1', 'C:\\custom\\unknown.bin', 'unknown.bin', 'bin', 'C:\\custom', 50000, ?1, 'unknown', 0.2)",
            params![past_time],
        )
        .unwrap();

        // 1. Forgotten files
        let f_query = ForgottenFilesQuery {
            session_id: Some("sess-adv-1".to_string()),
            min_age_days: Some(30),
            signal_type: None,
            page: 1,
            page_size: 10,
        };
        let f_res = AnalysisService::get_forgotten_files(&conn, f_query).unwrap();
        assert_eq!(f_res.total_items, 1);
        assert_eq!(f_res.items[0].signal_type, "old_download");

        // 2. Unknown storage
        let u_res = AnalysisService::get_unknown_storage(&conn, Some("sess-adv-1")).unwrap();
        assert_eq!(u_res.total_unknown_files, 1);
        assert_eq!(u_res.items[0].path, "C:\\custom\\unknown.bin");
    }
}
