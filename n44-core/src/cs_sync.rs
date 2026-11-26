//! Controlled-storage precheck, synchronization, and orphan cleanup.

use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use n44_db::DbError;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::controlled_storage::{get_controlled_storage, ControlledStorageDto};
use crate::cs_copy::copy_file_direct;
use crate::cs_ops::{
    ensure_storage_writable, instance_absolute_path, storage_absolute_root, CsError,
};
use crate::volumes::{cached_mount_index, MountIndex};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SyncProblemStatus {
    HashConflict,
    NoOnlineSource,
    CheckError,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncProblem {
    pub afile_uuid: String,
    pub path: String,
    pub status: SyncProblemStatus,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct SyncPrecheck {
    pub ok_count: u64,
    pub to_copy_count: u64,
    pub to_copy_bytes: u64,
    pub problems: Vec<SyncProblem>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConflictPolicy {
    ReplaceAll,
    SkipAll,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct ExecuteSyncResult {
    pub copied_count: u64,
    pub copied_bytes: u64,
    pub skipped_conflicts: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncProgress {
    pub processed: u64,
    pub total: u64,
    pub current_path: String,
    pub copied_bytes: u64,
}

#[derive(Debug, Error, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SyncExecutionError {
    #[error("синхронизация отменена")]
    Cancelled,
    #[error("ошибка синхронизации для {path}: {message}")]
    Path { path: String, message: String },
    #[error("{message}")]
    General { message: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum OrphanAction {
    Delete,
    Move { directory: String },
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct CleanOrphansResult {
    pub affected: u64,
    pub paths: Vec<String>,
}

#[derive(Debug)]
struct TargetInstance {
    id: String,
    afile_uuid: String,
    path: String,
    file_name: String,
    extension: Option<String>,
    logical_size: u64,
    full_hash: Option<String>,
    fast_hash: Option<String>,
}

#[derive(Debug)]
struct SourceInstance {
    path: PathBuf,
}

/// Inspect target instances without changing files or synchronization state.
pub fn precheck_sync(
    conn: &Connection,
    storage_id: &str,
    check_hashes: bool,
    full_hash_all: bool,
) -> Result<SyncPrecheck, CsError> {
    let storage = get_controlled_storage(conn, storage_id)?
        .ok_or_else(|| CsError::Message("контролируемое хранилище не найдено".into()))?;
    let mounts = cached_mount_index();
    let mount = mounts
        .get(&storage.volume_uuid)
        .ok_or_else(|| CsError::Message("том контролируемого хранилища не подключён".into()))?;
    let targets = load_targets(conn, storage_id)?;
    let mut result = SyncPrecheck::default();

    for target in targets {
        let destination = instance_absolute_path(
            mount,
            &target.path,
            &target.file_name,
            target.extension.as_deref(),
        );
        if !destination.exists() {
            let source = select_online_source(conn, &mounts, &storage, &target)?;
            if source.is_some() {
                result.to_copy_count += 1;
                result.to_copy_bytes += target.logical_size;
            } else {
                result.problems.push(problem(
                    &target,
                    &destination,
                    SyncProblemStatus::NoOnlineSource,
                ));
            }
            continue;
        }

        let source = if full_hash_all && target.full_hash.is_none() {
            select_online_source(conn, &mounts, &storage, &target)?
        } else {
            None
        };
        if full_hash_all && target.full_hash.is_none() && source.is_none() {
            result.problems.push(problem(&target, &destination, SyncProblemStatus::NoOnlineSource));
            continue;
        }
        match destination_matches(
            &destination,
            source.as_ref().map(|item| item.path.as_path()),
            &target,
            check_hashes,
            full_hash_all,
        ) {
            Ok(true) => result.ok_count += 1,
            Ok(false) => result.problems.push(problem(
                &target,
                &destination,
                SyncProblemStatus::HashConflict,
            )),
            Err(_) => {
                result.problems.push(problem(&target, &destination, SyncProblemStatus::CheckError))
            }
        }
    }
    Ok(result)
}

/// Copy missing files and optionally replace conflicts, stopping on the first filesystem error.
pub fn execute_sync(
    conn: &Connection,
    storage_id: &str,
    conflict_policy: ConflictPolicy,
    move_conflicts_to: Option<&Path>,
    cancel: &AtomicBool,
    mut progress: Option<&mut dyn FnMut(SyncProgress)>,
) -> Result<ExecuteSyncResult, SyncExecutionError> {
    let storage = ensure_storage_writable(conn, storage_id).map_err(general_error)?;
    let mounts = cached_mount_index();
    let mount = mounts.get(&storage.volume_uuid).ok_or_else(|| SyncExecutionError::General {
        message: "том контролируемого хранилища не подключён".into(),
    })?;
    let targets = load_targets(conn, storage_id).map_err(general_error)?;
    let total = targets.len() as u64;
    let mut result = ExecuteSyncResult::default();

    for (index, target) in targets.into_iter().enumerate() {
        if cancel.load(Ordering::Relaxed) {
            return Err(SyncExecutionError::Cancelled);
        }
        let destination = instance_absolute_path(
            mount,
            &target.path,
            &target.file_name,
            target.extension.as_deref(),
        );
        let destination_exists = destination.exists();
        let conflict = if destination_exists {
            !destination_matches(&destination, None, &target, true, false).map_err(|e| {
                SyncExecutionError::Path {
                    path: destination.to_string_lossy().into_owned(),
                    message: e.to_string(),
                }
            })?
        } else {
            false
        };

        if conflict && conflict_policy == ConflictPolicy::SkipAll {
            result.skipped_conflicts += 1;
        } else if !destination_exists || conflict {
            let source = select_online_source(conn, &mounts, &storage, &target)
                .map_err(general_error)?
                .ok_or_else(|| SyncExecutionError::Path {
                    path: destination.to_string_lossy().into_owned(),
                    message: "нет доступного исходного экземпляра".into(),
                })?;
            if conflict {
                if let Some(folder) = move_conflicts_to {
                    move_conflict(&destination, folder).map_err(|e| SyncExecutionError::Path {
                        path: destination.to_string_lossy().into_owned(),
                        message: e.to_string(),
                    })?;
                }
            }
            let copied = copy_file_direct(&source.path, &destination).map_err(|e| {
                SyncExecutionError::Path {
                    path: destination.to_string_lossy().into_owned(),
                    message: e.to_string(),
                }
            })?;
            result.copied_count += 1;
            result.copied_bytes += copied.bytes_copied;
            mark_synchronized(conn, &target.id).map_err(general_error)?;
        } else {
            mark_synchronized(conn, &target.id).map_err(general_error)?;
        }

        if let Some(callback) = progress.as_deref_mut() {
            callback(SyncProgress {
                processed: index as u64 + 1,
                total,
                current_path: destination.to_string_lossy().into_owned(),
                copied_bytes: result.copied_bytes,
            });
        }
    }
    Ok(result)
}

/// List regular files under the storage root that have no matching DB instance.
pub fn list_orphans(
    conn: &Connection,
    storage_id: &str,
    keep_system_files: bool,
) -> Result<Vec<String>, CsError> {
    let storage = get_controlled_storage(conn, storage_id)?
        .ok_or_else(|| CsError::Message("контролируемое хранилище не найдено".into()))?;
    let root = storage_absolute_root(&storage)?;
    let mounts = cached_mount_index();
    let mount = mounts
        .get(&storage.volume_uuid)
        .ok_or_else(|| CsError::Message("том контролируемого хранилища не подключён".into()))?;
    let expected = expected_paths(conn, &storage, mount)?;
    let mut files = Vec::new();
    walk_regular_files(&root, &root, keep_system_files, &mut files)?;
    files.retain(|path| !expected.contains(path));
    files.sort();
    Ok(files.into_iter().map(|path| path.to_string_lossy().into_owned()).collect())
}

/// Delete or move the currently listed orphan files.
pub fn clean_orphans(
    conn: &Connection,
    storage_id: &str,
    keep_system_files: bool,
    action: &OrphanAction,
) -> Result<CleanOrphansResult, CsError> {
    ensure_storage_writable(conn, storage_id)?;
    let orphans = list_orphans(conn, storage_id, keep_system_files)?;
    let mut result = CleanOrphansResult::default();

    for raw in orphans {
        let path = PathBuf::from(&raw);
        match action {
            OrphanAction::Delete => fs::remove_file(&path)?,
            OrphanAction::Move { directory } => {
                move_conflict(&path, Path::new(directory))?;
            }
        }
        result.affected += 1;
        result.paths.push(raw);
    }
    Ok(result)
}

fn load_targets(conn: &Connection, storage_id: &str) -> Result<Vec<TargetInstance>, CsError> {
    let mut stmt = conn
        .prepare(
            "SELECT fi.id, fi.afile_uuid, fi.path, fi.file_name, fi.extension,
                    a.logical_size, a.full_hash, a.fast_hash
             FROM file_instances fi
             JOIN afiles a ON a.uuid = fi.afile_uuid
             WHERE fi.controlled_storage_id = ?1
             ORDER BY fi.path, fi.file_name, fi.id",
        )
        .map_err(DbError::from)?;
    let rows = stmt
        .query_map(params![storage_id], |row| {
            Ok(TargetInstance {
                id: row.get(0)?,
                afile_uuid: row.get(1)?,
                path: row.get(2)?,
                file_name: row.get(3)?,
                extension: row.get(4)?,
                logical_size: row.get::<_, i64>(5)?.max(0) as u64,
                full_hash: row.get(6)?,
                fast_hash: row.get(7)?,
            })
        })
        .map_err(DbError::from)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(DbError::from).map_err(CsError::from)
}

fn select_online_source(
    conn: &Connection,
    mounts: &MountIndex,
    storage: &ControlledStorageDto,
    target: &TargetInstance,
) -> Result<Option<SourceInstance>, CsError> {
    let mut stmt = conn
        .prepare(
            "SELECT fi.volume_uuid, fi.path, fi.file_name, fi.extension
             FROM file_instances fi
             JOIN volumes v ON v.volume_uuid = fi.volume_uuid
             WHERE fi.afile_uuid = ?1 AND fi.id != ?2 AND fi.is_online = 1
             ORDER BY v.preview_priority DESC,
                      CASE WHEN fi.volume_uuid != ?3 THEN 1 ELSE 0 END DESC,
                      fi.last_scanned_at DESC",
        )
        .map_err(DbError::from)?;
    let rows = stmt
        .query_map(params![target.afile_uuid, target.id, storage.volume_uuid], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        })
        .map_err(DbError::from)?;
    for row in rows {
        let (volume_uuid, path, file_name, extension) = row.map_err(DbError::from)?;
        let Some(mount) = mounts.get(&volume_uuid) else {
            continue;
        };
        let absolute = instance_absolute_path(mount, &path, &file_name, extension.as_deref());
        if absolute.is_file() {
            return Ok(Some(SourceInstance { path: absolute }));
        }
    }
    Ok(None)
}

fn destination_matches(
    destination: &Path,
    source: Option<&Path>,
    target: &TargetInstance,
    check_hashes: bool,
    full_hash_all: bool,
) -> Result<bool, std::io::Error> {
    if destination.metadata()?.len() != target.logical_size {
        return Ok(false);
    }
    if !check_hashes {
        return Ok(true);
    }
    if full_hash_all {
        let destination_hash = hash_full_path(destination)?;
        if let Some(expected) = target.full_hash.as_deref() {
            return Ok(destination_hash == expected);
        }
        let source = source.ok_or_else(|| {
            std::io::Error::new(std::io::ErrorKind::NotFound, "нет исходного файла для full hash")
        })?;
        return Ok(destination_hash == hash_full_path(source)?);
    }
    if let Some(expected) = target.full_hash.as_deref() {
        return Ok(hash_full_path(destination)? == expected);
    }
    if let Some(expected) = target.fast_hash.as_deref() {
        return Ok(hash_fast_path(destination, target.logical_size)? == expected);
    }
    Ok(true)
}

fn hash_full_path(path: &Path) -> Result<String, std::io::Error> {
    let mut file = File::open(path)?;
    let mut hasher = blake3::Hasher::new();
    let mut buffer = vec![0_u8; 4 * 1024 * 1024];
    loop {
        let count = file.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
    }
    Ok(hasher.finalize().to_hex().to_string())
}

fn hash_fast_path(path: &Path, size: u64) -> Result<String, std::io::Error> {
    const HEAD: usize = 1024 * 1024;
    const MIDDLE: usize = 1024 * 1024;
    const TAIL: usize = 4 * 1024 * 1024;
    const DOMAIN: &[u8] = b"n44-fast-hash-v1\0";

    let mut file = File::open(path)?;
    let mut hasher = blake3::Hasher::new();
    hasher.update(DOMAIN);
    hasher.update(&size.to_le_bytes());
    hasher.update(&read_slice(&mut file, 0, HEAD)?);
    if size as usize > MIDDLE {
        hasher.update(&read_slice(&mut file, (size - MIDDLE as u64) / 2, MIDDLE)?);
    }
    if size as usize > TAIL {
        hasher.update(&read_slice(&mut file, size - TAIL as u64, TAIL)?);
    }
    Ok(hasher.finalize().to_hex().to_string())
}

fn read_slice(file: &mut File, offset: u64, length: usize) -> Result<Vec<u8>, std::io::Error> {
    file.seek(SeekFrom::Start(offset))?;
    let mut bytes = vec![0_u8; length];
    let count = file.read(&mut bytes)?;
    bytes.truncate(count);
    Ok(bytes)
}

fn mark_synchronized(conn: &Connection, instance_id: &str) -> Result<(), CsError> {
    let now = unix_now();
    conn.execute(
        "UPDATE file_instances
         SET control_status = 'synchronized',
             first_synced_at = COALESCE(first_synced_at, ?1),
             last_checked_at = ?1, mtime = ?1, last_scanned_at = ?1, is_online = 1
         WHERE id = ?2",
        params![now, instance_id],
    )
    .map_err(DbError::from)?;
    Ok(())
}

fn expected_paths(
    conn: &Connection,
    storage: &ControlledStorageDto,
    mount: &Path,
) -> Result<HashSet<PathBuf>, CsError> {
    let mut stmt = conn
        .prepare(
            "SELECT path, file_name, extension FROM file_instances
             WHERE volume_uuid = ?1 AND path = ?2 OR
                   (volume_uuid = ?1 AND path LIKE ?3)",
        )
        .map_err(DbError::from)?;
    let prefix = if storage.root_path == "/" {
        "/%".to_string()
    } else {
        format!("{}/%", storage.root_path.trim_end_matches('/'))
    };
    let rows = stmt
        .query_map(params![storage.volume_uuid, storage.root_path, prefix], |row| {
            Ok(instance_absolute_path(
                mount,
                &row.get::<_, String>(0)?,
                &row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?.as_deref(),
            ))
        })
        .map_err(DbError::from)?;
    rows.collect::<Result<HashSet<_>, _>>().map_err(DbError::from).map_err(CsError::from)
}

fn walk_regular_files(
    root: &Path,
    current: &Path,
    keep_system_files: bool,
    output: &mut Vec<PathBuf>,
) -> Result<(), std::io::Error> {
    for entry in fs::read_dir(current)? {
        let entry = entry?;
        let path = entry.path();
        let file_type = entry.file_type()?;
        if file_type.is_dir() {
            if path == root.join(".n44") {
                continue;
            }
            walk_regular_files(root, &path, keep_system_files, output)?;
        } else if file_type.is_file() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if keep_system_files
                && matches!(name.as_ref(), ".DS_Store" | "Thumbs.db" | "desktop.ini")
            {
                continue;
            }
            output.push(path);
        }
    }
    Ok(())
}

fn move_conflict(source: &Path, folder: &Path) -> Result<PathBuf, std::io::Error> {
    fs::create_dir_all(folder)?;
    let file_name = source.file_name().unwrap_or_default();
    let mut destination = folder.join(file_name);
    if destination.exists() {
        let stem = source.file_stem().and_then(|value| value.to_str()).unwrap_or("file");
        let extension = source.extension().and_then(|value| value.to_str());
        let suffix = &blake3::hash(source.to_string_lossy().as_bytes()).to_hex()[..8];
        let name = match extension {
            Some(extension) => format!("{stem}-{suffix}.{extension}"),
            None => format!("{stem}-{suffix}"),
        };
        destination = folder.join(name);
    }
    fs::rename(source, &destination)?;
    Ok(destination)
}

fn problem(target: &TargetInstance, path: &Path, status: SyncProblemStatus) -> SyncProblem {
    SyncProblem {
        afile_uuid: target.afile_uuid.clone(),
        path: path.to_string_lossy().into_owned(),
        status,
    }
}

fn general_error(error: impl std::fmt::Display) -> SyncExecutionError {
    SyncExecutionError::General { message: error.to_string() }
}

fn unix_now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs() as i64
}
