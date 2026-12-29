use tauri::command;
use crate::error::Result;
use crate::models::system::SystemInfo;
use crate::services::system_inspector::SystemInspector;

#[command]
pub async fn get_system_info() -> Result<SystemInfo> {
    Ok(SystemInspector::inspect())
}

/// Colours the bars a phone draws around the page. `automatic` follows the system. Does nothing
/// on computers.
#[command]
pub async fn set_dark_bars(dark: bool, automatic: Option<bool>) -> Result<()> {
    #[cfg(mobile)]
    crate::services::device::set_dark_bars(dark, automatic.unwrap_or(false))?;
    let _ = (dark, automatic);
    Ok(())
}

/// What Android's back button does on the first screen. A running scan goes on.
#[command]
pub async fn leave_app() -> Result<()> {
    #[cfg(target_os = "android")]
    crate::services::device::leave()?;
    Ok(())
}
