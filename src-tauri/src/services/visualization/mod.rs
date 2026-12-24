use std::collections::HashMap;
use rusqlite::{params, Connection};
use tracing::info;

use crate::error::Result;
use crate::models::developer::DeveloperEcosystemSummary;
use crate::models::history::StorageSnapshotRecord;
use crate::models::visualization::*;

pub struct VisualizationService;

impl VisualizationService {
    /// Recursively builds a bounded, database-aggregated hierarchical tree for Treemap & Sunburst charts
    pub fn get_hierarchical_tree(
        conn: &Connection,
        query: HierarchicalQuery,
    ) -> Result<HierarchicalNode> {
        let sid = crate::storage::resolve_session_id(conn, query.session_id.as_deref())?;

        // 1. Resolve starting root path
        let root_path = match query.root_path {
            Some(ref p) if !p.is_empty() => p.clone(),
            _ => {
                let default_root: String = conn.query_row(
                    "SELECT root_path FROM scan_sessions WHERE id = ?1",
                    [&sid],
                    |row| row.get(0),
                )?;
                default_root
            }
        };

        // 2. Query total root metrics
        let (root_size, root_file_count): (i64, i64) = conn
            .query_row(
                "SELECT COALESCE(total_size_bytes, 0), COALESCE(file_count, 0)
                 FROM directories
                 WHERE session_id = ?1 AND path = ?2",
                params![&sid, &root_path],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap_or_else(|_| {
                conn.query_row(
                    "SELECT COALESCE(total_bytes, 0), COALESCE(total_files, 0) FROM scan_sessions WHERE id = ?1",
                    [&sid],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .unwrap_or((0, 0))
            });

        let max_depth = query.max_depth.unwrap_or(3).clamp(1, 5);
        // Scale default threshold at 0.1% of root size capped at 25 MB so large folders
        // on multi-hundred-GB drives are not silently hidden inside "Other items".
        let threshold = query
            .min_bytes_threshold
            .unwrap_or_else(|| ((root_size as f64 * 0.001) as i64).min(25 * 1024 * 1024))
            .max(1024);

        info!(
            session_id = %sid,
            root_path = %root_path,
            max_depth = max_depth,
            threshold_bytes = threshold,
            "Building aggregated hierarchical visualization tree"
        );

        let root_name = std::path::Path::new(&root_path)
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(&root_path)
            .to_string();

        let folder_types = Self::load_folder_types(conn, &sid, &root_path, max_depth)?;
        let children = Self::build_children(conn, &sid, &root_path, 1, max_depth, threshold, &folder_types)?;

        Ok(HierarchicalNode {
            name: root_name,
            path: root_path,
            value: root_size,
            category: Some("drive_root".to_string()),
            is_directory: true,
            file_count: Some(root_file_count),
            session_id: Some(sid),
            is_synthetic: Some(false),
            children: if children.is_empty() { None } else { Some(children) },
        })
    }

    /// The file type that fills at least half of each visible folder, or "mixed" when none does.
    /// Only individually indexed files count; folders without any are left out.
    fn load_folder_types(
        conn: &Connection,
        session_id: &str,
        root_path: &str,
        max_depth: u32,
    ) -> Result<HashMap<String, String>> {
        let is_sep = |c: char| c == '/' || c == '\\';
        let root = root_path.trim_end_matches(is_sep);
        // Everything below the root sorts between "root/" and "root0" ("root\" and "root]").
        let (from, to) = if root_path.contains('\\') {
            (format!("{root}\\"), format!("{root}]"))
        } else {
            (format!("{root}/"), format!("{root}0"))
        };
        let mut stmt = conn.prepare(
            "SELECT parent_path, COALESCE(category, 'unknown'), SUM(size_bytes)
             FROM files
             WHERE session_id = ?1 AND parent_path >= ?2 AND parent_path < ?3
             GROUP BY 1, 2",
        )?;
        let rows = stmt.query_map(params![session_id, from, to], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, i64>(2)?))
        })?;

        let mut sizes: HashMap<String, HashMap<String, i64>> = HashMap::new();
        for row in rows {
            let (folder, category, bytes) = row?;
            // Count the bytes for the folder itself and each folder above it, up to the root.
            let ends = folder
                .char_indices()
                .filter(|&(i, c)| i > root.len() && is_sep(c))
                .map(|(i, _)| i)
                .chain(std::iter::once(folder.len()))
                .take(max_depth as usize);
            for end in ends {
                let folder_sizes = sizes.entry(folder[..end].to_string()).or_default();
                *folder_sizes.entry(category.clone()).or_default() += bytes;
            }
        }

        Ok(sizes
            .into_iter()
            .map(|(folder, by_type)| {
                let total: i64 = by_type.values().sum();
                let main = by_type
                    .into_iter()
                    .find(|(_, bytes)| *bytes * 2 > total)
                    .map_or_else(|| "mixed".to_string(), |(category, _)| category);
                (folder, main)
            })
            .collect())
    }

    /// Recursively queries direct subdirectories and significant direct files up to max_depth
    fn build_children(
        conn: &Connection,
        session_id: &str,
        parent_path: &str,
        current_depth: u32,
        max_depth: u32,
        threshold: i64,
        folder_types: &HashMap<String, String>,
    ) -> Result<Vec<HierarchicalNode>> {
        if current_depth > max_depth {
            return Ok(Vec::new());
        }

        let mut child_nodes: Vec<HierarchicalNode> = Vec::new();
        let mut represented_dir_bytes = 0i64;
        let mut represented_dir_files = 0i64;
        let mut represented_file_bytes = 0i64;
        let mut represented_file_count = 0i64;

        // 1. Query direct subdirectories (top 35 above threshold)
        let mut dir_stmt = conn.prepare(
            "SELECT path, name, total_size_bytes, file_count
             FROM directories
             WHERE session_id = ?1 AND parent_path = ?2 AND total_size_bytes >= ?3
             ORDER BY total_size_bytes DESC
             LIMIT 35"
        )?;

        let dir_rows = dir_stmt.query_map(params![session_id, parent_path, threshold], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
            ))
        })?;

        for r in dir_rows {
            let (path, name, size_bytes, file_count) = r?;
            represented_dir_bytes += size_bytes;
            represented_dir_files += file_count;

            let sub_children = if current_depth < max_depth {
                let sub = Self::build_children(
                    conn, session_id, &path, current_depth + 1, max_depth, threshold, folder_types,
                )?;
                if sub.is_empty() { None } else { Some(sub) }
            } else {
                None
            };

            let category = folder_types
                .get(&path)
                .cloned()
                .unwrap_or_else(|| Self::infer_dir_category(&name, &path));

            child_nodes.push(HierarchicalNode {
                name,
                path,
                value: size_bytes,
                category: Some(category),
                is_directory: true,
                file_count: Some(file_count),
                session_id: None,
                is_synthetic: Some(false),
                children: sub_children,
            });
        }

        // 2. Query significant direct files in this directory
        let mut file_stmt = conn.prepare(
            "SELECT path, name, size_bytes, category
             FROM files
             WHERE session_id = ?1 AND parent_path = ?2 AND size_bytes >= ?3
             ORDER BY size_bytes DESC
             LIMIT 25"
        )?;

        let file_rows = file_stmt.query_map(params![session_id, parent_path, threshold], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        })?;

        for r in file_rows {
            let (path, name, size_bytes, cat) = r?;
            represented_file_bytes += size_bytes;
            represented_file_count += 1;
            child_nodes.push(HierarchicalNode {
                name,
                path,
                value: size_bytes,
                category: cat.or_else(|| Some("documents".to_string())),
                is_directory: false,
                file_count: Some(1),
                session_id: None,
                is_synthetic: Some(false),
                children: None,
            });
        }

        // 3. Aggregate all remaining direct subdirectories and direct files (below threshold or beyond LIMIT)
        let (all_dir_bytes, all_dir_files): (i64, i64) = conn.query_row(
            "SELECT COALESCE(SUM(total_size_bytes), 0), COALESCE(SUM(file_count), 0)
             FROM directories
             WHERE session_id = ?1 AND parent_path = ?2",
            params![session_id, parent_path],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;

        let (all_file_bytes, all_file_count): (i64, i64) = conn.query_row(
            "SELECT COALESCE(SUM(total_bytes), 0), COALESCE(SUM(file_count), 0)
             FROM (
                 SELECT size_bytes AS total_bytes, 1 AS file_count
                 FROM files WHERE session_id = ?1 AND parent_path = ?2
                 UNION ALL
                 SELECT small_file_bytes, small_file_count
                 FROM directories WHERE session_id = ?1 AND path = ?2
             )",
            params![session_id, parent_path],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;

        let other_bytes = all_dir_bytes.saturating_sub(represented_dir_bytes)
            + all_file_bytes.saturating_sub(represented_file_bytes);
        let other_count = all_dir_files.saturating_sub(represented_dir_files)
            + all_file_count.saturating_sub(represented_file_count);

        if other_bytes > 0 || other_count > 0 {
            let clean_parent = parent_path.trim_end_matches(['/', '\\']);
            let sep = if parent_path.contains('\\') { "\\" } else { "/" };
            child_nodes.push(HierarchicalNode {
                name: "Other items".to_string(),
                path: format!("{}{}[other]", clean_parent, sep),
                value: other_bytes,
                category: Some("unknown".to_string()),
                is_directory: false,
                file_count: Some(other_count),
                session_id: None,
                is_synthetic: Some(true),
                children: None,
            });
        }

        // Sort largest items first for optimal Treemap squarification
        child_nodes.sort_by(|a, b| b.value.cmp(&a.value));

        Ok(child_nodes)
    }

    /// Fetches complete aggregated analytics distributions from database
    pub fn get_storage_analytics(
        conn: &Connection,
        session_id: Option<&str>,
    ) -> Result<StorageAnalyticsData> {
        let sid = match crate::storage::resolve_session_id(conn, session_id) {
            Ok(s) => s,
            Err(_) => {
                // If no session exists, return an empty analytics model immediately without failing or blocking
                return Ok(StorageAnalyticsData {
                    session_id: String::new(),
                    total_bytes: 0,
                    total_files: 0,
                    category_distribution: Vec::new(),
                    extension_distribution: Vec::new(),
                    largest_directories: Vec::new(),
                    application_storage: Vec::new(),
                    developer_storage: Vec::new(),
                    history_trends: Vec::new(),
                });
            }
        };

        let (total_bytes, total_files): (i64, i64) = conn.query_row(
            "SELECT COALESCE(total_bytes, 0), COALESCE(total_files, 0)
             FROM scan_sessions
             WHERE id = ?1",
            [&sid],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;

        // 1. Category Distribution
        //
        // `classification_summaries` is grouped by (category, subcategory, app_name), so
        // every row carries a subcategory and the previous `AND subcategory IS NULL`
        // predicate could never match — the chart always fell through to the fallback
        // below. Aggregate the subcategory/app_name rows up to the category level here.
        let mut cat_stmt = conn.prepare(
            "SELECT category,
                    SUM(file_count) as file_count,
                    SUM(total_bytes) as total_bytes
             FROM classification_summaries
             WHERE session_id = ?1
             GROUP BY category
             ORDER BY total_bytes DESC"
        )?;

        let mut category_distribution: Vec<CategoryChartItem> = cat_stmt
            .query_map([&sid], |row| {
                let category: String = row.get(0)?;
                let file_count: i64 = row.get(1)?;
                let bytes: i64 = row.get(2)?;
                let percentage = if total_bytes > 0 {
                    (bytes as f64 / total_bytes as f64) * 100.0
                } else {
                    0.0
                };
                Ok(CategoryChartItem {
                    category,
                    file_count,
                    total_bytes: bytes,
                    percentage,
                })
            })?
            .filter_map(|r| r.ok())
            .collect();

        // Fallback: If classification_summaries is empty, aggregate directly from files table.
        // The expression is repeated in GROUP BY rather than relying on the `cat` alias so
        // the grouping can never be bound to the `files.category` column by mistake.
        let has_summaries = !category_distribution.is_empty();
        if !has_summaries {
            let mut fallback_stmt = conn.prepare(
                "SELECT category, SUM(file_count), SUM(total_bytes)
                 FROM file_rollup
                 WHERE session_id = ?1
                 GROUP BY category
                 ORDER BY SUM(total_bytes) DESC"
            )?;

            category_distribution = fallback_stmt
                .query_map([&sid], |row| {
                    let category: String = row.get(0)?;
                    let file_count: i64 = row.get(1)?;
                    let bytes: i64 = row.get(2)?;
                    let percentage = if total_bytes > 0 {
                        (bytes as f64 / total_bytes as f64) * 100.0
                    } else {
                        0.0
                    };
                    Ok(CategoryChartItem {
                        category,
                        file_count,
                        total_bytes: bytes,
                        percentage,
                    })
                })?
                .filter_map(|r| r.ok())
                .collect();
        }

        // 2. Extension / File Type Distribution
        let mut ext_stmt = conn.prepare(
            "SELECT LOWER(COALESCE(NULLIF(extension, ''), 'unspecified')) as ext,
                    SUM(file_count) as cnt,
                    COALESCE(SUM(total_bytes), 0) as bytes
             FROM (
                 SELECT extension, 1 AS file_count, size_bytes AS total_bytes
                 FROM files WHERE session_id = ?1
                 UNION ALL
                 SELECT extension, file_count, total_bytes
                 FROM small_file_extensions WHERE session_id = ?1
             )
             GROUP BY ext
             ORDER BY bytes DESC
             LIMIT 15"
        )?;

        let extension_distribution: Vec<ExtensionDistItem> = ext_stmt
            .query_map([&sid], |row| {
                let extension: String = row.get(0)?;
                let file_count: i64 = row.get(1)?;
                let bytes: i64 = row.get(2)?;
                let percentage = if total_bytes > 0 {
                    (bytes as f64 / total_bytes as f64) * 100.0
                } else {
                    0.0
                };
                Ok(ExtensionDistItem {
                    extension,
                    file_count,
                    total_bytes: bytes,
                    percentage,
                })
            })?
            .filter_map(|r| r.ok())
            .collect();

        // 3. Top Largest Directories
        let mut dir_stmt = conn.prepare(
            "SELECT path, name, total_size_bytes, file_count, dir_count
             FROM directories
             WHERE session_id = ?1
             ORDER BY total_size_bytes DESC
             LIMIT 15"
        )?;

        let largest_directories: Vec<LargestDirItem> = dir_stmt
            .query_map([&sid], |row| {
                let path: String = row.get(0)?;
                let name: String = row.get(1)?;
                let bytes: i64 = row.get(2)?;
                let file_count: i64 = row.get(3)?;
                let dir_count: i64 = row.get(4)?;
                let percentage = if total_bytes > 0 {
                    (bytes as f64 / total_bytes as f64) * 100.0
                } else {
                    0.0
                };
                Ok(LargestDirItem {
                    path,
                    name,
                    total_bytes: bytes,
                    file_count,
                    dir_count,
                    percentage,
                })
            })?
            .filter_map(|r| r.ok())
            .collect();

        // 4. Application Storage Breakdown
        // The summaries hold the same totals; `file_rollup` re-reads every folder and takes seconds.
        let app_source = if has_summaries { "classification_summaries" } else { "file_rollup" };
        let mut app_stmt = conn.prepare(&format!(
            "SELECT app_name, SUM(file_count) as cnt, COALESCE(SUM(total_bytes), 0) as bytes
             FROM {app_source}
             WHERE session_id = ?1 AND app_name IS NOT NULL AND app_name != ''
             GROUP BY app_name
             ORDER BY bytes DESC
             LIMIT 15"
        ))?;

        let application_storage: Vec<AppStorageItem> = app_stmt
            .query_map([&sid], |row| {
                let app_name: String = row.get(0)?;
                let file_count: i64 = row.get(1)?;
                let bytes: i64 = row.get(2)?;
                let percentage = if total_bytes > 0 {
                    (bytes as f64 / total_bytes as f64) * 100.0
                } else {
                    0.0
                };
                Ok(AppStorageItem {
                    app_name,
                    file_count,
                    total_bytes: bytes,
                    percentage,
                })
            })?
            .filter_map(|r| r.ok())
            .collect();

        // 5. Developer Storage Summaries
        let mut dev_stmt = conn.prepare(
            "SELECT ecosystem, project_count, total_bytes, dependency_bytes, cache_bytes, build_bytes
             FROM developer_ecosystem_summaries
             WHERE session_id = ?1
             ORDER BY total_bytes DESC"
        )?;

        let developer_storage: Vec<DeveloperEcosystemSummary> = dev_stmt
            .query_map([&sid], |row| {
                Ok(DeveloperEcosystemSummary {
                    ecosystem: row.get(0)?,
                    project_count: row.get(1)?,
                    total_bytes: row.get(2)?,
                    dependency_bytes: row.get(3)?,
                    cache_bytes: row.get(4)?,
                    build_bytes: row.get(5)?,
                })
            })?
            .filter_map(|r| r.ok())
            .collect();

        // 6. Storage Growth History Snapshots (20 newest, ordered chronologically)
        let mut hist_stmt = conn.prepare(
            "SELECT id, session_id, drive_id, label, root_path, total_files, total_directories, total_bytes, created_at
             FROM storage_snapshots
             ORDER BY created_at DESC, id DESC
             LIMIT 20"
        )?;

        let mut history_trends: Vec<StorageSnapshotRecord> = hist_stmt
            .query_map([], |row| {
                Ok(StorageSnapshotRecord {
                    id: row.get(0)?,
                    session_id: row.get(1)?,
                    drive_id: row.get(2)?,
                    label: row.get(3)?,
                    root_path: row.get(4)?,
                    total_files: row.get(5)?,
                    total_directories: row.get(6)?,
                    total_bytes: row.get(7)?,
                    created_at: row.get(8)?,
                })
            })?
            .filter_map(|r| r.ok())
            .collect();
        history_trends.reverse();

        Ok(StorageAnalyticsData {
            session_id: sid,
            total_bytes,
            total_files,
            category_distribution,
            extension_distribution,
            largest_directories,
            application_storage,
            developer_storage,
            history_trends,
        })
    }

    /// Helper to infer high-level category of directory from name and path
    fn infer_dir_category(name: &str, path: &str) -> String {
        let n_lower = name.to_lowercase();
        let p_lower = path.to_lowercase();

        if n_lower == "node_modules" || n_lower == "target" || n_lower == ".git" || n_lower == ".venv" {
            "developer".to_string()
        } else if p_lower.contains("windows") || p_lower.contains("system32") || p_lower.starts_with("/system") {
            "os".to_string()
        } else if p_lower.contains("program files") || p_lower.contains("applications") {
            "applications".to_string()
        } else if p_lower.contains("downloads") {
            "archives".to_string()
        } else if p_lower.contains("documents") {
            "documents".to_string()
        } else if p_lower.contains("pictures") || p_lower.contains("photos") {
            "images".to_string()
        } else if p_lower.contains("videos") || p_lower.contains("movies") {
            "videos".to_string()
        } else if p_lower.contains("music") {
            "audio".to_string()
        } else {
            "unknown".to_string()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::migrator::Migrator;

    fn setup_test_db() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        Migrator::run(&mut conn).unwrap();

        conn.execute(
            "INSERT INTO drives (id, label, mount_point, filesystem, total_bytes, available_bytes)
             VALUES ('DRIVE_VIS_TEST', 'Test Drive', 'C:\\', 'NTFS', 500000000000, 250000000000)",
            [],
        )
        .unwrap();

        conn.execute(
            "INSERT INTO scan_sessions (id, drive_id, root_path, started_at, status, total_bytes, total_files)
             VALUES ('sess-vis-1', 'DRIVE_VIS_TEST', 'C:\\', CURRENT_TIMESTAMP, 'completed', 100000000, 10)",
            [],
        )
        .unwrap();

        conn
    }

    #[test]
    fn folders_take_the_type_that_fills_most_of_them() {
        let conn = setup_test_db();
        for (folder, category, bytes) in [
            ("/home/games/a", "gaming", 80),
            ("/home/games", "images", 20),
            ("/home/both", "images", 50),
            ("/home/both", "videos", 50),
            ("/homework", "audio", 90),
        ] {
            conn.execute(
                "INSERT INTO files (session_id, path, name, parent_path, size_bytes, category)
                 VALUES ('sess-vis-1', ?1 || '/' || ?2, ?2, ?1, ?3, ?2)",
                params![folder, category, bytes],
            )
            .unwrap();
        }

        let types = VisualizationService::load_folder_types(&conn, "sess-vis-1", "/home", 1).unwrap();
        assert_eq!(types.get("/home/games").map(String::as_str), Some("gaming"));
        assert_eq!(types.get("/home/both").map(String::as_str), Some("mixed"));
        assert_eq!(types.len(), 2, "only folders below the root, down to the requested depth");

        let types = VisualizationService::load_folder_types(&conn, "sess-vis-1", "/", 2).unwrap();
        assert_eq!(types.get("/homework").map(String::as_str), Some("audio"));
        assert_eq!(types.get("/home").map(String::as_str), Some("mixed"));
    }

    #[test]
    fn test_hierarchical_tree_aggregation_and_depth_bounding() {
        let conn = setup_test_db();

        // Insert directories hierarchy:
        // C:\ -> C:\Windows (40MB) -> C:\Windows\System32 (30MB)
        // C:\ -> C:\Users (50MB) -> C:\Users\Dev (45MB) -> C:\Users\Dev\project (40MB)
        conn.execute(
            "INSERT INTO directories (session_id, path, name, parent_path, total_size_bytes, file_count)
             VALUES
             ('sess-vis-1', 'C:\\', 'C:\\', NULL, 100000000, 10),
             ('sess-vis-1', 'C:\\Windows', 'Windows', 'C:\\', 40000000, 4),
             ('sess-vis-1', 'C:\\Windows\\System32', 'System32', 'C:\\Windows', 30000000, 3),
             ('sess-vis-1', 'C:\\Users', 'Users', 'C:\\', 50000000, 6),
             ('sess-vis-1', 'C:\\Users\\Dev', 'Dev', 'C:\\Users', 45000000, 5),
             ('sess-vis-1', 'C:\\Users\\Dev\\project', 'project', 'C:\\Users\\Dev', 40000000, 4)",
            [],
        )
        .unwrap();

        let query = HierarchicalQuery {
            session_id: Some("sess-vis-1".to_string()),
            root_path: Some("C:\\".to_string()),
            max_depth: Some(2),
            min_bytes_threshold: Some(1000000), // 1 MB
        };

        let tree = VisualizationService::get_hierarchical_tree(&conn, query).unwrap();
        assert_eq!(tree.name, "C:\\");
        assert!(tree.children.is_some());
        let children = tree.children.unwrap();
        assert_eq!(children.len(), 2, "Root C:\\ should have 2 direct children: Users and Windows");
        assert_eq!(children[0].name, "Users");
        assert_eq!(children[1].name, "Windows");

        // Verify Users has child Dev
        assert!(children[0].children.is_some());
        let dev_child = &children[0].children.as_ref().unwrap()[0];
        assert_eq!(dev_child.name, "Dev");
        // Because max_depth is 2, Dev should not recurse further
        assert!(dev_child.children.is_none());
    }

    #[test]
    fn test_storage_analytics_aggregation() {
        let conn = setup_test_db();

        conn.execute(
            "INSERT INTO files (session_id, path, name, extension, parent_path, size_bytes, category, app_name)
             VALUES
             ('sess-vis-1', 'C:\\app\\test.mp4', 'test.mp4', 'mp4', 'C:\\app', 50000000, 'videos', NULL),
             ('sess-vis-1', 'C:\\app\\code.rs', 'code.rs', 'rs', 'C:\\app', 10000000, 'developer', 'VS Code'),
             ('sess-vis-1', 'C:\\app\\doc.pdf', 'doc.pdf', 'pdf', 'C:\\app', 5000000, 'documents', NULL)",
            [],
        )
        .unwrap();

        let analytics = VisualizationService::get_storage_analytics(&conn, Some("sess-vis-1")).unwrap();
        assert_eq!(analytics.total_bytes, 100000000);
        assert!(!analytics.extension_distribution.is_empty());
        assert_eq!(analytics.extension_distribution[0].extension, "mp4");
        assert_eq!(analytics.extension_distribution[0].total_bytes, 50000000);

        assert!(!analytics.application_storage.is_empty());
        assert_eq!(analytics.application_storage[0].app_name, "VS Code");
    }

    #[test]
    fn test_other_items_includes_small_files_and_history_is_newest_first() {
        let conn = setup_test_db();
        conn.execute(
            "INSERT INTO directories (session_id, path, name, parent_path, total_size_bytes, file_count)
             VALUES
             ('sess-vis-1', 'C:\\', 'C:\\', NULL, 20000000, 3),
             ('sess-vis-1', 'C:\\Big', 'Big', 'C:\\', 15000000, 1),
             ('sess-vis-1', 'C:\\Small', 'Small', 'C:\\', 200000, 1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO files (session_id, path, name, extension, parent_path, size_bytes, category)
             VALUES ('sess-vis-1', 'C:\\tiny.log', 'tiny.log', 'log', 'C:\\', 500000, 'temporary')",
            [],
        )
        .unwrap();

        let tree = VisualizationService::get_hierarchical_tree(
            &conn,
            HierarchicalQuery {
                session_id: Some("sess-vis-1".to_string()),
                root_path: Some("C:\\".to_string()),
                max_depth: Some(2),
                min_bytes_threshold: Some(1000000),
            },
        )
        .unwrap();
        assert_eq!(tree.session_id.as_deref(), Some("sess-vis-1"));
        let children = tree.children.unwrap();
        let other = children.iter().find(|c| c.is_synthetic == Some(true)).unwrap();
        assert_eq!(other.value, 700000);
        assert_eq!(other.file_count, Some(2));

        // Insert 25 snapshots and confirm newest 20 are returned oldest->newest
        for i in 1..=25u32 {
            conn.execute(
                "INSERT INTO storage_snapshots (id, drive_id, label, root_path, total_files, total_directories, total_bytes, created_at)
                 VALUES (?1, 'DRIVE_VIS_TEST', ?2, 'C:\\', 10, 2, 1000, ?3)",
                params![format!("snap-{:02}", i), format!("S{:02}", i), format!("2026-11-{:02}T00:00:00Z", i)],
            )
            .unwrap();
        }
        let analytics = VisualizationService::get_storage_analytics(&conn, Some("sess-vis-1")).unwrap();
        assert_eq!(analytics.history_trends.len(), 20);
        assert_eq!(analytics.history_trends[0].label, "S06");
        assert_eq!(analytics.history_trends[19].label, "S25");
    }
}
