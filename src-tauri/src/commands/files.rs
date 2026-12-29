#[cfg(not(target_os = "android"))]
use tauri::Manager;
use tauri::{command, AppHandle, State};

use crate::error::{AppError, Result};
use crate::models::files::{DiskAccess, ExportResult, FilePreview, SearchHit, TrashItem};
use crate::services::files::FilesService;
use crate::services::preview::PreviewService;
use crate::services::trash_bin::{self, app_trashes};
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
    // The folder Tauri names on Android belongs to the app and is hidden from the person.
    #[cfg(target_os = "android")]
    let dir = {
        let _ = &app;
        std::path::PathBuf::from("/storage/emulated/0/Download")
    };
    // On an iPhone this is the DiskAtlas folder in the Files app.
    #[cfg(target_os = "ios")]
    let dir = app
        .path()
        .document_dir()
        .map_err(|e| AppError::System(format!("Could not find the DiskAtlas folder: {}", e)))?;
    #[cfg(desktop)]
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
pub async fn preview_file(path: String) -> Result<FilePreview> {
    in_background(move || PreviewService::preview(&path)).await
}

#[command]
pub async fn open_file(path: String) -> Result<()> {
    in_background(move || PreviewService::open(&path)).await
}

#[command]
pub async fn get_disk_access() -> Result<DiskAccess> {
    Ok(FilesService::disk_access())
}

#[command]
pub async fn open_disk_access_settings() -> Result<()> {
    FilesService::open_disk_access_settings()
}

#[command]
pub async fn open_app_settings() -> Result<()> {
    FilesService::open_app_settings()
}

/// How much the computer's Trash or Recycle Bin holds, or nothing when that cannot be read.
#[command]
pub async fn get_system_trash_size() -> Result<Option<u64>> {
    in_background(|| Ok(trash_bin::system_trash_bytes())).await
}

#[command]
pub async fn open_system_trash() -> Result<()> {
    trash_bin::open_system_trash()
}

/// Newest first. Always empty on computers, which have a system Trash.
#[command]
pub async fn get_app_trash() -> Result<Vec<TrashItem>> {
    in_background(|| {
        let mut items: Vec<TrashItem> = app_trashes().iter().flat_map(|trash| trash.list()).collect();
        items.sort_by_key(|item| std::cmp::Reverse(item.trashed_at));
        Ok(items)
    })
    .await
}

#[command]
pub async fn restore_app_trash(id: String) -> Result<()> {
    in_background(move || {
        for trash in app_trashes() {
            if trash.restore(&id)? {
                return Ok(());
            }
        }
        Err(AppError::NotFound("This item is no longer in the trash".into()))
    })
    .await
}

/// Deletes the given items for good, or everything without `ids`. Returns how many were deleted.
#[command]
pub async fn delete_app_trash(ids: Option<Vec<String>>) -> Result<usize> {
    in_background(move || {
        let mut deleted = 0;
        for trash in app_trashes() {
            deleted += trash.delete(ids.as_deref())?;
        }
        Ok(deleted)
    })
    .await
}

async fn in_background<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|e| AppError::System(format!("File task failed: {}", e)))?
}
