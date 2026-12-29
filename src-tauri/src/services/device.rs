//! What only Android's own interface can tell or do. The other half is `DevicePlugin.kt`.
//!
//! Calls wait for the main thread, so never make them from it.

use std::sync::OnceLock;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::Wry;

use crate::error::{AppError, Result};

static DEVICE: OnceLock<PluginHandle<Wry>> = OnceLock::new();

pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new("device")
        .setup(|_app, api| {
            let _ = DEVICE.set(api.register_android_plugin("com.diskatlas.app", "DevicePlugin")?);
            Ok(())
        })
        .build()
}

fn call<T: DeserializeOwned>(command: &str, args: impl Serialize) -> Result<T> {
    DEVICE
        .get()
        .ok_or_else(|| AppError::System("Android is not ready yet".into()))?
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

/// The phone's shared storage, then memory cards and USB drives.
pub fn volumes() -> Vec<Volume> {
    #[derive(Deserialize)]
    struct Volumes {
        volumes: Vec<Volume>,
    }
    match call::<Volumes>("volumes", json!({})) {
        Ok(found) => found.volumes,
        Err(err) => {
            tracing::warn!("Could not list the storage: {err}");
            Vec::new()
        }
    }
}

/// Whether the person allowed "All files access".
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
pub fn open_folder(path: &std::path::Path) -> Result<()> {
    call::<serde_json::Value>("openFolder", json!({ "path": path })).map(|_| ())
}

/// Opens a file in the app the person uses for its type.
pub fn open_file(path: &std::path::Path) -> Result<()> {
    call::<serde_json::Value>("openFile", json!({ "path": path })).map(|_| ())
}

/// A JPEG of a picture, video or PDF as base64, or nothing when Android cannot make one.
pub fn thumbnail(path: &std::path::Path, pixels: u32) -> Result<Option<String>> {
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

pub fn set_dark_bars(dark: bool) -> Result<()> {
    call::<serde_json::Value>("darkBars", json!({ "on": dark })).map(|_| ())
}

pub fn leave() -> Result<()> {
    call::<serde_json::Value>("leave", json!({})).map(|_| ())
}
