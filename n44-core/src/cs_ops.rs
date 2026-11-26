//! Controlled-storage definition, clone, connect, and disconnect operations.

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use n44_db::DbError;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

use crate::controlled_storage::{
    assert_root_allowed, get_controlled_storage, insert_controlled_storage, normalize_root_path,
    set_volume_vuuid, ControlledStorageDto, ControlledStorageInsert,
};
use crate::volume_markers::{ensure_place_marker, ensure_volume_marker, MarkerError};
use crate::volumes::{mount_path_for_volume, refresh_volume_online};

#[derive(Debug, Error)]
pub enum CsError {
    #[error("ошибка базы данных: {0}")]
    Db(#[from] DbError),
    #[error("ошибка файловой системы: {0}")]
    Io(#[from] std::io::Error),
    #[error("ошибка маркера хранилища: {0}")]
    Marker(#[from] MarkerError),
    #[error("{0}")]
    Message(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateControlledStorageInput {
    pub name: String,
    pub volume_uuid: String,
    pub root_path: String,
    pub description: Option<String>,
    #[serde(default)]
    pub force_non_empty: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum CreateControlledStorageOutcome {
    Created { storage: ControlledStorageDto },
    NeedsConfirmNonEmpty { path: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloneControlledStorageInput {
    pub source_id: String,
    #[serde(flatten)]
    pub target: CreateControlledStorageInput,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloneControlledStorageResult {
    pub storage: ControlledStorageDto,
    pub failed_afile_uuids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum CloneControlledStorageOutcome {
    Created { result: CloneControlledStorageResult },
    NeedsConfirmNonEmpty { path: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectAFileInput {
    pub afile_uuid: String,
    pub rel_path: String,
    pub file_name: String,
    pub extension: Option<String>,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct ConnectResult {
    pub created: u64,
    pub updated: u64,
    pub skipped: u64,
    pub warnings: Vec<String>,
    pub sync_requested: bool,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct DisconnectResult {
    pub deleted: u64,
    pub orphan_paths: Vec<String>,
}

/// Create the directory and identity markers, then insert its database definition.
pub fn create_controlled_storage(
    conn: &Connection,
    input: &CreateControlledStorageInput,
) -> Result<CreateControlledStorageOutcome, CsError> {
    if input.name.trim().is_empty() {
        return Err(CsError::Message("название хранилища не может быть пустым".into()));
    }
    reject_parent_segments(&input.root_path)?;
    let root_path = normalize_root_path(&input.root_path);
    assert_root_allowed(conn, &input.volume_uuid, &root_path, None)?;

    let (mount, vuuid) = prepare_volume_for_write(conn, &input.volume_uuid)?;
    let place_root = join_volume_path(&mount, &root_path);
    if place_root.is_dir() && directory_is_non_empty(&place_root)? && !input.force_non_empty {
        return Ok(CreateControlledStorageOutcome::NeedsConfirmNonEmpty {
            path: place_root.to_string_lossy().into_owned(),
        });
    }
    fs::create_dir_all(&place_root)?;

    let place_uuid = crate::new_place_uuid();
    ensure_place_marker(&place_root, &place_uuid, &vuuid)?;
    let storage = insert_controlled_storage(
        conn,
        &ControlledStorageInsert {
            name: input.name.trim().to_string(),
            volume_uuid: input.volume_uuid.clone(),
            root_path,
            description: input.description.clone(),
            place_uuid: Some(place_uuid),
        },
    )?;
    Ok(CreateControlledStorageOutcome::Created { storage })
}

/// Clone only controlled-instance definitions; files are not copied.
pub fn clone_controlled_storage(
    conn: &mut Connection,
    input: &CloneControlledStorageInput,
) -> Result<CloneControlledStorageOutcome, CsError> {
    let source = get_controlled_storage(conn, &input.source_id)?
        .ok_or_else(|| CsError::Message("исходное контролируемое хранилище не найдено".into()))?;
    let created = create_controlled_storage(conn, &input.target)?;
    let target = match created {
        CreateControlledStorageOutcome::Created { storage } => storage,
        CreateControlledStorageOutcome::NeedsConfirmNonEmpty { path } => {
            return Ok(CloneControlledStorageOutcome::NeedsConfirmNonEmpty { path });
        }
    };

    let rows = {
        let mut stmt = conn
            .prepare(
                "SELECT afile_uuid, path, file_name, extension
             FROM file_instances WHERE controlled_storage_id = ?1 ORDER BY id",
            )
            .map_err(DbError::from)?;
        let mapped = stmt
            .query_map(params![source.id], |row| {
                Ok(ConnectAFileInput {
                    afile_uuid: row.get(0)?,
                    rel_path: relative_path_under_root(
                        &row.get::<_, String>(1)?,
                        &source.root_path,
                    ),
                    file_name: row.get(2)?,
                    extension: row.get(3)?,
                })
            })
            .map_err(DbError::from)?;
        mapped.collect::<Result<Vec<_>, _>>().map_err(DbError::from)?
    };

    let mut failed = Vec::new();
    for item in rows {
        if connect_afiles_db(conn, &target, std::slice::from_ref(&item), false, false).is_err() {
            failed.push(item.afile_uuid);
        }
    }
    let storage = get_controlled_storage(conn, &target.id)?.unwrap_or(target);
    Ok(CloneControlledStorageOutcome::Created {
        result: CloneControlledStorageResult { storage, failed_afile_uuids: failed },
    })
}

/// Merge AFiles into a storage after refreshing and validating its volume/place markers.
pub fn connect_afiles(
    conn: &mut Connection,
    storage_id: &str,
    items: &[ConnectAFileInput],
    sync_after: bool,
    force_multi: bool,
) -> Result<ConnectResult, CsError> {
    let storage = ensure_storage_writable(conn, storage_id)?;
    connect_afiles_db(conn, &storage, items, sync_after, force_multi)
}

fn connect_afiles_db(
    conn: &mut Connection,
    storage: &ControlledStorageDto,
    items: &[ConnectAFileInput],
    sync_after: bool,
    force_multi: bool,
) -> Result<ConnectResult, CsError> {
    let tx = conn.transaction().map_err(DbError::from)?;
    let mut result = ConnectResult { sync_requested: sync_after, ..ConnectResult::default() };
    let now = unix_now();

    for item in items {
        if item.file_name.trim().is_empty() {
            return Err(CsError::Message(format!(
                "пустое имя файла для AFile {}",
                item.afile_uuid
            )));
        }
        let exists: bool = tx
            .query_row("SELECT 1 FROM afiles WHERE uuid = ?1", params![item.afile_uuid], |_| {
                Ok(true)
            })
            .optional()
            .map_err(DbError::from)?
            .unwrap_or(false);
        if !exists {
            return Err(CsError::Message(format!("AFile не найден: {}", item.afile_uuid)));
        }

        let target_path = storage_instance_dir(&storage.root_path, &item.rel_path)?;
        let extension = normalize_extension(item.extension.as_deref());
        let existing = {
            let mut stmt = tx
                .prepare(
                    "SELECT id, path, file_name, extension FROM file_instances
                     WHERE controlled_storage_id = ?1 AND afile_uuid = ?2 ORDER BY id",
                )
                .map_err(DbError::from)?;
            let rows = stmt
                .query_map(params![storage.id, item.afile_uuid], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, Option<String>>(3)?,
                    ))
                })
                .map_err(DbError::from)?;
            rows.collect::<Result<Vec<_>, _>>().map_err(DbError::from)?
        };

        if existing.len() > 1 && !force_multi {
            result.skipped += 1;
            result.warnings.push(format!(
                "У AFile {} несколько экземпляров в хранилище; изменение пропущено",
                item.afile_uuid
            ));
            continue;
        }

        if existing.is_empty() {
            let file_name = resolve_collision_name(
                &tx,
                &storage.volume_uuid,
                &target_path,
                item.file_name.trim(),
                extension.as_deref(),
                &item.afile_uuid,
                None,
            )?;
            tx.execute(
                "INSERT INTO file_instances (
                    id, afile_uuid, volume_uuid, path, file_name, extension,
                    mtime, last_scanned_at, is_online, controlled_storage_id, control_status
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, 1, ?8, 'connected')",
                params![
                    Uuid::new_v4().to_string(),
                    item.afile_uuid,
                    storage.volume_uuid,
                    target_path,
                    file_name,
                    extension,
                    now,
                    storage.id,
                ],
            )
            .map_err(DbError::from)?;
            result.created += 1;
            continue;
        }

        for (id, old_path, old_name, old_extension) in existing {
            if old_path == target_path
                && old_name == item.file_name.trim()
                && old_extension.as_deref().unwrap_or("") == extension.as_deref().unwrap_or("")
            {
                result.skipped += 1;
                continue;
            }
            let file_name = resolve_collision_name(
                &tx,
                &storage.volume_uuid,
                &target_path,
                item.file_name.trim(),
                extension.as_deref(),
                &item.afile_uuid,
                Some(&id),
            )?;
            tx.execute(
                "UPDATE file_instances
                 SET path = ?1, file_name = ?2, extension = ?3, mtime = ?4,
                     last_scanned_at = ?4, is_online = 1, control_status = 'connected'
                 WHERE id = ?5",
                params![target_path, file_name, extension, now, id],
            )
            .map_err(DbError::from)?;
            result.updated += 1;
        }
    }

    tx.commit().map_err(DbError::from)?;
    Ok(result)
}

/// Remove controlled definitions only. Files remain untouched.
pub fn disconnect_afiles(
    conn: &mut Connection,
    storage_id: &str,
    afile_uuids: &[String],
    clean_after: bool,
) -> Result<DisconnectResult, CsError> {
    let storage = ensure_storage_writable(conn, storage_id)?;
    let mount = mount_path_for_volume(&storage.volume_uuid)
        .ok_or_else(|| CsError::Message("том контролируемого хранилища не подключён".into()))?;
    let tx = conn.transaction().map_err(DbError::from)?;
    let mut candidates = Vec::new();

    for afile_uuid in afile_uuids {
        let rows = {
            let mut stmt = tx
                .prepare(
                    "SELECT path, file_name, extension FROM file_instances
                     WHERE controlled_storage_id = ?1 AND afile_uuid = ?2",
                )
                .map_err(DbError::from)?;
            let rows = stmt
                .query_map(params![storage_id, afile_uuid], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, Option<String>>(2)?,
                    ))
                })
                .map_err(DbError::from)?;
            rows.collect::<Result<Vec<_>, _>>().map_err(DbError::from)?
        };
        candidates.extend(rows);
        tx.execute(
            "DELETE FROM file_instances WHERE controlled_storage_id = ?1 AND afile_uuid = ?2",
            params![storage_id, afile_uuid],
        )
        .map_err(DbError::from)?;
    }

    let deleted = candidates.len() as u64;
    let mut orphan_paths = Vec::new();
    if clean_after {
        for (path, file_name, extension) in candidates {
            let remaining: i64 = tx
                .query_row(
                    "SELECT COUNT(*) FROM file_instances
                     WHERE volume_uuid = ?1 AND path = ?2 AND file_name = ?3
                       AND ifnull(extension, '') = ifnull(?4, '')",
                    params![storage.volume_uuid, path, file_name, extension],
                    |row| row.get(0),
                )
                .map_err(DbError::from)?;
            if remaining == 0 {
                orphan_paths.push(
                    instance_absolute_path(&mount, &path, &file_name, extension.as_deref())
                        .to_string_lossy()
                        .into_owned(),
                );
            }
        }
    }
    tx.commit().map_err(DbError::from)?;
    orphan_paths.sort();
    orphan_paths.dedup();
    Ok(DisconnectResult { deleted, orphan_paths })
}

/// Refresh online state and validate both identity markers for an existing storage.
pub fn ensure_storage_writable(
    conn: &Connection,
    storage_id: &str,
) -> Result<ControlledStorageDto, CsError> {
    let storage = get_controlled_storage(conn, storage_id)?
        .ok_or_else(|| CsError::Message("контролируемое хранилище не найдено".into()))?;
    let (mount, vuuid) = prepare_volume_for_write(conn, &storage.volume_uuid)?;
    let place_root = join_volume_path(&mount, &storage.root_path);
    if !place_root.is_dir() {
        return Err(CsError::Message(format!(
            "корень контролируемого хранилища недоступен: {}",
            place_root.display()
        )));
    }
    ensure_place_marker(&place_root, &storage.place_uuid, &vuuid)?;
    Ok(storage)
}

pub(crate) fn storage_absolute_root(storage: &ControlledStorageDto) -> Result<PathBuf, CsError> {
    let mount = mount_path_for_volume(&storage.volume_uuid)
        .ok_or_else(|| CsError::Message("том контролируемого хранилища не подключён".into()))?;
    Ok(join_volume_path(&mount, &storage.root_path))
}

pub(crate) fn instance_absolute_path(
    mount: &Path,
    rel_dir: &str,
    file_name: &str,
    extension: Option<&str>,
) -> PathBuf {
    let mut path = join_volume_path(mount, rel_dir);
    let name = match extension.filter(|value| !value.is_empty()) {
        Some(extension) => format!("{file_name}.{extension}"),
        None => file_name.to_string(),
    };
    path.push(name);
    path
}

/// Add the deterministic collision suffix immediately before the extension.
pub fn collision_file_name(file_name: &str, hash_or_uuid: &str) -> String {
    let uuid_hex = Uuid::parse_str(hash_or_uuid).ok().map(|value| value.simple().to_string());
    let direct_hex = (hash_or_uuid.len() >= 8
        && hash_or_uuid.chars().all(|ch| ch.is_ascii_hexdigit()))
    .then(|| hash_or_uuid.to_string());
    let prefixed_hex = hash_or_uuid.split_once('-').and_then(|(_, value)| {
        let compact = value.replace('-', "");
        (compact.len() >= 8 && compact.chars().all(|ch| ch.is_ascii_hexdigit())).then_some(compact)
    });
    let suffix = uuid_hex
        .or(direct_hex)
        .or(prefixed_hex)
        .map(|value| value[..8].to_ascii_lowercase())
        .unwrap_or_else(|| blake3::hash(hash_or_uuid.as_bytes()).to_hex()[..8].to_string());
    format!("{file_name}-{suffix}")
}

fn resolve_collision_name(
    conn: &Connection,
    volume_uuid: &str,
    path: &str,
    requested_name: &str,
    extension: Option<&str>,
    afile_uuid: &str,
    exclude_instance_id: Option<&str>,
) -> Result<String, CsError> {
    if !path_collision_exists(
        conn,
        volume_uuid,
        path,
        requested_name,
        extension,
        exclude_instance_id,
    )? {
        return Ok(requested_name.to_string());
    }
    let identity: Option<(Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT full_hash, fast_hash FROM afiles WHERE uuid = ?1",
            params![afile_uuid],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(DbError::from)?;
    let source =
        identity.and_then(|(full, fast)| full.or(fast)).unwrap_or_else(|| afile_uuid.to_string());
    Ok(collision_file_name(requested_name, &source))
}

fn path_collision_exists(
    conn: &Connection,
    volume_uuid: &str,
    path: &str,
    file_name: &str,
    extension: Option<&str>,
    exclude_instance_id: Option<&str>,
) -> Result<bool, CsError> {
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM file_instances
             WHERE volume_uuid = ?1 AND path = ?2 AND file_name = ?3
               AND ifnull(extension, '') = ifnull(?4, '')
               AND (?5 IS NULL OR id != ?5)",
            params![volume_uuid, path, file_name, extension, exclude_instance_id],
            |row| row.get(0),
        )
        .map_err(DbError::from)?;
    Ok(count > 0)
}

fn prepare_volume_for_write(
    conn: &Connection,
    volume_uuid: &str,
) -> Result<(PathBuf, String), CsError> {
    let refresh = refresh_volume_online(conn)?;
    if refresh.write_blocked_volume_uuids.iter().any(|item| item == volume_uuid) {
        let reason = refresh
            .warnings
            .iter()
            .find(|warning| warning.volume_uuid.as_deref() == Some(volume_uuid))
            .map(|warning| warning.message.as_str())
            .unwrap_or("ошибка проверки маркеров");
        return Err(CsError::Message(format!("запись на том заблокирована: {reason}")));
    }
    let mount = mount_path_for_volume(volume_uuid)
        .ok_or_else(|| CsError::Message("целевой том не подключён".into()))?;
    let marker = ensure_volume_marker(&mount)?;
    set_volume_vuuid(conn, volume_uuid, &marker.vuuid)?;
    Ok((mount, marker.vuuid))
}

fn storage_instance_dir(root_path: &str, rel_path: &str) -> Result<String, CsError> {
    reject_parent_segments(rel_path)?;
    let relative = normalize_root_path(rel_path);
    if relative == "/" {
        return Ok(normalize_root_path(root_path));
    }
    Ok(normalize_root_path(&format!(
        "{}/{}",
        root_path.trim_end_matches('/'),
        relative.trim_start_matches('/')
    )))
}

fn relative_path_under_root(source_path: &str, source_root: &str) -> String {
    let source_path = normalize_root_path(source_path);
    let source_root = normalize_root_path(source_root);
    let suffix = source_path
        .strip_prefix(&source_root)
        .unwrap_or(source_path.as_str())
        .trim_start_matches('/');
    if suffix.is_empty() {
        "/".to_string()
    } else {
        normalize_root_path(suffix)
    }
}

fn normalize_extension(extension: Option<&str>) -> Option<String> {
    extension
        .map(|value| value.trim().trim_start_matches('.').to_string())
        .filter(|v| !v.is_empty())
}

fn reject_parent_segments(path: &str) -> Result<(), CsError> {
    if Path::new(path).components().any(|component| matches!(component, Component::ParentDir)) {
        return Err(CsError::Message("путь не должен содержать '..'".into()));
    }
    Ok(())
}

fn join_volume_path(root: &Path, relative: &str) -> PathBuf {
    let mut out = root.to_path_buf();
    for part in relative.split(['/', '\\']) {
        if !part.is_empty() && part != "." {
            out.push(part);
        }
    }
    out
}

fn directory_is_non_empty(path: &Path) -> Result<bool, std::io::Error> {
    for entry in fs::read_dir(path)? {
        if entry?.file_name() != ".n44" {
            return Ok(true);
        }
    }
    Ok(false)
}

fn unix_now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs() as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> (tempfile::TempDir, Connection, ControlledStorageDto) {
        let dir = tempfile::tempdir().unwrap();
        let conn = n44_db::create(&dir.path().join("test.sqlite")).unwrap();
        conn.execute(
            "INSERT INTO volumes (
                volume_uuid, label, fs_type, is_removable, supports_xattr, created_at, last_mounted_at
             ) VALUES ('VOL-1', 'Test', 'test', 0, 0, 1, 1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO afiles (uuid, logical_size, full_hash, created_at)
             VALUES ('AF-abcdef123456', 10, 'abcdef1234567890', 1)",
            [],
        )
        .unwrap();
        let storage = insert_controlled_storage(
            &conn,
            &ControlledStorageInsert {
                name: "Target".into(),
                volume_uuid: "VOL-1".into(),
                root_path: "/store".into(),
                description: None,
                place_uuid: Some("PL-1".into()),
            },
        )
        .unwrap();
        (dir, conn, storage)
    }

    #[test]
    fn collision_suffix_is_inserted_before_separate_extension() {
        assert_eq!(collision_file_name("photo", "abcdef123456"), "photo-abcdef12");
        assert_eq!(collision_file_name("photo", "AF-not-hex"), "photo-08006e1d");
    }

    #[test]
    fn connect_merge_skips_same_and_updates_changed_path() {
        let (_dir, mut conn, storage) = fixture();
        let first = ConnectAFileInput {
            afile_uuid: "AF-abcdef123456".into(),
            rel_path: "/photos".into(),
            file_name: "image".into(),
            extension: Some("jpg".into()),
        };
        let created =
            connect_afiles_db(&mut conn, &storage, std::slice::from_ref(&first), false, false)
                .unwrap();
        assert_eq!(created.created, 1);

        let skipped =
            connect_afiles_db(&mut conn, &storage, std::slice::from_ref(&first), false, false)
                .unwrap();
        assert_eq!(skipped.skipped, 1);

        let changed = ConnectAFileInput { rel_path: "/archive".into(), ..first };
        let updated =
            connect_afiles_db(&mut conn, &storage, std::slice::from_ref(&changed), false, false)
                .unwrap();
        assert_eq!(updated.updated, 1);
        let path: String = conn
            .query_row(
                "SELECT path FROM file_instances WHERE controlled_storage_id = ?1",
                params![storage.id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(path, "/store/archive");
    }
}
