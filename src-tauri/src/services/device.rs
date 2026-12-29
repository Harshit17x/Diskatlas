//! What only the phone's own interface can tell or do. The other half is `DevicePlugin.kt` on
//! Android and `DevicePlugin.swift` on iPhones.
//!
//! Calls wait for the main thread, so never make them from it.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::Wry;

use crate::error::{AppError, Result};

static DEVICE: OnceLock<PluginHandle<Wry>> = OnceLock::new();

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_device);

pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new("device")
        .setup(|_app, api| {
            #[cfg(target_os = "android")]
            let device = api.register_android_plugin("com.diskatlas.app", "DevicePlugin")?;
            #[cfg(target_os = "ios")]
            let device = api.register_ios_plugin(init_plugin_device)?;
            let _ = DEVICE.set(device);
            Ok(())
        })
        .build()
}

fn call<T: DeserializeOwned>(command: &str, args: impl Serialize) -> Result<T> {
    DEVICE
        .get()
        .ok_or_else(|| AppError::System("The phone is not ready yet".into()))?
        .run_mobile_plugin(command, args)
        .map_err(|e| AppError::System(e.to_string()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Volume {
    pub id: String,
    pub name: String,
    pub path: String,
    pub is_primary: bool,
    pub is_removable: bool,
    pub is_read_only: bool,
    pub total_bytes: u64,
    pub free_bytes: u64,
}

/// Where the listed storages are, so that checking many paths does not ask the phone each time.
static ROOTS: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

/// Android: the shared storage, then memory cards and USB drives. iPhone: the app's own folder,
/// then the folders the person added.
pub fn volumes() -> Vec<Volume> {
    #[derive(Deserialize)]
    struct Volumes {
        volumes: Vec<Volume>,
    }
    match call::<Volumes>("volumes", json!({})) {
        Ok(found) => {
            *ROOTS.lock().unwrap_or_else(|e| e.into_inner()) =
                found.volumes.iter().map(|volume| PathBuf::from(&volume.path)).collect();
            found.volumes
        }
        Err(err) => {
            tracing::warn!("Could not list the storage: {err}");
            Vec::new()
        }
    }
}

/// The storage that holds this path. The innermost, when one added folder is inside another.
pub fn root_of(path: &Path) -> Option<PathBuf> {
    let find = || {
        let roots = ROOTS.lock().unwrap_or_else(|e| e.into_inner());
        let holds = |root: &&PathBuf| path.starts_with(root) && path != root.as_path();
        roots.iter().filter(holds).max_by_key(|root| root.as_os_str().len()).cloned()
    };
    find().or_else(|| {
        volumes();
        find()
    })
}

/// Whether the person allowed "All files access".
#[cfg(target_os = "android")]
pub fn has_file_access() -> Result<bool> {
    #[derive(Deserialize)]
    struct Access {
        granted: bool,
    }
    call::<Access>("fileAccess", json!({})).map(|access| access.granted)
}

pub fn open_file_access_settings() -> Result<()> {
    call::<serde_json::Value>("openFileAccessSettings", json!({})).map(|_| ())
}

/// Shows a folder in the Files app.
pub fn open_folder(path: &Path) -> Result<()> {
    call::<serde_json::Value>("openFolder", json!({ "path": path })).map(|_| ())
}

/// Opens a file in the app the person uses for its type.
pub fn open_file(path: &Path) -> Result<()> {
    call::<serde_json::Value>("openFile", json!({ "path": path })).map(|_| ())
}

/// A JPEG of a picture, video or PDF as base64, or nothing when Android cannot make one.
pub fn thumbnail(path: &Path, pixels: u32) -> Result<Option<String>> {
    #[derive(Deserialize)]
    struct Picture {
        jpeg: Option<String>,
    }
    call::<Picture>("thumbnail", json!({ "path": path, "pixels": pixels })).map(|picture| picture.jpeg)
}

/// Android pauses apps when the screen turns off.
pub fn keep_screen_on(on: bool) {
    if let Err(err) = call::<serde_json::Value>("keepScreenOn", json!({ "on": on })) {
        tracing::warn!("Could not change the screen timeout: {err}");
    }
}

pub fn set_dark_bars(dark: bool, automatic: bool) -> Result<()> {
    call::<serde_json::Value>("darkBars", json!({ "on": dark, "automatic": automatic })).map(|_| ())
}

#[cfg(target_os = "android")]
pub fn leave() -> Result<()> {
    call::<serde_json::Value>("leave", json!({})).map(|_| ())
}

/// Asks for a folder. Returns its storage id, or nothing when the person closed the question.
#[cfg(target_os = "ios")]
pub fn add_folder() -> Result<Option<String>> {
    #[derive(Deserialize)]
    struct Added {
        id: Option<String>,
    }
    call::<Added>("addFolder", json!({})).map(|added| added.id)
}

#[cfg(target_os = "ios")]
pub fn remove_folder(id: &str) -> Result<()> {
    call::<serde_json::Value>("removeFolder", json!({ "id": id })).map(|_| ())
}

#[cfg(target_os = "ios")]
pub fn photos() -> Result<crate::models::files::PhotoLibrary> {
    call("photos", json!({}))
}

#[cfg(target_os = "ios")]
pub fn photo_thumbnail(id: &str, pixels: u32) -> Result<Option<String>> {
    #[derive(Deserialize)]
    struct Picture {
        jpeg: Option<String>,
    }
    call::<Picture>("photoThumbnail", json!({ "id": id, "pixels": pixels })).map(|picture| picture.jpeg)
}

/// Returns how many were deleted: none when the person said no.
#[cfg(target_os = "ios")]
pub fn delete_photos(ids: &[String]) -> Result<usize> {
    #[derive(Deserialize)]
    struct Deleted {
        deleted: usize,
    }
    call::<Deleted>("deletePhotos", json!({ "ids": ids })).map(|answer| answer.deleted)
}
