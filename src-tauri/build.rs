fn main() {
    let target_os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if target_os == "android" {
        // Phones with 16 KB memory pages refuse libraries that are laid out for 4 KB.
        println!("cargo:rustc-link-arg-cdylib=-Wl,-z,max-page-size=16384");
    }

    #[cfg(target_os = "macos")]
    if target_os == "ios" {
        link_swift();
    }

    let mut attributes = tauri_build::Attributes::new();
    if target_os == "windows" {
        // Tauri gives its manifest to the app only. Without one the test programs do not start, so
        // the linker adds ours to everything.
        attributes = attributes
            .windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
        if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
            let folder = std::env::var("CARGO_MANIFEST_DIR").expect("cargo sets this");
            println!("cargo:rerun-if-changed=windows-app.manifest");
            println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
            println!("cargo:rustc-link-arg=/MANIFESTINPUT:{folder}\\windows-app.manifest");
        }
    }
    tauri_build::try_build(attributes).expect("the Tauri build step failed");
}

/// Builds the Swift package in `ios` and adds it to the iPhone app.
#[cfg(target_os = "macos")]
fn link_swift() {
    // The Swift package needs Tauri's, which came with the `tauri` crate.
    let tauri = std::env::var("DEP_TAURI_IOS_LIBRARY_PATH").expect("the tauri crate sets this for iOS");
    let copy = std::path::Path::new("ios/.tauri/tauri-api");
    if !copy.join("Package.swift").exists() {
        std::fs::create_dir_all("ios/.tauri").expect("could not create ios/.tauri");
        let done = std::process::Command::new("/bin/cp").arg("-R").arg(&tauri).arg(copy).status();
        assert!(done.is_ok_and(|status| status.success()), "could not copy {tauri}");
    }
    println!("cargo:rerun-if-changed=ios/Sources");
    println!("cargo:rerun-if-changed=ios/Package.swift");
    tauri_utils::build::link_apple_library("diskatlas-device", "ios");
}
