// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(all(unix, not(any(target_os = "android", target_os = "ios"))))]
    {
        let args: Vec<String> = std::env::args().skip(1).collect();
        if args.iter().any(|arg| arg == "--tui" || arg == "-t") {
            let path = args.iter().find(|arg| !arg.starts_with('-')).map(std::path::PathBuf::from);
            return diskatlas_lib::run_tui(path);
        }
    }
    diskatlas_lib::run();
}

