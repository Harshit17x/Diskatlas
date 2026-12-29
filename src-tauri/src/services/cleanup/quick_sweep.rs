use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use uuid::Uuid;

use crate::error::Result;
use crate::models::cleanup::{QuickSweepGroupTotal, QuickSweepItem, QuickSweepReport};
use crate::models::intelligence::{RecommendationGroup, RiskLevel};
use crate::services::applications::ApplicationsService;
use crate::services::cleanup::safeguards;
use crate::services::home::{home_dir, join, BIN};
use crate::services::scanner::fast_walker::{effective_file_size, measure_dir_parallel};

pub struct QuickSweepService;

struct SweepTargetSpec {
    path: PathBuf,
    name: String,
    sweep_group: &'static str,
    group_label: &'static str,
    category: &'static str,
    rec_group: RecommendationGroup,
    risk_level: RiskLevel,
    reason: String,
    expected_consequences: String,
    recommended_action: String,
    min_bytes: u64,
    default_selected: bool,
    /// Set for build output: how safe it is depends on when the project last changed.
    is_build_output: bool,
}

impl QuickSweepService {
    /// Performs a fast, bounded-parallel, strictly read-only sweep across high-impact macOS /
    /// developer / browser cache and stale download paths (inspired by `tw93/mole`'s `clean` & `purge`).
    /// Never deletes anything automatically; items must pass through explicit cleanup confirmation.
    pub fn run_quick_sweep() -> Result<QuickSweepReport> {
        let started = Instant::now();
        let home_path = home_dir().unwrap_or_else(|| PathBuf::from("."));
        let now_secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);

        let mut specs: Vec<SweepTargetSpec> = Vec::new();

        Self::collect_dev_cache_targets(&home_path, &mut specs);
        Self::collect_browser_cache_targets(&home_path, &mut specs);
        Self::collect_system_and_app_cache_targets(&home_path, &mut specs);
        Self::collect_stale_project_build_targets(&home_path, &mut specs);
        Self::collect_models_and_backups(&home_path, &mut specs);

        // Deduplicate target specs by path
        let mut seen_paths = std::collections::HashSet::new();
        specs.retain(|s| s.path.exists() && seen_paths.insert(s.path.clone()));

        // Measure directory targets + download files + orphaned leftovers concurrently
        let (measured_items, download_items, leftover_items) = std::thread::scope(|scope| {
            let downloads_handle = scope.spawn(|| Self::scan_large_downloads(&home_path, now_secs));
            let leftovers_handle = scope.spawn(ApplicationsService::find_app_leftovers);

            let mut sweep_results = Vec::new();
            if !specs.is_empty() {
                let chunk_size = (specs.len() / 6).max(1);
                let spec_handles: Vec<_> = specs
                    .chunks(chunk_size)
                    .map(|chunk| {
                        scope.spawn(move || {
                            let mut local = Vec::new();
                            for spec in chunk {
                                let stats = measure_dir_parallel(&spec.path);
                                if stats.size_bytes < spec.min_bytes {
                                    continue;
                                }
                                let age_days = stats
                                    .latest_modified
                                    .map(|m| ((now_secs - m).max(0)) / 86_400)
                                    .unwrap_or(0);
                                let mut item = Self::build_item(
                                    spec,
                                    stats.size_bytes,
                                    stats.file_count,
                                    age_days,
                                );
                                if spec.is_build_output {
                                    Self::rate_build_output(&mut item);
                                }
                                local.push(item);
                            }
                            local
                        })
                    })
                    .collect();

                for h in spec_handles {
                    if let Ok(mut list) = h.join() {
                        sweep_results.append(&mut list);
                    }
                }
            }

            let downloads = downloads_handle.join().unwrap_or_default();
            let leftovers = leftovers_handle.join().unwrap_or_default();
            (sweep_results, downloads, leftovers)
        });

        let mut items = measured_items;
        items.extend(download_items);
        let listed: std::collections::HashSet<String> = items.iter().map(|i| i.path.clone()).collect();

        for l in leftover_items.into_iter().filter(|l| !listed.contains(&l.path)) {
            let path_obj = Path::new(&l.path);
            let exists_on_disk = path_obj.exists();
            let (is_cloud, cloud_warning) = safeguards::detect_cloud_sync(path_obj);
            let (is_critical, critical_reason) = safeguards::is_system_critical_path(path_obj);
            let is_blocked = is_critical;
            items.push(QuickSweepItem {
                id: format!("qs-leftover-{}", Uuid::new_v4()),
                path: l.path,
                name: format!("{} ({})", l.app_hint, l.kind.replace('_', " ")),
                size_bytes: l.size_bytes,
                file_count: l.file_count,
                sweep_group: "app_leftovers".to_string(),
                group_label: "Orphaned App Leftovers".to_string(),
                category: "temporary".to_string(),
                // The app may be installed somewhere DiskAtlas does not look.
                rec_group: RecommendationGroup::ReviewRequired,
                risk_level: if l.is_cache_safe {
                    RiskLevel::Low
                } else {
                    RiskLevel::Moderate
                },
                reason: l.reason,
                expected_consequences:
                    format!("Residual cache/container for an app not found in /Applications. Moves safely to the {BIN}."),
                recommended_action: format!("Verify you no longer use this app before moving its leftover data to the {BIN}."),
                age_days: 0,
                is_cloud_synced: is_cloud,
                cloud_warning,
                is_blocked,
                block_reason: critical_reason.map(|s| s.to_string()),
                selected: false, // Never auto-check app leftovers without user consent
                exists_on_disk,
            });
        }

        items.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));

        let mut total_bytes = 0u64;
        let mut safe_bytes = 0u64;
        let mut review_bytes = 0u64;
        let mut totals_map: HashMap<String, QuickSweepGroupTotal> = HashMap::new();

        for item in &items {
            total_bytes = total_bytes.saturating_add(item.size_bytes);
            if item.rec_group == RecommendationGroup::SafeToReview && !item.is_blocked {
                safe_bytes = safe_bytes.saturating_add(item.size_bytes);
            } else {
                review_bytes = review_bytes.saturating_add(item.size_bytes);
            }
            let entry = totals_map
                .entry(item.sweep_group.clone())
                .or_insert_with(|| QuickSweepGroupTotal {
                    sweep_group: item.sweep_group.clone(),
                    label: item.group_label.clone(),
                    item_count: 0,
                    total_bytes: 0,
                });
            entry.item_count += 1;
            entry.total_bytes = entry.total_bytes.saturating_add(item.size_bytes);
        }

        let mut category_totals: Vec<QuickSweepGroupTotal> = totals_map.into_values().collect();
        category_totals.sort_by(|a, b| b.total_bytes.cmp(&a.total_bytes));

        let total_items = items.len();
        Ok(QuickSweepReport {
            scan_id: format!("qs-{}", Uuid::new_v4()),
            duration_millis: started.elapsed().as_millis() as u64,
            items,
            total_bytes,
            safe_bytes,
            review_bytes,
            total_items,
            category_totals,
        })
    }

    fn build_item(spec: &SweepTargetSpec, size_bytes: u64, file_count: u64, age_days: i64) -> QuickSweepItem {
        let (is_cloud, cloud_warning) = safeguards::detect_cloud_sync(&spec.path);
        let (is_critical, critical_reason) = safeguards::is_system_critical_path(&spec.path);
        let is_blocked = is_critical || spec.rec_group == RecommendationGroup::SystemProtected;

        QuickSweepItem {
            id: format!("qs-{}", Uuid::new_v4()),
            path: spec.path.to_string_lossy().to_string(),
            name: spec.name.clone(),
            size_bytes,
            file_count,
            sweep_group: spec.sweep_group.to_string(),
            group_label: spec.group_label.to_string(),
            category: spec.category.to_string(),
            rec_group: spec.rec_group,
            risk_level: spec.risk_level,
            reason: spec.reason.clone(),
            expected_consequences: spec.expected_consequences.clone(),
            recommended_action: spec.recommended_action.clone(),
            age_days,
            is_cloud_synced: is_cloud,
            cloud_warning,
            is_blocked,
            block_reason: critical_reason.map(|s| s.to_string()),
            selected: spec.default_selected && !is_blocked && !is_cloud,
            exists_on_disk: true,
        }
    }

    fn collect_dev_cache_targets(home_path: &Path, specs: &mut Vec<SweepTargetSpec>) {
        // Individual Xcode DerivedData projects
        #[cfg(target_os = "macos")]
        {
            let derived = join(home_path, "Library/Developer/Xcode/DerivedData");
            if let Ok(entries) = fs::read_dir(&derived) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if p.is_dir() {
                        let name = entry.file_name().to_string_lossy().to_string();
                        if name == "ModuleCache.noindex" || !name.starts_with('.') {
                            specs.push(SweepTargetSpec {
                                path: p,
                                name: format!("Xcode DerivedData / {}", name),
                                sweep_group: "dev_caches",
                                group_label: "Developer & Build Caches",
                                category: "developer",
                                rec_group: RecommendationGroup::SafeToReview,
                                risk_level: RiskLevel::Low,
                                reason: "Regenerable Xcode compiler index and build intermediate cache."
                                    .to_string(),
                                expected_consequences:
                                    "Xcode rebuilds derived products automatically on next project build."
                                        .to_string(),
                                recommended_action: format!("Move to the {BIN} to reclaim Xcode build cache space."),
                                min_bytes: 10 * 1024 * 1024,
                                default_selected: true,
                                is_build_output: false,
                            });
                        }
                    }
                }
            }
        }

        let user_cache = Self::user_cache(home_path);
        let static_dev_targets: Vec<(&str, PathBuf, &str, bool)> = vec![
            #[cfg(target_os = "macos")]
            (
                "Homebrew Downloads Cache",
                join(home_path, "Library/Caches/Homebrew"),
                "Cached Homebrew bottle archives and source tarballs already installed.",
                true,
            ),
            #[cfg(target_os = "macos")]
            (
                "Xcode CoreSimulator Caches",
                join(home_path, "Library/Developer/CoreSimulator/Caches"),
                "Simulator runtime dyld and image caches.",
                true,
            ),
            #[cfg(target_os = "macos")]
            (
                "CocoaPods Cache",
                join(home_path, "Library/Caches/CocoaPods"),
                "Downloaded CocoaPods pod archives.",
                true,
            ),
            (
                "npm Global Cache",
                if cfg!(windows) { join(home_path, "AppData/Local/npm-cache") } else { home_path.join(".npm") },
                "Cached npm registry tarballs; re-downloaded automatically when needed.",
                true,
            ),
            #[cfg(target_os = "macos")]
            (
                "pnpm Content-Addressable Store",
                join(home_path, "Library/pnpm/store"),
                "Shared pnpm package store; unused packages can be reclaimed cleanly.",
                false,
            ),
            #[cfg(windows)]
            (
                "NuGet Package Cache",
                join(home_path, ".nuget/packages"),
                "Downloaded .NET packages.",
                false,
            ),
            #[cfg(any(target_os = "macos", windows))]
            (
                "Yarn Global Cache",
                join(home_path, if cfg!(windows) { "AppData/Local/Yarn/Cache" } else { "Library/Caches/Yarn" }),
                "Cached Yarn package archives.",
                true,
            ),
            (
                "Bun Install Cache",
                join(home_path, ".bun/install/cache"),
                "Cached Bun package tarballs.",
                true,
            ),
            (
                "Cargo Registry Download Cache",
                join(home_path, ".cargo/registry/cache"),
                "Compressed Rust crate `.crate` archives downloaded by Cargo.",
                true,
            ),
            (
                "pip Package Cache",
                user_cache.join(if cfg!(windows) { "pip/Cache" } else { "pip" }),
                "Python pip wheel and HTTP download cache.",
                true,
            ),
            (
                "uv Package Cache",
                join(home_path, if cfg!(windows) { "AppData/Local/uv/cache" } else { ".cache/uv" }),
                "Python uv wheel and package download cache.",
                true,
            ),
            (
                "Gradle Build Cache",
                join(home_path, ".gradle/caches"),
                "Cached Java/Android Gradle dependency artifacts and daemon caches.",
                false,
            ),
            (
                "Maven Local Repository",
                join(home_path, ".m2/repository"),
                "Downloaded Java Maven dependency jars.",
                false,
            ),
            ("Go Build Cache", user_cache.join("go-build"), "Compiled parts of Go programs.", true),
            ("Go Modules", join(home_path, "go/pkg/mod"), "Downloaded Go packages.", false),
            (
                "Playwright Browsers",
                user_cache.join("ms-playwright"),
                "Browsers that Playwright tests run in. `npx playwright install` downloads them again.",
                false,
            ),
        ];

        for (label, path, reason, safe_default) in static_dev_targets {
            specs.push(SweepTargetSpec {
                path,
                name: label.to_string(),
                sweep_group: "dev_caches",
                group_label: "Developer & Build Caches",
                category: "developer",
                rec_group: if safe_default {
                    RecommendationGroup::SafeToReview
                } else {
                    RecommendationGroup::ReviewRequired
                },
                risk_level: if safe_default {
                    RiskLevel::Low
                } else {
                    RiskLevel::Moderate
                },
                reason: reason.to_string(),
                expected_consequences:
                    "Package manager re-downloads dependencies if needed by future offline builds."
                        .to_string(),
                recommended_action: format!("Safe to move to the {BIN} when not offline-developing."),
                min_bytes: 5 * 1024 * 1024,
                default_selected: safe_default,
                is_build_output: false,
            });
        }
    }

    fn user_cache(home_path: &Path) -> PathBuf {
        join(home_path, if cfg!(target_os = "macos") {
            "Library/Caches"
        } else if cfg!(windows) {
            "AppData/Local"
        } else {
            ".cache"
        })
    }

    /// AI models and phone backups: often the largest things on a disk, but never preselected.
    fn collect_models_and_backups(home_path: &Path, specs: &mut Vec<SweepTargetSpec>) {
        // Only `hub` holds models. The sign-in key for Hugging Face is in the folder above it.
        let models = [("Hugging Face Models", ".cache/huggingface/hub"), ("Ollama Models", ".ollama/models")];
        for (name, inside) in models {
            specs.push(SweepTargetSpec {
                path: join(home_path, inside),
                name: name.to_string(),
                sweep_group: "models",
                group_label: "AI Models",
                category: "developer",
                rec_group: RecommendationGroup::ReviewRequired,
                risk_level: RiskLevel::Moderate,
                reason: "AI models on this computer.".to_string(),
                expected_consequences:
                    "Downloaded models have to be downloaded again. Models you made yourself are lost.".to_string(),
                recommended_action: "Remove them if you no longer use them.".to_string(),
                min_bytes: 50 * 1024 * 1024,
                default_selected: false,
                is_build_output: false,
            });
        }

        let backup_folders: &[&str] = if cfg!(windows) {
            &["AppData/Roaming/Apple Computer/MobileSync/Backup", "Apple/MobileSync/Backup"]
        } else {
            &["Library/Application Support/MobileSync/Backup"]
        };
        for backup in backup_folders
            .iter()
            .filter_map(|folder| fs::read_dir(join(home_path, folder)).ok())
            .flat_map(|entries| entries.flatten())
            .map(|entry| entry.path())
            .filter(|path| path.is_dir())
        {
            let device = ApplicationsService::plist_text(&backup.join("Info.plist"), "Device Name");
            specs.push(SweepTargetSpec {
                name: format!("Backup of {}", device.as_deref().unwrap_or("an iPhone or iPad")),
                path: backup,
                sweep_group: "phone_backups",
                group_label: "iPhone & iPad Backups",
                category: "archives",
                rec_group: RecommendationGroup::ReviewRequired,
                risk_level: RiskLevel::High,
                reason: "A backup of a phone or tablet on this computer.".to_string(),
                expected_consequences: "You can no longer restore the device from this backup.".to_string(),
                recommended_action: "Remove it only if you have a newer backup or no longer own the device.".to_string(),
                min_bytes: 1024 * 1024,
                default_selected: false,
                is_build_output: false,
            });
        }
    }

    fn collect_browser_cache_targets(home_path: &Path, specs: &mut Vec<SweepTargetSpec>) {
        // Strictly browser cache folders ONLY — never profiles, cookies, bookmarks, or saved passwords!
        #[cfg(target_os = "macos")]
        let browser_caches = vec![
            (
                "Google Chrome Cache",
                join(home_path, "Library/Caches/Google/Chrome"),
            ),
            (
                "Microsoft Edge Cache",
                join(home_path, "Library/Caches/Microsoft Edge"),
            ),
            (
                "Brave Browser Cache",
                join(home_path, "Library/Caches/BraveSoftware/Brave-Browser"),
            ),
            (
                "Arc Browser Cache",
                join(home_path, "Library/Caches/company.thebrowser.Browser"),
            ),
            (
                "Mozilla Firefox Cache",
                join(home_path, "Library/Caches/Firefox"),
            ),
            (
                "Safari Cache",
                join(home_path, "Library/Caches/com.apple.Safari"),
            ),
        ];

        #[cfg(windows)]
        let browser_caches = Self::windows_browser_caches(&join(home_path, "AppData/Local"));

        #[cfg(not(any(target_os = "macos", windows)))]
        let browser_caches: Vec<(&str, PathBuf)> = {
            let _ = home_path;
            Vec::new()
        };

        for (name, path) in browser_caches {
            specs.push(SweepTargetSpec {
                path,
                name: name.to_string(),
                sweep_group: "browser_caches",
                group_label: "Browser Caches",
                category: "browsers",
                rec_group: RecommendationGroup::SafeToReview,
                risk_level: RiskLevel::Low,
                reason: "Browser web cache only (bookmarks, history, and passwords stay untouched)."
                    .to_string(),
                expected_consequences: "Sites re-fetch cached assets cleanly on next load."
                    .to_string(),
                recommended_action: format!("Move browser cache folder to the {BIN}."),
                min_bytes: 2 * 1024 * 1024,
                default_selected: true,
                is_build_output: false,
            });
        }
    }

    /// Every profile keeps its caches in folders of their own, beside the data that must stay.
    #[cfg(any(windows, test))]
    fn windows_browser_caches(local: &Path) -> Vec<(&'static str, PathBuf)> {
        let profiles = |folder: &str| {
            fs::read_dir(join(local, folder))
                .into_iter()
                .flat_map(|entries| entries.flatten())
                .filter(|entry| entry.file_type().is_ok_and(|t| t.is_dir()))
                .map(|entry| entry.path())
                .collect::<Vec<_>>()
        };
        let mut found = Vec::new();
        for (name, folder) in [
            ("Google Chrome Cache", "Google/Chrome/User Data"),
            ("Microsoft Edge Cache", "Microsoft/Edge/User Data"),
            ("Brave Browser Cache", "BraveSoftware/Brave-Browser/User Data"),
        ] {
            for profile in profiles(folder) {
                let is_profile = profile
                    .file_name()
                    .map(|n| n.to_string_lossy())
                    .is_some_and(|n| n == "Default" || n.starts_with("Profile "));
                if is_profile {
                    found.extend(["Cache", "Code Cache", "GPUCache"].map(|cache| (name, profile.join(cache))));
                }
            }
        }
        for profile in profiles("Mozilla/Firefox/Profiles") {
            found.push(("Mozilla Firefox Cache", profile.join("cache2")));
        }
        found
    }

    /// Temporary files nobody touched for a while, crash dumps and web caches of Windows.
    #[cfg(windows)]
    fn collect_windows_temp_targets(local: &Path, specs: &mut Vec<SweepTargetSpec>) {
        const UNUSED_FOR: std::time::Duration = std::time::Duration::from_secs(3 * 86_400);
        let mut targets: Vec<(PathBuf, String)> = fs::read_dir(local.join("Temp"))
            .into_iter()
            .flat_map(|entries| entries.flatten())
            .filter(|entry| {
                // Installers and open programs still use the recent ones.
                entry
                    .metadata()
                    .and_then(|meta| meta.modified())
                    .is_ok_and(|time| time.elapsed().is_ok_and(|age| age > UNUSED_FOR))
            })
            .map(|entry| (entry.path(), format!("Temporary: {}", entry.file_name().to_string_lossy())))
            .collect();
        targets.push((local.join("CrashDumps"), "Crash dumps".into()));
        targets.push((join(local, "Microsoft/Windows/INetCache"), "Windows web cache".into()));
        targets.push((local.join("D3DSCache"), "Graphics shader cache".into()));
        for (path, name) in targets {
            specs.push(SweepTargetSpec {
                path,
                name,
                sweep_group: "caches",
                group_label: "App Caches & Logs",
                category: "temporary",
                rec_group: RecommendationGroup::SafeToReview,
                risk_level: RiskLevel::Low,
                reason: "Temporary data that Windows and its programs make again.".to_string(),
                expected_consequences: "Programs recreate what they still need.".to_string(),
                recommended_action: format!("Move to the {BIN}. Files in use stay where they are."),
                min_bytes: 2 * 1024 * 1024,
                default_selected: false,
                is_build_output: false,
            });
        }
    }

    fn collect_system_and_app_cache_targets(home_path: &Path, specs: &mut Vec<SweepTargetSpec>) {
        #[cfg(target_os = "macos")]
        {
            let caches_dir = join(home_path, "Library/Caches");
            if let Ok(entries) = fs::read_dir(&caches_dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if !p.is_dir() {
                        continue;
                    }
                    let name = entry.file_name().to_string_lossy().to_string();
                    let lower = name.to_lowercase();
                    if lower.starts_with("com.apple.")
                        || lower == "homebrew"
                        || lower == "cloudkit"
                        || lower == "google"
                        || lower == "microsoft edge"
                        || lower == "firefox"
                        || lower == "bravesoftware"
                        || lower == "company.thebrowser.browser"
                        || lower == "cocoapods"
                        || lower == "yarn"
                        || lower.contains("diskatlas")
                    {
                        continue;
                    }
                    specs.push(SweepTargetSpec {
                        path: p,
                        name: format!("App Cache: {}", name),
                        sweep_group: "caches",
                        group_label: "App Caches & Logs",
                        category: "temporary",
                        rec_group: RecommendationGroup::SafeToReview,
                        risk_level: RiskLevel::Low,
                        reason: "Application cache directory in ~/Library/Caches.".to_string(),
                        expected_consequences:
                            "Applications regenerate temporary cache files as needed without losing user settings."
                                .to_string(),
                        recommended_action: format!("Move application cache to the {BIN}."),
                        min_bytes: 5 * 1024 * 1024,
                        default_selected: false,
                        is_build_output: false,
                    });
                }
            }

            let logs_dir = join(home_path, "Library/Logs");
            if let Ok(entries) = fs::read_dir(&logs_dir) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if !p.is_dir() {
                        continue;
                    }
                    let name = entry.file_name().to_string_lossy().to_string();
                    specs.push(SweepTargetSpec {
                        path: p,
                        name: format!("App Logs: {}", name),
                        sweep_group: "logs",
                        group_label: "Logs & Crash Reports",
                        category: "temporary",
                        rec_group: RecommendationGroup::SafeToReview,
                        risk_level: RiskLevel::Low,
                        reason: "Historical application log and diagnostic files.".to_string(),
                        expected_consequences:
                            "Diagnostic history is cleared while apps keep running normally."
                                .to_string(),
                        recommended_action: format!("Move old logs to the {BIN}."),
                        min_bytes: 2 * 1024 * 1024,
                        default_selected: true,
                        is_build_output: false,
                    });
                }
            }
        }
        #[cfg(windows)]
        Self::collect_windows_temp_targets(&join(home_path, "AppData/Local"), specs);
        #[cfg(not(target_os = "macos"))]
        {
            let local_cache = home_path.join(".cache");
            if let Ok(entries) = fs::read_dir(&local_cache) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if !p.is_dir() {
                        continue;
                    }
                    let name = entry.file_name().to_string_lossy().to_string();
                    specs.push(SweepTargetSpec {
                        path: p,
                        name: format!("User Cache: {}", name),
                        sweep_group: "caches",
                        group_label: "App Caches & Logs",
                        category: "temporary",
                        rec_group: RecommendationGroup::SafeToReview,
                        risk_level: RiskLevel::Low,
                        reason: "User cache folder in ~/.cache.".to_string(),
                        expected_consequences: "Apps recreate caches automatically.".to_string(),
                        recommended_action: format!("Move cache folder to the {BIN}."),
                        min_bytes: 5 * 1024 * 1024,
                        default_selected: false,
                        is_build_output: false,
                    });
                }
            }
        }
    }

    /// The name alone says little: people also call ordinary folders `build` or `dist`. The project
    /// file beside it, or the marker inside it, shows that a tool can make the folder again.
    fn is_build_output(project: &Path, folder: &Path, name: &str) -> bool {
        let markers: &[&str] = match name {
            "node_modules" => &["package.json"],
            "target" => &["Cargo.toml", "pom.xml", "build.sbt"],
            "dist" => &["package.json", "pyproject.toml", "setup.py"],
            "build" => &[
                "build.gradle", "build.gradle.kts", "CMakeLists.txt", "package.json", "pubspec.yaml",
                "pyproject.toml", "setup.py",
            ],
            ".venv" => return folder.join("pyvenv.cfg").is_file(),
            _ => return false,
        };
        markers.iter().any(|marker| project.join(marker).is_file())
    }

    /// `age_days` counts from the newest file anywhere inside, not from the folder itself.
    fn rate_build_output(item: &mut QuickSweepItem) {
        const OLD_AFTER_DAYS: i64 = 45;
        if item.age_days >= OLD_AFTER_DAYS {
            item.reason = format!("Build output or dependencies, unchanged for {} days.", item.age_days);
            if !item.is_blocked {
                item.rec_group = RecommendationGroup::SafeToReview;
            }
            if !item.path.ends_with("node_modules") {
                item.risk_level = RiskLevel::Low;
            }
        } else {
            item.reason = "Build output or dependencies of a project you used recently.".to_string();
        }
    }

    fn collect_stale_project_build_targets(
        home_path: &Path,
        specs: &mut Vec<SweepTargetSpec>,
    ) {
        let roots = [
            home_path.join("Projects"),
            home_path.join("Developer"),
            home_path.join("Desktop"),
            home_path.join("Documents"),
            home_path.join("IdeaProjects"),
            home_path.join("AndroidStudioProjects"),
        ];

        let mut stack: Vec<(PathBuf, usize)> = roots
            .into_iter()
            .filter(|p| p.is_dir())
            .map(|p| (p, 0usize))
            .collect();

        while let Some((dir, depth)) = stack.pop() {
            if depth > 3 {
                continue;
            }
            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let p = entry.path();
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with('.') && name != ".venv" {
                    continue;
                }
                let Ok(meta) = fs::symlink_metadata(&p) else {
                    continue;
                };
                if meta.file_type().is_symlink() || !meta.is_dir() {
                    continue;
                }
                if Self::is_build_output(&dir, &p, &name) {
                    let project_name = dir
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_else(|| dir.to_string_lossy().to_string());
                    specs.push(SweepTargetSpec {
                        path: p,
                        name: format!("{} / {}", project_name, name),
                        sweep_group: "dev_caches",
                        group_label: "Developer & Build Caches",
                        category: "developer",
                        rec_group: RecommendationGroup::ReviewRequired,
                        risk_level: RiskLevel::Moderate,
                        reason: String::new(),
                        expected_consequences:
                            "Source code stays intact; rebuild or run package install before running that project."
                                .to_string(),
                        recommended_action: format!("Move old build output or dependencies to the {BIN}."),
                        min_bytes: 50 * 1024 * 1024,
                        default_selected: false,
                        is_build_output: true,
                    });
                    continue;
                }
                if depth < 3 {
                    stack.push((p, depth + 1));
                }
            }
        }
    }

    fn scan_large_downloads(home_path: &Path, now_secs: i64) -> Vec<QuickSweepItem> {
        let downloads_dir = home_path.join("Downloads");
        let Ok(entries) = fs::read_dir(&downloads_dir) else {
            return Vec::new();
        };

        let mut items = Vec::new();
        for entry in entries.flatten() {
            let p = entry.path();
            let Ok(meta) = fs::symlink_metadata(&p) else {
                continue;
            };
            if meta.file_type().is_symlink() || !meta.is_file() {
                continue;
            }
            let (sz, _) = effective_file_size(&meta);
            if sz < 25 * 1024 * 1024 {
                continue;
            }
            let ext = p
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            if !matches!(
                ext.as_str(),
                "dmg" | "pkg" | "iso" | "zip" | "tar" | "gz" | "tgz" | "7z" | "rar" | "exe" | "msi"
            ) {
                continue;
            }
            let mod_secs = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok().map(|d| d.as_secs() as i64))
                .unwrap_or(now_secs);
            let age_days = ((now_secs - mod_secs).max(0)) / 86_400;
            let name = entry.file_name().to_string_lossy().to_string();
            // An installer can be downloaded again; an archive may be the only copy of its contents.
            let is_installer = matches!(ext.as_str(), "dmg" | "pkg" | "iso" | "exe" | "msi");
            let is_old = is_installer && age_days >= 30;
            let (is_cloud, cloud_warning) = safeguards::detect_cloud_sync(&p);
            let (is_critical, critical_reason) = safeguards::is_system_critical_path(&p);

            items.push(QuickSweepItem {
                id: format!("qs-dl-{}", Uuid::new_v4()),
                path: p.to_string_lossy().to_string(),
                name,
                size_bytes: sz,
                file_count: 1,
                sweep_group: "downloads".to_string(),
                group_label: "Installers & Large Downloads".to_string(),
                category: "archives".to_string(),
                rec_group: if is_old {
                    RecommendationGroup::SafeToReview
                } else {
                    RecommendationGroup::ReviewRequired
                },
                risk_level: if is_installer { RiskLevel::Low } else { RiskLevel::Moderate },
                reason: if is_installer {
                    format!("Downloaded .{} installer, unchanged for {} days.", ext, age_days)
                } else {
                    format!("Large .{} archive in Downloads, unchanged for {} days.", ext, age_days)
                },
                expected_consequences: if is_installer {
                    format!("Installed applications keep working; the installer moves to the {BIN}.")
                } else {
                    format!("This archive may be the only copy of its contents. It moves to the {BIN}.")
                },
                recommended_action: format!("Move unneeded installer or archive to the {BIN}."),
                age_days,
                is_cloud_synced: is_cloud,
                cloud_warning,
                is_blocked: is_critical,
                block_reason: critical_reason.map(|s| s.to_string()),
                selected: is_old && !is_critical && !is_cloud,
                exists_on_disk: true,
            });
        }
        items
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("diskatlas_sweep_{name}_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn models_and_phone_backups_are_never_preselected() {
        let home = temp_dir("backups");
        let backup = join(&home, if cfg!(windows) {
            "Apple/MobileSync/Backup/0001"
        } else {
            "Library/Application Support/MobileSync/Backup/0001"
        });
        fs::create_dir_all(&backup).unwrap();
        fs::write(
            backup.join("Info.plist"),
            "<plist><dict><key>Device Name</key><string>Alex's iPhone</string></dict></plist>",
        )
        .unwrap();
        let mut specs = Vec::new();
        QuickSweepService::collect_models_and_backups(&home, &mut specs);
        assert!(specs.iter().any(|s| s.name == "Backup of Alex's iPhone" && s.path == backup));
        for spec in &specs {
            assert!(!spec.default_selected && spec.rec_group == RecommendationGroup::ReviewRequired, "{}", spec.name);
            assert!(!spec.path.ends_with("huggingface"), "the sign-in key stays");
        }
        let _ = fs::remove_dir_all(home);
    }

    #[test]
    fn only_folders_a_tool_can_make_again_are_build_output() {
        let dir = temp_dir("build");
        for name in ["build", "dist", "node_modules", "target", ".venv"] {
            assert!(!QuickSweepService::is_build_output(&dir, &dir.join(name), name), "{name}");
        }
        fs::write(dir.join("package.json"), "{}").unwrap();
        assert!(QuickSweepService::is_build_output(&dir, &dir.join("node_modules"), "node_modules"));
        assert!(!QuickSweepService::is_build_output(&dir, &dir.join("target"), "target"));
        assert!(!QuickSweepService::is_build_output(&dir, &dir.join("photos"), "photos"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn windows_browser_caches_leave_profiles_alone() {
        let dir = temp_dir("browser");
        for folder in ["Google/Chrome/User Data/Default", "Google/Chrome/User Data/Profile 2",
            "Google/Chrome/User Data/Crashpad", "Mozilla/Firefox/Profiles/x.default"] {
            fs::create_dir_all(join(&dir, folder)).unwrap();
        }
        let found = QuickSweepService::windows_browser_caches(&dir);
        assert_eq!(found.len(), 7);
        for (_, path) in &found {
            let last = path.file_name().unwrap().to_string_lossy().to_lowercase();
            assert!(last.contains("cache"), "{}", path.display());
        }
        fs::remove_dir_all(&dir).unwrap();
    }
}
