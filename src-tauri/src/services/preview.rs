//! A quick look at one file or folder, to help decide whether it can go. Only ever reads.

use std::fs::{File, Metadata};
use std::io::Read;
use std::path::Path;
use std::time::UNIX_EPOCH;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;

use crate::error::{AppError, Result};
use crate::models::files::{FilePreview, PreviewEntry, PreviewKind};

/// Pictures the page can draw itself are sent as they are up to this size.
const MAX_ORIGINAL_IMAGE_BYTES: u64 = 4 * 1024 * 1024;
const MAX_AUDIO_BYTES: u64 = 20 * 1024 * 1024;
const MAX_TEXT_BYTES: u64 = 16 * 1024;
const MAX_ENTRIES_READ: usize = 5_000;
const MAX_ENTRIES_SHOWN: usize = 30;
/// Windows sends its pictures uncompressed, so they are smaller there.
const THUMBNAIL_PIXELS: u32 = if cfg!(windows) { 800 } else { 1200 };

pub struct PreviewService;

impl PreviewService {
    pub fn preview(path: &str) -> Result<FilePreview> {
        let file = Path::new(path);
        let meta = Self::metadata(file)?;
        let mut preview = FilePreview {
            path: path.to_string(),
            name: file.file_name().map_or(path.into(), |n| n.to_string_lossy().into_owned()),
            size_bytes: meta.len(),
            modified_at: meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64),
            is_directory: meta.is_dir(),
            in_cloud: is_only_in_cloud(&meta),
            kind: PreviewKind::None,
            data_url: None,
            text: None,
            is_cut: false,
            entries: Vec::new(),
            can_open: false,
        };
        // Reading a file that is only in the cloud would download it. Links, pipes and devices
        // have nothing of their own to show, and reading some of them never ends.
        if preview.in_cloud {
            return Ok(preview);
        }
        if meta.is_dir() {
            preview.kind = PreviewKind::Folder;
            (preview.entries, preview.is_cut) = Self::entries(file)?;
            return Ok(preview);
        }
        if !meta.is_file() || meta.len() == 0 {
            return Ok(preview);
        }

        let (kind, mime) = kind_of(file);
        preview.kind = kind;
        preview.can_open = can_open(kind);
        match kind {
            PreviewKind::Image if !mime.is_empty() && meta.len() <= MAX_ORIGINAL_IMAGE_BYTES => {
                preview.data_url = Some(data_url(mime, &read(file)?));
            }
            PreviewKind::Image | PreviewKind::Video | PreviewKind::Document => {
                preview.data_url = thumbnail(file, kind);
            }
            PreviewKind::Audio if !mime.is_empty() && meta.len() <= MAX_AUDIO_BYTES => {
                preview.data_url = Some(data_url(mime, &read(file)?));
            }
            PreviewKind::Text | PreviewKind::None => {
                preview.text = Self::text(file)?;
                preview.is_cut = preview.text.is_some() && meta.len() > MAX_TEXT_BYTES;
                preview.kind = if preview.text.is_some() { PreviewKind::Text } else { PreviewKind::None };
            }
            PreviewKind::Audio | PreviewKind::Folder => {}
        }
        Ok(preview)
    }

    /// Opens a picture, video, sound or document in the app the system uses for it.
    /// Anything else is refused, because opening a program or script would run it.
    pub fn open(path: &str) -> Result<()> {
        let file = Path::new(path);
        let meta = Self::metadata(file)?;
        if !meta.is_file() || !can_open(kind_of(file).0) {
            return Err(AppError::ValidationFailed("This kind of file cannot be opened from here".into()));
        }
        #[cfg(mobile)]
        return crate::services::device::open_file(file);
        #[cfg(desktop)]
        {
            let program = if cfg!(target_os = "macos") {
                "/usr/bin/open"
            } else if cfg!(target_os = "windows") {
                "explorer"
            } else {
                "xdg-open"
            };
            let mut child = std::process::Command::new(program)
                .arg(file)
                .spawn()
                .map_err(|err| AppError::System(format!("Could not open the file: {err}")))?;
            // Collect the exit status so finished helpers do not pile up.
            std::thread::spawn(move || child.wait());
            Ok(())
        }
    }

    fn metadata(file: &Path) -> Result<Metadata> {
        if !file.is_absolute() {
            return Err(AppError::ValidationFailed("The path must be absolute".into()));
        }
        file.symlink_metadata().map_err(|err| match err.kind() {
            std::io::ErrorKind::NotFound => {
                AppError::NotFound(format!("{} is no longer there", file.display()))
            }
            _ => io_error(file, err),
        })
    }

    /// Folders first, then the largest files. The flag tells that some were left out.
    fn entries(dir: &Path) -> Result<(Vec<PreviewEntry>, bool)> {
        let mut found: Vec<PreviewEntry> = std::fs::read_dir(dir)
            .map_err(|err| io_error(dir, err))?
            .flatten()
            .take(MAX_ENTRIES_READ)
            .map(|entry| {
                let meta = entry.metadata().ok();
                let is_directory = meta.as_ref().is_some_and(|m| m.is_dir());
                PreviewEntry {
                    name: entry.file_name().to_string_lossy().into_owned(),
                    is_directory,
                    size_bytes: meta.filter(|_| !is_directory).map(|m| m.len()),
                }
            })
            .collect();
        found.sort_by(|a, b| {
            b.is_directory
                .cmp(&a.is_directory)
                .then(b.size_bytes.cmp(&a.size_bytes))
                .then_with(|| a.name.cmp(&b.name))
        });
        let is_cut = found.len() > MAX_ENTRIES_SHOWN;
        found.truncate(MAX_ENTRIES_SHOWN);
        Ok((found, is_cut))
    }

    /// The beginning of a file, or nothing when it does not look like text.
    fn text(file: &Path) -> Result<Option<String>> {
        let mut bytes = Vec::new();
        File::open(file)
            .and_then(|f| f.take(MAX_TEXT_BYTES).read_to_end(&mut bytes))
            .map_err(|err| io_error(file, err))?;
        if bytes.contains(&0) {
            return Ok(None);
        }
        let text = String::from_utf8_lossy(&bytes);
        let unreadable = text.chars().filter(|c| *c == char::REPLACEMENT_CHARACTER).count();
        Ok((unreadable * 20 <= text.chars().count()).then(|| text.into_owned()))
    }
}

fn io_error(path: &Path, source: std::io::Error) -> AppError {
    AppError::Io { path: path.to_string_lossy().into_owned(), source }
}

fn read(file: &Path) -> Result<Vec<u8>> {
    std::fs::read(file).map_err(|err| io_error(file, err))
}

fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", STANDARD.encode(bytes))
}

fn can_open(kind: PreviewKind) -> bool {
    matches!(
        kind,
        PreviewKind::Image | PreviewKind::Video | PreviewKind::Audio | PreviewKind::Document
    )
}

/// The kind by file extension, and the media type when the page can show the file itself.
fn kind_of(file: &Path) -> (PreviewKind, &'static str) {
    use PreviewKind::*;
    let ext = file.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    match ext.as_str() {
        "jpg" | "jpeg" => (Image, "image/jpeg"),
        "png" => (Image, "image/png"),
        "gif" => (Image, "image/gif"),
        "webp" => (Image, "image/webp"),
        "bmp" => (Image, "image/bmp"),
        "heic" | "heif" | "tif" | "tiff" | "avif" | "dng" | "cr2" | "cr3" | "nef" | "arw" | "raf" => (Image, ""),
        "mp4" | "m4v" | "mov" | "mkv" | "webm" | "avi" | "3gp" | "mpg" | "mpeg" => (Video, ""),
        "mp3" => (Audio, "audio/mpeg"),
        "m4a" | "aac" => (Audio, "audio/mp4"),
        "wav" => (Audio, "audio/wav"),
        "flac" => (Audio, "audio/flac"),
        "ogg" | "opus" => (Audio, "audio/ogg"),
        "aif" | "aiff" | "wma" | "amr" => (Audio, ""),
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "pages" | "numbers" | "key" | "rtf" => {
            (Document, "")
        }
        // Everything else is shown as text when it turns out to be text.
        _ => (None, ""),
    }
}

/// Apple marks files whose contents were moved to iCloud.
#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn is_only_in_cloud(meta: &Metadata) -> bool {
    #[cfg(target_os = "ios")]
    use std::os::ios::fs::MetadataExt;
    #[cfg(target_os = "macos")]
    use std::os::macos::fs::MetadataExt;
    const SF_DATALESS: u32 = 0x4000_0000;
    meta.st_flags() & SF_DATALESS != 0
}

#[cfg(windows)]
pub use crate::services::scanner::fast_walker::is_only_in_cloud;

#[cfg(not(any(target_os = "macos", target_os = "ios", windows)))]
pub fn is_only_in_cloud(_meta: &Metadata) -> bool {
    false
}

#[cfg(mobile)]
fn thumbnail(file: &Path, _kind: PreviewKind) -> Option<String> {
    match crate::services::device::thumbnail(file, THUMBNAIL_PIXELS) {
        Ok(jpeg) => jpeg.map(|jpeg| format!("data:image/jpeg;base64,{jpeg}")),
        Err(err) => {
            tracing::warn!("No picture for {}: {err}", file.display());
            None
        }
    }
}

/// `sips` is quick and handles pictures; Quick Look handles videos and documents.
#[cfg(target_os = "macos")]
fn thumbnail(file: &Path, kind: PreviewKind) -> Option<String> {
    use std::process::Command;

    // macOS cannot read these, and Quick Look only gives up on them after a long wait.
    let ext = file.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if matches!(ext.as_str(), "mkv" | "webm" | "avi") {
        return None;
    }
    let dir = std::env::temp_dir().join(format!("diskatlas_preview_{}", uuid::Uuid::new_v4()));
    std::fs::create_dir(&dir).ok()?;
    let size = THUMBNAIL_PIXELS.to_string();
    if kind == PreviewKind::Image {
        run_briefly(
            Command::new("/usr/bin/sips")
                .args(["-s", "format", "jpeg", "-Z", &size])
                .arg(file)
                .arg("--out")
                .arg(dir.join("picture.jpg")),
        );
    }
    let made = |dir: &Path| std::fs::read_dir(dir).ok()?.flatten().next().map(|e| e.path());
    if made(&dir).is_none() {
        run_briefly(Command::new("/usr/bin/qlmanage").args(["-t", "-s", &size, "-o"]).arg(&dir).arg(file));
    }
    let url = made(&dir).and_then(|picture| {
        let mime = if picture.extension().is_some_and(|e| e == "jpg") { "image/jpeg" } else { "image/png" };
        Some(data_url(mime, &std::fs::read(picture).ok()?))
    });
    let _ = std::fs::remove_dir_all(dir);
    url
}

/// Runs a helper without its output, and stops it when a damaged file keeps it busy.
#[cfg(target_os = "macos")]
fn run_briefly(command: &mut std::process::Command) {
    use std::process::Stdio;
    use std::time::{Duration, Instant};

    let Ok(mut child) = command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() else {
        return;
    };
    let started = Instant::now();
    while matches!(child.try_wait(), Ok(None)) {
        if started.elapsed() > Duration::from_secs(4) {
            let _ = child.kill();
            let _ = child.wait();
            return;
        }
        std::thread::sleep(Duration::from_millis(15));
    }
}

#[cfg(windows)]
fn thumbnail(file: &Path, _kind: PreviewKind) -> Option<String> {
    crate::services::windows::thumbnail(file, THUMBNAIL_PIXELS as i32).map(|bmp| data_url("image/bmp", &bmp))
}

#[cfg(not(any(target_os = "macos", mobile, windows)))]
fn thumbnail(_file: &Path, _kind: PreviewKind) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    /// A black square of 1 × 1 pixel.
    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC";

    struct Files(PathBuf);

    impl Files {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("diskatlas_look_{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }

        fn look(&self, name: &str, content: impl AsRef<[u8]>) -> FilePreview {
            let path = self.0.join(name);
            std::fs::write(&path, content).unwrap();
            PreviewService::preview(path.to_str().unwrap()).unwrap()
        }
    }

    impl Drop for Files {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn text_is_cut_and_other_content_is_not_shown_as_text() {
        let files = Files::new();
        let short = files.look("notes", "héllo\n");
        assert_eq!((short.kind, short.text.as_deref(), short.is_cut), (PreviewKind::Text, Some("héllo\n"), false));

        // The cut falls inside a two-byte letter.
        let long = files.look("server.log", format!("x{}", "é".repeat(20_000)));
        assert!(long.is_cut);
        assert!(long.text.unwrap().len() <= MAX_TEXT_BYTES as usize + 3);

        for content in [&b"\x7fELF\0\0\0"[..], &[0xff, 0xfe, 0x80, 0x81, 0x9f][..]] {
            let binary = files.look("tool", content);
            assert_eq!((binary.kind, binary.text), (PreviewKind::None, None));
        }
        assert_eq!(files.look("empty.txt", "").kind, PreviewKind::None);
    }

    #[test]
    fn small_pictures_and_sounds_are_sent_as_they_are() {
        let files = Files::new();
        let picture = files.look("dot.PNG", STANDARD.decode(PNG).unwrap());
        assert_eq!(picture.kind, PreviewKind::Image);
        assert_eq!(picture.data_url.unwrap(), format!("data:image/png;base64,{PNG}"));
        assert!(picture.can_open);

        let sound = files.look("a.mp3", "ID3");
        assert!(sound.data_url.unwrap().starts_with("data:audio/mpeg;base64,"));
    }

    #[test]
    fn folders_list_their_contents() {
        let files = Files::new();
        std::fs::create_dir(files.0.join("sub")).unwrap();
        files.look("small", "1");
        files.look("large", "12345");
        let folder = PreviewService::preview(files.0.to_str().unwrap()).unwrap();
        assert_eq!(folder.kind, PreviewKind::Folder);
        let names: Vec<&str> = folder.entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["sub", "large", "small"]);
        assert!(!folder.is_cut && !folder.can_open);
    }

    #[test]
    fn programs_are_never_opened() {
        let files = Files::new();
        for name in ["run.command", "run.sh", "tool", "App.exe", "setup.apk", "page.html"] {
            assert!(!files.look(name, "echo hi").can_open, "{name}");
            let path = files.0.join(name);
            assert!(matches!(PreviewService::open(path.to_str().unwrap()), Err(AppError::ValidationFailed(_))));
        }
        // A folder can be a program on a Mac, whatever its name.
        std::fs::create_dir(files.0.join("App.pdf")).unwrap();
        assert!(PreviewService::open(files.0.join("App.pdf").to_str().unwrap()).is_err());
        assert!(PreviewService::preview("-n").is_err());
        assert!(matches!(PreviewService::preview(files.0.join("missing").to_str().unwrap()), Err(AppError::NotFound(_))));
    }

    #[cfg(unix)]
    #[test]
    fn links_and_pipes_are_not_read() {
        let files = Files::new();
        files.look("target.txt", "secret");
        let link = files.0.join("link.txt");
        std::os::unix::fs::symlink(files.0.join("target.txt"), &link).unwrap();
        let shown = PreviewService::preview(link.to_str().unwrap()).unwrap();
        assert_eq!((shown.kind, shown.text), (PreviewKind::None, None));
        assert!(PreviewService::open(link.to_str().unwrap()).is_err());

        let pipe = files.0.join("pipe.txt");
        assert!(std::process::Command::new("mkfifo").arg(&pipe).status().unwrap().success());
        assert_eq!(PreviewService::preview(pipe.to_str().unwrap()).unwrap().kind, PreviewKind::None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn other_pictures_are_converted_and_damaged_ones_are_not() {
        let files = Files::new();
        files.look("dot.png", STANDARD.decode(PNG).unwrap());
        let tiff = files.0.join("dot.tiff");
        run_briefly(
            std::process::Command::new("/usr/bin/sips")
                .args(["-s", "format", "tiff"])
                .arg(files.0.join("dot.png"))
                .arg("--out")
                .arg(&tiff),
        );
        let shown = PreviewService::preview(tiff.to_str().unwrap()).unwrap();
        assert!(shown.data_url.unwrap().starts_with("data:image/jpeg;base64,"));
        assert_eq!(files.look("broken.heic", "not a picture").data_url, None);
    }
}
