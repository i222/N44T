//! Domain layer: session, merge/ingest, volumes, and queries over SQLite.
//!
//! Does not render UI. Scanner is used in-process via [`n44_scanner`]; DB via [`n44_db`].

mod controlled_storage;
mod cs_copy;
mod cs_ops;
mod cs_sync;
mod ingest;
mod lock;
mod picker;
mod query;
mod recent;
mod scan;
mod session;
mod settings;
mod volume_markers;
mod volumes;

pub use controlled_storage::{
    assert_root_allowed, delete_controlled_storage, get_controlled_storage,
    insert_controlled_storage, list_controlled_storages, list_storages_for_volume,
    normalize_root_path, roots_overlap, set_volume_vuuid, update_controlled_storage_meta,
    volume_uuid_for_vuuid, ControlledStorageDto, ControlledStorageInsert,
};
pub use cs_copy::{copy_file_direct, CopyResult};
pub use cs_ops::{
    clone_controlled_storage, collision_file_name, connect_afiles, create_controlled_storage,
    disconnect_afiles, ensure_storage_writable, CloneControlledStorageInput,
    CloneControlledStorageOutcome, CloneControlledStorageResult, ConnectAFileInput, ConnectResult,
    CreateControlledStorageInput, CreateControlledStorageOutcome, CsError, DisconnectResult,
};
pub use cs_sync::{
    clean_orphans, execute_sync, list_orphans, precheck_sync, CleanOrphansResult, ConflictPolicy,
    ExecuteSyncResult, OrphanAction, SyncExecutionError, SyncPrecheck, SyncProblem,
    SyncProblemStatus, SyncProgress,
};
pub use ingest::{
    ingest_jsonl, ingest_record, ingest_record_counted, IngestError, IngestOutcome, IngestStats,
};
pub use lock::{lock_path_for, DbLock, LockError};
pub use n44_db::{self, DbError, DbStats, SCHEMA_VERSION};
pub use n44_scanner::{Config as ScannerConfig, ScanRecord};
pub use picker::{describe_database, list_known_databases, DbListEntry};
pub use query::{
    filter_facets, get_afile_detail, list_afiles, list_volumes, set_afile_description,
    set_afile_name, set_afile_tags, set_volume_label, set_volume_preview_priority,
    upsert_afile_user_dt_field, upsert_afile_user_field, AFileDetail, AFileFilter, AFileInfoEntry,
    AFileListItem, AFileUserDtField, AFileUserField, FileInstanceDto, FilterFacets, VolumeDto,
};
pub use recent::{RecentDbs, RecentError};
pub use scan::{run_scan, run_scan_defaults, run_scan_with, ScanError, ScanProgress, ScanStatus};
pub use session::{DbSession, SessionError};
pub use settings::{
    export_scanner_settings_to_file, get_scanner_settings, import_scanner_settings_from_file,
    load_scanner_config, parse_settings_file, reset_scanner_settings, set_scanner_settings,
    ScannerSettings, ScannerSettingsFile, SettingsError, StoredInfoRule, StoredInfoRulesConfig,
    SCANNER_SETTINGS_KEY, SETTINGS_FILE_VERSION,
};
pub use volume_markers::{
    ensure_place_marker, ensure_volume_marker, new_place_uuid, new_vuuid, place_marker_path,
    read_place_marker, read_volume_marker, volume_marker_path, write_place_marker,
    write_volume_marker, MarkerError, PlaceMarker, VolumeMarker, MARKER_FORMAT_VERSION,
};
pub use volumes::{
    absolute_path_for_instance, absolute_path_with_index, build_mount_index, cached_mount_index,
    detect_online_volume_uuids, enrich_volume_from_mount, invalidate_mount_cache, list_mount_roots,
    mount_path_for_volume, probe_mount, refresh_volume_online, MountIndex, OnlineRefreshStats,
    VolumeCheckWarning, VolumeProbe,
};

use std::path::Path;

use n44_db::DbError as DbErr;

/// Read picker stats for a DB path without opening a write session or taking the sidecar lock.
pub fn peek_stats(path: &Path) -> Result<DbStats, DbErr> {
    let conn = n44_db::open_readonly(path)?;
    n44_db::read_stats(&conn)
}
