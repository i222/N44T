use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ScanRecord {
    pub volume_uuid: Option<String>,
    pub path: Option<String>,
    pub file_name: Option<String>,
    pub extension: Option<String>,
    pub logical_size: Option<u64>,
    pub system_id: Option<u64>,
    pub birthtime_ns: Option<i128>,
    pub mtime_ns: Option<i128>,
    pub scanned_at: Option<i64>,
    pub xattr_uuid: Option<String>,
    pub fast_hash: Option<String>,
    pub full_hash: Option<String>,
    pub mime_type: Option<String>,
    pub media_type: Option<String>,
    pub is_sparse: Option<bool>,
    pub is_readonly: Option<bool>,
    /// Optional AFile display name (not the instance file name).
    pub name: Option<String>,
    /// Optional AFile description.
    pub description: Option<String>,
    /// Auto-applied labels from `info_rules` (e.g. `["messenger"]`).
    pub tags: Option<Vec<String>>,
    /// Auto-applied info from rules and selected metadata fields.
    pub info: Option<Map<String, Value>>,
}
