//! Finding, revealing and exporting what a scan recorded.

use std::fs::{File, OpenOptions};
use std::io::{BufWriter, ErrorKind, Write};
use std::path::{Path, PathBuf};
#[cfg(not(target_os = "android"))]
use std::process::Command;

use rusqlite::{params_from_iter, Connection};
use serde_json::json;

use crate::error::{AppError, Result};
use crate::models::files::{DiskAccess, ExportResult, SearchHit};
use crate::storage::{escape_like_pattern, resolve_session_id};

/// Folders smaller than this are left out of exports to keep them readable.
const EXPORT_MIN_FOLDER_BYTES: i64 = 1024 * 1024;
const MAX_SEARCH_HITS: u32 = 100;

pub struct FilesService;

impl FilesService {
    /// Finds folders and listed files whose name has every word of `query`, largest first.
    /// A query with a path separator is matched against the whole path instead.
    pub fn search(
        conn: &Connection,
        session_id: Option<&str>,
        query: &str,
        limit: u32,
    ) -> Result<Vec<SearchHit>> {
        let words: Vec<&str> = query.split_whitespace().collect();
        if words.is_empty() {
            return Ok(Vec::new());
        }
        let sid = resolve_session_id(conn, session_id)?;
        let column = if query.contains(['/', '\\']) { "path" } else { "name" };
        let conditions: String = (0..words.len())
            .map(|i| format!(" AND {column} LIKE ?{} ESCAPE '\\'", i + 2))
            .collect();
        // Every row has to be checked, so read the tables in order. Going through the size index
        // instead takes ten times longer when few names match.
        let sql = format!(
            "SELECT path, name, 1, total_size_bytes AS size, NULL FROM directories NOT INDEXED
             WHERE session_id = ?1{conditions}
             UNION ALL
             SELECT path, name, 0, size_bytes, category FROM files NOT INDEXED
             WHERE session_id = ?1{conditions}
             ORDER BY size DESC, path
             LIMIT {}",
            limit.clamp(1, MAX_SEARCH_HITS)
        );
        let values = std::iter::once(sid).chain(
            words.iter().map(|word| format!("%{}%", escape_like_pattern(word))),
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params_from_iter(values), |row| {
            Ok(SearchHit {
                path: row.get(0)?,
                name: row.get(1)?,
                is_directory: row.get(2)?,
                size_bytes: row.get::<_, i64>(3)?.max(0) as u64,
                category: row.get(4)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Shows a file or folder in Finder, File Explorer or the Linux file manager.
    pub fn reveal(path: &str) -> Result<()> {
        let target = Path::new(path);
        // An absolute path can never be read as a command-line option.
        if !target.is_absolute() {
            return Err(AppError::ValidationFailed("The path must be absolute".into()));
        }
        if let Err(source) = target.symlink_metadata() {
            return Err(if source.kind() == ErrorKind::NotFound {
                AppError::NotFound(format!("{path} is no longer there"))
            } else {
                AppError::Io { path: path.to_string(), source }
            });
        }

        #[cfg(target_os = "android")]
        return crate::services::android::open_folder(target.parent().unwrap_or(target));

        #[cfg(target_os = "macos")]
        let mut command = {
            let mut c = Command::new("/usr/bin/open");
            c.arg("-R").arg(target);
            c
        };
        #[cfg(target_os = "windows")]
        let mut command = {
            use std::os::windows::process::CommandExt;
            let mut c = Command::new("explorer.exe");
            // Explorer needs the quotes around the path only. Windows paths cannot hold quotes.
            c.raw_arg(format!("/select,\"{path}\""));
            c
        };
        #[cfg(all(unix, not(any(target_os = "macos", target_os = "android"))))]
        let mut command = {
            let mut c = Command::new("xdg-open");
            c.arg(target.parent().unwrap_or(target));
            c
        };

        #[cfg(not(target_os = "android"))]
        Self::launch(&mut command, "Could not open the file manager")
    }

    /// Whether macOS lets the app read protected folders, or Android the shared storage.
    pub fn disk_access() -> DiskAccess {
        #[cfg(target_os = "macos")]
        {
            // Only apps with Full Disk Access can list these folders. Others are refused at once,
            // without a question to the person.
            let Ok(home) = std::env::var("HOME") else {
                return DiskAccess::Unknown;
            };
            Self::probe_access(
                ["Library/Safari", "Library/Messages", "Library/Mail"]
                    .map(|folder| Path::new(&home).join(folder)),
            )
        }
        #[cfg(target_os = "android")]
        return match crate::services::android::has_file_access() {
            Ok(true) => DiskAccess::Full,
            Ok(false) => DiskAccess::Limited,
            Err(_) => DiskAccess::Unknown,
        };
        #[cfg(not(any(target_os = "macos", target_os = "android")))]
        DiskAccess::Unknown
    }

    /// The first folder that exists decides.
    #[cfg(target_os = "macos")]
    fn probe_access(folders: impl IntoIterator<Item = PathBuf>) -> DiskAccess {
        for folder in folders {
            match std::fs::read_dir(folder) {
                Ok(_) => return DiskAccess::Full,
                Err(err) if err.kind() == ErrorKind::PermissionDenied => return DiskAccess::Limited,
                Err(_) => continue,
            }
        }
        DiskAccess::Unknown
    }

    pub fn open_disk_access_settings() -> Result<()> {
        #[cfg(target_os = "macos")]
        {
            Self::launch(
                Command::new("/usr/bin/open")
                    .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles"),
                "Could not open System Settings",
            )
        }
        #[cfg(target_os = "android")]
        return crate::services::android::open_file_access_settings();
        #[cfg(not(any(target_os = "macos", target_os = "android")))]
        Err(AppError::System("This system has no such setting".into()))
    }

    /// Only Windows itself can remove a program cleanly: its installer also wrote to the registry.
    pub fn open_app_settings() -> Result<()> {
        #[cfg(windows)]
        return Self::launch(
            Command::new("explorer.exe").arg("ms-settings:appsfeatures"),
            "Could not open Settings",
        );
        #[cfg(not(windows))]
        Err(AppError::System("This system has no such setting".into()))
    }

    #[cfg(not(target_os = "android"))]
    fn launch(command: &mut Command, failure: &str) -> Result<()> {
        let mut child = command
            .spawn()
            .map_err(|err| AppError::System(format!("{failure}: {err}")))?;
        // Collect the exit status so finished helpers do not pile up.
        std::thread::spawn(move || child.wait());
        Ok(())
    }

    /// Writes the folders and listed files of a scan to a new file in `dir`.
    pub fn export(
        conn: &Connection,
        session_id: Option<&str>,
        format: &str,
        dir: &Path,
    ) -> Result<ExportResult> {
        if !matches!(format, "csv" | "json") {
            return Err(AppError::ValidationFailed(format!("Unknown export format '{format}'")));
        }
        let sid = resolve_session_id(conn, session_id)?;
        let (started_at, root_path, total_files, total_bytes): (String, String, i64, i64) = conn
            .query_row(
                "SELECT started_at, root_path, COALESCE(total_files, 0), COALESCE(total_bytes, 0)
                 FROM scan_sessions WHERE id = ?1",
                [&sid],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )?;
        let has_details: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM directories WHERE session_id = ?1)",
            [&sid],
            |r| r.get(0),
        )?;
        if !has_details {
            return Err(AppError::NotFound(
                "Only totals are kept for this scan. Export the latest scan instead.".into(),
            ));
        }

        let day = started_at.get(..10).unwrap_or("scan");
        let (path, file) = Self::create_new(dir, &format!("DiskAtlas {day}"), format)?;
        let written = Self::write_export(
            conn, &sid, format, BufWriter::new(file), &started_at, &root_path, total_files, total_bytes,
        );
        match written {
            Ok((folders, files)) => Ok(ExportResult {
                path: path.to_string_lossy().into_owned(),
                folders,
                files,
            }),
            Err(err) => {
                // Do not leave half a file behind.
                let _ = std::fs::remove_file(&path);
                Err(err)
            }
        }
    }

    /// Creates `name.ext`, or `name 2.ext` and so on. Never replaces a file.
    fn create_new(dir: &Path, name: &str, ext: &str) -> Result<(PathBuf, File)> {
        for n in 1..1000 {
            let suffix = if n == 1 { String::new() } else { format!(" {n}") };
            let path = dir.join(format!("{name}{suffix}.{ext}"));
            match OpenOptions::new().write(true).create_new(true).open(&path) {
                Ok(file) => return Ok((path, file)),
                Err(err) if err.kind() == ErrorKind::AlreadyExists => continue,
                Err(source) => {
                    return Err(AppError::Io { path: path.to_string_lossy().into_owned(), source })
                }
            }
        }
        Err(AppError::System("Too many exports with this name".into()))
    }

    #[allow(clippy::too_many_arguments)]
    fn write_export(
        conn: &Connection,
        sid: &str,
        format: &str,
        mut out: BufWriter<File>,
        started_at: &str,
        root_path: &str,
        total_files: i64,
        total_bytes: i64,
    ) -> Result<(u64, u64)> {
        let io = |source: std::io::Error| AppError::Io { path: "export".into(), source };
        let csv = format == "csv";
        if csv {
            // The byte order mark makes Excel read accents correctly.
            out.write_all("\u{feff}kind,path,size_bytes,type,modified\n".as_bytes()).map_err(io)?;
        } else {
            let header = json!({
                "scannedAt": started_at, "rootPath": root_path,
                "totalFiles": total_files, "totalBytes": total_bytes,
                "note": "Folders of 1 MB and over, and files the scan lists one by one.",
            });
            write!(out, "{{\"scan\":{header},\"items\":[").map_err(io)?;
        }

        let mut stmt = conn.prepare(
            "SELECT 'folder', path, total_size_bytes, NULL, modified_at FROM directories
             WHERE session_id = ?1 AND total_size_bytes >= ?2
             UNION ALL
             SELECT 'file', path, size_bytes, category, modified_at FROM files WHERE session_id = ?1
             ORDER BY 3 DESC",
        )?;
        let mut rows = stmt.query(rusqlite::params![sid, EXPORT_MIN_FOLDER_BYTES])?;
        let (mut folders, mut files) = (0u64, 0u64);
        while let Some(row) = rows.next()? {
            let kind: String = row.get(0)?;
            let path: String = row.get(1)?;
            let size: i64 = row.get(2)?;
            let category: Option<String> = row.get(3)?;
            let modified = row
                .get::<_, Option<i64>>(4)?
                .filter(|&secs| secs > 0)
                .map(crate::storage::format_unix_utc_iso);
            if csv {
                writeln!(
                    out,
                    "{kind},{},{size},{},{}",
                    csv_field(&path),
                    category.as_deref().unwrap_or(""),
                    modified.as_deref().unwrap_or("")
                )
                .map_err(io)?;
            } else {
                let comma = if folders + files == 0 { "" } else { "," };
                let item = json!({
                    "kind": kind, "path": path, "sizeBytes": size, "type": category, "modified": modified,
                });
                write!(out, "{comma}\n{item}").map_err(io)?;
            }
            if kind == "folder" {
                folders += 1;
            } else {
                files += 1;
            }
        }
        if !csv {
            out.write_all(b"\n]}\n").map_err(io)?;
        }
        out.flush().map_err(io)?;
        Ok((folders, files))
    }
}

/// Quotes a value for CSV. Paths start with a separator or drive letter, so a spreadsheet
/// never takes one for a formula.
fn csv_field(value: &str) -> String {
    if value.contains(['"', ',', '\n', '\r']) {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::migrator::Migrator;

    fn test_db() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        Migrator::run(&mut conn).unwrap();
        conn.execute_batch(
            "INSERT INTO drives (id, label, mount_point, filesystem, total_bytes, available_bytes)
             VALUES ('D', 'Drive', '/', 'apfs', 1000, 500);
             INSERT INTO scan_sessions (id, drive_id, root_path, started_at, status, total_bytes, total_files)
             VALUES ('s', 'D', '/', '2026-12-24 10:00:00', 'completed', 100, 3),
                    ('old', 'D', '/', '2026-12-01 10:00:00', 'completed', 100, 3);
             INSERT INTO directories (session_id, path, name, total_size_bytes)
             VALUES ('s', '/Movies', 'Movies', 9000000), ('s', '/Movies/Trip 100%', 'Trip 100%', 5000000),
                    ('s', '/tiny', 'tiny', 10);
             INSERT INTO files (session_id, path, name, parent_path, size_bytes, category, modified_at)
             VALUES ('s', '/Movies/my, \"best\" trip.mov', 'my, \"best\" trip.mov', '/Movies', 4000000, 'videos', 1795651200),
                    ('s', '/Movies/other.mov', 'other.mov', '/Movies', 1000000, 'videos', NULL);",
        )
        .unwrap();
        conn
    }

    fn temp_dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("diskatlas_export_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn search_matches_every_word_and_treats_wildcards_as_text() {
        let conn = test_db();
        let names = |q: &str| -> Vec<String> {
            FilesService::search(&conn, None, q, 50).unwrap().into_iter().map(|h| h.name).collect()
        };
        assert_eq!(names("TRIP"), ["Trip 100%", "my, \"best\" trip.mov"], "largest first, any case");
        assert_eq!(names("trip best"), ["my, \"best\" trip.mov"]);
        assert_eq!(names("0%"), ["Trip 100%"]);
        assert!(names("t_ip").is_empty());
        assert!(names("  ").is_empty());
        assert_eq!(names("/movies/other"), ["other.mov"], "a slash searches the whole path");
        assert_eq!(FilesService::search(&conn, None, "mov", 1).unwrap().len(), 1);
    }

    #[test]
    fn export_writes_valid_files_and_never_replaces_one() {
        let conn = test_db();
        let dir = temp_dir();
        let first = FilesService::export(&conn, None, "csv", &dir).unwrap();
        let second = FilesService::export(&conn, None, "csv", &dir).unwrap();
        assert!(first.path.ends_with("DiskAtlas 2026-12-24.csv"));
        assert!(second.path.ends_with("DiskAtlas 2026-12-24 2.csv"));
        assert_eq!((first.folders, first.files), (2, 2), "folders under 1 MB are left out");
        let csv = std::fs::read_to_string(&first.path).unwrap();
        assert!(csv.contains("file,\"/Movies/my, \"\"best\"\" trip.mov\",4000000,videos,2026-11-26T00:00:00Z\n"));

        let exported = FilesService::export(&conn, None, "json", &dir).unwrap();
        let json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&exported.path).unwrap()).unwrap();
        assert_eq!(json["items"].as_array().unwrap().len(), 4);
        assert_eq!(json["items"][0]["path"], "/Movies");

        assert!(FilesService::export(&conn, None, "../x", &dir).is_err());
        assert!(FilesService::export(&conn, Some("old"), "csv", &dir).is_err());
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 3, "failed exports leave nothing behind");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn disk_access_follows_the_first_folder_that_exists() {
        use std::os::unix::fs::PermissionsExt;
        let dir = temp_dir();
        let (open, closed, missing) = (dir.join("open"), dir.join("closed"), dir.join("missing"));
        std::fs::create_dir(&open).unwrap();
        std::fs::create_dir(&closed).unwrap();
        std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o000)).unwrap();
        let probe = |paths: &[&PathBuf]| FilesService::probe_access(paths.iter().map(|p| p.to_path_buf()));
        assert_eq!(probe(&[&missing]), DiskAccess::Unknown);
        assert_eq!(probe(&[&missing, &open]), DiskAccess::Full);
        assert_eq!(probe(&[&missing, &closed, &open]), DiskAccess::Limited);
        std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o700)).unwrap();
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn reveal_refuses_relative_and_missing_paths() {
        assert!(matches!(FilesService::reveal("-a Calculator"), Err(AppError::ValidationFailed(_))));
        assert!(matches!(FilesService::reveal(std::env::temp_dir().join("no such file").to_str().unwrap()), Err(AppError::NotFound(_))));
    }
}
