pub mod commands;
pub mod error;
pub mod models;
pub mod services;
pub mod storage;
// Reads single key presses from the terminal, which only works on macOS and Linux so far.
#[cfg(all(desktop, unix))]
pub mod tui;

use std::path::PathBuf;

use tauri::Manager;
use tracing::info;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};

use crate::commands::{
    analysis::{
        find_duplicates, get_forgotten_files, get_hidden_files, get_large_files, stop_duplicate_search,
        get_unknown_storage,
    },
    applications::inspect_installed_applications,
    classification::{
        add_category_override, classify_session, delete_category_override, get_category_files,
        get_category_overrides, get_storage_analysis,
    },
    database::{get_database_health, vacuum_database, verify_database_integrity},
    developer::{get_developer_storage, get_docker_storage, get_global_tool_caches},
    drives::{get_drive_details, get_drives, list_drives},
    files::{
        delete_app_trash, export_scan, get_app_trash, get_disk_access, open_app_settings, open_disk_access_settings,
        get_system_trash_size, open_file, open_system_trash, preview_file, restore_app_trash, reveal_path, search_scan,
    },
    device::{add_folder, delete_photos, get_photo_thumbnail, get_photos, remove_folder},
    history::{
        compare_scans, create_manual_snapshot, delete_scan_session, get_folder_changes,
        get_scan_sessions,
        get_session_details, get_storage_snapshots,
    },
    intelligence::{get_storage_intelligence, get_storage_recommendations},
    scanner::{cancel_scan, get_scan_files, get_scan_progress, pause_scan, resume_scan, start_scan},
    system::{get_system_info, leave_app, set_dark_bars},
    visualization::{get_hierarchical_tree, get_storage_analytics},
    cleanup::{
        execute_cleanup, execute_direct_cleanup, get_cleanup_audit_history, get_cleanup_plan,
        run_quick_sweep,
    },
};
use crate::services::scanner::ScanManager;
use crate::storage::{migrator::Migrator, DbPool};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 1. Initialize structured logging
    tracing_subscriber::registry()
        .with(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info,diskatlas=debug".into()))
        .with(tracing_subscriber::fmt::layer())
        .init();

    info!("Starting DiskAtlas Desktop Core...");

    let builder = tauri::Builder::default();
    #[cfg(mobile)]
    let builder = builder.plugin(services::device::plugin());

    builder
        .setup(|app| {
            // 2. Resolve database storage directory with portable fallback
            let primary_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("./.diskatlas_data"));

            let app_data_dir = match std::fs::create_dir_all(&primary_dir) {
                Ok(_) => primary_dir,
                Err(err) => {
                    tracing::warn!(
                        "Could not create primary app data dir '{}': {}. Falling back to local data directory.",
                        primary_dir.display(),
                        err
                    );
                    let fallback = PathBuf::from("./.diskatlas_data");
                    let _ = std::fs::create_dir_all(&fallback);
                    fallback
                }
            };

            let db_path = app_data_dir.join("diskatlas.db");
            info!("Database target path: {}", db_path.display());

            // 3. Initialize SQLite Connection Pool with WAL mode
            let db_pool = DbPool::new(&db_path)?;

            // 4. Run baseline embedded migrations
            {
                let mut conn = db_pool.lock_conn();
                let latest_version = Migrator::run(&mut conn)?;
                info!("Database initialized at schema version {}", latest_version);
            }

            // 5. Store DB pool and Scanner Manager into Tauri managed state for command handlers
            let scan_manager = ScanManager::new();
            // Automatically recover any orphaned/interrupted scans from previous unclean shutdowns
            let _ = scan_manager.recover_interrupted_scans(&db_pool);

            // Run any heavy historical migrations/repairs asynchronously after opening window
            let maint_pool = db_pool.clone();
            std::thread::spawn(move || {
                if let Err(err) = maint_pool.run_startup_maintenance() {
                    tracing::warn!("Background database maintenance error: {}", err);
                }
            });

            app.manage(db_pool);
            app.manage(scan_manager);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_system_info,
            get_system_trash_size,
            open_system_trash,
            add_folder,
            remove_folder,
            get_photos,
            get_photo_thumbnail,
            delete_photos,
            set_dark_bars,
            leave_app,
            get_drives,
            get_drive_details,
            list_drives,
            get_database_health,
            verify_database_integrity,
            vacuum_database,
            start_scan,
            pause_scan,
            resume_scan,
            cancel_scan,
            get_scan_progress,
            get_scan_files,
            get_scan_sessions,
            get_session_details,
            delete_scan_session,
            get_storage_snapshots,
            create_manual_snapshot,
            compare_scans,
            get_folder_changes,
            search_scan,
            export_scan,
            reveal_path,
            preview_file,
            open_file,
            get_disk_access,
            open_app_settings,
            open_disk_access_settings,
            get_app_trash,
            restore_app_trash,
            delete_app_trash,
            get_storage_analysis,
            classify_session,
            get_category_files,
            get_category_overrides,
            add_category_override,
            delete_category_override,
            get_developer_storage,
            get_docker_storage,
            get_global_tool_caches,
            get_large_files,
            get_hidden_files,
            find_duplicates,
            stop_duplicate_search,
            get_forgotten_files,
            get_unknown_storage,
            get_storage_intelligence,
            get_storage_recommendations,
            get_hierarchical_tree,
            get_storage_analytics,
            get_cleanup_plan,
            execute_cleanup,
            execute_direct_cleanup,
            run_quick_sweep,
            get_cleanup_audit_history,
            inspect_installed_applications,
        ])
        .run(tauri::generate_context!())
        .expect("error while running DiskAtlas desktop application");
}

#[cfg(all(desktop, unix))]
pub fn run_tui(target_path: Option<PathBuf>) {
    tui::launch_tui(target_path);
}
