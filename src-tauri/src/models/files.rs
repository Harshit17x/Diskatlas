use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub name: String,
    pub is_directory: bool,
    pub size_bytes: u64,
    pub category: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub path: String,
    pub folders: u64,
    pub files: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DiskAccess {
    Full,
    Limited,
    /// A system without this setting, or it gave no clear answer.
    Unknown,
}

/// Something in the trash DiskAtlas keeps itself on Android.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
    pub id: String,
    pub name: String,
    pub original_path: String,
    pub size_bytes: u64,
    pub trashed_at: i64,
    pub is_directory: bool,
    /// Where the item is while it is in the trash.
    pub content_path: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PreviewKind {
    Image,
    Video,
    Audio,
    Document,
    Text,
    Folder,
    None,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewEntry {
    pub name: String,
    pub is_directory: bool,
    pub size_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePreview {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub modified_at: Option<i64>,
    pub is_directory: bool,
    /// The contents are not on this device, so they were not read.
    pub in_cloud: bool,
    pub kind: PreviewKind,
    /// A picture of the file, or the sound itself for `Audio`.
    pub data_url: Option<String>,
    pub text: Option<String>,
    /// There is more text, or there are more entries, than given here.
    pub is_cut: bool,
    pub entries: Vec<PreviewEntry>,
    pub can_open: bool,
}
