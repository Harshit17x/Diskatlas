use tauri::{command, AppHandle, Manager, State};

use crate::error::{AppError, Result};
use crate::models::files::{DiskAccess, ExportResult, SearchHit};
use crate::services::files::FilesService;
use crate::storage::DbPool;

#[command]
pub async fn search_scan(
    query: String,
    session_id: Option<String>,
    limit: Option<u32>,
    db: State<'_, DbPool>,
) -> Result<Vec<SearchHit>> {
    let pool = (*db).clone();
    tokio::task::spawn_blocking(move || {
        pool.with_read_conn(|conn| {
            FilesService::search(conn, session_id.as_deref(), &query, limit.unwrap_or(30))
        })
    })
    .await
    .map_err(|e| AppError::System(format!("Search task failed: {}", e)))?
}

#[command]
pub async fn export_scan(
    format: String,
    session_id: Option<String>,
    app: AppHandle,
    db: State<'_, DbPool>,
) -> Result<ExportResult> {
    let dir = app
        .path()
        .download_dir()
        .map_err(|e| AppError::System(format!("Could not find the Downloads folder: {}", e)))?;
    let pool = (*db).clone();
    tokio::task::spawn_blocking(move || {
        pool.with_read_conn(|conn| {
            FilesService::export(conn, session_id.as_deref(), &format, &dir)
        })
    })
    .await
    .map_err(|e| AppError::System(format!("Export task failed: {}", e)))?
}

#[command]
pub async fn reveal_path(path: String) -> Result<()> {
    FilesService::reveal(&path)
}

#[command]
pub async fn get_disk_access() -> Result<DiskAccess> {
    Ok(FilesService::disk_access())
}

#[command]
pub async fn open_disk_access_settings() -> Result<()> {
    FilesService::open_disk_access_settings()
}
