use std::path::PathBuf;

use crate::models::classification::ClassificationResult;

#[derive(Debug, Clone)]
pub struct ScanOptions {
    pub session_id: String,
    pub drive_id: String,
    pub root_path: PathBuf,
    pub exclusions: Vec<String>,
    pub batch_size: usize,
}

#[derive(Debug, Clone)]
pub struct RawFileItem {
    pub path: String,
    pub name: String,
    pub extension: Option<String>,
    pub parent_path: String,
    pub size_bytes: u64,
    pub allocated_bytes: Option<u64>,
    pub created_at: Option<i64>,
    pub modified_at: Option<i64>,
    pub is_hidden: bool,
    pub is_system: bool,
    pub is_symlink: bool,
    pub category: String,
    pub subcategory: Option<String>,
    pub app_name: Option<String>,
    pub confidence: f64,
}

/// Files at or above this size get their own database row; smaller ones are summarised on
/// their parent directory. Matches the smallest size filter offered in the UI.
pub const LISTED_FILE_MIN_BYTES: u64 = 1024 * 1024;

/// Totals for the small files of one classification located directly in one directory.
#[derive(Debug, Clone)]
pub struct SmallFileGroup {
    pub category: String,
    pub subcategory: Option<String>,
    pub app_name: Option<String>,
    pub file_count: u64,
    pub total_bytes: u64,
    pub confidence: f64,
}

impl SmallFileGroup {
    pub fn add(groups: &mut Vec<Self>, class: ClassificationResult, size: u64) {
        // A directory rarely mixes more than a few classifications, so a scan beats hashing.
        if let Some(g) = groups.iter_mut().find(|g| {
            g.category == class.category
                && g.subcategory == class.subcategory
                && g.app_name == class.app_name
        }) {
            g.file_count += 1;
            g.total_bytes += size;
            return;
        }
        groups.push(Self {
            category: class.category,
            subcategory: class.subcategory,
            app_name: class.app_name,
            file_count: 1,
            total_bytes: size,
            confidence: class.confidence,
        });
    }

    /// Serialises groups for `directories.small_files`; the layout is read by `file_rollup`.
    pub fn to_json(groups: &[Self]) -> Option<String> {
        if groups.is_empty() {
            return None;
        }
        let rows: Vec<_> = groups
            .iter()
            .map(|g| {
                (&g.category, &g.subcategory, &g.app_name, g.file_count, g.total_bytes, g.confidence)
            })
            .collect();
        serde_json::to_string(&rows).ok()
    }
}

#[derive(Debug, Clone, Default)]
pub struct RawDirItem {
    pub path: String,
    pub name: String,
    pub parent_path: Option<String>,
    pub file_count: u64,
    pub dir_count: u64,
    pub total_size_bytes: u64,
    pub created_at: Option<i64>,
    pub modified_at: Option<i64>,
    pub is_hidden: bool,
    pub is_system: bool,
    pub small_files: Vec<SmallFileGroup>,
}

#[derive(Debug, Clone)]
pub struct RawErrorItem {
    pub path: String,
    pub error_type: String,
    pub message: String,
}

