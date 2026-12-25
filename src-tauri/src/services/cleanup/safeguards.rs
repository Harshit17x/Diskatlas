use std::path::{Path, PathBuf};

/// Inspects whether a path targets an essential operating system, boot, driver,
/// or recovery component that must NEVER be modified or deleted.
pub fn is_system_critical_path(path: &Path) -> (bool, Option<&'static str>) {
    // 0. Pre-resolve relative traversal (..)
    let path_str = path.to_string_lossy();
    let has_parent_dir = path_str.contains("..") || path.components().any(|c| c == std::path::Component::ParentDir);

    let normalized = if has_parent_dir {
        // Cross-platform normalization for relative traversal sequences
        let mut clean = Vec::new();
        let parts: Vec<&str> = path_str.split(&['/', '\\'][..]).collect();
        for part in parts {
            if part.is_empty() || part == "." {
                continue;
            } else if part == ".." {
                clean.pop();
            } else {
                clean.push(part);
            }
        }
        let sep = if path_str.contains('\\') { "\\" } else { "/" };
        let prefix = if path_str.starts_with('/') { "/" } else { "" };
        let joined = format!("{}{}", prefix, clean.join(sep));
        PathBuf::from(joined)
    } else {
        path.to_path_buf()
    };

    let (crit, reason) = check_path_against_rules(path);
    if crit {
        return (crit, reason);
    }
    if normalized != path {
        let (norm_crit, norm_reason) = check_path_against_rules(&normalized);
        if norm_crit {
            return (norm_crit, norm_reason);
        }
    }

    // Resolve symlinks (on existing path or existing ancestor) so a symlinked parent
    // cannot smuggle a critical OS path under an innocent prefix.
    if let Some(canonical) = canonicalize_with_ancestor(&normalized) {
        let (canon_crit, canon_reason) = check_path_against_rules(&canonical);
        if canon_crit {
            return (canon_crit, canon_reason);
        }
    }
    (false, None)
}

fn canonicalize_with_ancestor(path: &Path) -> Option<PathBuf> {
    if let Ok(canon) = std::fs::canonicalize(path) {
        return Some(canon);
    }
    let mut suffix: Vec<std::ffi::OsString> = Vec::new();
    let mut cur = Some(path);
    while let Some(p) = cur {
        if let Ok(canon_parent) = std::fs::canonicalize(p) {
            let mut full = canon_parent;
            for part in suffix.into_iter().rev() {
                full.push(part);
            }
            return Some(full);
        }
        if let Some(name) = p.file_name() {
            suffix.push(name.to_os_string());
        } else {
            break;
        }
        cur = p.parent();
    }
    None
}

/// Folders that hold a user's data or credentials. The folders themselves may never be
/// deleted, only individual items inside them.
const PROTECTED_HOME_FOLDERS: &[&str] = &[
    "desktop", "documents", "downloads", "library", "pictures", "movies", "videos", "music",
    "public", "applications", "appdata", "onedrive", "dropbox", ".config", ".local",
    "library/application support", "library/containers", "library/group containers",
    "library/preferences", "library/mobile documents", "library/cloudstorage",
    "appdata/local", "appdata/roaming", "appdata/locallow",
];

/// Credential stores: neither the folder nor anything inside it may be deleted.
const PROTECTED_HOME_SECRETS: &[&str] = &[
    ".ssh", ".gnupg", ".aws", ".kube", "library/keychains",
    "library/application support/com.diskatlas.app",
];

/// Top-level containers whose contents may be cleaned but which must survive themselves.
const PROTECTED_CONTAINERS: &[&str] = &[
    "/library/application support", "/library/caches", "/opt/homebrew", "/private/tmp",
    "/private/var/folders", "/private/var/tmp", "/private/var/log", "/users/shared",
    "/var/log", "/var/tmp", "/var/lib", "/var/cache",
];

/// Folders every Android phone has. Apps expect them, so only items inside them may be removed.
const PROTECTED_ANDROID_FOLDERS: &[&str] = &[
    "alarms", "android", "audiobooks", "dcim", "documents", "download", "movies", "music",
    "notifications", "pictures", "podcasts", "recordings", "ringtones", "dcim/camera",
    "android/data", "android/media", "android/obb",
];

/// On Android only shared storage can hold things worth cleaning up.
fn check_android_storage(path: &Path) -> Option<&'static str> {
    let lower = path.to_string_lossy().to_lowercase();
    let parts: Vec<&str> = lower.split('/').filter(|p| !p.is_empty() && *p != ".").collect();
    let inside = match parts.as_slice() {
        ["storage", "emulated", _user, inside @ ..] => inside,
        ["storage", "emulated" | "self", ..] => &[],
        ["storage", _card, inside @ ..] => inside,
        _ => return Some("Only shared storage can be cleaned"),
    };
    if inside.is_empty() {
        return Some("The storage itself cannot be deleted");
    }
    if inside[0] == ".diskatlastrash" {
        return Some("DiskAtlas's own trash is emptied in the Cleanup Center");
    }
    PROTECTED_ANDROID_FOLDERS
        .contains(&inside.join("/").as_str())
        .then_some("Standard folder cannot be deleted; select items inside it instead")
}

/// Protects home folders, their standard subfolders, mounted volumes and every top-level
/// directory. These are matched exactly, so ordinary files deeper down stay cleanable.
fn check_user_data_roots(path: &Path) -> Option<&'static str> {
    let unified = path.to_string_lossy().replace('\\', "/").to_lowercase();
    // Drop a drive letter so `C:/Users/x` and `/Users/x` share the same rules.
    let (is_windows, rooted) = match unified.as_bytes() {
        [drive, b':', ..] if drive.is_ascii_alphabetic() => (true, &unified[2..]),
        _ => (false, unified.as_str()),
    };
    if !rooted.starts_with('/') {
        return Some("Only absolute paths can be cleaned");
    }
    let parts: Vec<&str> = rooted.split('/').filter(|p| !p.is_empty() && *p != ".").collect();

    if let ["users" | "home", _user, rest @ ..] = parts.as_slice() {
        let inside = rest.join("/");
        if inside.is_empty() {
            return Some("User home folder cannot be deleted");
        }
        if PROTECTED_HOME_FOLDERS.contains(&inside.as_str()) {
            return Some("Standard user folder cannot be deleted; select items inside it instead");
        }
        if PROTECTED_HOME_SECRETS
            .iter()
            .any(|s| inside == *s || inside.starts_with(&format!("{}/", s)))
        {
            return Some("Credentials, keys and DiskAtlas data are protected");
        }
    }

    if is_windows {
        let system_folder = matches!(
            parts.as_slice(),
            [] | ["users" | "windows" | "program files" | "program files (x86)" | "programdata"]
        );
        return system_folder.then_some("Top-level system folder cannot be deleted");
    }

    if parts.len() <= 1 {
        return Some("Top-level system folder cannot be deleted");
    }
    if parts.len() == 2 && matches!(parts[0], "volumes" | "mnt") {
        return Some("Mounted volume root cannot be deleted");
    }
    if matches!(parts.as_slice(), ["private", "etc", ..] | ["boot" | "lib" | "lib64" | "root", ..]) {
        return Some("Protected operating system configuration");
    }
    let joined = format!("/{}", parts.join("/"));
    PROTECTED_CONTAINERS
        .contains(&joined.as_str())
        .then_some("Shared system folder cannot be deleted; select items inside it instead")
}

fn check_path_against_rules(path: &Path) -> (bool, Option<&'static str>) {
    if cfg!(target_os = "android") {
        if let Some(reason) = check_android_storage(path) {
            return (true, Some(reason));
        }
    }
    if let Some(reason) = check_user_data_roots(path) {
        return (true, Some(reason));
    }

    let path_str = path.to_string_lossy();
    let lower = path_str.to_lowercase().replace('/', "\\");

    // 1. Filesystem & Drive roots
    if lower == "c:\\" || lower == "c:" || lower == "\\" || lower == "/" {
        return (true, Some("Root drive / filesystem root cannot be deleted"));
    }
    if lower.len() <= 3 && lower.ends_with(":\\") {
        return (true, Some("Volume drive root cannot be deleted"));
    }

    // 2. Windows Boot Files & Loaders
    let boot_files = [
        "bootmgr",
        "boot.ini",
        "bcd",
        "bootmgfw.efi",
        "ntoskrnl.exe",
        "hal.dll",
        "winload.exe",
        "winload.efi",
        "bootstat.dat",
        "memtest.exe",
    ];
    for bf in boot_files {
        if lower.ends_with(&format!("\\{}", bf)) || lower.ends_with(&format!("/{}", bf)) {
            return (true, Some("Critical Windows boot loader or kernel component"));
        }
    }

    // 3. Windows Kernel Memory, Hibernation & Swap Files
    let swap_files = [
        "pagefile.sys",
        "hiberfil.sys",
        "swapfile.sys",
        "dumpstack.log",
        "memory.dmp",
    ];
    for sf in swap_files {
        if lower.ends_with(&format!("\\{}", sf)) || lower.ends_with(&format!("/{}", sf)) {
            return (true, Some("Active operating system memory, page, or hibernation image"));
        }
    }

    // 4. Windows Core OS & Driver Directories
    if lower.contains("\\windows\\system32\\drivers") {
        return (true, Some("Critical hardware driver subsystem directory"));
    }
    if lower.ends_with(".sys") && lower.contains("\\windows\\") {
        return (true, Some("Operating system kernel driver file (.sys)"));
    }
    if lower.contains("\\windows\\winsxs") {
        return (true, Some("Windows Component Store (WinSxS) side-by-side assembly"));
    }
    if lower.contains("\\windows\\servicing") {
        return (true, Some("Windows Update & Servicing infrastructure"));
    }
    if lower == "c:\\windows" || lower == "c:\\windows\\" || lower == "\\windows" {
        return (true, Some("Windows operating system root directory"));
    }
    if lower == "c:\\windows\\system32" || lower == "c:\\windows\\system32\\" {
        return (true, Some("Windows System32 core execution environment"));
    }
    if lower == "c:\\windows\\syswow64" || lower == "c:\\windows\\syswow64\\" {
        return (true, Some("Windows SysWOW64 32-bit execution subsystem"));
    }

    // 5. Recovery & Volume Infrastructure
    if lower.contains("\\system volume information") || lower.contains("/system volume information") {
        return (true, Some("System Volume Information containing VSS restore points"));
    }
    if lower.contains("\\recovery\\") || lower.ends_with("winre.wim") {
        return (true, Some("Windows Recovery Environment (WinRE)"));
    }
    if lower == "c:\\$recycle.bin" || lower == "c:\\$recycle.bin\\" {
        return (true, Some("Volume Recycle Bin root"));
    }

    // 6. Unix / macOS Critical System Directories
    let unix_critical_roots = [
        "/system",
        "/system/library",
        "/usr",
        "/usr/bin",
        "/usr/sbin",
        "/bin",
        "/sbin",
        "/etc",
        "/dev",
        "/proc",
        "/sys",
        "/private/var/db",
        "/private/var/root",
        "/private/var/audit",
        "/private/var/vm",
        "/library/extensions",
        "/library/apple",
    ];
    let normalized_unix = path_str.replace('\\', "/").to_lowercase();
    if normalized_unix == "/private/var" || normalized_unix == "/private/var/" {
        return (true, Some("Protected Unix / macOS core operating system path"));
    }
    for ucr in unix_critical_roots {
        if normalized_unix == ucr || normalized_unix == format!("{}/", ucr) || normalized_unix.starts_with(&format!("{}/", ucr)) {
            return (true, Some("Protected Unix / macOS core operating system path"));
        }
    }

    (false, None)
}

/// Detects whether a path resides inside a known cloud storage synchronized folder
/// (e.g. OneDrive, Google Drive, Dropbox, iCloud) where deletions propagate across devices.
pub fn detect_cloud_sync(path: &Path) -> (bool, Option<String>) {
    let path_str = path.to_string_lossy();
    let lower = path_str.to_lowercase();

    if lower.contains("onedrive") || lower.contains("skydrive") {
        return (
            true,
            Some("Item is in a OneDrive folder. Deleting this will propagate deletion to your cloud storage and synchronized devices.".to_string())
        );
    }
    if lower.contains("google drive") || lower.contains("googledrive") {
        return (
            true,
            Some("Item is in a Google Drive folder. Deleting this will sync deletion to Google Drive and other synced clients.".to_string())
        );
    }
    if lower.contains("dropbox") {
        return (
            true,
            Some("Item is in a Dropbox folder. Deleting will immediately update cloud storage and remove it from linked devices.".to_string())
        );
    }
    if lower.contains("icloud") || lower.contains("mobile documents") || lower.contains("com~apple~clouddocs") {
        return (
            true,
            Some("Item is stored in iCloud Drive. Deletion will be synchronized to all Apple devices using this account.".to_string())
        );
    }
    if lower.contains("nextcloud") {
        return (
            true,
            Some("Item is synchronized via Nextcloud. Deleting will propagate to your private cloud storage.".to_string())
        );
    }
    if lower.contains("box sync") || lower.contains("box\\") || lower.contains("box/") {
        return (
            true,
            Some("Item is inside a Box folder. Deleting will propagate to your Box enterprise storage.".to_string())
        );
    }

    (false, None)
}

/// Validates that a path is well-formed, safe, and not targeting protected system components.
pub fn validate_path_safety(path_str: &str) -> std::result::Result<PathBuf, String> {
    if path_str.trim().is_empty() {
        return Err("Path string cannot be empty".to_string());
    }

    let path = PathBuf::from(path_str);
    if path.components().any(|c| c == std::path::Component::ParentDir) {
        return Err("Blocked by security safeguards: Relative path traversal (..) is not permitted".to_string());
    }

    let (is_critical, reason) = is_system_critical_path(&path);
    if is_critical {
        return Err(format!(
            "Blocked by security safeguards: {}",
            reason.unwrap_or("Protected operating system or boot component")
        ));
    }

    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_system_critical_path_detection() {
        // Windows system directories and drivers
        assert!(is_system_critical_path(Path::new("C:\\Windows")).0);
        assert!(is_system_critical_path(Path::new("C:\\Windows\\System32")).0);
        assert!(is_system_critical_path(Path::new("C:\\Windows\\System32\\drivers\\ntfs.sys")).0);
        assert!(is_system_critical_path(Path::new("C:\\bootmgr")).0);
        assert!(is_system_critical_path(Path::new("C:\\pagefile.sys")).0);
        assert!(is_system_critical_path(Path::new("C:\\System Volume Information")).0);
        assert!(is_system_critical_path(Path::new("C:\\Windows\\WinSxS\\manifest.xml")).0);
        assert!(is_system_critical_path(Path::new("C:\\")).0);

        // Unix / macOS system paths
        assert!(is_system_critical_path(Path::new("/System")).0);
        assert!(is_system_critical_path(Path::new("/System/Library/Extensions/AppleKext.kext")).0);
        assert!(is_system_critical_path(Path::new("/usr/bin")).0);
        assert!(is_system_critical_path(Path::new("/usr/bin/bash")).0);
        assert!(is_system_critical_path(Path::new("/bin/sh")).0);
        assert!(is_system_critical_path(Path::new("/etc/hosts")).0);
        assert!(is_system_critical_path(Path::new("/")).0);

        // Traversal attempts targeting critical paths must be blocked
        assert!(is_system_critical_path(Path::new("/Users/user/../../System")).0);
        assert!(is_system_critical_path(Path::new("/Users/user/../../System/Library")).0);
        assert!(is_system_critical_path(Path::new("C:\\Users\\user\\..\\..\\Windows\\System32")).0);
        assert!(validate_path_safety("/Users/user/../../System").is_err());

        // Safe user paths (should NOT be marked critical)
        assert!(!is_system_critical_path(Path::new("C:\\Users\\User\\Downloads\\old_installer.exe")).0);
        assert!(!is_system_critical_path(Path::new("C:\\Projects\\node_modules")).0);
        assert!(!is_system_critical_path(Path::new("/Users/user/Desktop/test_project/target")).0);
        assert!(!is_system_critical_path(Path::new("/tmp/synthetic_test_file.log")).0);
    }

    #[test]
    fn test_user_data_and_top_level_folders_are_protected() {
        for blocked in [
            "/Users", "/Users/alex", "/Users/alex/", "/Users/alex/Documents", "/Users/alex/Desktop/",
            "/Users/alex/Library", "/Users/alex/Library/Keychains/login.keychain-db",
            "/Users/alex/.ssh", "/Users/alex/.ssh/id_ed25519", "/USERS/ALEX/DOCUMENTS",
            "/Applications", "/Library", "/opt", "/opt/homebrew", "/private/etc/hosts",
            "/Volumes/Backup", "/home/alex", "/var", "relative/path",
            "C:\\Users", "C:\\Users\\Alex", "C:\\Users\\Alex\\Documents", "D:\\Users\\Alex\\.ssh\\id_rsa",
            "C:\\Program Files", "D:\\",
        ] {
            assert!(validate_path_safety(blocked).is_err(), "{blocked} must be protected");
        }
        for allowed in [
            "/Users/alex/Documents/old.zip", "/Users/alex/Library/Caches/com.example.app",
            "/Users/alex/Library/Developer/Xcode/DerivedData", "/Users/alex/code/app/node_modules",
            "/Users/alex/.npm/_cacache", "/Applications/Example.app", "/Volumes/Backup/old.iso",
            "C:\\Users\\Alex\\Downloads\\setup.exe", "C:\\Projects\\app\\target",
        ] {
            assert_eq!(validate_path_safety(allowed).err(), None, "{allowed} must stay cleanable");
        }
    }

    #[test]
    fn test_android_storage_rules() {
        for blocked in [
            "/", "/data/app/x", "/system/app", "/storage", "/storage/emulated", "/storage/emulated/0",
            "/storage/emulated/0/", "/storage/emulated/0/DCIM", "/storage/emulated/0/dcim/Camera",
            "/storage/emulated/0/Download/", "/storage/emulated/0/Android/media",
            "/storage/emulated/0/.DiskAtlasTrash/x", "/storage/1A2B-3C4D", "/storage/1A2B-3C4D/DCIM",
            "/storage/self/primary",
        ] {
            assert!(check_android_storage(Path::new(blocked)).is_some(), "{blocked} must be protected");
        }
        for allowed in [
            "/storage/emulated/0/Download/setup.apk", "/storage/emulated/0/DCIM/Camera/a.mp4",
            "/storage/emulated/0/MyApp", "/storage/emulated/0/Android/media/com.whatsapp/WhatsApp/x.mp4",
            "/storage/1A2B-3C4D/old.iso",
        ] {
            assert_eq!(check_android_storage(Path::new(allowed)), None, "{allowed} must stay cleanable");
            assert_eq!(validate_path_safety(allowed).err(), None, "{allowed} must stay cleanable");
        }
    }

    #[test]
    fn test_symlink_to_home_folder_is_protected() {
        #[cfg(unix)]
        {
            let dir = std::env::temp_dir().join(format!("diskatlas_guard_{}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            let link = dir.join("innocent");
            let _ = std::fs::remove_file(&link);
            std::os::unix::fs::symlink("/Library", &link).unwrap();
            assert!(validate_path_safety(&link.to_string_lossy()).is_err());
            std::fs::remove_dir_all(&dir).unwrap();
        }
    }

    #[test]
    fn test_cloud_sync_detection() {
        let (is_cloud, warning) = detect_cloud_sync(Path::new("C:\\Users\\User\\OneDrive\\Documents\\large_file.zip"));
        assert!(is_cloud);
        assert!(warning.unwrap().contains("OneDrive"));

        let (is_cloud_db, _) = detect_cloud_sync(Path::new("/Users/user/Dropbox/Shared/archive.tar.gz"));
        assert!(is_cloud_db);

        let (is_cloud_gdrive, _) = detect_cloud_sync(Path::new("D:\\Google Drive\\Backups\\archive.bak"));
        assert!(is_cloud_gdrive);

        let (is_not_cloud, _) = detect_cloud_sync(Path::new("C:\\Users\\User\\Downloads\\local_file.iso"));
        assert!(!is_not_cloud);
    }
}
