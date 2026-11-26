//! Schema DDL aligned with `docs/data-architecture.md`, plus app indexes from the plan.
//!
//! Schema v6 is a clean baseline (no upgrade path from v1–v5). Recreate old databases.

use rusqlite::Connection;

use crate::error::DbError;

/// Current schema version stored in `PRAGMA user_version`.
pub const SCHEMA_VERSION: i32 = 6;

const V6_DDL: &str = r#"
CREATE TABLE volumes (
    volume_uuid TEXT PRIMARY KEY,
    label TEXT,
    fs_type TEXT NOT NULL,
    is_removable INTEGER NOT NULL,
    supports_xattr INTEGER NOT NULL,
    preview_priority INTEGER NOT NULL DEFAULT 0,
    -- Stable app-level volume id from `<mount>/.n44/volume.id` (nullable until established).
    vuuid TEXT UNIQUE,
    created_at INTEGER NOT NULL,
    last_mounted_at INTEGER NOT NULL
);

CREATE TABLE meta_assets (
    uuid TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL
);

CREATE TABLE afiles (
    uuid TEXT PRIMARY KEY,
    meta_asset_id TEXT,
    logical_size INTEGER NOT NULL,
    fast_hash TEXT,
    full_hash TEXT,
    mime_type TEXT,
    media_type TEXT,
    tags TEXT,
    name TEXT,
    description TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY(meta_asset_id) REFERENCES meta_assets(uuid) ON DELETE SET NULL
);

CREATE UNIQUE INDEX idx_afiles_full_hash ON afiles(full_hash);
CREATE INDEX idx_afiles_fast_hash ON afiles(fast_hash, logical_size);
CREATE INDEX idx_afiles_media_type ON afiles(media_type);

-- Scanner-only info (metadata sections + info_rules). UI must not write here.
CREATE TABLE afile_info (
    afile_uuid TEXT NOT NULL,
    key TEXT NOT NULL,
    val_string TEXT,
    val_number REAL,
    val_bool INTEGER,
    val_date INTEGER,
    PRIMARY KEY (afile_uuid, key),
    FOREIGN KEY (afile_uuid) REFERENCES afiles(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_info_string ON afile_info(key, val_string);
CREATE INDEX idx_info_number ON afile_info(key, val_number);

-- User string key/value fields.
CREATE TABLE afile_user_fields (
    afile_uuid TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (afile_uuid, key),
    FOREIGN KEY (afile_uuid) REFERENCES afiles(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_user_fields_key ON afile_user_fields(key, value);

-- User datetime fields (Unix seconds UTC).
CREATE TABLE afile_user_dt_fields (
    afile_uuid TEXT NOT NULL,
    key TEXT NOT NULL,
    value INTEGER NOT NULL,
    PRIMARY KEY (afile_uuid, key),
    FOREIGN KEY (afile_uuid) REFERENCES afiles(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_user_dt_fields_key ON afile_user_dt_fields(key, value);

CREATE TABLE controlled_storages (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    volume_uuid TEXT NOT NULL,
    place_uuid TEXT NOT NULL UNIQUE,
    root_path TEXT NOT NULL,
    description TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY(volume_uuid) REFERENCES volumes(volume_uuid) ON DELETE CASCADE,
    UNIQUE(volume_uuid, root_path)
);

CREATE INDEX idx_controlled_storages_volume ON controlled_storages(volume_uuid);

CREATE TABLE file_instances (
    id TEXT PRIMARY KEY,
    afile_uuid TEXT NOT NULL,
    volume_uuid TEXT NOT NULL,
    path TEXT NOT NULL,
    file_name TEXT NOT NULL,
    extension TEXT,
    system_id INTEGER,
    birthtime INTEGER,
    mtime INTEGER NOT NULL,
    is_sparse INTEGER DEFAULT 0,
    is_readonly INTEGER DEFAULT 0,
    last_scanned_at INTEGER NOT NULL,
    last_full_hash_at INTEGER,
    hash_status TEXT DEFAULT 'Verified',
    xattr_state INTEGER DEFAULT 0,
    is_online INTEGER DEFAULT 1,
    controlled_storage_id TEXT,
    -- NULL = uncontrolled; 'connected' | 'synchronized' when controlled.
    control_status TEXT,
    first_synced_at INTEGER,
    last_checked_at INTEGER,
    FOREIGN KEY(afile_uuid) REFERENCES afiles(uuid) ON DELETE CASCADE,
    FOREIGN KEY(volume_uuid) REFERENCES volumes(volume_uuid) ON DELETE CASCADE,
    FOREIGN KEY(controlled_storage_id) REFERENCES controlled_storages(id) ON DELETE CASCADE
);

CREATE INDEX idx_instances_afile ON file_instances(afile_uuid);
CREATE INDEX idx_instances_lookup ON file_instances(volume_uuid, system_id, birthtime);
CREATE INDEX idx_instances_path ON file_instances(volume_uuid, path, file_name, extension);
CREATE UNIQUE INDEX idx_instances_dedup ON file_instances(volume_uuid, path, file_name, ifnull(extension, ''));
CREATE INDEX idx_instances_extension ON file_instances(extension);
CREATE INDEX idx_instances_controlled ON file_instances(controlled_storage_id);
CREATE UNIQUE INDEX idx_instances_controlled_afile
    ON file_instances(controlled_storage_id, afile_uuid)
    WHERE controlled_storage_id IS NOT NULL;

CREATE TABLE app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
"#;

/// Apply schema. Idempotent for an already-current DB.
/// Databases with `user_version` 1–5 must be recreated (no upgrade path).
pub fn migrate(conn: &Connection) -> Result<(), DbError> {
    let current: i32 =
        conn.query_row("PRAGMA user_version", [], |row| row.get(0)).map_err(DbError::Sqlite)?;

    if current > SCHEMA_VERSION {
        return Err(DbError::UnsupportedVersion { found: current, supported: SCHEMA_VERSION });
    }

    if current == SCHEMA_VERSION {
        return Ok(());
    }

    if current == 0 {
        conn.execute_batch(V6_DDL).map_err(DbError::Sqlite)?;
        conn.pragma_update(None, "user_version", SCHEMA_VERSION).map_err(DbError::Sqlite)?;
        return Ok(());
    }

    Err(DbError::UnsupportedVersion { found: current, supported: SCHEMA_VERSION })
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    #[test]
    fn migrate_empty_db_sets_version_and_tables() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        let version: i32 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(version, SCHEMA_VERSION);
        let n: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='afiles'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 1);
        let has_vuuid: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('volumes') WHERE name='vuuid'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(has_vuuid, 1);
        let has_cs: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='controlled_storages'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(has_cs, 1);
        let has_control: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('file_instances') WHERE name='control_status'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(has_control, 1);
    }

    #[test]
    fn migrate_rejects_legacy_versions() {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "user_version", 5).unwrap();
        let err = migrate(&conn).unwrap_err();
        match err {
            DbError::UnsupportedVersion { found, supported } => {
                assert_eq!(found, 5);
                assert_eq!(supported, SCHEMA_VERSION);
            }
            other => panic!("unexpected error: {other:?}"),
        }
    }
}
