//! Where the person's own files are.

use std::path::{Path, PathBuf};

/// The home folder. On Windows some tools set HOME to a path only they understand, so the
/// system's own variable goes first there.
pub fn home_dir() -> Option<PathBuf> {
    let names = if cfg!(windows) { ["USERPROFILE", "HOME"] } else { ["HOME", "USERPROFILE"] };
    names
        .iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .find(|dir| dir.is_absolute())
}

/// Joins with the separators of this system, so the result matches the paths a scan stores.
pub fn join(base: &Path, inside: &str) -> PathBuf {
    let mut path = base.to_path_buf();
    path.extend(inside.split('/'));
    path
}

/// What the system calls the place deleted files go to.
pub const BIN: &str = if cfg!(windows) { "Recycle Bin" } else { "Trash" };

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn joins_with_one_kind_of_separator() {
        let joined = join(Path::new("base"), ".cargo/registry/cache");
        assert_eq!(joined, Path::new("base").join(".cargo").join("registry").join("cache"));
        if cfg!(windows) {
            assert!(!joined.to_string_lossy().contains('/'));
        }
    }

    #[test]
    fn finds_an_absolute_home() {
        assert!(home_dir().is_some_and(|home| home.is_absolute()));
    }
}
