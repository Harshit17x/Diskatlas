use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Instant;

use crate::error::Result;
use crate::models::cleanup::{
    AppAssociatedPath, AppLeftoverItem, ApplicationsInventoryReport, InstalledAppInfo,
};
use crate::services::home::home_dir;
use crate::services::scanner::fast_walker::measure_dir_parallel;

pub struct ApplicationsService;

#[derive(Debug, Clone)]
struct RawBundle {
    name: String,
    bundle_id: Option<String>,
    version: Option<String>,
    app_path: PathBuf,
    is_system: bool,
    /// What the installer wrote down, for programs whose folder is not known.
    reported_bytes: u64,
}

impl ApplicationsService {
    /// Inspects installed macOS applications, measures bundles and associated Library data
    /// in parallel, and surfaces orphaned app leftovers (`mo uninstall` workflow).
    pub fn inspect_installed_applications() -> Result<ApplicationsInventoryReport> {
        let started = Instant::now();
        let home_path = home_dir().unwrap_or_else(|| PathBuf::from("."));

        let all_bundles = Self::discover_app_bundles(&home_path);
        let installed_ids: HashSet<String> = all_bundles
            .iter()
            .filter_map(|b| b.bundle_id.as_ref().map(|s| s.to_lowercase()))
            .collect();
        let installed_names: HashSet<String> = all_bundles
            .iter()
            .map(|b| Self::normalize_app_token(&b.name))
            .collect();

        // Discover ~/Library candidates once
        let lib_candidates = Self::collect_library_entries(&home_path);

        // Measure all app bundles & library entries concurrently using bounded worker queue
        let user_bundles: Vec<RawBundle> = all_bundles
            .into_iter()
            .filter(|b| !b.is_system)
            .collect();

        let bundle_sizes: Vec<(u64, u64)> = std::thread::scope(|scope| {
            let mut results = vec![(0u64, 0u64); user_bundles.len()];
            let chunk_size = (user_bundles.len() / 6).max(1);
            let chunks: Vec<_> = user_bundles.chunks(chunk_size).collect();
            let handles: Vec<_> = chunks
                .into_iter()
                .map(|chunk| {
                    scope.spawn(move || {
                        chunk
                            .iter()
                            .map(|b| {
                                if b.app_path.as_os_str().is_empty() {
                                    return (b.reported_bytes, 0);
                                }
                                let st = measure_dir_parallel(&b.app_path);
                                (st.size_bytes, st.file_count)
                            })
                            .collect::<Vec<_>>()
                    })
                })
                .collect();
            let mut idx = 0usize;
            for h in handles {
                if let Ok(vec_res) = h.join() {
                    for pair in vec_res {
                        if idx < results.len() {
                            results[idx] = pair;
                            idx += 1;
                        }
                    }
                }
            }
            results
        });

        let lib_measured: Vec<(LibCandidate, u64, u64)> = std::thread::scope(|scope| {
            if lib_candidates.is_empty() {
                return Vec::new();
            }
            let chunk_size = (lib_candidates.len() / 6).max(1);
            let handles: Vec<_> = lib_candidates
                .chunks(chunk_size)
                .map(|chunk| {
                    scope.spawn(move || {
                        chunk
                            .iter()
                            .cloned()
                            .map(|c| {
                                let st = measure_dir_parallel(&c.path);
                                (c, st.size_bytes, st.file_count)
                            })
                            .collect::<Vec<_>>()
                    })
                })
                .collect();
            let mut out = Vec::with_capacity(lib_candidates.len());
            for h in handles {
                if let Ok(vec_res) = h.join() {
                    out.extend(vec_res);
                }
            }
            out
        });

        let mut matched_lib_indices: HashSet<usize> = HashSet::new();
        let mut apps: Vec<InstalledAppInfo> = Vec::with_capacity(user_bundles.len());

        for (b_idx, bundle) in user_bundles.iter().enumerate() {
            let (bundle_size, _) = bundle_sizes.get(b_idx).copied().unwrap_or((0, 0));
            let norm_name = Self::normalize_app_token(&bundle.name);
            let bid_lower = bundle.bundle_id.as_ref().map(|s| s.to_lowercase());

            let mut associated: Vec<AppAssociatedPath> = Vec::new();
            let mut support_bytes = 0u64;
            let mut cache_bytes = 0u64;

            for (l_idx, (cand, sz, _)) in lib_measured.iter().enumerate() {
                if *sz == 0 {
                    continue;
                }
                if Self::belongs_to_app(&cand.entry_name, bid_lower.as_deref(), &norm_name, &installed_ids) {
                    matched_lib_indices.insert(l_idx);
                    support_bytes = support_bytes.saturating_add(*sz);
                    if cand.is_cache_safe {
                        cache_bytes = cache_bytes.saturating_add(*sz);
                    }
                    associated.push(AppAssociatedPath {
                        path: cand.path.to_string_lossy().to_string(),
                        kind: cand.kind.to_string(),
                        size_bytes: *sz,
                        is_cache_safe: cand.is_cache_safe,
                    });
                }
            }

            associated.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
            let is_apple_protected = bid_lower
                .as_ref()
                .map(|s| s.starts_with("com.apple."))
                .unwrap_or(false);

            apps.push(InstalledAppInfo {
                id: format!("app-{}", b_idx),
                name: bundle.name.clone(),
                bundle_id: bundle.bundle_id.clone(),
                version: bundle.version.clone(),
                app_path: bundle.app_path.to_string_lossy().to_string(),
                bundle_size_bytes: bundle_size,
                support_size_bytes: support_bytes,
                cache_size_bytes: cache_bytes,
                associated_paths: associated,
                is_system_app: is_apple_protected,
            });
        }

        apps.sort_by(|a, b| {
            (b.bundle_size_bytes + b.support_size_bytes)
                .cmp(&(a.bundle_size_bytes + a.support_size_bytes))
        });

        let leftovers = Self::extract_orphaned_leftovers(
            &lib_measured,
            &matched_lib_indices,
            &installed_ids,
            &installed_names,
        );

        let total_apps_bytes = apps.iter().map(|a| a.bundle_size_bytes).sum();
        let total_support_bytes = apps.iter().map(|a| a.support_size_bytes).sum();
        let total_leftovers_bytes = leftovers.iter().map(|l| l.size_bytes).sum();

        Ok(ApplicationsInventoryReport {
            apps,
            leftovers,
            total_apps_bytes,
            total_support_bytes,
            total_leftovers_bytes,
            scan_duration_millis: started.elapsed().as_millis() as u64,
        })
    }

    /// Lightweight helper reused by Quick Sweep to surface orphaned app cache/container leftovers.
    pub fn find_app_leftovers() -> Vec<AppLeftoverItem> {
        let home_path = home_dir().unwrap_or_else(|| PathBuf::from("."));

        let all_bundles = Self::discover_app_bundles(&home_path);
        let installed_ids: HashSet<String> = all_bundles
            .iter()
            .filter_map(|b| b.bundle_id.as_ref().map(|s| s.to_lowercase()))
            .collect();
        let installed_names: HashSet<String> = all_bundles
            .iter()
            .map(|b| Self::normalize_app_token(&b.name))
            .collect();

        let lib_candidates: Vec<LibCandidate> = Self::collect_library_entries(&home_path)
            .into_iter()
            .filter(|c| c.is_cache_safe || c.kind == "container")
            .filter(|c| !Self::is_system_or_active_runtime(&c.entry_name, &installed_ids, &installed_names))
            .collect();

        if lib_candidates.is_empty() {
            return Vec::new();
        }

        let measured: Vec<(LibCandidate, u64, u64)> = std::thread::scope(|scope| {
            let chunk_size = (lib_candidates.len() / 6).max(1);
            let handles: Vec<_> = lib_candidates
                .chunks(chunk_size)
                .map(|chunk| {
                    scope.spawn(move || {
                        chunk
                            .iter()
                            .cloned()
                            .map(|c| {
                                let st = measure_dir_parallel(&c.path);
                                (c, st.size_bytes, st.file_count)
                            })
                            .collect::<Vec<_>>()
                    })
                })
                .collect();
            let mut out = Vec::with_capacity(lib_candidates.len());
            for h in handles {
                if let Ok(v) = h.join() {
                    out.extend(v);
                }
            }
            out
        });

        Self::extract_orphaned_leftovers(&measured, &HashSet::new(), &installed_ids, &installed_names)
    }

    fn is_system_or_active_runtime(
        entry_name: &str,
        installed_ids: &HashSet<String>,
        installed_names: &HashSet<String>,
    ) -> bool {
        let lower = entry_name.to_lowercase();
        let norm = Self::normalize_app_token(entry_name);
        if lower.starts_with("com.apple.")
            || lower.starts_with("apple.")
            || lower.contains("diskatlas")
            || matches!(
                lower.as_str(),
                "homebrew"
                    | "pip"
                    | "uv"
                    | "yarn"
                    | "typescript"
                    | "node-gyp"
                    | "cloudkit"
                    | "metadata"
                    | "coresimulator"
                    | "familycircled"
                    | "geoservices"
            )
        {
            return true;
        }
        if installed_ids
            .iter()
            .any(|bid| lower == *bid || lower.starts_with(&format!("{}.", bid)) || lower.contains(bid))
        {
            return true;
        }
        if norm.len() >= 4 && installed_names.iter().any(|n| n.len() >= 4 && (norm == *n || norm.contains(n))) {
            return true;
        }
        false
    }

    fn extract_orphaned_leftovers(
        lib_measured: &[(LibCandidate, u64, u64)],
        matched_indices: &HashSet<usize>,
        installed_ids: &HashSet<String>,
        installed_names: &HashSet<String>,
    ) -> Vec<AppLeftoverItem> {
        let mut leftovers = Vec::new();
        for (idx, (cand, size_bytes, file_count)) in lib_measured.iter().enumerate() {
            if matched_indices.contains(&idx) || *size_bytes < 1024 * 1024 {
                continue;
            }
            if !cand.is_cache_safe && cand.kind != "container" {
                continue;
            }
            if Self::is_system_or_active_runtime(&cand.entry_name, installed_ids, installed_names) {
                continue;
            }
            // Only flag reverse-DNS bundle identifiers or `.savedState` directories so generic folders
            // (like CLI tool caches) are never misclassified as orphaned app leftovers.
            let is_bundle_like = Self::looks_like_reverse_dns(&cand.entry_name)
                || cand.entry_name.ends_with(".savedState");
            if !is_bundle_like {
                continue;
            }

            let clean_hint = cand
                .entry_name
                .strip_suffix(".savedState")
                .unwrap_or(&cand.entry_name)
                .to_string();

            leftovers.push(AppLeftoverItem {
                id: format!("leftover-{}", idx),
                app_hint: clean_hint.clone(),
                bundle_id: if Self::looks_like_reverse_dns(&clean_hint) {
                    Some(clean_hint)
                } else {
                    None
                },
                path: cand.path.to_string_lossy().to_string(),
                kind: cand.kind.to_string(),
                size_bytes: *size_bytes,
                file_count: *file_count,
                is_cache_safe: cand.is_cache_safe,
                reason: format!(
                    "Residual {} directory that belongs to none of the apps in /Applications or ~/Applications.",
                    cand.kind.replace('_', " ")
                ),
            });
        }
        leftovers.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
        leftovers
    }

    fn looks_like_reverse_dns(name: &str) -> bool {
        let base = name.strip_suffix(".savedState").unwrap_or(name);
        let parts: Vec<&str> = base.split('.').collect();
        parts.len() >= 3
            && matches!(
                parts[0].to_ascii_lowercase().as_str(),
                "com" | "org" | "net" | "io" | "dev" | "app" | "ai" | "co" | "me" | "us" | "uk" | "de" | "fr" | "jp" | "cn"
            )
            && parts[1].len() >= 2
    }

    /// Windows keeps a list of what is installed, so there is no need to look for programs.
    #[cfg(windows)]
    fn discover_app_bundles(_home_path: &Path) -> Vec<RawBundle> {
        crate::services::windows::installed_programs()
            .into_iter()
            .map(|program| RawBundle {
                is_system: false,
                name: program.name,
                bundle_id: program.publisher,
                version: program.version,
                app_path: program.folder.unwrap_or_default(),
                reported_bytes: program.reported_bytes,
            })
            .collect()
    }

    #[cfg(not(windows))]
    fn discover_app_bundles(home_path: &Path) -> Vec<RawBundle> {
        #[cfg(target_os = "macos")]
        let search_roots = vec![
            (PathBuf::from("/Applications"), false),
            (home_path.join("Applications"), false),
            (PathBuf::from("/System/Applications"), true),
        ];

        #[cfg(not(target_os = "macos"))]
        let search_roots: Vec<(PathBuf, bool)> = {
            let _ = home_path;
            Vec::new()
        };

        let mut seen_paths = HashSet::new();
        let mut bundles = Vec::new();

        // Setapp, Adobe and others keep their apps in folders of their own.
        const MAX_DEPTH: usize = 3;
        let mut folders: Vec<(PathBuf, bool, usize)> =
            search_roots.into_iter().map(|(root, is_sys)| (root, is_sys, 0)).collect();
        while let Some((folder, is_sys, depth)) = folders.pop() {
            let Ok(entries) = fs::read_dir(&folder) else {
                continue;
            };
            for entry in entries.flatten() {
                let p = entry.path();
                if p.extension().and_then(|e| e.to_str()) != Some("app") || !p.is_dir() {
                    if depth < MAX_DEPTH && entry.file_type().is_ok_and(|t| t.is_dir()) {
                        folders.push((p, is_sys, depth + 1));
                    }
                    continue;
                }
                if !seen_paths.insert(p.clone()) {
                    continue;
                }
                let fallback_name = p
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Application")
                    .to_string();
                let plist_path = p.join("Contents/Info.plist");
                let meta = Self::parse_info_plist(&plist_path);
                bundles.push(RawBundle {
                    name: meta
                        .get("CFBundleDisplayName")
                        .or_else(|| meta.get("CFBundleName"))
                        .cloned()
                        .unwrap_or(fallback_name),
                    bundle_id: meta.get("CFBundleIdentifier").cloned(),
                    version: meta
                        .get("CFBundleShortVersionString")
                        .or_else(|| meta.get("CFBundleVersion"))
                        .cloned(),
                    app_path: p,
                    is_system: is_sys,
                    reported_bytes: 0,
                });
            }
        }

        bundles
    }

    fn collect_library_entries(home_path: &Path) -> Vec<LibCandidate> {
        #[cfg(target_os = "macos")]
        {
            let lib = home_path.join("Library");
            let specs = [
                (lib.join("Caches"), "cache", true),
                (lib.join("Saved Application State"), "saved_state", true),
                // Cookies, sign-ins and saved data, not caches.
                (lib.join("HTTPStorages"), "http_storage", false),
                (lib.join("WebKit"), "webkit", false),
                (lib.join("Logs"), "logs", true),
                (lib.join("Containers"), "container", false),
                (lib.join("Application Support"), "support", false),
                (lib.join("Preferences"), "preferences", false),
                (lib.join("LaunchAgents"), "launch_agent", false),
            ];

            let mut out = Vec::new();
            for (dir, kind, is_cache_safe) in specs {
                let Ok(entries) = fs::read_dir(&dir) else {
                    continue;
                };
                for entry in entries.flatten() {
                    let p = entry.path();
                    let name = entry.file_name().to_string_lossy().to_string();
                    out.push(LibCandidate {
                        path: p,
                        entry_name: name,
                        kind,
                        is_cache_safe,
                    });
                }
            }
            out
        }
        #[cfg(windows)]
        {
            ["Local", "Roaming"]
                .iter()
                .filter_map(|kind| fs::read_dir(home_path.join("AppData").join(kind)).ok())
                .flat_map(|entries| entries.flatten())
                .map(|entry| LibCandidate {
                    path: entry.path(),
                    entry_name: entry.file_name().to_string_lossy().to_string(),
                    kind: "support",
                    is_cache_safe: false,
                })
                .collect()
        }
        #[cfg(not(any(target_os = "macos", windows)))]
        {
            let _ = home_path;
            Vec::new()
        }
    }

    /// Uninstalling an app removes these entries too, so a similar name is not enough: `Code` must
    /// not claim `com.apple.dt.Xcode`, and Chrome must not claim the data of Chrome Canary.
    fn belongs_to_app(
        entry_name: &str,
        bundle_id: Option<&str>,
        app_token: &str,
        installed_ids: &HashSet<String>,
    ) -> bool {
        let entry = entry_name.to_lowercase();
        let is_part_of = |id: &str| {
            entry.strip_prefix(id).is_some_and(|rest| rest.is_empty() || rest.starts_with('.'))
        };
        // On Windows there is a publisher in place of the id, which many programs share.
        let has_id = !cfg!(windows)
            && bundle_id.is_some_and(|id| {
                is_part_of(id)
                    && !installed_ids.iter().any(|other| other.len() > id.len() && is_part_of(other))
            });
        has_id || (app_token.len() >= 4 && Self::normalize_app_token(entry_name) == app_token)
    }

    fn normalize_app_token(s: &str) -> String {
        s.chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .map(|c| c.to_ascii_lowercase())
            .collect()
    }

    /// The property list in `path` as XML. Only macOS can read the binary kind.
    fn read_plist(path: &Path) -> Option<String> {
        let bytes = fs::read(path).ok()?;
        if !bytes.starts_with(b"bplist") {
            return Some(String::from_utf8_lossy(&bytes).into_owned());
        }
        let out = Command::new("/usr/bin/plutil")
            .args(["-convert", "xml1", "-o", "-"])
            .arg(path)
            .stderr(Stdio::null())
            .output()
            .ok()?;
        out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
    }

    /// One text value of a property list.
    pub fn plist_text(path: &Path, key: &str) -> Option<String> {
        Self::extract_xml_plist_string(&Self::read_plist(path)?, key)
    }

    #[cfg_attr(windows, allow(dead_code))]
    fn parse_info_plist(plist_path: &Path) -> HashMap<String, String> {
        let mut map = HashMap::new();
        let Some(xml) = Self::read_plist(plist_path) else {
            return map;
        };

        for key in [
            "CFBundleIdentifier",
            "CFBundleDisplayName",
            "CFBundleName",
            "CFBundleShortVersionString",
            "CFBundleVersion",
        ] {
            if let Some(val) = Self::extract_xml_plist_string(&xml, key) {
                map.insert(key.to_string(), val);
            }
        }
        map
    }

    fn extract_xml_plist_string(xml: &str, key: &str) -> Option<String> {
        let needle = format!("<key>{}</key>", key);
        let pos = xml.find(&needle)?;
        let after_key = &xml[pos + needle.len()..];
        let str_start = after_key.find("<string>")?;
        // Ensure another <key> didn't appear before <string> (e.g. non-string value)
        if let Some(next_key) = after_key.find("<key>") {
            if next_key < str_start {
                return None;
            }
        }
        let val_start = str_start + "<string>".len();
        let rest = &after_key[val_start..];
        let val_end = rest.find("</string>")?;
        let raw = rest[..val_end].trim();
        if raw.is_empty() {
            None
        } else {
            Some(
                raw.replace("&amp;", "&")
                    .replace("&lt;", "<")
                    .replace("&gt;", ">"),
            )
        }
    }
}

#[derive(Debug, Clone)]
struct LibCandidate {
    path: PathBuf,
    entry_name: String,
    kind: &'static str,
    is_cache_safe: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn apps_only_claim_their_own_data() {
        let installed: HashSet<String> =
            ["com.microsoft.vscode", "com.google.chrome", "com.google.chrome.canary"].map(String::from).into();
        let owns = |entry: &str, id: &str, token: &str| {
            ApplicationsService::belongs_to_app(entry, Some(id), token, &installed)
        };
        assert!(owns("Code", "com.microsoft.vscode", "code"));
        assert!(!owns("com.apple.dt.Xcode", "com.microsoft.vscode", "code"));
        assert!(!owns("Code Notes", "com.microsoft.vscode", "code"));
        if !cfg!(windows) {
            assert!(owns("com.microsoft.VSCode", "com.microsoft.vscode", "code"));
            assert!(owns("com.microsoft.VSCode.ShipIt", "com.microsoft.vscode", "code"));
            assert!(!owns("com.microsoft.VSCodeInsiders", "com.microsoft.vscode", "code"));
            assert!(owns("com.google.Chrome.plist", "com.google.chrome", "googlechrome"));
            assert!(!owns("com.google.Chrome.canary", "com.google.chrome", "googlechrome"));
        }
    }

    #[test]
    fn test_xml_plist_extraction_and_reverse_dns() {
        let xml = r#"
        <?xml version="1.0" encoding="UTF-8"?>
        <plist version="1.0">
        <dict>
            <key>CFBundleDisplayName</key>
            <string>Acme &amp; Co</string>
            <key>CFBundleIdentifier</key>
            <string>com.acme.studio</string>
            <key>CFBundleShortVersionString</key>
            <string>2.4.1</string>
        </dict>
        </plist>
        "#;
        assert_eq!(
            ApplicationsService::extract_xml_plist_string(xml, "CFBundleDisplayName").as_deref(),
            Some("Acme & Co")
        );
        assert_eq!(
            ApplicationsService::extract_xml_plist_string(xml, "CFBundleIdentifier").as_deref(),
            Some("com.acme.studio")
        );
        assert!(ApplicationsService::looks_like_reverse_dns("com.acme.studio"));
        assert!(ApplicationsService::looks_like_reverse_dns("io.example.App.savedState"));
        assert!(!ApplicationsService::looks_like_reverse_dns("random_folder"));
    }
}
