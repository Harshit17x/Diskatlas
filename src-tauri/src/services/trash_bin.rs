//! Moves files and folders to the Trash.
//!
//! Computers have a system Trash. Phones have none that apps can use for every file, so DiskAtlas
//! keeps its own there: a hidden folder at the top of each storage, whose items can be put back or
//! deleted.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::{AppError, Result};
use crate::models::files::TrashItem;
use crate::services::scanner::fast_walker::measure_dir_parallel;

/// Scans leave this folder out.
pub const FOLDER: &str = ".DiskAtlasTrash";
const INFO_FILE: &str = "info.json";
const CONTENT_FOLDER: &str = "content";

/// Written beside each item, so it can be put back.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TrashInfo {
    original_path: PathBuf,
    size_bytes: u64,
    trashed_at: i64,
}

#[cfg(desktop)]
pub fn move_to_trash(path: &Path) -> std::result::Result<(), String> {
    #[cfg(windows)]
    if !crate::services::windows::has_recycle_bin(path) {
        return Err("This drive has no Recycle Bin, so the item could only be deleted for good".into());
    }
    let result = trash::delete(path);
    // Finder does it when it can, because only then its Put Back works. It cannot when the person
    // did not let DiskAtlas control Finder.
    #[cfg(target_os = "macos")]
    if result.is_err() && path.symlink_metadata().is_ok() {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        let mut context = trash::TrashContext::new();
        context.set_delete_method(DeleteMethod::NsFileManager);
        return context.delete(path).map_err(|e| e.to_string());
    }
    result.map_err(|e| e.to_string())
}

#[cfg(mobile)]
pub fn move_to_trash(path: &Path) -> std::result::Result<(), String> {
    #[cfg(target_os = "android")]
    let storage = storage_root(path).ok_or("This item is not in shared storage")?;
    #[cfg(target_os = "ios")]
    let storage = crate::services::device::root_of(path).ok_or("This item is not in a folder you added")?;
    AppTrash::new(&storage).add(path).map_err(|e| e.to_string())
}

/// How much the computer's Trash holds. `None` when it cannot be read: macOS keeps it closed
/// without Full Disk Access. Always `None` on phones, which show DiskAtlas's own trash instead.
pub fn system_trash_bytes() -> Option<u64> {
    #[cfg(windows)]
    return crate::services::windows::recycle_bin_bytes();
    #[cfg(all(unix, desktop))]
    {
        let folder = system_trash_folder()?;
        fs::read_dir(&folder).ok()?;
        Some(measure_dir_parallel(&folder).size_bytes)
    }
    #[cfg(mobile)]
    None
}

pub fn open_system_trash() -> Result<()> {
    #[cfg(windows)]
    let (program, target) = ("explorer.exe", PathBuf::from("shell:RecycleBinFolder"));
    #[cfg(all(unix, desktop))]
    let (program, target) = (
        if cfg!(target_os = "macos") { "/usr/bin/open" } else { "xdg-open" },
        system_trash_folder().ok_or_else(|| AppError::NotFound("There is no Trash yet".into()))?,
    );
    #[cfg(desktop)]
    return crate::services::files::FilesService::launch(
        std::process::Command::new(program).arg(target),
        "Could not open the Trash",
    );
    #[cfg(mobile)]
    Err(AppError::System("The Trash is in the Cleanup Center".into()))
}

#[cfg(all(unix, desktop))]
fn system_trash_folder() -> Option<PathBuf> {
    let inside = if cfg!(target_os = "macos") { ".Trash" } else { ".local/share/Trash/files" };
    crate::services::home::home_dir().map(|home| home.join(inside)).filter(|folder| folder.is_dir())
}

/// The trash folders DiskAtlas keeps itself. None on computers.
pub fn app_trashes() -> Vec<AppTrash> {
    #[cfg(mobile)]
    return crate::services::device::volumes()
        .iter()
        .map(|volume| AppTrash::new(Path::new(&volume.path)))
        .collect();
    #[cfg(desktop)]
    Vec::new()
}

/// `/storage/emulated/0` for the phone's own storage, `/storage/1A2B-3C4D` for a memory card.
#[cfg(any(target_os = "android", test))]
fn storage_root(path: &Path) -> Option<PathBuf> {
    let parts: Vec<&str> = path.to_str()?.split('/').collect();
    let depth = match parts.as_slice() {
        ["", "storage", "emulated", _, _, ..] => 4,
        ["", "storage", "emulated" | "self", ..] => return None,
        ["", "storage", _, _, ..] => 3,
        _ => return None,
    };
    Some(PathBuf::from(parts[..depth].join("/")))
}

pub struct AppTrash {
    dir: PathBuf,
}

impl AppTrash {
    pub fn new(storage: &Path) -> Self {
        Self { dir: storage.join(FOLDER) }
    }

    /// Moving within one storage is a rename, so it is instant and needs no extra space.
    pub fn add(&self, path: &Path) -> std::io::Result<()> {
        let name = path.file_name().ok_or(std::io::ErrorKind::InvalidInput)?;
        let meta = path.symlink_metadata()?;
        let info = TrashInfo {
            original_path: path.to_path_buf(),
            size_bytes: if meta.is_dir() { measure_dir_parallel(path).size_bytes } else { meta.len() },
            trashed_at: SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64),
        };

        let entry = self.dir.join(Uuid::new_v4().to_string());
        let content = entry.join(CONTENT_FOLDER);
        fs::create_dir_all(&content)?;
        // Keeps trashed photos and music out of gallery and music apps.
        fs::write(self.dir.join(".nomedia"), "")?;
        let moved = serde_json::to_vec(&info)
            .map_err(std::io::Error::from)
            .and_then(|json| fs::write(entry.join(INFO_FILE), json))
            .and_then(|_| fs::rename(path, content.join(name)));
        if moved.is_err() {
            // Holds nothing but the note: `remove_dir` refuses to delete a folder with content.
            let _ = fs::remove_file(entry.join(INFO_FILE));
            let _ = fs::remove_dir(&content);
            let _ = fs::remove_dir(&entry);
        }
        moved
    }

    fn entries(&self) -> Vec<(PathBuf, PathBuf, TrashItem)> {
        let Ok(dirs) = fs::read_dir(&self.dir) else {
            return Vec::new();
        };
        dirs.flatten()
            .filter_map(|dir| {
                let entry = dir.path();
                let info: TrashInfo =
                    serde_json::from_slice(&fs::read(entry.join(INFO_FILE)).ok()?).ok()?;
                let content = fs::read_dir(entry.join(CONTENT_FOLDER)).ok()?.flatten().next()?;
                let item = TrashItem {
                    id: dir.file_name().to_string_lossy().into_owned(),
                    name: content.file_name().to_string_lossy().into_owned(),
                    original_path: info.original_path.to_string_lossy().into_owned(),
                    size_bytes: info.size_bytes,
                    trashed_at: info.trashed_at,
                    is_directory: content.file_type().is_ok_and(|t| t.is_dir()),
                    content_path: content.path().to_string_lossy().into_owned(),
                };
                Some((entry, content.path(), item))
            })
            .collect()
    }

    pub fn list(&self) -> Vec<TrashItem> {
        self.entries().into_iter().map(|(_, _, item)| item).collect()
    }

    /// Puts an item back where it was. Returns false when this trash does not hold it.
    pub fn restore(&self, id: &str) -> Result<bool> {
        let Some((entry, content, item)) = self.entries().into_iter().find(|(_, _, i)| i.id == id)
        else {
            return Ok(false);
        };
        let target = Path::new(&item.original_path);
        if target.symlink_metadata().is_ok() {
            return Err(AppError::ValidationFailed(format!(
                "Another file is already at {}. Move or rename it, then try again.",
                item.original_path
            )));
        }
        let put_back = || {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::rename(&content, target)
        };
        put_back().map_err(|source| AppError::Io { path: item.original_path.clone(), source })?;
        let _ = fs::remove_dir_all(entry);
        Ok(true)
    }

    /// Deletes the items with these ids for good, or everything. Returns how many were deleted.
    pub fn delete(&self, ids: Option<&[String]>) -> Result<usize> {
        let mut deleted = 0;
        for (entry, _, item) in self.entries() {
            if ids.is_some_and(|ids| !ids.contains(&item.id)) {
                continue;
            }
            fs::remove_dir_all(&entry)
                .map_err(|source| AppError::Io { path: item.original_path, source })?;
            deleted += 1;
        }
        Ok(deleted)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Storage(PathBuf);
    impl Storage {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("diskatlas_trash_{}", Uuid::new_v4()));
            fs::create_dir_all(dir.join("Download/album")).unwrap();
            fs::write(dir.join("Download/setup.apk"), [1; 700]).unwrap();
            fs::write(dir.join("Download/album/a.jpg"), [2; 900]).unwrap();
            Self(dir)
        }
    }
    impl Drop for Storage {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn trashed_items_can_be_put_back_or_deleted() {
        let storage = Storage::new();
        let trash = AppTrash::new(&storage.0);
        let (apk, album) = (storage.0.join("Download/setup.apk"), storage.0.join("Download/album"));
        assert!(trash.list().is_empty());
        trash.add(&apk).unwrap();
        trash.add(&album).unwrap();
        assert!(!apk.exists() && !album.exists());

        let items = trash.list();
        assert_eq!(items.len(), 2);
        let folder = items.iter().find(|i| i.name == "album").unwrap();
        let file = items.iter().find(|i| i.name == "setup.apk").unwrap();
        assert!(folder.is_directory && !file.is_directory);
        assert_eq!(file.size_bytes, 700);
        assert_eq!(file.original_path, apk.to_string_lossy());

        // The folder it came from may be gone by now.
        fs::remove_dir_all(storage.0.join("Download")).unwrap();
        assert!(trash.restore(&folder.id).unwrap());
        assert_eq!(fs::read(album.join("a.jpg")).unwrap().len(), 900);
        assert!(!trash.restore(&folder.id).unwrap());

        assert_eq!(trash.delete(Some(&["other".into()])).unwrap(), 0);
        assert_eq!(trash.delete(None).unwrap(), 1);
        assert!(trash.list().is_empty() && !apk.exists());
    }

    #[test]
    fn restoring_never_overwrites() {
        let storage = Storage::new();
        let trash = AppTrash::new(&storage.0);
        let apk = storage.0.join("Download/setup.apk");
        trash.add(&apk).unwrap();
        fs::write(&apk, "newer").unwrap();
        let id = trash.list()[0].id.clone();
        assert!(trash.restore(&id).is_err());
        assert_eq!(fs::read(&apk).unwrap(), b"newer");
        assert_eq!(trash.list().len(), 1);
    }

    #[test]
    fn a_failed_move_leaves_nothing_behind() {
        let storage = Storage::new();
        let trash = AppTrash::new(&storage.0);
        assert!(trash.add(&storage.0.join("Download/missing")).is_err());
        assert!(trash.add(&storage.0).is_err());
        assert!(trash.list().is_empty());
        assert!(storage.0.join("Download/setup.apk").exists());
    }

    #[test]
    fn storage_roots() {
        let root = |p: &str| storage_root(Path::new(p)).map(|r| r.to_string_lossy().into_owned());
        assert_eq!(root("/storage/emulated/0/Download/a").as_deref(), Some("/storage/emulated/0"));
        assert_eq!(root("/storage/1A2B-3C4D/a").as_deref(), Some("/storage/1A2B-3C4D"));
        for outside in ["/storage/emulated/0", "/storage/emulated", "/storage/1A2B-3C4D", "/data/app/x", "/"] {
            assert_eq!(root(outside), None, "{outside}");
        }
    }
}
