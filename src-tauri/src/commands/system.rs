use tauri::command;
use crate::error::Result;
use crate::models::system::SystemInfo;
use crate::services::system_inspector::SystemInspector;

#[command]
pub async fn get_system_info() -> Result<SystemInfo> {
    Ok(SystemInspector::inspect())
}

/// Colours the bars Android draws around the page. Does nothing on computers.
#[command]
pub async fn set_dark_bars(dark: bool) -> Result<()> {
    #[cfg(target_os = "android")]
    crate::services::android::set_dark_bars(dark)?;
    let _ = dark;
    Ok(())
}

/// What Android's back button does on the first screen. A running scan goes on.
#[command]
pub async fn leave_app() -> Result<()> {
    #[cfg(target_os = "android")]
    crate::services::android::leave()?;
    Ok(())
}
