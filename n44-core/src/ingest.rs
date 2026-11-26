//! Ingest `ScanRecord` → SQLite: AFile lookup/merge, instance dedup, volumes upsert.

use std::io::BufRead;
use std::time::{SystemTime, UNIX_EPOCH};

use n44_scanner::ScanRecord;
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde_json::Value;
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum IngestError {
    #[error("sqlite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Default, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct IngestStats {
    pub records_seen: u64,
    pub records_skipped: u64,
    pub afiles_created: u64,
    pub afiles_matched: u64,
    pub instances_created: u64,
    pub instances_skipped: u64,
    pub volumes_created: u64,
    pub volumes_updated: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IngestOutcome {
    Inserted,
    InstanceSkipped,
    RecordSkipped,
}

/// Ingest one in-process scan record into the open database.
pub fn ingest_record(
    conn: &mut Connection,
    record: &ScanRecord,
) -> Result<IngestOutcome, IngestError> {
    let mut stats = IngestStats::default();
    ingest_record_counted(conn, record, &mut stats)
}

/// Ingest one record and accumulate merge counters into `stats`.
pub fn ingest_record_counted(
    conn: &mut Connection,
    record: &ScanRecord,
    stats: &mut IngestStats,
) -> Result<IngestOutcome, IngestError> {
    let tx = conn.transaction()?;
    stats.records_seen += 1;
    let detail = ingest_one(&tx, record)?;
    let outcome = detail.outcome.into();
    merge_detail(stats, detail);
    tx.commit()?;
    Ok(outcome)
}

/// Stream JSONL lines (scanner fixture / export) into the database.
pub fn ingest_jsonl(
    conn: &mut Connection,
    reader: impl BufRead,
) -> Result<IngestStats, IngestError> {
    let mut stats = IngestStats::default();
    let tx = conn.transaction()?;
    for line in reader.lines() {
        let line = line?;
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        stats.records_seen += 1;
        let record: ScanRecord = serde_json::from_str(line)?;
        let detail = ingest_one(&tx, &record)?;
        merge_detail(&mut stats, detail);
    }
    tx.commit()?;
    Ok(stats)
}

#[derive(Debug, Default)]
struct IngestDetail {
    outcome: DetailOutcome,
    afile_created: bool,
    afile_matched: bool,
    instance_created: bool,
    instance_skipped: bool,
    volume_created: bool,
    volume_updated: bool,
}

#[derive(Debug, Default, Clone, Copy)]
enum DetailOutcome {
    #[default]
    RecordSkipped,
    Inserted,
    InstanceSkipped,
}

impl From<DetailOutcome> for IngestOutcome {
    fn from(value: DetailOutcome) -> Self {
        match value {
            DetailOutcome::Inserted => IngestOutcome::Inserted,
            DetailOutcome::InstanceSkipped => IngestOutcome::InstanceSkipped,
            DetailOutcome::RecordSkipped => IngestOutcome::RecordSkipped,
        }
    }
}

fn merge_detail(stats: &mut IngestStats, d: IngestDetail) {
    match d.outcome {
        DetailOutcome::RecordSkipped => stats.records_skipped += 1,
        DetailOutcome::Inserted | DetailOutcome::InstanceSkipped => {}
    }
    if d.afile_created {
        stats.afiles_created += 1;
    }
    if d.afile_matched {
        stats.afiles_matched += 1;
    }
    if d.instance_created {
        stats.instances_created += 1;
    }
    if d.instance_skipped {
        stats.instances_skipped += 1;
    }
    if d.volume_created {
        stats.volumes_created += 1;
    }
    if d.volume_updated {
        stats.volumes_updated += 1;
    }
}

fn ingest_one(tx: &Transaction<'_>, record: &ScanRecord) -> Result<IngestDetail, IngestError> {
    let mut detail = IngestDetail::default();

    let volume_uuid = match record.volume_uuid.as_deref() {
        Some(v) if !v.is_empty() => v,
        _ => {
            detail.outcome = DetailOutcome::RecordSkipped;
            return Ok(detail);
        }
    };
    let path = match record.path.as_deref() {
        Some(p) => p,
        None => {
            detail.outcome = DetailOutcome::RecordSkipped;
            return Ok(detail);
        }
    };
    let file_name = match record.file_name.as_deref() {
        Some(n) if !n.is_empty() => n,
        _ => {
            detail.outcome = DetailOutcome::RecordSkipped;
            return Ok(detail);
        }
    };
    let extension = record.extension.as_deref().unwrap_or("");
    let logical_size = record.logical_size.unwrap_or(0);
    let mtime = ns_to_unix_secs(record.mtime_ns).unwrap_or(0);
    let scanned_at = record.scanned_at.unwrap_or_else(now_unix_secs);
    let birthtime = ns_to_unix_secs(record.birthtime_ns);

    match ensure_volume(tx, volume_uuid, scanned_at)? {
        VolumeUpsert::Created => detail.volume_created = true,
        VolumeUpsert::Updated => detail.volume_updated = true,
    }

    // Dedup key: volume_uuid + path + file_name + extension (idempotent skip).
    if let Some(afile_uuid) = find_instance_afile(tx, volume_uuid, path, file_name, extension)? {
        tx.execute(
            "UPDATE file_instances SET last_scanned_at = ?1, is_online = 1
             WHERE volume_uuid = ?2 AND path = ?3 AND file_name = ?4 AND ifnull(extension, '') = ?5",
            params![scanned_at, volume_uuid, path, file_name, extension],
        )?;
        fill_afile_gaps(tx, &afile_uuid, record)?;
        detail.instance_skipped = true;
        detail.afile_matched = true;
        detail.outcome = DetailOutcome::InstanceSkipped;
        return Ok(detail);
    }

    let (afile_uuid, created) = resolve_afile(tx, record, logical_size)?;
    if created {
        detail.afile_created = true;
    } else {
        detail.afile_matched = true;
        fill_afile_gaps(tx, &afile_uuid, record)?;
    }

    let instance_id = Uuid::new_v4().to_string();
    let hash_status = if record.full_hash.is_some() { "Verified" } else { "PendingFullHash" };
    let xattr_state: i32 = if record.xattr_uuid.is_some() { 1 } else { 0 };
    let system_id = record.system_id.map(|v| v as i64);
    let extension_param = if extension.is_empty() { None } else { Some(extension) };

    tx.execute(
        "INSERT INTO file_instances (
            id, afile_uuid, volume_uuid, path, file_name, extension,
            system_id, birthtime, mtime, is_sparse, is_readonly,
            last_scanned_at, last_full_hash_at, hash_status, xattr_state, is_online
        ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,1)",
        params![
            instance_id,
            afile_uuid,
            volume_uuid,
            path,
            file_name,
            extension_param,
            system_id,
            birthtime,
            mtime,
            record.is_sparse.unwrap_or(false) as i32,
            record.is_readonly.unwrap_or(false) as i32,
            scanned_at,
            if record.full_hash.is_some() { Some(scanned_at) } else { None::<i64> },
            hash_status,
            xattr_state,
        ],
    )?;

    detail.instance_created = true;
    detail.outcome = DetailOutcome::Inserted;
    Ok(detail)
}

enum VolumeUpsert {
    Created,
    Updated,
}

fn ensure_volume(
    tx: &Transaction<'_>,
    volume_uuid: &str,
    now: i64,
) -> Result<VolumeUpsert, IngestError> {
    let exists: bool = tx
        .query_row("SELECT 1 FROM volumes WHERE volume_uuid = ?1", params![volume_uuid], |_| {
            Ok(true)
        })
        .optional()?
        .unwrap_or(false);

    if exists {
        tx.execute(
            "UPDATE volumes SET last_mounted_at = ?1 WHERE volume_uuid = ?2",
            params![now, volume_uuid],
        )?;
        Ok(VolumeUpsert::Updated)
    } else {
        // Keep ingest hot path free of mount probes / subprocesses.
        // Label + fs_type are filled by «Обновить online» (fast probe).
        tx.execute(
            "INSERT INTO volumes (
                volume_uuid, label, fs_type, is_removable, supports_xattr, created_at, last_mounted_at
            ) VALUES (?1, NULL, 'unknown', 0, 0, ?2, ?2)",
            params![volume_uuid, now],
        )?;
        Ok(VolumeUpsert::Created)
    }
}

fn find_instance_afile(
    tx: &Transaction<'_>,
    volume_uuid: &str,
    path: &str,
    file_name: &str,
    extension: &str,
) -> Result<Option<String>, IngestError> {
    let found = tx
        .query_row(
            "SELECT afile_uuid FROM file_instances
             WHERE volume_uuid = ?1 AND path = ?2 AND file_name = ?3 AND ifnull(extension, '') = ?4",
            params![volume_uuid, path, file_name, extension],
            |row| row.get(0),
        )
        .optional()?;
    Ok(found)
}

/// Cascade: xattr UUID → full_hash → fast_hash+size → system_id+birthtime → create.
fn resolve_afile(
    tx: &Transaction<'_>,
    record: &ScanRecord,
    logical_size: u64,
) -> Result<(String, bool), IngestError> {
    if let Some(xattr) = record.xattr_uuid.as_deref() {
        if let Some(uuid) = find_afile_by_uuid(tx, xattr)? {
            return Ok((uuid, false));
        }
    }

    if let Some(full) = record.full_hash.as_deref() {
        if let Some(uuid) = find_afile_by_full_hash(tx, full)? {
            return Ok((uuid, false));
        }
    }

    if let Some(fast) = record.fast_hash.as_deref() {
        if let Some(uuid) = find_afile_by_fast_hash(tx, fast, logical_size as i64)? {
            return Ok((uuid, false));
        }
    }

    if let (Some(vol), Some(sys_id), Some(birth)) =
        (record.volume_uuid.as_deref(), record.system_id, ns_to_unix_secs(record.birthtime_ns))
    {
        if let Some(uuid) =
            find_afile_by_system_id(tx, vol, sys_id as i64, birth, logical_size as i64)?
        {
            return Ok((uuid, false));
        }
    }

    let uuid = Uuid::new_v4().to_string();
    let now = now_unix_secs();
    let tags_json = record.tags.as_ref().map(serde_json::to_string).transpose()?;
    let afile_name = afile_name_for_create(record);
    let afile_description = nonempty_opt(record.description.as_deref());

    tx.execute(
        "INSERT INTO afiles (
            uuid, meta_asset_id, logical_size, fast_hash, full_hash,
            mime_type, media_type, tags, created_at, name, description
        ) VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            uuid,
            logical_size as i64,
            record.fast_hash,
            record.full_hash,
            record.mime_type,
            record.media_type,
            tags_json,
            now,
            afile_name,
            afile_description,
        ],
    )?;

    if let Some(info) = &record.info {
        insert_info_map(tx, &uuid, info)?;
    }

    Ok((uuid, true))
}

fn fill_afile_gaps(
    tx: &Transaction<'_>,
    afile_uuid: &str,
    record: &ScanRecord,
) -> Result<(), IngestError> {
    // Fill missing system and metadata fields only; user values always win.
    if let Some(full) = record.full_hash.as_deref() {
        tx.execute(
            "UPDATE afiles SET full_hash = ?1 WHERE uuid = ?2 AND full_hash IS NULL",
            params![full, afile_uuid],
        )?;
    }
    if let Some(fast) = record.fast_hash.as_deref() {
        tx.execute(
            "UPDATE afiles SET fast_hash = ?1 WHERE uuid = ?2 AND fast_hash IS NULL",
            params![fast, afile_uuid],
        )?;
    }
    if let Some(mime) = record.mime_type.as_deref() {
        tx.execute(
            "UPDATE afiles SET mime_type = ?1 WHERE uuid = ?2 AND mime_type IS NULL",
            params![mime, afile_uuid],
        )?;
    }
    if let Some(media) = record.media_type.as_deref() {
        tx.execute(
            "UPDATE afiles SET media_type = ?1 WHERE uuid = ?2 AND media_type IS NULL",
            params![media, afile_uuid],
        )?;
    }
    if let Some(info) = &record.info {
        insert_info_map(tx, afile_uuid, info)?;
    }
    if let Some(tags) = &record.tags {
        merge_afile_tags(tx, afile_uuid, tags)?;
    }
    // Name/description: null-fill only (UI edits win).
    if let Some(name) = afile_name_for_create(record) {
        tx.execute(
            "UPDATE afiles SET name = ?1 WHERE uuid = ?2 AND name IS NULL",
            params![name, afile_uuid],
        )?;
    }
    if let Some(desc) = nonempty_opt(record.description.as_deref()) {
        tx.execute(
            "UPDATE afiles SET description = ?1 WHERE uuid = ?2 AND description IS NULL",
            params![desc, afile_uuid],
        )?;
    }
    Ok(())
}

/// Create/fill name: JSON `name` if set, else `file_name` (+ `.` + extension).
fn afile_name_for_create(record: &ScanRecord) -> Option<String> {
    if let Some(name) = nonempty_opt(record.name.as_deref()) {
        return Some(name);
    }
    let file_name = nonempty_opt(record.file_name.as_deref())?;
    match nonempty_opt(record.extension.as_deref()) {
        Some(ext) => Some(format!("{file_name}.{ext}")),
        None => Some(file_name),
    }
}

fn nonempty_opt(s: Option<&str>) -> Option<String> {
    s.map(str::trim).filter(|s| !s.is_empty()).map(|s| s.to_string())
}

fn merge_afile_tags(
    tx: &Transaction<'_>,
    afile_uuid: &str,
    incoming: &[String],
) -> Result<(), IngestError> {
    let current: Option<String> =
        tx.query_row("SELECT tags FROM afiles WHERE uuid = ?1", params![afile_uuid], |row| {
            row.get(0)
        })?;
    let mut tags: Vec<String> =
        current.as_deref().map(serde_json::from_str).transpose()?.unwrap_or_default();
    let original_len = tags.len();
    for tag in incoming {
        let tag = tag.trim();
        if !tag.is_empty() && !tags.iter().any(|existing| existing == tag) {
            tags.push(tag.to_string());
        }
    }
    if tags.len() != original_len {
        tx.execute(
            "UPDATE afiles SET tags = ?1 WHERE uuid = ?2",
            params![serde_json::to_string(&tags)?, afile_uuid],
        )?;
    }
    Ok(())
}

fn insert_info_map(
    tx: &Transaction<'_>,
    afile_uuid: &str,
    info: &serde_json::Map<String, Value>,
) -> Result<(), IngestError> {
    for (key, value) in info {
        let (val_string, val_number, val_bool, val_date) = info_value_columns(key, value);
        tx.execute(
            "INSERT OR IGNORE INTO afile_info (afile_uuid, key, val_string, val_number, val_bool, val_date)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![afile_uuid, key, val_string, val_number, val_bool, val_date],
        )?;
    }
    Ok(())
}

fn info_value_columns(
    key: &str,
    value: &Value,
) -> (Option<String>, Option<f64>, Option<i32>, Option<i64>) {
    if metadata_date_key(key) {
        return (None, None, None, value.as_i64());
    }
    match value {
        Value::String(s) => (Some(s.clone()), None, None, None),
        Value::Number(n) => (None, n.as_f64(), None, None),
        Value::Bool(b) => (None, None, Some(i32::from(*b)), None),
        // Legacy JSONL wrote info_rules values as arrays; flatten them to a readable string.
        Value::Array(arr) => (Some(join_array_values(arr)), None, None, None),
        other => (Some(other.to_string()), None, None, None),
    }
}

fn join_array_values(values: &[Value]) -> String {
    values
        .iter()
        .map(|value| match value {
            Value::String(s) => s.clone(),
            other => other.to_string(),
        })
        .collect::<Vec<_>>()
        .join(", ")
}

fn metadata_date_key(key: &str) -> bool {
    matches!(
        key,
        "exif_captured_at"
            | "track_created_at"
            | "audio_date"
            | "pdf_created"
            | "pdf_modified"
            | "png_text_created_at"
    )
}

fn find_afile_by_uuid(tx: &Transaction<'_>, uuid: &str) -> Result<Option<String>, IngestError> {
    Ok(tx
        .query_row("SELECT uuid FROM afiles WHERE uuid = ?1", params![uuid], |row| row.get(0))
        .optional()?)
}

fn find_afile_by_full_hash(
    tx: &Transaction<'_>,
    full_hash: &str,
) -> Result<Option<String>, IngestError> {
    Ok(tx
        .query_row("SELECT uuid FROM afiles WHERE full_hash = ?1", params![full_hash], |row| {
            row.get(0)
        })
        .optional()?)
}

fn find_afile_by_fast_hash(
    tx: &Transaction<'_>,
    fast_hash: &str,
    logical_size: i64,
) -> Result<Option<String>, IngestError> {
    Ok(tx
        .query_row(
            "SELECT uuid FROM afiles WHERE fast_hash = ?1 AND logical_size = ?2",
            params![fast_hash, logical_size],
            |row| row.get(0),
        )
        .optional()?)
}

fn find_afile_by_system_id(
    tx: &Transaction<'_>,
    volume_uuid: &str,
    system_id: i64,
    birthtime: i64,
    logical_size: i64,
) -> Result<Option<String>, IngestError> {
    Ok(tx
        .query_row(
            "SELECT fi.afile_uuid FROM file_instances fi
             JOIN afiles a ON a.uuid = fi.afile_uuid
             WHERE fi.volume_uuid = ?1 AND fi.system_id = ?2 AND fi.birthtime = ?3
               AND a.logical_size = ?4
             LIMIT 1",
            params![volume_uuid, system_id, birthtime, logical_size],
            |row| row.get(0),
        )
        .optional()?)
}

fn ns_to_unix_secs(ns: Option<i128>) -> Option<i64> {
    ns.map(|n| (n / 1_000_000_000) as i64)
}

fn now_unix_secs() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::DbSession;
    use std::fs::File;
    use std::io::{BufRead, BufReader};
    use std::path::PathBuf;
    use tempfile::tempdir;

    fn sample_record(name: &str, hash: &str) -> ScanRecord {
        ScanRecord {
            volume_uuid: Some("VOL-test".into()),
            path: Some("/".into()),
            file_name: Some(name.into()),
            extension: Some("png".into()),
            logical_size: Some(1000),
            system_id: Some(42),
            birthtime_ns: Some(1_000_000_000),
            mtime_ns: Some(2_000_000_000),
            scanned_at: Some(100),
            full_hash: Some(hash.into()),
            mime_type: Some("image/png".into()),
            media_type: Some("Image".into()),
            is_sparse: Some(false),
            is_readonly: Some(false),
            ..Default::default()
        }
    }

    #[test]
    fn ingest_creates_afile_instance_volume_and_skips_duplicate() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("ingest.sqlite");
        let mut session = DbSession::create(&path).unwrap();
        let conn = session.connection_mut();

        let r = sample_record("a", "hash-a");
        assert_eq!(ingest_record(conn, &r).unwrap(), IngestOutcome::Inserted);
        assert_eq!(ingest_record(conn, &r).unwrap(), IngestOutcome::InstanceSkipped);

        let stats = n44_db::read_stats(conn).unwrap();
        assert_eq!(stats.afile_count, 1);
        assert_eq!(stats.instance_count, 1);
        let volumes: i64 =
            conn.query_row("SELECT COUNT(*) FROM volumes", [], |row| row.get(0)).unwrap();
        assert_eq!(volumes, 1);
    }

    #[test]
    fn same_full_hash_different_path_reuses_afile() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("merge.sqlite");
        let mut session = DbSession::create(&path).unwrap();
        let conn = session.connection_mut();

        let mut r1 = sample_record("one", "same-hash");
        r1.path = Some("/a".into());
        ingest_record(conn, &r1).unwrap();

        let mut r2 = sample_record("two", "same-hash");
        r2.path = Some("/b".into());
        r2.system_id = Some(99);
        ingest_record(conn, &r2).unwrap();

        let stats = n44_db::read_stats(conn).unwrap();
        assert_eq!(stats.afile_count, 1);
        assert_eq!(stats.instance_count, 2);
    }

    #[test]
    fn duplicate_instance_enriches_missing_info_and_merges_tags() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("enrichment.sqlite");
        let mut session = DbSession::create(&path).unwrap();
        let conn = session.connection_mut();

        let mut first = sample_record("photo", "same-hash");
        first.tags = Some(vec!["existing".into()]);
        first.info = Some(serde_json::Map::from_iter([(
            "exif_make".into(),
            Value::String("Original".into()),
        )]));
        ingest_record(conn, &first).unwrap();

        let mut second = first.clone();
        second.tags = Some(vec!["existing".into(), "exif".into()]);
        second.info = Some(serde_json::Map::from_iter([
            ("exif_make".into(), Value::String("Replacement".into())),
            ("exif_captured_at".into(), Value::from(1_704_110_400_i64)),
        ]));
        assert_eq!(ingest_record(conn, &second).unwrap(), IngestOutcome::InstanceSkipped);

        let afile_uuid: String =
            conn.query_row("SELECT uuid FROM afiles LIMIT 1", [], |row| row.get(0)).unwrap();
        let make: String = conn
            .query_row(
                "SELECT val_string FROM afile_info WHERE afile_uuid = ?1 AND key = 'exif_make'",
                params![afile_uuid],
                |row| row.get(0),
            )
            .unwrap();
        let captured_at: i64 = conn
            .query_row(
                "SELECT val_date FROM afile_info WHERE afile_uuid = ?1 AND key = 'exif_captured_at'",
                params![afile_uuid],
                |row| row.get(0),
            )
            .unwrap();
        let tags: String = conn
            .query_row("SELECT tags FROM afiles WHERE uuid = ?1", params![afile_uuid], |row| {
                row.get(0)
            })
            .unwrap();

        assert_eq!(make, "Original");
        assert_eq!(captured_at, 1_704_110_400);
        assert_eq!(serde_json::from_str::<Vec<String>>(&tags).unwrap(), vec!["existing", "exif"]);
    }

    #[test]
    fn ingest_jsonl_fixture_first_lines() {
        let fixture =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../docs/examples/scan-005.jsonl");
        if !fixture.exists() {
            eprintln!("skip: fixture missing at {}", fixture.display());
            return;
        }

        let dir = tempdir().unwrap();
        let path = dir.path().join("fixture.sqlite");
        let mut session = DbSession::create(&path).unwrap();

        let file = File::open(&fixture).unwrap();
        let limited: Vec<u8> = BufReader::new(file)
            .lines()
            .take(50)
            .map(|l| l.unwrap() + "\n")
            .collect::<String>()
            .into_bytes();

        let stats = ingest_jsonl(session.connection_mut(), limited.as_slice()).unwrap();
        assert_eq!(stats.records_seen, 50);
        assert!(stats.afiles_created > 0);
        assert_eq!(stats.instances_created, stats.afiles_created);
        assert!(stats.volumes_created >= 1);

        let stats2 = ingest_jsonl(session.connection_mut(), limited.as_slice()).unwrap();
        assert_eq!(stats2.instances_skipped, 50);
        assert_eq!(stats2.instances_created, 0);
        assert_eq!(
            n44_db::read_stats(session.connection()).unwrap().afile_count,
            stats.afiles_created as i64
        );
    }
}
