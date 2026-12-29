//! The parts of Windows that need its own programming interface: pictures of files, the list of
//! installed programs, and whether a drive has a Recycle Bin.

use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::path::{Component, Path, PathBuf, Prefix};
use std::process::Command;

use windows::core::PCWSTR;
use windows::Win32::Foundation::SIZE;
use windows::Win32::Graphics::Gdi::{
    DeleteObject, GetDC, GetDIBits, ReleaseDC, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    HBITMAP,
};
use windows::Win32::Storage::FileSystem::GetDriveTypeW;
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::{
    IShellItemImageFactory, SHCreateItemFromParsingName, SHQueryRecycleBinW, SHQUERYRBINFO, SIIGBF_BIGGERSIZEOK, SIIGBF_THUMBNAILONLY,
};
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};
use winreg::RegKey;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const DRIVE_REMOVABLE: u32 = 2;
const DRIVE_REMOTE: u32 = 4;

/// Runs a command-line helper without a black window appearing for a moment.
pub fn hide_console(command: &mut Command) -> &mut Command {
    command.creation_flags(CREATE_NO_WINDOW)
}

fn wide(text: &Path) -> Vec<u16> {
    text.as_os_str().encode_wide().chain([0]).collect()
}

/// USB sticks, memory cards and network drives have none: Windows deletes from them for good.
pub fn has_recycle_bin(path: &Path) -> bool {
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return false;
    };
    let letter = match prefix.kind() {
        Prefix::Disk(letter) | Prefix::VerbatimDisk(letter) => letter as char,
        _ => return false,
    };
    let root = wide(Path::new(&format!("{letter}:\\")));
    // SAFETY: `root` ends with a zero and outlives the call.
    let kind = unsafe { GetDriveTypeW(PCWSTR(root.as_ptr())) };
    !matches!(kind, DRIVE_REMOVABLE | DRIVE_REMOTE)
}

/// What the Recycle Bins of all drives hold together.
pub fn recycle_bin_bytes() -> Option<u64> {
    let mut info = SHQUERYRBINFO { cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32, ..Default::default() };
    // SAFETY: `info` says how large it is and outlives the call. No path means every drive.
    unsafe { SHQueryRecycleBinW(PCWSTR::null(), &mut info) }.ok()?;
    // The struct may be packed, so copy the number instead of pointing at it.
    let bytes = info.i64Size;
    Some(bytes.max(0) as u64)
}

/// The picture File Explorer shows for a file, as a BMP. `None` when it would only be an icon.
pub fn thumbnail(file: &Path, pixels: i32) -> Option<Vec<u8>> {
    let file = file.to_path_buf();
    // A thread of its own, because this needs its own kind of COM set-up.
    std::thread::spawn(move || {
        // SAFETY: COM is started and ended once on this thread.
        let started = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
        let bmp = shell_picture(&file, pixels);
        if started {
            unsafe { CoUninitialize() };
        }
        bmp
    })
    .join()
    .ok()
    .flatten()
}

fn shell_picture(file: &Path, pixels: i32) -> Option<Vec<u8>> {
    let path = wide(file);
    // SAFETY: `path` ends with a zero, and the bitmap is freed exactly once below.
    unsafe {
        let item: IShellItemImageFactory =
            SHCreateItemFromParsingName(PCWSTR(path.as_ptr()), None).ok()?;
        let bitmap = item
            .GetImage(SIZE { cx: pixels, cy: pixels }, SIIGBF_THUMBNAILONLY | SIIGBF_BIGGERSIZEOK)
            .ok()?;
        let bmp = to_bmp(bitmap);
        let _ = DeleteObject(bitmap.into());
        bmp
    }
}

/// # Safety
/// `bitmap` must be a valid bitmap.
unsafe fn to_bmp(bitmap: HBITMAP) -> Option<Vec<u8>> {
    const HEADER: usize = std::mem::size_of::<BITMAPINFOHEADER>();
    const FILE_HEADER: usize = 14;
    let screen = GetDC(None);
    let mut info = BITMAPINFO::default();
    info.bmiHeader.biSize = HEADER as u32;
    // Without a buffer this only fills in the size.
    let known = GetDIBits(screen, bitmap, 0, 0, None, &mut info, DIB_RGB_COLORS) != 0;
    let (width, height) = (info.bmiHeader.biWidth, info.bmiHeader.biHeight.abs());
    if !known || !(1..=8192).contains(&width) || !(1..=8192).contains(&height) {
        ReleaseDC(None, screen);
        return None;
    }
    // Rows of 3 bytes per pixel, filled up to a multiple of 4.
    let bytes = (width as usize * 3).div_ceil(4) * 4 * height as usize;
    info.bmiHeader = BITMAPINFOHEADER {
        biSize: HEADER as u32,
        biWidth: width,
        biHeight: height,
        biPlanes: 1,
        biBitCount: 24,
        biCompression: BI_RGB.0,
        biSizeImage: bytes as u32,
        ..Default::default()
    };
    let mut pixels = vec![0u8; bytes];
    let rows = GetDIBits(
        screen,
        bitmap,
        0,
        height as u32,
        Some(pixels.as_mut_ptr().cast()),
        &mut info,
        DIB_RGB_COLORS,
    );
    ReleaseDC(None, screen);
    if rows != height {
        return None;
    }

    let offset = FILE_HEADER + HEADER;
    let mut bmp = Vec::with_capacity(offset + bytes);
    bmp.extend(b"BM");
    bmp.extend(((offset + bytes) as u32).to_le_bytes());
    bmp.extend([0; 4]);
    bmp.extend((offset as u32).to_le_bytes());
    let header = std::slice::from_raw_parts((&raw const info.bmiHeader).cast::<u8>(), HEADER);
    bmp.extend(header);
    bmp.extend(pixels);
    Some(bmp)
}

pub struct InstalledProgram {
    pub name: String,
    pub publisher: Option<String>,
    pub version: Option<String>,
    /// The folder of the program, when its installer wrote it down.
    pub folder: Option<PathBuf>,
    /// The size its installer wrote down.
    pub reported_bytes: u64,
}

/// The programs Windows lists under Installed apps, without updates and hidden parts.
pub fn installed_programs() -> Vec<InstalledProgram> {
    const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
    let mut programs: Vec<InstalledProgram> = Vec::new();
    for (hive, view) in [
        (HKEY_LOCAL_MACHINE, KEY_WOW64_64KEY),
        (HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY),
        (HKEY_CURRENT_USER, KEY_WOW64_64KEY),
    ] {
        let Ok(list) = RegKey::predef(hive).open_subkey_with_flags(UNINSTALL, KEY_READ | view) else {
            continue;
        };
        for key in list.enum_keys().flatten().filter_map(|name| list.open_subkey(name).ok()) {
            let text = |name: &str| {
                key.get_value::<String, _>(name).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
            };
            let is_part = key.get_value::<u32, _>("SystemComponent").is_ok_and(|v| v == 1)
                || text("ParentKeyName").is_some()
                || text("UninstallString").is_none();
            let Some(name) = text("DisplayName").filter(|_| !is_part) else {
                continue;
            };
            let version = text("DisplayVersion");
            if programs.iter().any(|p| p.name == name && p.version == version) {
                continue;
            }
            programs.push(InstalledProgram {
                name,
                publisher: text("Publisher"),
                version,
                folder: text("InstallLocation")
                    .map(|folder| PathBuf::from(folder.trim_matches('"')))
                    .filter(|folder| is_program_folder(folder)),
                reported_bytes: u64::from(key.get_value::<u32, _>("EstimatedSize").unwrap_or(0)) * 1024,
            });
        }
    }
    programs
}

/// Some installers write down a drive or all of Program Files. That is not the program's size.
fn is_program_folder(folder: &Path) -> bool {
    let names: Vec<String> = folder
        .components()
        .filter_map(|c| match c {
            Component::Normal(name) => Some(name.to_string_lossy().to_lowercase()),
            _ => None,
        })
        .collect();
    let is_shared = match names.as_slice() {
        [] => true,
        [only] => matches!(only.as_str(), "windows" | "users" | "programdata")
            || only.starts_with("program files"),
        [first, ..] => first == "windows",
    };
    folder.is_absolute() && !is_shared && folder.is_dir()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_programs_and_never_shared_folders() {
        for program in installed_programs() {
            assert!(!program.name.is_empty());
            assert!(program.folder.is_none_or(|folder| is_program_folder(&folder)));
        }
        for shared in ["C:\\", "C:\\Program Files", "C:\\Windows\\System32", "relative"] {
            assert!(!is_program_folder(Path::new(shared)), "{shared}");
        }
    }

    #[test]
    fn makes_a_picture_of_an_image_and_none_of_other_files() {
        let dir = std::env::temp_dir().join(format!("diskatlas_thumb_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // The smallest BMP that Windows makes a thumbnail of: 64 x 64 red pixels.
        let mut bmp = Vec::from(*b"BM");
        bmp.extend((54u32 + 64 * 64 * 3).to_le_bytes());
        bmp.extend([0; 4]);
        bmp.extend(54u32.to_le_bytes());
        bmp.extend(40u32.to_le_bytes());
        bmp.extend(64i32.to_le_bytes());
        bmp.extend(64i32.to_le_bytes());
        bmp.extend(1u16.to_le_bytes());
        bmp.extend(24u16.to_le_bytes());
        bmp.extend([0; 24]);
        bmp.extend([0, 0, 255].repeat(64 * 64));
        let picture = dir.join("red ünï.bmp");
        std::fs::write(&picture, bmp).unwrap();
        let made = thumbnail(&picture, 256).expect("a picture");
        assert!(made.starts_with(b"BM"));
        let middle = 54 + (made.len() - 54) / 2 / 4 * 4;
        assert!(made[middle..middle + 12].contains(&255));

        let other = dir.join("data.bin");
        std::fs::write(&other, [1u8; 100]).unwrap();
        assert!(thumbnail(&other, 256).is_none());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn network_folders_have_no_recycle_bin() {
        assert!(!has_recycle_bin(Path::new("\\\\server\\share\\file.txt")));
        assert!(has_recycle_bin(Path::new("C:\\file.txt")));
    }
}
