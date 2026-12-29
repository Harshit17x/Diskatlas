//! iPhone only: the folders the person added, and the photo library. Other systems let the app see
//! files directly, so the interface does not offer these there.

use tauri::command;

use crate::error::{AppError, Result};
use crate::models::files::PhotoLibrary;
#[cfg(target_os = "ios")]
use crate::services::device;

/// Calls to the phone wait for an answer, so they get a thread of their own.
#[cfg(target_os = "ios")]
async fn on_iphone<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|e| AppError::System(format!("The iPhone task failed: {e}")))?
}

#[cfg(not(target_os = "ios"))]
fn iphone_only<T>() -> Result<T> {
    Err(AppError::System("Only the iPhone version can do this".into()))
}

/// Returns the id of the new storage, or nothing when the person changed their mind.
#[command]
pub async fn add_folder() -> Result<Option<String>> {
    #[cfg(target_os = "ios")]
    return on_iphone(device::add_folder).await;
    #[cfg(not(target_os = "ios"))]
    iphone_only()
}

/// Forgets a folder. Its files stay.
#[command]
pub async fn remove_folder(id: String) -> Result<()> {
    #[cfg(target_os = "ios")]
    return on_iphone(move || device::remove_folder(&id)).await;
    #[cfg(not(target_os = "ios"))]
    {
        let _ = id;
        iphone_only()
    }
}

#[command]
pub async fn get_photos() -> Result<PhotoLibrary> {
    #[cfg(target_os = "ios")]
    return on_iphone(device::photos).await;
    #[cfg(not(target_os = "ios"))]
    iphone_only()
}

/// A picture as a data address, or nothing when it is only in iCloud.
#[command]
pub async fn get_photo_thumbnail(id: String, pixels: u32) -> Result<Option<String>> {
    #[cfg(target_os = "ios")]
    return on_iphone(move || {
        let jpeg = device::photo_thumbnail(&id, pixels.clamp(64, 2048))?;
        Ok(jpeg.map(|jpeg| format!("data:image/jpeg;base64,{jpeg}")))
    })
    .await;
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (id, pixels);
        iphone_only()
    }
}

/// iOS asks first. Deleted photos stay in Recently Deleted for 30 days.
#[command]
pub async fn delete_photos(ids: Vec<String>) -> Result<usize> {
    #[cfg(target_os = "ios")]
    return on_iphone(move || device::delete_photos(&ids)).await;
    #[cfg(not(target_os = "ios"))]
    {
        let _ = ids;
        iphone_only()
    }
}
