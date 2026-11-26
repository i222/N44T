use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use n44_db::DbStats;
use serde::Serialize;

use crate::recent::RecentDbs;

/// One row on the database picker screen.
#[derive(Debug, Clone, Serialize)]
pub struct DbListEntry {
    pub path: PathBuf,
    pub file_name: String,
    /// File mtime as Unix seconds, if available.
    pub mtime_unix: Option<u64>,
    pub size_bytes: Option<u64>,
    pub exists: bool,
    pub stats: Option<DbStats>,
    pub stats_error: Option<String>,
}

/// Build picker rows for recent paths: FS metadata + `COUNT(*)` / schema version.
pub fn list_known_databases(recent: &RecentDbs) -> Vec<DbListEntry> {
    recent.paths().iter().map(|path| describe_database(path)).collect()
}

/// Describe a single DB file for the picker (does not take the session lock).
pub fn describe_database(path: &Path) -> DbListEntry {
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.display().to_string());

    let meta = fs::metadata(path).ok();
    let exists = meta.is_some();
    let (mtime_unix, size_bytes) = match meta {
        Some(m) => (system_time_to_unix(m.modified().ok()), Some(m.len())),
        None => (None, None),
    };

    let (stats, stats_error) = if exists {
        match crate::peek_stats(path) {
            Ok(s) => (Some(s), None),
            Err(e) => (None, Some(e.to_string())),
        }
    } else {
        (None, None)
    };

    DbListEntry {
        path: path.to_path_buf(),
        file_name,
        mtime_unix,
        size_bytes,
        exists,
        stats,
        stats_error,
    }
}

fn system_time_to_unix(t: Option<SystemTime>) -> Option<u64> {
    t.and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::DbSession;
    use tempfile::tempdir;

    #[test]
    fn describe_after_create_reports_zero_counts() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("pick.sqlite");
        {
            let _s = DbSession::create(&path).unwrap();
        }
        let entry = describe_database(&path);
        assert!(entry.exists);
        let stats = entry.stats.expect("stats");
        assert_eq!(stats.afile_count, 0);
        assert_eq!(stats.schema_version, n44_db::SCHEMA_VERSION);
    }
}
