use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};
use rusqlite::{params, Connection};
use tracing::info;
use uuid::Uuid;

use crate::error::Result;
use crate::models::intelligence::*;
use crate::storage::DbPool;

pub struct IntelligenceService;

const INSTALLER_EXTENSIONS: &[&str] = &["dmg", "pkg", "iso", "exe", "msi", "deb", "rpm", "apk", "apks", "xapk"];
const VIDEO_EXTENSIONS: &[&str] = &["mp4", "mkv", "mov", "avi", "wmv", "m4v", "flv"];
const LARGE_VIDEO_MIN_BYTES: i64 = 1024 * 1024 * 1024;

fn path_segments(path: &str) -> Vec<&str> {
    path.split(['/', '\\']).collect()
}

/// Folders between a user's own Downloads folder and the file, or `None` when the path is not
/// inside one. App caches and simulators also contain folders called "Downloads", so only
/// `<root>/Users|home/<user>/Downloads` counts, and `Download` at the top of Android's storage.
fn folders_below_user_downloads(path: &str) -> Option<Vec<&str>> {
    let segments = path_segments(path);
    if let ["", "storage", "emulated", _, "Download", folders @ .., _name] = segments.as_slice() {
        return Some(folders.to_vec());
    }
    let is_downloads = segments.len() > 4
        && (segments[1].eq_ignore_ascii_case("users") || segments[1] == "home")
        && segments[3].eq_ignore_ascii_case("downloads");
    is_downloads.then(|| segments[4..segments.len() - 1].to_vec())
}

/// True when a folder is part of installed software, tool data or a dependency tree rather than
/// something the user works on. Deleting pieces of those breaks the software that owns them.
fn belongs_to_installed_software(folder: &str) -> bool {
    path_segments(folder).iter().any(|segment| {
        let lower = segment.to_ascii_lowercase();
        lower.starts_with('.')
            || [".app", ".framework", ".bundle"].iter().any(|ext| lower.ends_with(ext))
            || matches!(
                lower.as_str(),
                "node_modules" | "library" | "applications" | "caskroom" | "cellar"
                    | "program files" | "program files (x86)" | "programdata" | "appdata" | "windows"
            )
    })
}

/// Keeps one recommendation per path and drops anything inside a folder that is itself
/// recommended, so recoverable space is never counted twice.
fn remove_overlapping(recommendations: &mut Vec<StorageRecommendation>) {
    let mut seen: HashSet<String> = HashSet::new();
    recommendations.retain(|r| seen.insert(r.path.clone()));
    recommendations.retain(|r| {
        !r.path
            .char_indices()
            .any(|(i, c)| i > 0 && (c == '/' || c == '\\') && seen.contains(&r.path[..i]))
    });
}

impl IntelligenceService {
    /// Returns cached recommendations profile if available, or computes & persists it when missing/forced.
    pub fn get_or_generate_profile(
        db_pool: &DbPool,
        session_id: Option<&str>,
        force_refresh: bool,
    ) -> Result<StorageIntelligenceProfile> {
        if !force_refresh {
            let cached = db_pool.with_read_conn(|conn| {
                let sid = crate::storage::resolve_session_id(conn, session_id)?;
                let has_marker: bool = conn
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM app_settings WHERE key = ?1)",
                        [format!("intel_generated:{}", sid)],
                        |row| row.get(0),
                    )
                    .unwrap_or(false);
                if !has_marker {
                    return Ok(None);
                }
                let (drive_id, total_scanned_bytes): (String, i64) = conn.query_row(
                    "SELECT drive_id, COALESCE(total_bytes, 0) FROM scan_sessions WHERE id = ?1",
                    [&sid],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )?;
                let recs = Self::load_persisted_recommendations(conn, &sid)?;
                Ok(Some(Self::build_profile_from_recommendations(
                    conn,
                    sid,
                    drive_id,
                    total_scanned_bytes,
                    recs,
                )?))
            })?;

            if let Some(profile) = cached {
                return Ok(profile);
            }
        }

        let conn = db_pool.lock_conn();
        Self::generate_intelligence_profile(&conn, session_id)
    }

    /// Generates full Storage Intelligence profile: findings, consumers, and evidence-backed recommendations
    pub fn generate_intelligence_profile(
        conn: &Connection,
        session_id: Option<&str>,
    ) -> Result<StorageIntelligenceProfile> {
        let sid = crate::storage::resolve_session_id(conn, session_id)?;

        // Fetch session metrics and drive ID
        let (drive_id, total_scanned_bytes): (String, i64) = conn.query_row(
            "SELECT drive_id, COALESCE(total_bytes, 0) FROM scan_sessions WHERE id = ?1",
            [&sid],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;

        info!(session_id = %sid, "Generating Storage Intelligence recommendations and findings");

        // Clear existing generated recommendations for this session to ensure clean regeneration
        conn.execute(
            "DELETE FROM storage_recommendations WHERE session_id = ?1",
            [&sid],
        )?;

        let mut recommendations: Vec<StorageRecommendation> = Vec::new();
        let now_epoch = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        let ninety_days_ago = now_epoch - (90 * 86400);

        // -------------------------------------------------------------
        // RULE 1: Large files in the user's Downloads folder
        // Only installers left untouched for 90 days count as safe: they can be downloaded again.
        // Anything else may be the only copy, so it is offered for review and never pre-selected.
        // -------------------------------------------------------------
        {
            let mut stmt = conn.prepare(
                "SELECT path, name, LOWER(COALESCE(extension, '')), size_bytes, modified_at, category
                 FROM files
                 WHERE session_id = ?1 AND size_bytes >= 20971520 -- >= 20 MB
                   AND path LIKE '%Download%'
                   AND is_system = 0
                 ORDER BY size_bytes DESC"
            )?;

            let rows = stmt.query_map([&sid], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, i64>(3)?,
                    row.get::<_, Option<i64>>(4)?,
                    row.get::<_, Option<String>>(5)?,
                ))
            })?;

            let mut found = 0;
            for r in rows {
                if found >= 50 {
                    break;
                }
                let (path, name, extension, size_bytes, modified_at, category) = r?;
                let Some(folders) = folders_below_user_downloads(&path) else {
                    continue;
                };
                if folders.iter().any(|folder| belongs_to_installed_software(folder)) {
                    continue;
                }
                // Rule 5 already covers these.
                if size_bytes >= LARGE_VIDEO_MIN_BYTES && VIDEO_EXTENSIONS.contains(&extension.as_str()) {
                    continue;
                }
                found += 1;

                let is_installer =
                    folders.is_empty() && INSTALLER_EXTENSIONS.contains(&extension.as_str());
                let is_old = modified_at.is_some_and(|t| t > 0 && t < ninety_days_ago);

                let (group, risk_level, confidence) = if is_installer && is_old {
                    (RecommendationGroup::SafeToReview, RiskLevel::Low, 0.95)
                } else if is_installer {
                    (RecommendationGroup::ReviewRequired, RiskLevel::Low, 0.85)
                } else {
                    (RecommendationGroup::ReviewRequired, RiskLevel::Moderate, 0.5)
                };
                let (reason, consequences, action) = if is_installer {
                    (
                        if is_old {
                            format!("Installer in Downloads, unchanged for over 90 days ({}).", name)
                        } else {
                            format!("Recent installer in Downloads ({}).", name)
                        },
                        "Removing an installer does not uninstall software that is already installed.",
                        "Check that the software is installed or no longer needed, then remove the installer.",
                    )
                } else {
                    (
                        format!("Large file in Downloads ({}).", name),
                        if cfg!(windows) {
                            "This may be the only copy. Once the Recycle Bin is emptied it cannot be recovered."
                        } else {
                            "This may be the only copy. Once the Trash is emptied it cannot be recovered."
                        },
                        "Open the file and decide whether you still need it.",
                    )
                };

                recommendations.push(StorageRecommendation {
                    id: format!("rec-dl-{}", Uuid::new_v4()),
                    session_id: sid.clone(),
                    path,
                    name,
                    size_bytes,
                    category: category.unwrap_or_else(|| "downloads".to_string()),
                    group,
                    risk_level,
                    reason,
                    confidence,
                    recoverable_bytes: size_bytes,
                    expected_consequences: consequences.to_string(),
                    recommended_action: action.to_string(),
                    created_at: crate::storage::utc_iso_now(),
                });
            }
        }

        // -------------------------------------------------------------
        // RULE 2: Exact duplicate copies (Review Required)
        // Which copy to keep is the user's choice, and identical files inside apps or dependency
        // folders are each needed where they are.
        // -------------------------------------------------------------
        {
            // Find duplicate files from file_hashes table
            let mut stmt = conn.prepare(
                "SELECT fh.path, f.name, f.size_bytes, f.category, fh.sha256
                 FROM file_hashes fh
                 JOIN files f
                   ON f.path = fh.path
                  AND f.size_bytes = fh.size_bytes
                  AND COALESCE(f.modified_at, 0) = fh.modified_at
                  AND f.session_id = ?1
                 WHERE fh.sha256 IN (
                     SELECT sha256 FROM file_hashes GROUP BY sha256 HAVING COUNT(*) > 1
                 )
                 ORDER BY fh.sha256, f.size_bytes DESC"
            )?;

            let dup_rows = stmt.query_map([&sid], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, String>(4)?,
                ))
            })?;

            let mut hash_groups: HashMap<String, Vec<(String, String, i64, String)>> = HashMap::new();
            for r in dup_rows {
                let (path, name, size_bytes, cat, sha) = r?;
                let is_still_there = crate::services::analysis::current_version(Path::new(&path))
                    .is_some_and(|(size, _)| size == size_bytes);
                if !is_still_there || belongs_to_installed_software(&path) {
                    continue;
                }
                let category = cat.unwrap_or_else(|| "duplicates".to_string());
                hash_groups.entry(sha).or_default().push((path, name, size_bytes, category));
            }

            for (_, mut copies) in hash_groups {
                if copies.len() >= 2 {
                    copies.sort_by_key(|(path, ..)| copy_to_keep_order(path));
                    let (kept, ..) = copies.remove(0);

                    for (path, name, size_bytes, category) in copies {
                        recommendations.push(StorageRecommendation {
                            id: format!("rec-dup-{}", Uuid::new_v4()),
                            session_id: sid.clone(),
                            path,
                            name: name.clone(),
                            size_bytes,
                            category,
                            group: RecommendationGroup::ReviewRequired,
                            risk_level: RiskLevel::Low,
                            reason: format!("Exact copy of '{kept}'."),
                            confidence: 1.0,
                            recoverable_bytes: size_bytes,
                            expected_consequences: "At least one identical copy stays on disk.".to_string(),
                            recommended_action: "Check which copy you want to keep before removing this one.".to_string(),
                            created_at: crate::storage::utc_iso_now(),
                        });
                    }
                }
            }
        }

        // -------------------------------------------------------------
        // RULE 3: Developer Build Outputs & Dependencies
        // A folder name proves nothing on its own, so a matching project file must sit beside it.
        // -------------------------------------------------------------
        {
            let mut stmt = conn.prepare(
                "SELECT path, name, total_size_bytes, modified_at, COALESCE(parent_path, '')
                 FROM directories
                 WHERE session_id = ?1
                   AND name IN ('target', 'node_modules', 'dist', 'build', '.output', 'cmake-build-debug', 'cmake-build-release')
                   AND total_size_bytes >= 52428800 -- >= 50 MB
                 ORDER BY total_size_bytes DESC"
            )?;
            let mut marker_stmt = conn.prepare(
                "SELECT name FROM files WHERE session_id = ?1 AND parent_path = ?2
                 AND name IN ('Cargo.toml', 'pom.xml', 'package.json', 'build.gradle', 'build.gradle.kts',
                              'CMakeLists.txt', 'pyproject.toml', 'setup.py')"
            )?;

            let dev_rows = stmt.query_map([&sid], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, Option<i64>>(3)?,
                    row.get::<_, String>(4)?,
                ))
            })?;

            let mut found = 0;
            for r in dev_rows {
                if found >= 40 {
                    break;
                }
                let (path, name, size_bytes, modified_at, parent_path) = r?;
                if belongs_to_installed_software(&parent_path) {
                    continue;
                }
                let markers = marker_stmt
                    .query_map(params![&sid, &parent_path], |row| row.get::<_, String>(0))?
                    .collect::<rusqlite::Result<Vec<String>>>()?;
                let has = |names: &[&str]| markers.iter().any(|m| names.contains(&m.as_str()));
                let belongs_to_project = match name.as_str() {
                    "target" => has(&["Cargo.toml", "pom.xml"]),
                    "node_modules" => has(&["package.json"]),
                    "cmake-build-debug" | "cmake-build-release" => has(&["CMakeLists.txt"]),
                    _ => !markers.is_empty(),
                };
                if !belongs_to_project {
                    continue;
                }
                found += 1;

                // Packages can be older than the work on the project. Saving or committing changes
                // the dates of the project's folder or of the folders in it, such as `.git`.
                let project_changed: Option<i64> = conn.query_row(
                    "SELECT MAX(modified_at) FROM directories
                     WHERE session_id = ?1 AND (path = ?2 OR parent_path = ?2)",
                    params![&sid, &parent_path],
                    |row| row.get(0),
                )?;
                let last_used = modified_at.max(project_changed).unwrap_or(0);
                let is_old = last_used > 0 && last_used < ninety_days_ago;

                if name != "node_modules" {
                    // Cargo, Maven and CMake own these folders outright. `dist` and `build` can hold
                    // hand-made files or finished releases, so the user has to look first.
                    let tool_owned = !matches!(name.as_str(), "dist" | "build" | ".output");
                    recommendations.push(StorageRecommendation {
                        id: format!("rec-dev-build-{}", Uuid::new_v4()),
                        session_id: sid.clone(),
                        path: path.clone(),
                        name: name.clone(),
                        size_bytes,
                        category: "developer".to_string(),
                        group: if tool_owned {
                            RecommendationGroup::SafeToReview
                        } else {
                            RecommendationGroup::ReviewRequired
                        },
                        risk_level: if tool_owned { RiskLevel::Low } else { RiskLevel::Moderate },
                        reason: format!("Build output folder ('{}') of a project on this computer.", name),
                        confidence: if tool_owned { 0.95 } else { 0.7 },
                        recoverable_bytes: size_bytes,
                        expected_consequences: if tool_owned {
                            "The next build recreates this folder and takes longer than usual.".to_string()
                        } else {
                            "The project's build normally recreates this folder, but it may hold finished releases or files added by hand.".to_string()
                        },
                        recommended_action: "Remove it if you are not about to build or release this project.".to_string(),
                        created_at: crate::storage::utc_iso_now(),
                    });
                } else {
                    let group = if is_old {
                        RecommendationGroup::SafeToReview
                    } else {
                        RecommendationGroup::ReviewRequired
                    };

                    recommendations.push(StorageRecommendation {
                        id: format!("rec-dev-pkg-{}", Uuid::new_v4()),
                        session_id: sid.clone(),
                        path: path.clone(),
                        name: name.clone(),
                        size_bytes,
                        category: "developer".to_string(),
                        group,
                        risk_level: RiskLevel::Moderate,
                        reason: if is_old {
                            "Downloaded packages ('node_modules') of a project unchanged for over 90 days.".to_string()
                        } else {
                            "Downloaded packages ('node_modules') of a project.".to_string()
                        },
                        confidence: 0.90,
                        recoverable_bytes: size_bytes,
                        expected_consequences: "You need to run 'npm install' or 'pnpm install' before using the project again.".to_string(),
                        recommended_action: "Remove it if you are not working on this project; otherwise keep it.".to_string(),
                        created_at: crate::storage::utc_iso_now(),
                    });
                }
            }
        }

        // -------------------------------------------------------------
        // RULE 4: Operating System Protected Volumes & Files (System Protected)
        // -------------------------------------------------------------
        {
            let mut stmt = conn.prepare(
                "SELECT path, name, size_bytes, category
                 FROM files
                 WHERE session_id = ?1 AND (
                     is_system = 1
                     OR path LIKE '%Windows\\System32%'
                     OR path LIKE '%$Recycle.Bin%'
                     OR path LIKE '%System Volume Information%'
                     OR path LIKE '/System/%'
                     OR path LIKE '/private/%'
                     OR name IN ('pagefile.sys', 'hiberfil.sys', 'swapfile.sys')
                 ) AND size_bytes >= 10485760 -- >= 10 MB
                 ORDER BY size_bytes DESC
                 LIMIT 30"
            )?;

            let sys_rows = stmt.query_map([&sid], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, Option<String>>(3)?,
                ))
            })?;

            for r in sys_rows {
                let (path, name, size_bytes, category) = r?;
                let cat = category.unwrap_or_else(|| "os".to_string());

                recommendations.push(StorageRecommendation {
                    id: format!("rec-sys-{}", Uuid::new_v4()),
                    session_id: sid.clone(),
                    path,
                    name: name.clone(),
                    size_bytes,
                    category: cat,
                    group: RecommendationGroup::SystemProtected,
                    risk_level: RiskLevel::Critical,
                    reason: format!("Part of the operating system ('{}').", name),
                    confidence: 1.0,
                    recoverable_bytes: 0, // 0 recoverable because user tools must NOT touch system files
                    expected_consequences: "Removing it could stop your computer from starting.".to_string(),
                    recommended_action: "Leave it alone. DiskAtlas will not remove it.".to_string(),
                    created_at: crate::storage::utc_iso_now(),
                });
            }
        }

        // -------------------------------------------------------------
        // RULE 5: Large Cold Media Video Archives (Move or Archive)
        // -------------------------------------------------------------
        {
            let mut stmt = conn.prepare(
                "SELECT path, name, size_bytes, category, modified_at
                 FROM files
                 WHERE session_id = ?1 AND size_bytes >= 1073741824 -- >= 1 GB
                   AND LOWER(extension) IN ('mp4', 'mkv', 'mov', 'avi', 'wmv', 'm4v', 'flv')
                   AND is_system = 0
                 ORDER BY size_bytes DESC
                 LIMIT 25"
            )?;

            let media_rows = stmt.query_map([&sid], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, Option<i64>>(4)?,
                ))
            })?;

            for r in media_rows {
                let (path, name, size_bytes, category, modified_at) = r?;
                let mod_time = modified_at.unwrap_or(0);
                let is_old = mod_time > 0 && mod_time < ninety_days_ago;

                recommendations.push(StorageRecommendation {
                    id: format!("rec-media-{}", Uuid::new_v4()),
                    session_id: sid.clone(),
                    path,
                    name: name.clone(),
                    size_bytes,
                    category: category.unwrap_or_else(|| "videos".to_string()),
                    group: RecommendationGroup::MoveOrArchive,
                    risk_level: RiskLevel::Moderate,
                    reason: format!(
                        "Very large video ({}) on your main drive{}.",
                        name,
                        if is_old { ", unchanged for a long time" } else { "" }
                    ),
                    confidence: 0.85,
                    recoverable_bytes: size_bytes,
                    expected_consequences: "The video is kept, but on another drive.".to_string(),
                    recommended_action: "Move it to an external drive if you rarely watch it.".to_string(),
                    created_at: crate::storage::utc_iso_now(),
                });
            }
        }

        // -------------------------------------------------------------
        // RULE 6: Installed Applications (Uninstall Official)
        // -------------------------------------------------------------
        {
            let mut stmt = conn.prepare(
                "SELECT path, name, size_bytes, app_name
                 FROM files
                 WHERE session_id = ?1 AND category = 'applications'
                   AND size_bytes >= 209715200 -- >= 200 MB
                   AND is_system = 0
                 ORDER BY size_bytes DESC
                 LIMIT 20"
            )?;

            let app_rows = stmt.query_map([&sid], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, Option<String>>(3)?,
                ))
            })?;

            for r in app_rows {
                let (path, name, size_bytes, app_name) = r?;
                let target_app = app_name.unwrap_or_else(|| name.clone());

                recommendations.push(StorageRecommendation {
                    id: format!("rec-app-{}", Uuid::new_v4()),
                    session_id: sid.clone(),
                    path,
                    name: name.clone(),
                    size_bytes,
                    category: "applications".to_string(),
                    group: RecommendationGroup::UninstallOfficial,
                    risk_level: RiskLevel::High,
                    reason: format!("Part of an installed app ('{}').", target_app),
                    confidence: 0.95,
                    recoverable_bytes: size_bytes,
                    expected_consequences: "Deleting app files by hand can leave settings and other files behind.".to_string(),
                    recommended_action: "Uninstall the app instead of deleting its files.".to_string(),
                    created_at: crate::storage::utc_iso_now(),
                });
            }
        }

        remove_overlapping(&mut recommendations);

        // -------------------------------------------------------------
        // Persist all recommendations in batch into SQLite
        // -------------------------------------------------------------
        {
            let mut insert_stmt = conn.prepare(
                "INSERT INTO storage_recommendations (
                    id, session_id, path, name, size_bytes, category, rec_group,
                    risk_level, reason, confidence, recoverable_bytes,
                    expected_consequences, recommended_action
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)"
            )?;

            for r in &recommendations {
                insert_stmt.execute(params![
                    &r.id,
                    &r.session_id,
                    &r.path,
                    &r.name,
                    r.size_bytes,
                    &r.category,
                    r.group.as_str(),
                    r.risk_level.as_str(),
                    &r.reason,
                    r.confidence,
                    r.recoverable_bytes,
                    &r.expected_consequences,
                    &r.recommended_action,
                ])?;
            }
        }

        let _ = conn.execute(
            "INSERT OR REPLACE INTO app_settings (key, value) VALUES (?1, ?2)",
            params![format!("intel_generated:{}", sid), "1"],
        );

        Self::build_profile_from_recommendations(
            conn,
            sid,
            drive_id,
            total_scanned_bytes,
            recommendations,
        )
    }

    fn load_persisted_recommendations(
        conn: &Connection,
        session_id: &str,
    ) -> Result<Vec<StorageRecommendation>> {
        let mut stmt = conn.prepare(
            "SELECT id, session_id, path, name, size_bytes, category, rec_group,
                    risk_level, reason, confidence, recoverable_bytes, expected_consequences,
                    recommended_action, created_at
             FROM storage_recommendations
             WHERE session_id = ?1
             ORDER BY recoverable_bytes DESC, size_bytes DESC",
        )?;

        let rows = stmt.query_map([session_id], |row| {
            let group_str: String = row.get(6)?;
            let risk_str: String = row.get(7)?;
            Ok(StorageRecommendation {
                id: row.get(0)?,
                session_id: row.get(1)?,
                path: row.get(2)?,
                name: row.get(3)?,
                size_bytes: row.get(4)?,
                category: row.get(5)?,
                group: RecommendationGroup::from_str(&group_str),
                risk_level: RiskLevel::from_str(&risk_str),
                reason: row.get(8)?,
                confidence: row.get(9)?,
                recoverable_bytes: row.get(10)?,
                expected_consequences: row.get(11)?,
                recommended_action: row.get(12)?,
                created_at: row.get(13)?,
            })
        })?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    }

    fn build_profile_from_recommendations(
        conn: &Connection,
        sid: String,
        drive_id: String,
        total_scanned_bytes: i64,
        recommendations: Vec<StorageRecommendation>,
    ) -> Result<StorageIntelligenceProfile> {

        // -------------------------------------------------------------
        // Calculate Totals and Group Summaries
        // -------------------------------------------------------------
        let mut potential_reclaimable_bytes = 0i64;
        let mut safe_reclaimable_bytes = 0i64;
        let mut review_required_bytes = 0i64;
        let mut system_protected_bytes = 0i64;
        let mut group_summaries: HashMap<String, GroupSummaryItem> = HashMap::new();

        for r in &recommendations {
            let entry = group_summaries.entry(r.group.as_str().to_string()).or_insert_with(|| {
                GroupSummaryItem {
                    group: r.group.as_str().to_string(),
                    count: 0,
                    total_bytes: 0,
                    recoverable_bytes: 0,
                }
            });

            entry.count += 1;
            entry.total_bytes += r.size_bytes;
            entry.recoverable_bytes += r.recoverable_bytes;

            match r.group {
                RecommendationGroup::SafeToReview => {
                    safe_reclaimable_bytes += r.recoverable_bytes;
                    potential_reclaimable_bytes += r.recoverable_bytes;
                }
                RecommendationGroup::ReviewRequired => {
                    review_required_bytes += r.recoverable_bytes;
                    potential_reclaimable_bytes += r.recoverable_bytes;
                }
                RecommendationGroup::MoveOrArchive => {
                    potential_reclaimable_bytes += r.recoverable_bytes;
                }
                RecommendationGroup::SystemProtected => {
                    system_protected_bytes += r.size_bytes;
                }
                RecommendationGroup::UninstallOfficial => {
                    // Application uninstallation is handled through external uninstaller
                }
            }
        }

        // -------------------------------------------------------------
        // Synthesize Macro Findings
        // -------------------------------------------------------------
        let mut findings: Vec<StorageFinding> = Vec::new();

        if let Some(dup_summary) = group_summaries.get("safe_to_review") {
            if dup_summary.recoverable_bytes > 0 {
                findings.push(StorageFinding {
                    id: "finding-safe-reclaim".to_string(),
                    title: "Space you can free now".to_string(),
                    description: format!(
                        "{} items that can be downloaded or built again (old installers, build output, unused dependencies) taking {}.",
                        dup_summary.count,
                        format_bytes_internal(dup_summary.recoverable_bytes)
                    ),
                    severity: "info".to_string(),
                    impact_bytes: dup_summary.recoverable_bytes,
                    affected_items_count: dup_summary.count,
                    finding_type: "safe_reclaim".to_string(),
                });
            }
        }

        if let Some(sys_summary) = group_summaries.get("system_protected") {
            findings.push(StorageFinding {
                id: "finding-system-protected".to_string(),
                title: "Used by the system".to_string(),
                description: format!(
                    "System files take {} in {} items. DiskAtlas never removes them.",
                    format_bytes_internal(sys_summary.total_bytes),
                    sys_summary.count
                ),
                severity: "advisory".to_string(),
                impact_bytes: sys_summary.total_bytes,
                affected_items_count: sys_summary.count,
                finding_type: "system_protected".to_string(),
            });
        }

        if let Some(media_summary) = group_summaries.get("move_or_archive") {
            if media_summary.total_bytes > 0 {
                findings.push(StorageFinding {
                    id: "finding-cold-media".to_string(),
                    title: "Large videos".to_string(),
                    description: format!(
                        "Videos take {}. Moving them to an external drive would free that space.",
                        format_bytes_internal(media_summary.total_bytes)
                    ),
                    severity: "advisory".to_string(),
                    impact_bytes: media_summary.total_bytes,
                    affected_items_count: media_summary.count,
                    finding_type: "cold_media".to_string(),
                });
            }
        }

        // -------------------------------------------------------------
        // Query Top Storage Consumers with Explanations
        // -------------------------------------------------------------
        let mut largest_consumers: Vec<StorageConsumer> = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT path, name, size_bytes, category, is_system
                 FROM files
                 WHERE session_id = ?1
                 ORDER BY size_bytes DESC
                 LIMIT 15"
            )?;

            let consumer_rows = stmt.query_map([&sid], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, i64>(4)? != 0,
                ))
            })?;

            for r in consumer_rows {
                let (path, name, size_bytes, category, is_system) = r?;
                let cat = category.unwrap_or_else(|| "unknown".to_string());
                let percentage = if total_scanned_bytes > 0 {
                    (size_bytes as f64 / total_scanned_bytes as f64) * 100.0
                } else {
                    0.0
                };

                let explanation = if is_system {
                    "Part of the operating system.".to_string()
                } else if cat == "developer" {
                    "Developer tool or build output.".to_string()
                } else if cat == "videos" {
                    "Video or raw media.".to_string()
                } else if cat == "downloads" || cat == "archives" {
                    "Downloaded disk image or installer.".to_string()
                } else if cat == "vm_emulators" {
                    "Virtual machine disk or container image.".to_string()
                } else {
                    "One of the largest files on this drive.".to_string()
                };

                largest_consumers.push(StorageConsumer {
                    path,
                    name,
                    size_bytes,
                    category: cat,
                    percentage_of_used: percentage,
                    is_directory: false,
                    explanation,
                });
            }
        }

        Ok(StorageIntelligenceProfile {
            session_id: sid,
            drive_id,
            total_scanned_bytes,
            potential_reclaimable_bytes,
            safe_reclaimable_bytes,
            review_required_bytes,
            system_protected_bytes,
            findings,
            largest_consumers,
            group_summaries,
        })
    }

    /// Queries filtered and paginated recommendations from SQLite
    pub fn get_recommendations(
        conn: &Connection,
        query: RecommendationsQuery,
    ) -> Result<RecommendationsResponse> {
        let sid = crate::storage::resolve_session_id(conn, query.session_id.as_deref())?;

        let page = query.page.max(1);
        let page_size = query.page_size.clamp(1, 100);
        let offset = (page - 1) * page_size;

        let mut conditions = vec!["session_id = ?1".to_string()];
        let mut param_index = 2;
        let mut params_vec: Vec<rusqlite::types::Value> = vec![rusqlite::types::Value::Text(sid.clone())];

        if let Some(grp) = &query.group {
            if grp != "all" && !grp.is_empty() {
                conditions.push(format!("rec_group = ?{}", param_index));
                params_vec.push(rusqlite::types::Value::Text(grp.clone()));
                param_index += 1;
            }
        }

        if let Some(risk) = &query.risk_level {
            if risk != "all" && !risk.is_empty() {
                conditions.push(format!("risk_level = ?{}", param_index));
                params_vec.push(rusqlite::types::Value::Text(risk.clone()));
                param_index += 1;
            }
        }

        if let Some(search) = &query.search {
            let term = search.trim();
            if !term.is_empty() {
                let escaped = crate::storage::escape_like_pattern(term);
                conditions.push(format!(
                    "(name LIKE ?{0} ESCAPE '\\' OR path LIKE ?{0} ESCAPE '\\' OR reason LIKE ?{0} ESCAPE '\\')",
                    param_index
                ));
                params_vec.push(rusqlite::types::Value::Text(format!("%{}%", escaped)));
            }
        }

        let where_clause = conditions.join(" AND ");

        // Total count query
        let count_sql = format!("SELECT COUNT(*) FROM storage_recommendations WHERE {}", where_clause);
        let mut count_stmt = conn.prepare(&count_sql)?;
        let total_items: i64 = count_stmt.query_row(
            rusqlite::params_from_iter(params_vec.iter()),
            |row| row.get(0),
        )?;

        // Paginated item query
        let query_sql = format!(
            "SELECT id, session_id, path, name, size_bytes, category, rec_group,
                    risk_level, reason, confidence, recoverable_bytes, expected_consequences,
                    recommended_action, created_at
             FROM storage_recommendations
             WHERE {}
             ORDER BY recoverable_bytes DESC, size_bytes DESC
             LIMIT {} OFFSET {}",
            where_clause, page_size, offset
        );

        let mut stmt = conn.prepare(&query_sql)?;
        let items_iter = stmt.query_map(
            rusqlite::params_from_iter(params_vec.iter()),
            |row| {
                let group_str: String = row.get(6)?;
                let risk_str: String = row.get(7)?;

                Ok(StorageRecommendation {
                    id: row.get(0)?,
                    session_id: row.get(1)?,
                    path: row.get(2)?,
                    name: row.get(3)?,
                    size_bytes: row.get(4)?,
                    category: row.get(5)?,
                    group: RecommendationGroup::from_str(&group_str),
                    risk_level: RiskLevel::from_str(&risk_str),
                    reason: row.get(8)?,
                    confidence: row.get(9)?,
                    recoverable_bytes: row.get(10)?,
                    expected_consequences: row.get(11)?,
                    recommended_action: row.get(12)?,
                    created_at: row.get(13)?,
                })
            },
        )?;

        let mut items = Vec::new();
        for item in items_iter {
            items.push(item?);
        }

        let total_pages = if total_items == 0 {
            1
        } else {
            ((total_items as f64) / (page_size as f64)).ceil() as u32
        };

        Ok(RecommendationsResponse {
            items,
            total_items: total_items as usize,
            page,
            page_size,
            total_pages,
        })
    }
}

fn format_bytes_internal(bytes: i64) -> String {
    // Decimal units, matching the interface and macOS Finder.
    if bytes >= 1_000_000_000 {
        format!("{:.2} GB", bytes as f64 / 1e9)
    } else if bytes >= 1_000_000 {
        format!("{:.1} MB", bytes as f64 / 1e6)
    } else {
        format!("{} KB", bytes / 1000)
    }
}

/// Lowest first: the camera's own folder, then anywhere but Downloads, then the shortest path.
fn copy_to_keep_order(path: &str) -> (bool, bool, usize, String) {
    let in_downloads = path.contains("/Download/") || path.contains("/Downloads/");
    (!path.contains("/DCIM/"), in_downloads, path.len(), path.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::migrator::Migrator;

    fn setup_test_db() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        Migrator::run(&mut conn).unwrap();

        conn.execute(
            "INSERT INTO drives (id, label, mount_point, filesystem, total_bytes, available_bytes)
             VALUES ('DRIVE_TEST_INT', 'Test Drive', 'C:\\', 'NTFS', 1000000000000, 500000000000)",
            [],
        )
        .unwrap();

        conn.execute(
            "INSERT INTO scan_sessions (id, drive_id, root_path, started_at, status, total_bytes)
             VALUES ('sess-intel-1', 'DRIVE_TEST_INT', 'C:\\', CURRENT_TIMESTAMP, 'completed', 50000000000)",
            [],
        )
        .unwrap();

        conn
    }

    fn insert_file(conn: &Connection, parent: &str, name: &str, size: i64, modified_at: i64) {
        let sep = if parent.contains('\\') { '\\' } else { '/' };
        let ext = name.rsplit_once('.').map(|(_, e)| e.to_string());
        conn.execute(
            "INSERT INTO files (session_id, path, name, extension, parent_path, size_bytes, modified_at, category, is_system)
             VALUES ('sess-intel-1', ?1, ?2, ?3, ?4, ?5, ?6, 'other', 0)",
            params![format!("{parent}{sep}{name}"), name, ext, parent, size, modified_at],
        )
        .unwrap();
    }

    fn insert_dir(conn: &Connection, parent: &str, name: &str, size: i64) {
        conn.execute(
            "INSERT INTO directories (session_id, path, name, parent_path, total_size_bytes, modified_at)
             VALUES ('sess-intel-1', ?1, ?2, ?3, ?4, 100000)",
            params![format!("{parent}/{name}"), name, parent, size],
        )
        .unwrap();
    }

    /// Pre-selected items get deleted by a user who accepts the defaults, so only things that can
    /// be downloaded or built again may be pre-selected.
    #[test]
    fn test_the_original_photo_is_kept() {
        let mut paths = [
            "/storage/emulated/0/Download/a.jpg",
            "/storage/emulated/0/Pictures/Backup/a.jpg",
            "/storage/emulated/0/DCIM/Camera/a.jpg",
        ];
        paths.sort_by_key(|p| copy_to_keep_order(p));
        assert!(paths[0].contains("/DCIM/"));
        assert!(paths[2].contains("/Download/"));
    }

    #[test]
    fn test_only_replaceable_items_are_preselected() {
        const MB: i64 = 1024 * 1024;
        const OLD: i64 = 100000;
        let conn = setup_test_db();
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() as i64;

        // Replaceable
        insert_file(&conn, "/Users/me/Downloads", "Old.dmg", 100 * MB, OLD);
        insert_dir(&conn, "/Users/me/code/tool", "target", 900 * MB);
        insert_file(&conn, "/Users/me/code/tool", "Cargo.toml", 300, OLD);

        // Personal files and recent downloads
        insert_file(&conn, "/Users/me/Downloads", "movie.mkv", 2300 * MB, OLD);
        insert_file(&conn, "/Users/me/Downloads", "measurements.csv", 38 * MB, OLD);
        insert_file(&conn, "/Users/me/Downloads", "photos.zip", 90 * MB, OLD);
        insert_file(&conn, "/Users/me/Downloads", "New.dmg", 100 * MB, now);
        insert_file(&conn, "/storage/emulated/0/Download", "old.apk", 90 * MB, OLD);
        insert_file(&conn, "/storage/emulated/0/Movies/Download", "other.apk", 90 * MB, OLD);
        insert_file(&conn, "/Users/me/Downloads/work", "tool.exe", 50 * MB, OLD);

        // Parts of installed software
        insert_file(&conn, "/Users/me/Downloads/Postman.app/Contents", "Electron Framework", 159 * MB, OLD);
        insert_file(&conn, "/Users/me/Library/Caches/com.brave/PersistentDownloads", "Brave.dmg", 279 * MB, OLD);
        insert_file(&conn, "/Library/Updates/142", "CLTools.pkg", 355 * MB, OLD);
        insert_file(&conn, "/opt/homebrew/Caskroom/temurin", "OpenJDK.pkg", 187 * MB, OLD);
        insert_dir(&conn, "/Users/me/web/node_modules/next", "dist", 198 * MB);
        insert_file(&conn, "/Users/me/web/node_modules/next", "package.json", 300, OLD);
        insert_dir(&conn, "/Users/me/.ide/extensions/kilo", "dist", 190 * MB);
        insert_file(&conn, "/Users/me/.ide/extensions/kilo", "package.json", 300, OLD);

        // Folder names without a project, a release folder, and build output nested in build output
        insert_dir(&conn, "/Users/me/photos", "target", 400 * MB);
        insert_dir(&conn, "/Users/me/site", "dist", 80 * MB);
        insert_file(&conn, "/Users/me/site", "package.json", 300, OLD);
        insert_dir(&conn, "/Users/me/code/tool/target/release", "build", 200 * MB);
        insert_file(&conn, "/Users/me/code/tool/target/release", "CMakeLists.txt", 300, OLD);

        // Identical files the user has to choose between
        // (not in the temporary folder: on Windows that is in AppData, which is left alone)
        let disk = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("choose_{}", std::process::id()));
        let copy = |folder: &str| disk.join(folder).join("x.bin").to_string_lossy().to_string();
        for folder in ["a", "b", "gone"] {
            let parent = disk.join(folder);
            if folder != "gone" {
                std::fs::create_dir_all(&parent).unwrap();
                std::fs::File::create(parent.join("x.bin")).unwrap().set_len(30 * MB as u64).unwrap();
            }
            insert_file(&conn, &parent.to_string_lossy(), "x.bin", 30 * MB, OLD);
            conn.execute("UPDATE files SET path = ?1 WHERE parent_path = ?2", [copy(folder), parent.to_string_lossy().to_string()])
                .unwrap();
            conn.execute(
                "INSERT INTO file_hashes (path, size_bytes, modified_at, sha256) VALUES (?1, ?2, ?3, 'same')",
                params![copy(folder), 30 * MB, OLD],
            )
            .unwrap();
        }

        IntelligenceService::generate_intelligence_profile(&conn, Some("sess-intel-1")).unwrap();
        let recs = IntelligenceService::load_persisted_recommendations(&conn, "sess-intel-1").unwrap();

        let mut paths: Vec<&str> = recs.iter().map(|r| r.path.as_str()).collect();
        paths.sort_unstable();
        let total = paths.len();
        paths.dedup();
        assert_eq!(paths.len(), total, "a path must be recommended only once");

        let plan = crate::services::cleanup::CleanupService::get_cleanup_plan(&conn, Some("sess-intel-1")).unwrap();
        let mut preselected: Vec<&str> =
            plan.candidates.iter().filter(|c| c.selected).map(|c| c.path.as_str()).collect();
        preselected.sort_unstable();
        assert_eq!(
            preselected,
            [
                "/Users/me/Downloads/Old.dmg",
                "/Users/me/code/tool/target",
                "/storage/emulated/0/Download/old.apk",
            ]
        );

        // Still offered, without being ticked
        for path in [
            "/Users/me/Downloads/movie.mkv",
            "/Users/me/Downloads/measurements.csv",
            "/Users/me/Downloads/photos.zip",
            "/Users/me/Downloads/New.dmg",
            "/Users/me/Downloads/work/tool.exe",
            "/Users/me/site/dist",
        ] {
            assert!(paths.contains(&path), "{path} should be offered for review");
        }
        let copies: Vec<_> = recs.iter().filter(|r| r.path.ends_with("x.bin")).collect();
        assert_eq!(copies.len(), 1);
        assert_eq!(copies[0].path, copy("b"));
        assert_eq!(copies[0].reason, format!("Exact copy of '{}'.", copy("a")));
        std::fs::remove_dir_all(&disk).unwrap();
        assert_eq!(paths.len(), 10, "unexpected recommendation in {paths:?}");
    }

    #[test]
    fn packages_of_a_project_in_use_are_not_preselected() {
        let conn = setup_test_db();
        for project in ["/Users/me/idle", "/Users/me/active"] {
            insert_dir(&conn, project, "node_modules", 300 << 20);
            insert_dir(&conn, project, ".git", 1 << 20);
            insert_file(&conn, project, "package.json", 300, 100_000);
        }
        conn.execute(
            "UPDATE directories SET modified_at = strftime('%s', 'now') WHERE path = '/Users/me/active/.git'",
            [],
        )
        .unwrap();
        IntelligenceService::generate_intelligence_profile(&conn, Some("sess-intel-1")).unwrap();
        let recs = IntelligenceService::load_persisted_recommendations(&conn, "sess-intel-1").unwrap();
        let group = |path: &str| recs.iter().find(|r| r.path == path).map(|r| r.group.clone());
        assert_eq!(group("/Users/me/idle/node_modules"), Some(RecommendationGroup::SafeToReview));
        assert_eq!(group("/Users/me/active/node_modules"), Some(RecommendationGroup::ReviewRequired));
    }

    #[test]
    fn test_intelligence_profile_generation_and_recommendations() {
        let conn = setup_test_db();

        let past_time = 100000;
        conn.execute(
            "INSERT INTO files (session_id, path, name, extension, parent_path, size_bytes, modified_at, category, is_system)
             VALUES
             ('sess-intel-1', 'C:\\Users\\User\\Downloads\\setup_old.exe', 'setup_old.exe', 'exe', 'C:\\Users\\User\\Downloads', 3221225472, ?1, 'downloads', 0),
             ('sess-intel-1', 'C:\\Windows\\System32\\ntoskrnl.exe', 'ntoskrnl.exe', 'exe', 'C:\\Windows\\System32', 52428800, ?1, 'os', 1),
             ('sess-intel-1', 'C:\\Videos\\archive.mp4', 'archive.mp4', 'mp4', 'C:\\Videos', 2147483648, ?1, 'videos', 0),
             ('sess-intel-1', 'C:\\Program Files\\LargeApp\\app.exe', 'app.exe', 'exe', 'C:\\Program Files\\LargeApp', 524288000, ?1, 'applications', 0)",
            params![past_time],
        )
        .unwrap();

        conn.execute(
            "INSERT INTO directories (session_id, path, name, parent_path, total_size_bytes, modified_at)
             VALUES ('sess-intel-1', 'C:\\dev\\project\\target', 'target', 'C:\\dev\\project', 1073741824, ?1)",
            params![past_time],
        )
        .unwrap();

        insert_file(&conn, "C:\\dev\\project", "Cargo.toml", 200, 100000);

        let profile = IntelligenceService::generate_intelligence_profile(&conn, Some("sess-intel-1")).unwrap();

        // 1. Verify findings exist
        assert!(!profile.findings.is_empty(), "Findings must be generated");

        // 2. Verify largest consumers
        assert!(!profile.largest_consumers.is_empty(), "Largest consumers must be identified");
        assert_eq!(profile.largest_consumers[0].name, "setup_old.exe");

        // 3. Verify recommendations query
        let q = RecommendationsQuery {
            session_id: Some("sess-intel-1".to_string()),
            group: None,
            risk_level: None,
            search: None,
            page: 1,
            page_size: 10,
        };
        let res = IntelligenceService::get_recommendations(&conn, q).unwrap();
        assert!(res.total_items >= 4, "Should have generated recommendations for installer, build, video, system, app");

        // 4. Verify system protected rule
        let sys_rec = res.items.iter().find(|r| r.name == "ntoskrnl.exe").unwrap();
        assert_eq!(sys_rec.group, RecommendationGroup::SystemProtected);
        assert_eq!(sys_rec.risk_level, RiskLevel::Critical);
        assert_eq!(sys_rec.recoverable_bytes, 0, "System files must never claim recoverable bytes");

        // 5. Verify safe installer rule
        let inst_rec = res.items.iter().find(|r| r.name == "setup_old.exe").unwrap();
        assert_eq!(inst_rec.group, RecommendationGroup::SafeToReview);
        assert_eq!(inst_rec.risk_level, RiskLevel::Low);
        assert_eq!(inst_rec.recoverable_bytes, 3221225472);

        // 6. Verify developer build output rule
        let build_rec = res.items.iter().find(|r| r.name == "target").unwrap();
        assert_eq!(build_rec.group, RecommendationGroup::SafeToReview);
    }
}

