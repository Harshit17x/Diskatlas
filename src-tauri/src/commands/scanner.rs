use std::path::PathBuf;
use tauri::{command, AppHandle, State};
use tracing::{debug, info};

use crate::error::Result;
use crate::models::scan::{ScanFilePage, ScanProgress};
use crate::services::home::home_dir;
use crate::services::scanner::ScanManager;
use crate::storage::DbPool;

fn expand_tilde_path(path: &str) -> PathBuf {
    let inside = path.strip_prefix("~/").or_else(|| path.strip_prefix("~\\"));
    match (home_dir(), inside) {
        (Some(home), Some(inside)) => home.join(inside),
        (Some(home), None) if path == "~" => home,
        // On Windows `C:` alone means the current folder of that drive, not the drive.
        _ if cfg!(windows) && path.len() == 2 && path.ends_with(':') => PathBuf::from(format!("{path}\\")),
        _ => PathBuf::from(path),
    }
}

#[command]
pub async fn start_scan(
    path: String,
    drive_id: String,
    exclusions: Option<Vec<String>>,
    manager: State<'_, ScanManager>,
    db: State<'_, DbPool>,
    app_handle: AppHandle,
) -> Result<String> {
    info!("[IPC] start_scan invoked: path='{}', drive_id='{}'", path, drive_id);
    let root_path = expand_tilde_path(&path);
    let session_id = manager.start_scan(root_path, drive_id, exclusions, (*db).clone(), Some(app_handle))?;
    info!("[IPC] start_scan session created: '{}'", session_id);
    Ok(session_id)
}

#[command]
pub async fn pause_scan(session_id: String, manager: State<'_, ScanManager>) -> Result<()> {
    info!("[IPC] pause_scan invoked for session '{}'", session_id);
    manager.pause_scan(&session_id)
}

#[command]
pub async fn resume_scan(session_id: String, manager: State<'_, ScanManager>) -> Result<()> {
    info!("[IPC] resume_scan invoked for session '{}'", session_id);
    manager.resume_scan(&session_id)
}

#[command]
pub async fn cancel_scan(session_id: String, manager: State<'_, ScanManager>) -> Result<()> {
    info!("[IPC] cancel_scan invoked for session '{}'", session_id);
    manager.cancel_scan(&session_id)
}

#[command]
pub async fn get_scan_progress(
    session_id: String,
    manager: State<'_, ScanManager>,
    db: State<'_, DbPool>,
) -> Result<ScanProgress> {
    let mgr = (*manager).clone();
    let pool = (*db).clone();
    tokio::task::spawn_blocking(move || {
        let p = mgr.get_progress(&session_id, &pool)?;
        debug!(
            "[IPC] get_scan_progress for '{}': status={:?}, files={}, dirs={}",
            session_id, p.status, p.files_scanned, p.dirs_scanned
        );
        Ok(p)
    })
    .await
    .map_err(|e| crate::error::AppError::System(format!("Task join error: {}", e)))?
}

#[command]
pub async fn get_scan_files(
    session_id: Option<String>,
    page: Option<u32>,
    page_size: Option<u32>,
    parent_path: Option<String>,
    sort_by: Option<String>,
    sort_desc: Option<bool>,
    manager: State<'_, ScanManager>,
    db: State<'_, DbPool>,
) -> Result<ScanFilePage> {
    let p = page.unwrap_or(1);
    let ps = page_size.unwrap_or(50);
    let mgr = (*manager).clone();
    let pool = (*db).clone();
    tokio::task::spawn_blocking(move || {
        mgr.get_files(session_id.as_deref(), p, ps, parent_path, sort_by, sort_desc, &pool)
    })
    .await
    .map_err(|e| crate::error::AppError::System(format!("Task join error: {}", e)))?
}
