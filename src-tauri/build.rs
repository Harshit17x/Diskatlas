fn main() {
    let target_os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if target_os == "android" {
        // Phones with 16 KB memory pages refuse libraries that are laid out for 4 KB.
        println!("cargo:rustc-link-arg-cdylib=-Wl,-z,max-page-size=16384");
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
