//! Tells the system that the person is waiting for work. macOS then does not slow the app down when
//! its window is covered (App Nap) and does not fall asleep halfway. Android keeps the screen on.

/// Lasts until dropped. Does nothing on other systems.
#[must_use]
pub struct UserActivity {
    #[cfg(target_os = "macos")]
    token: objc2::rc::Retained<objc2::runtime::ProtocolObject<dyn objc2::runtime::NSObjectProtocol>>,
}

/// Activities that are still running. The screen may turn off again after the last one.
#[cfg(target_os = "android")]
static RUNNING: std::sync::Mutex<usize> = std::sync::Mutex::new(0);

#[cfg(target_os = "android")]
fn count_activity(started: bool) {
    let mut running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
    *running = if started { *running + 1 } else { running.saturating_sub(1) };
    if *running == usize::from(started) {
        crate::services::android::keep_screen_on(started);
    }
}

#[cfg(target_os = "android")]
impl Drop for UserActivity {
    fn drop(&mut self) {
        count_activity(false);
    }
}

impl UserActivity {
    pub fn begin(_reason: &str) -> Self {
        #[cfg(target_os = "android")]
        count_activity(true);
        Self {
            #[cfg(target_os = "macos")]
            token: objc2_foundation::NSProcessInfo::processInfo().beginActivityWithOptions_reason(
                objc2_foundation::NSActivityOptions::UserInitiated,
                &objc2_foundation::NSString::from_str(_reason),
            ),
        }
    }

    /// Runs `work` as one activity.
    pub fn during<T>(reason: &str, work: impl FnOnce() -> T) -> T {
        let _activity = Self::begin(reason);
        work()
    }
}

#[cfg(target_os = "macos")]
impl Drop for UserActivity {
    fn drop(&mut self) {
        // SAFETY: the token comes from `beginActivityWithOptions_reason` and is ended once.
        unsafe { objc2_foundation::NSProcessInfo::processInfo().endActivity(&self.token) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn activities_can_overlap_and_return_the_result() {
        let outer = UserActivity::begin("outer");
        assert_eq!(UserActivity::during("inner", || 7), 7);
        drop(outer);
    }
}
