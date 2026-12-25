pub mod engine;
pub mod fast_walker;
pub mod manager;
pub mod models;

pub use engine::ScanEngine;
pub use manager::ScanManager;

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{self, File};
    use std::io::Write;
    use std::sync::atomic::AtomicU8;
    use std::sync::{Arc, Mutex};
    use uuid::Uuid;

    use crate::models::scan::{ScanProgress, ScanStatus};
    use crate::services::scanner::engine::STATUS_RUNNING;
    use crate::services::scanner::models::ScanOptions;
    use crate::storage::migrator::Migrator;
    use crate::storage::DbPool;

    #[tokio::test]
    async fn test_synthetic_filesystem_scanner() {
        // 1. Setup temporary database with migrations
        let test_run_id = Uuid::new_v4().to_string();
        let temp_base = std::env::temp_dir().join(format!("diskatlas_test_{}", test_run_id));
        fs::create_dir_all(&temp_base).unwrap();

        let db_path = temp_base.join("test_diskatlas.db");
        let db_pool = DbPool::new(&db_path).unwrap();

        {
            let conn_arc = db_pool.conn();
            let mut conn = conn_arc.lock().unwrap();
            Migrator::run(&mut conn).unwrap();
            conn.execute(
                "INSERT INTO drives (id, label, mount_point, filesystem, total_bytes, available_bytes)
                 VALUES ('TEST_DRIVE', 'Test Virtual Drive', '/test', 'apfs', 10000000, 5000000);",
                (),
            )
            .unwrap();
        }

        // 2. Create synthetic test directory hierarchy
        let root = temp_base.join("synthetic_root");
        fs::create_dir_all(&root).unwrap();

        // 2.1 Nested folders
        let nested_dir = root.join("level1").join("level2");
        fs::create_dir_all(&nested_dir).unwrap();
        let mut f1 = File::create(nested_dir.join("sample.txt")).unwrap();
        f1.write_all(b"Hello from nested file!").unwrap();

        // 2.2 Hidden files
        let hidden_file = root.join(".hidden_config");
        let mut f2 = File::create(&hidden_file).unwrap();
        f2.write_all(&vec![b's'; 1024 * 1024]).unwrap();

        // 2.3 Unknown extension
        let custom_ext_file = root.join("artifact.datx9");
        let mut f3 = File::create(&custom_ext_file).unwrap();
        f3.write_all(&vec![0x5A; 1024 * 1024]).unwrap();

        // Small, but always listed because it marks a project root
        File::create(root.join("package.json")).unwrap().write_all(b"{}").unwrap();

        // 2.4 Duplicate content files
        let dup1 = root.join("dup1.bin");
        let dup2 = root.join("dup2.bin");
        let sample_payload = vec![0xAB; 1024];
        File::create(&dup1).unwrap().write_all(&sample_payload).unwrap();
        File::create(&dup2).unwrap().write_all(&sample_payload).unwrap();

        // 2.5 Symlink (if supported on platform)
        #[cfg(unix)]
        {
            let symlink_path = root.join("symlink_to_dup1");
            let _ = std::os::unix::fs::symlink(&dup1, &symlink_path);
        }

        // 3. Run ScanEngine
        let session_id = format!("test-session-{}", test_run_id);
        let options = ScanOptions {
            session_id: session_id.clone(),
            drive_id: "TEST_DRIVE".to_string(),
            root_path: root.clone(),
            exclusions: vec![],
            batch_size: 10,
        };

        let status = Arc::new(AtomicU8::new(STATUS_RUNNING));
        let pause_signal = Arc::new((Mutex::new(()), std::sync::Condvar::new()));
        let progress = Arc::new(Mutex::new(ScanProgress {
            session_id: session_id.clone(),
            drive_id: "TEST_DRIVE".to_string(),
            root_path: root.to_string_lossy().to_string(),
            status: ScanStatus::Running,
            files_scanned: 0,
            dirs_scanned: 0,
            bytes_scanned: 0,
            error_count: 0,
            current_path: String::new(),
            current_file: None,
            recent_files: Vec::new(),
            elapsed_millis: 0,
        }));

        let summary = ScanEngine::run_scan(
            options,
            status,
            pause_signal,
            progress,
            db_pool.clone(),
            None,
        )
        .unwrap();

        assert_eq!(summary.status, ScanStatus::Completed);
        assert!(summary.total_files >= 4, "Should index at least 4 files");
        assert!(summary.total_dirs >= 3, "Should index at least root + 2 nested dirs");
        assert!(summary.total_bytes >= 2048, "Total bytes should exceed sum of files");

        // 4. Verify SQLite database persistence and pagination
        let manager = ScanManager::new();
        let page = manager
            .get_files(Some(&session_id), 1, 10, None, Some("size".into()), Some(true), &db_pool)
            .unwrap();

        // Listed plus grouped files must account for every file and byte exactly.
        let listed_bytes: u64 = page.items.iter().map(|i| i.size_bytes).sum();
        assert_eq!(page.total_count, 3, "two 1 MiB files and the project marker are listed");
        assert_eq!(page.total_count + page.small_file_count, summary.total_files);
        assert_eq!(listed_bytes + page.small_file_bytes, summary.total_bytes);
        assert!(page.items.iter().any(|i| i.name == "package.json"));

        let expected = (summary.total_files as i64, summary.total_bytes as i64);
        for (source, sql) in [
            ("rollup view", "SELECT SUM(file_count), SUM(total_bytes) FROM file_rollup WHERE session_id = ?1"),
            ("categories", "SELECT SUM(file_count), SUM(total_bytes) FROM category_summaries WHERE session_id = ?1"),
            ("classifications", "SELECT SUM(file_count), SUM(total_bytes) FROM classification_summaries WHERE session_id = ?1"),
            ("root folder", "SELECT file_count, total_size_bytes FROM directories WHERE session_id = ?1 AND parent_path IS NULL"),
            ("project", "SELECT SUM(file_count), SUM(total_bytes) FROM developer_projects WHERE session_id = ?1"),
        ] {
            let actual: (i64, i64) = db_pool
                .lock_conn()
                .query_row(sql, [&session_id], |r| Ok((r.get(0)?, r.get(1)?)))
                .unwrap();
            assert_eq!(actual, expected, "{source} totals must match the scan");
        }
        let analytics = db_pool
            .with_read_conn(|c| {
                crate::services::visualization::VisualizationService::get_storage_analytics(c, Some(&session_id))
            })
            .unwrap();
        let ext_bytes: i64 = analytics.extension_distribution.iter().map(|e| e.total_bytes).sum();
        assert_eq!(ext_bytes, expected.1, "extension totals must match the scan");

        // Verify hidden file attribute was captured
        let hidden_found = page.items.iter().any(|item| item.is_hidden && item.name == ".hidden_config");
        assert!(hidden_found, "Should have marked .hidden_config as hidden");

        // Verify unknown extension was captured
        let ext_found = page.items.iter().any(|item| item.extension.as_deref() == Some("datx9"));
        assert!(ext_found, "Should have extracted 'datx9' extension");

        // Cleanup temporary test tree
        let _ = fs::remove_dir_all(&temp_base);
    }

    #[test]
    fn test_scan_manager_live_progress() {
        use std::path::PathBuf;
        use std::thread::sleep;
        use std::time::Duration;

        let test_run_id = Uuid::new_v4().to_string();
        let temp_base = std::env::temp_dir().join(format!("diskatlas_live_{}", test_run_id));
        fs::create_dir_all(&temp_base).unwrap();
        let db_path = temp_base.join("test_live.db");
        let db_pool = DbPool::new(&db_path).unwrap();
        {
            let conn_arc = db_pool.conn();
            let mut conn = conn_arc.lock().unwrap();
            Migrator::run(&mut conn).unwrap();
        }

        let manager = ScanManager::new();
        let session_id = manager.start_scan(
            PathBuf::from("/"),
            "Macintosh HD".to_string(),
            None,
            db_pool.clone(),
            None,
        ).unwrap();

        println!("Started session: {}", session_id);

        for i in 1..=10 {
            sleep(Duration::from_millis(100));
            let p = manager.get_progress(&session_id, &db_pool).unwrap();
            println!("Check #{}: status={:?}, files={}, dirs={}, bytes={}, errors={}, current_path={}",
                i, p.status, p.files_scanned, p.dirs_scanned, p.bytes_scanned, p.error_count, p.current_path);
            if p.files_scanned > 0 || p.dirs_scanned > 0 {
                println!("SUCCESS: Scanned {} files, {} dirs!", p.files_scanned, p.dirs_scanned);
                break;
            }
        }

        manager.cancel_scan(&session_id).unwrap();
        let _ = fs::remove_dir_all(&temp_base);
    }

    #[test]
    fn test_category_summaries_alias_collision_regression() {
        let test_run_id = Uuid::new_v4().to_string();
        let temp_base = std::env::temp_dir().join(format!("diskatlas_cat_{}", test_run_id));
        fs::create_dir_all(&temp_base).unwrap();
        let db_path = temp_base.join("test_cat.db");
        let db_pool = DbPool::new(&db_path).unwrap();
        let session_id = format!("test-session-{}", test_run_id);
        {
            let conn_arc = db_pool.conn();
            let mut conn = conn_arc.lock().unwrap();
            Migrator::run(&mut conn).unwrap();
            conn.execute(
                "INSERT INTO drives (id, label, mount_point, filesystem, total_bytes, available_bytes)
                 VALUES ('TEST_DRIVE', 'Test Drive', '/test', 'apfs', 10000000, 5000000);",
                (),
            )
            .unwrap();
            conn.execute(
                "INSERT INTO scan_sessions (id, drive_id, root_path, status)
                 VALUES (?1, 'TEST_DRIVE', '/test', 'running');",
                [&session_id],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO files (session_id, path, name, extension, parent_path, size_bytes, category)
                 VALUES
                 (?1, '/test/a.rs', 'a.rs', 'rs', '/test', 100, 'classifier_code'),
                 (?1, '/test/b.rs', 'b.rs', 'rs', '/test', 200, 'classifier_other'),
                 (?1, '/test/c.png', 'c.png', 'png', '/test', 300, 'classifier_other');",
                [&session_id],
            )
            .unwrap();
        }

        ScanEngine::update_session_status(
            &db_pool,
            &session_id,
            ScanStatus::Completed,
            3,
            1,
            600,
            0,
        )
        .unwrap();

        {
            let conn = db_pool.lock_conn();
            let count: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM category_summaries WHERE session_id = ?1;",
                    [&session_id],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(count, 2);
        }

        let _ = fs::remove_dir_all(&temp_base);
    }

    #[test]
    fn test_synthesize_missing_ancestors_and_root_tree_connectivity() {
        let test_run_id = Uuid::new_v4().to_string();
        let temp_base = std::env::temp_dir().join(format!("diskatlas_tree_synth_{}", test_run_id));
        fs::create_dir_all(&temp_base).unwrap();
        let db_path = temp_base.join("test_tree.db");
        let db_pool = DbPool::new(&db_path).unwrap();
        let session_id = format!("test-tree-{}", test_run_id);

        {
            let mut conn = db_pool.lock_conn();
            crate::storage::migrator::Migrator::run(&mut conn).unwrap();
            conn.execute(
                "INSERT INTO drives (id, label, mount_point, filesystem, total_bytes, available_bytes)
                 VALUES ('MAC', 'Macintosh HD', '/', 'apfs', 10000000, 5000000);",
                (),
            )
            .unwrap();
            conn.execute(
                "INSERT INTO scan_sessions (id, drive_id, root_path, status)
                 VALUES (?1, 'MAC', '/', 'running');",
                [&session_id],
            )
            .unwrap();
        }

        // Simulate macOS `/` firmlink seeding where `/Users` and `/usr` were never visited directly
        let mut dir_map = std::collections::HashMap::new();
        dir_map.insert(
            "/Users/alice".to_string(),
            crate::services::scanner::models::RawDirItem {
                path: "/Users/alice".to_string(),
                name: "alice".to_string(),
                parent_path: Some("/Users".to_string()),
                file_count: 10,
                dir_count: 2,
                total_size_bytes: 5000,
                created_at: None,
                modified_at: None,
                is_hidden: false,
                is_system: false,
                small_files: Vec::new(),
            },
        );
        dir_map.insert(
            "/usr/local".to_string(),
            crate::services::scanner::models::RawDirItem {
                path: "/usr/local".to_string(),
                name: "local".to_string(),
                parent_path: Some("/usr".to_string()),
                file_count: 4,
                dir_count: 1,
                total_size_bytes: 2000,
                created_at: None,
                modified_at: None,
                is_hidden: false,
                is_system: false,
                small_files: Vec::new(),
            },
        );
        dir_map.insert(
            "/Applications".to_string(),
            crate::services::scanner::models::RawDirItem {
                path: "/Applications".to_string(),
                name: "Applications".to_string(),
                parent_path: Some("/".to_string()),
                file_count: 3,
                dir_count: 0,
                total_size_bytes: 3000,
                created_at: None,
                modified_at: None,
                is_hidden: false,
                is_system: false,
                small_files: Vec::new(),
            },
        );

        ScanEngine::rollup_and_flush_directories(
            &db_pool,
            &session_id,
            &mut dir_map,
            100,
            std::path::Path::new("/"),
        )
        .unwrap();
        ScanEngine::ensure_root_directory_row(
            &db_pool,
            &session_id,
            std::path::Path::new("/"),
            17,
            3,
            10000,
        )
        .unwrap();

        let conn = db_pool.lock_conn();
        let children: Vec<(String, i64)> = {
            let mut stmt = conn
                .prepare("SELECT path, total_size_bytes FROM directories WHERE session_id = ?1 AND parent_path = '/' ORDER BY total_size_bytes DESC")
                .unwrap();
            stmt.query_map([&session_id], |r| Ok((r.get(0)?, r.get(1)?)))
                .unwrap()
                .map(|r| r.unwrap())
                .collect()
        };

        assert_eq!(
            children,
            vec![
                ("/Users".to_string(), 5000),
                ("/Applications".to_string(), 3000),
                ("/usr".to_string(), 2000),
            ]
        );

        let _ = fs::remove_dir_all(&temp_base);
    }

    #[test]
    fn test_scan_starts_traversal_without_waiting_on_db_write_lock() {
        use std::sync::atomic::Ordering;
        use std::time::Duration;
        use crate::services::scanner::engine::STATUS_CANCELLED;

        let test_run_id = Uuid::new_v4().to_string();
        let temp_base = std::env::temp_dir().join(format!("diskatlas_nonblock_{}", test_run_id));
        let root = temp_base.join("tree");
        fs::create_dir_all(root.join("sub")).unwrap();
        File::create(root.join("alpha.txt")).unwrap().write_all(b"12345").unwrap();
        File::create(root.join("sub/beta.log")).unwrap().write_all(b"67890").unwrap();

        let db_path = temp_base.join("nonblock.db");
        let db_pool = DbPool::new(&db_path).unwrap();
        {
            let mut conn = db_pool.lock_conn();
            Migrator::run(&mut conn).unwrap();
        }

        // Simulate a long-running background DB write holding `lock_conn()` across scan launch.
        let held_write_lock = db_pool.lock_conn();

        let session_id = format!("nonblock-{}", test_run_id);
        let options = ScanOptions {
            session_id: session_id.clone(),
            drive_id: "TEST_DRIVE".to_string(),
            root_path: root.clone(),
            exclusions: vec![],
            batch_size: 2500,
        };
        let status = Arc::new(AtomicU8::new(STATUS_RUNNING));
        let pause_signal = Arc::new((Mutex::new(()), std::sync::Condvar::new()));
        let progress = Arc::new(Mutex::new(ScanProgress {
            session_id: session_id.clone(),
            drive_id: "TEST_DRIVE".to_string(),
            root_path: root.to_string_lossy().to_string(),
            status: ScanStatus::Running,
            files_scanned: 0,
            dirs_scanned: 0,
            bytes_scanned: 0,
            error_count: 0,
            current_path: root.to_string_lossy().to_string(),
            current_file: None,
            recent_files: Vec::new(),
            elapsed_millis: 0,
        }));

        let status_clone = Arc::clone(&status);
        let pause_clone = Arc::clone(&pause_signal);
        let progress_clone = Arc::clone(&progress);
        let pool_clone = db_pool.clone();
        let join = std::thread::spawn(move || {
            ScanEngine::run_scan(
                options,
                status_clone,
                pause_clone,
                progress_clone,
                pool_clone,
                None,
            )
        });

        // While the DB write lock is STILL held, filesystem traversal must discover files immediately.
        let mut observed_files = 0;
        let mut observed_recent = Vec::new();
        for _ in 0..50 {
            {
                let p = progress.lock().unwrap();
                observed_files = p.files_scanned;
                observed_recent = p.recent_files.clone();
                if observed_files >= 2 {
                    break;
                }
            }
            std::thread::sleep(Duration::from_millis(10));
        }

        assert!(
            observed_files >= 2,
            "Traversal stalled waiting on DB write lock (files_scanned = {})",
            observed_files
        );
        assert!(
            observed_recent.iter().any(|p| p.ends_with("alpha.txt") || p.ends_with("beta.log")),
            "recent_files should contain real files, got {:?}",
            observed_recent
        );

        // Request cancellation while lock is held, then release the lock so final flush completes cleanly.
        status.store(STATUS_CANCELLED, Ordering::SeqCst);
        drop(held_write_lock);

        let summary = join.join().unwrap().unwrap();
        assert_eq!(summary.status, ScanStatus::Cancelled);
        assert!(summary.total_files >= 2);

        let manager = ScanManager::new();
        let page = manager
            .get_files(Some(&session_id), 1, 10, None, Some("size".into()), Some(true), &db_pool)
            .unwrap();
        // Files counted just before the cancellation may not have been written yet.
        assert!(page.total_count + page.small_file_count <= summary.total_files);

        let _ = fs::remove_dir_all(&temp_base);
    }

    #[test]
    fn test_repeated_scans_prune_prior_raw_rows_and_preserve_history() {
        use std::sync::atomic::Ordering;
        use crate::services::scanner::engine::STATUS_CANCELLED;

        let test_run_id = Uuid::new_v4().to_string();
        let temp_base = std::env::temp_dir().join(format!("diskatlas_repeat_{}", test_run_id));
        let root = temp_base.join("tree");
        fs::create_dir_all(root.join("sub")).unwrap();
        File::create(root.join("one.txt")).unwrap().write_all(&vec![b'1'; 1024 * 1024]).unwrap();
        File::create(root.join("sub/two.log")).unwrap().write_all(&vec![b'2'; 1024 * 1024]).unwrap();

        let db_path = temp_base.join("repeat.db");
        let db_pool = DbPool::new(&db_path).unwrap();
        {
            let mut conn = db_pool.lock_conn();
            Migrator::run(&mut conn).unwrap();
            conn.execute(
                "INSERT INTO drives (id, label, mount_point, filesystem, total_bytes, available_bytes)
                 VALUES ('TEST_REPEAT', 'Repeat Drive', '/tmp', 'apfs', 1000000, 500000)",
                [],
            )
            .unwrap();
        }

        let make_opts = |sid: &str| ScanOptions {
            session_id: sid.to_string(),
            drive_id: "TEST_REPEAT".to_string(),
            root_path: root.clone(),
            exclusions: vec![],
            batch_size: 100,
        };
        let make_progress = |sid: &str| {
            Arc::new(Mutex::new(ScanProgress {
                session_id: sid.to_string(),
                drive_id: "TEST_REPEAT".to_string(),
                root_path: root.to_string_lossy().to_string(),
                status: ScanStatus::Running,
                files_scanned: 0,
                dirs_scanned: 0,
                bytes_scanned: 0,
                error_count: 0,
                current_path: root.to_string_lossy().to_string(),
                current_file: None,
                recent_files: Vec::new(),
                elapsed_millis: 0,
            }))
        };

        // Run scan #1 (completed)
        let s1 = ScanEngine::run_scan(
            make_opts("sess-1"),
            Arc::new(AtomicU8::new(STATUS_RUNNING)),
            Arc::new((Mutex::new(()), std::sync::Condvar::new())),
            make_progress("sess-1"),
            db_pool.clone(),
            None,
        )
        .unwrap();
        assert_eq!(s1.status, ScanStatus::Completed);

        // Ensure deterministic timestamp separation before scan #2
        {
            let conn = db_pool.lock_conn();
            conn.execute(
                "UPDATE scan_sessions SET started_at = '2026-11-26 10:00:00' WHERE id = 'sess-1'",
                [],
            )
            .unwrap();
        }

        // Run scan #2 (completed)
        let s2 = ScanEngine::run_scan(
            make_opts("sess-2"),
            Arc::new(AtomicU8::new(STATUS_RUNNING)),
            Arc::new((Mutex::new(()), std::sync::Condvar::new())),
            make_progress("sess-2"),
            db_pool.clone(),
            None,
        )
        .unwrap();
        assert_eq!(s2.status, ScanStatus::Completed);

        // Run scan #3 immediately cancelled while scan #2 exists
        let cancel_status = Arc::new(AtomicU8::new(STATUS_CANCELLED));
        cancel_status.store(STATUS_CANCELLED, Ordering::SeqCst);
        let s3 = ScanEngine::run_scan(
            make_opts("sess-3-cancel"),
            cancel_status,
            Arc::new((Mutex::new(()), std::sync::Condvar::new())),
            make_progress("sess-3-cancel"),
            db_pool.clone(),
            None,
        )
        .unwrap();
        assert_eq!(s3.status, ScanStatus::Cancelled);

        let conn = db_pool.lock_conn();
        let sess1_files: i64 = conn
            .query_row("SELECT COUNT(*) FROM files WHERE session_id = 'sess-1'", [], |r| r.get(0))
            .unwrap();
        let sess2_files: i64 = conn
            .query_row("SELECT COUNT(*) FROM files WHERE session_id = 'sess-2'", [], |r| r.get(0))
            .unwrap();
        let sess3_files: i64 = conn
            .query_row("SELECT COUNT(*) FROM files WHERE session_id = 'sess-3-cancel'", [], |r| r.get(0))
            .unwrap();
        let sess1_cats: i64 = conn
            .query_row("SELECT COUNT(*) FROM category_summaries WHERE session_id = 'sess-1'", [], |r| r.get(0))
            .unwrap();
        let snaps_total: i64 = conn
            .query_row("SELECT COUNT(*) FROM storage_snapshots WHERE drive_id = 'TEST_REPEAT'", [], |r| r.get(0))
            .unwrap();

        assert_eq!(sess1_files, 0, "Superseded completed scan #1 raw files must be pruned");
        assert!(sess2_files >= 2, "Latest completed scan #2 must keep all browsable files");
        assert_eq!(sess3_files, 0, "Cancelled scan #3 must not leave raw rows behind");
        assert!(sess1_cats >= 1, "Historical category summaries for scan #1 must remain");
        assert_eq!(snaps_total, 2, "Both completed scans must keep snapshot points");

        let _ = fs::remove_dir_all(&temp_base);
    }

    #[test]
    fn test_cancel_unblocks_full_write_channel_and_maintenance_yields_to_active_scan() {
        use std::sync::atomic::Ordering;
        use std::time::{Duration, Instant};
        use crate::services::scanner::engine::STATUS_CANCELLED;

        let test_run_id = Uuid::new_v4().to_string();
        let temp_base = std::env::temp_dir().join(format!("diskatlas_backpressure_{}", test_run_id));
        let root = temp_base.join("many_files");
        fs::create_dir_all(&root).unwrap();
        for i in 0..300 {
            File::create(root.join(format!("item_{:03}.txt", i)))
                .unwrap()
                .write_all(b"payload")
                .unwrap();
        }

        let db_path = temp_base.join("backpressure.db");
        let db_pool = DbPool::new(&db_path).unwrap();
        {
            let mut conn = db_pool.lock_conn();
            Migrator::run(&mut conn).unwrap();
            conn.execute(
                "INSERT INTO drives (id, label, mount_point, filesystem, total_bytes, available_bytes)
                 VALUES ('BP_DRIVE', 'BP Drive', '/tmp', 'apfs', 1000000, 500000)",
                (),
            )
            .unwrap();
            // Existing completed session means cancelling a subsequent scan should discard partial rows cleanly.
            conn.execute(
                "INSERT INTO scan_sessions (id, drive_id, root_path, status, total_files)
                 VALUES ('sess-existing', 'BP_DRIVE', '/tmp', 'completed', 1)",
                (),
            )
            .unwrap();
            conn.execute(
                "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('maintenance:compact_pending', '1')",
                [],
            )
            .unwrap();
        }

        // 1. Background startup maintenance must yield immediately when an active scan guard is held
        {
            let _active_guard = db_pool.enter_scan_activity();
            db_pool.run_startup_maintenance().unwrap();
            let flag_still_present: bool = db_pool
                .with_read_conn(|conn| {
                    Ok(conn
                        .query_row(
                            "SELECT EXISTS(SELECT 1 FROM app_settings WHERE key = 'maintenance:compact_pending')",
                            [],
                            |r| r.get(0),
                        )
                        .unwrap_or(false))
                })
                .unwrap();
            assert!(
                flag_still_present,
                "Startup maintenance should yield instead of acquiring lock while a scan is active"
            );
        }

        // 2. Simulate saturated write channel (batch_size=2 across 300 files with write lock held)
        // and verify cancellation unblocks workers immediately without stalling.
        let held_write_lock = db_pool.lock_conn();

        let session_id = format!("bp-cancel-{}", test_run_id);
        let options = ScanOptions {
            session_id: session_id.clone(),
            drive_id: "BP_DRIVE".to_string(),
            root_path: root.clone(),
            exclusions: vec![],
            batch_size: 2,
        };
        let status = Arc::new(AtomicU8::new(STATUS_RUNNING));
        let pause_signal = Arc::new((Mutex::new(()), std::sync::Condvar::new()));
        let progress = Arc::new(Mutex::new(ScanProgress {
            session_id: session_id.clone(),
            drive_id: "BP_DRIVE".to_string(),
            root_path: root.to_string_lossy().to_string(),
            status: ScanStatus::Running,
            files_scanned: 0,
            dirs_scanned: 0,
            bytes_scanned: 0,
            error_count: 0,
            current_path: root.to_string_lossy().to_string(),
            current_file: None,
            recent_files: Vec::new(),
            elapsed_millis: 0,
        }));

        let status_clone = Arc::clone(&status);
        let pause_clone = Arc::clone(&pause_signal);
        let progress_clone = Arc::clone(&progress);
        let pool_clone = db_pool.clone();
        let join = std::thread::spawn(move || {
            ScanEngine::run_scan(
                options,
                status_clone,
                pause_clone,
                progress_clone,
                pool_clone,
                None,
            )
        });

        // Wait briefly until channel fills (> 64 files scanned while write lock blocks DB commits)
        let wait_start = Instant::now();
        loop {
            let scanned = progress.lock().unwrap().files_scanned;
            if scanned >= 64 || wait_start.elapsed() > Duration::from_secs(2) {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }

        // Cancel while write lock is held — workers & writer_handle must unblock out of channel send/recv
        status.store(STATUS_CANCELLED, Ordering::SeqCst);
        std::thread::sleep(Duration::from_millis(40));
        drop(held_write_lock);

        let cancel_start = Instant::now();
        let summary = join.join().unwrap().unwrap();
        assert_eq!(summary.status, ScanStatus::Cancelled);
        assert!(
            cancel_start.elapsed() < Duration::from_secs(3),
            "Cancelled scan took too long to unwind ({:?})",
            cancel_start.elapsed()
        );

        let _ = fs::remove_dir_all(&temp_base);
    }
}
