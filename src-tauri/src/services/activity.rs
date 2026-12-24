//! Tells macOS that the person is waiting for work, so it does not slow the app down when its
//! window is covered (App Nap) and does not let the Mac fall asleep halfway.

/// Lasts until dropped. Does nothing on other systems.
#[must_use]
pub struct UserActivity {
    #[cfg(target_os = "macos")]
    token: objc2::rc::Retained<objc2::runtime::ProtocolObject<dyn objc2::runtime::NSObjectProtocol>>,
}

impl UserActivity {
    pub fn begin(_reason: &str) -> Self {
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
