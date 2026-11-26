//! Read/query helpers for the UI: AFile list/detail, volumes, filter facets.

use n44_db::DbError;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::volumes::{absolute_path_with_index, cached_mount_index};

/// Compact row for the virtualized AFile list (~32px rows).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AFileListItem {
    pub uuid: String,
    /// `COALESCE(a.name, first instance file_name+ext, uuid)`.
    pub name: String,
    pub media_type: Option<String>,
    pub mime_type: Option<String>,
    pub logical_size: i64,
    pub is_online: bool,
    pub instance_count: i64,
    pub online_instance_count: i64,
    /// Instances linked to a controlled storage (`controlled_storage_id IS NOT NULL`).
    pub controlled_instance_count: i64,
    /// Earliest instance birthtime, else AFile `created_at`.
    pub created_at: Option<i64>,
    /// Latest instance `mtime`.
    pub modified_at: Option<i64>,
    pub tags: Vec<String>,
    pub exif_model: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileInstanceDto {
    pub id: String,
    pub volume_uuid: String,
    pub volume_label: Option<String>,
    /// Prefer this volume when picking a live preview source.
    pub preview_priority: bool,
    pub path: String,
    pub file_name: String,
    pub extension: Option<String>,
    pub system_id: Option<i64>,
    pub birthtime: Option<i64>,
    pub mtime: i64,
    pub is_sparse: bool,
    pub is_readonly: bool,
    pub last_scanned_at: i64,
    pub hash_status: Option<String>,
    pub is_online: bool,
    /// Absolute OS path when the volume is currently mounted; otherwise `None`.
    pub absolute_path: Option<String>,
    pub controlled_storage_id: Option<String>,
    /// `connected` | `synchronized` when controlled; otherwise `None`.
    pub control_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AFileInfoEntry {
    pub key: String,
    pub val_string: Option<String>,
    pub val_number: Option<f64>,
    pub val_bool: Option<bool>,
    pub val_date: Option<i64>,
}

/// User-editable string key/value (not scanner `info`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AFileUserField {
    pub key: String,
    pub value: String,
}

/// User-editable datetime key/value (Unix seconds UTC).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AFileUserDtField {
    pub key: String,
    pub value: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AFileDetail {
    pub uuid: String,
    /// Display name: stored `afiles.name` or first instance file_name+ext.
    pub name: String,
    pub description: Option<String>,
    pub logical_size: i64,
    pub fast_hash: Option<String>,
    pub full_hash: Option<String>,
    pub mime_type: Option<String>,
    pub media_type: Option<String>,
    pub tags: Vec<String>,
    /// Earliest instance birthtime, else AFile `created_at` (same as list).
    pub created_at: Option<i64>,
    /// Latest instance `mtime` (same as list).
    pub modified_at: Option<i64>,
    pub is_online: bool,
    pub instances: Vec<FileInstanceDto>,
    /// Scanner-only metadata + info_rules (read-only for UI).
    pub info: Vec<AFileInfoEntry>,
    pub user_fields: Vec<AFileUserField>,
    pub user_dt_fields: Vec<AFileUserDtField>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VolumeDto {
    pub volume_uuid: String,
    pub label: Option<String>,
    pub fs_type: String,
    pub is_removable: bool,
    pub supports_xattr: bool,
    /// User flag: prefer online instances on this volume for live preview.
    pub preview_priority: bool,
    /// Stable app-level volume id from `.n44/volume.id` (when established).
    pub vuuid: Option<String>,
    pub created_at: i64,
    pub last_mounted_at: i64,
    /// Derived from instances after `refresh_volume_online` (volume online → instance online).
    pub is_online: bool,
    pub instance_count: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AFileFilter {
    pub media_type: Option<String>,
    pub mime_type: Option<String>,
    pub extension: Option<String>,
    /// Multi media_type: match any (OR). Merged with `media_type` if set.
    pub media_types: Option<Vec<String>>,
    /// Multi mime_type: match any (OR). Merged with `mime_type` if set.
    pub mime_types: Option<Vec<String>>,
    /// Multi extension: match any (OR). Merged with `extension` if set.
    pub extensions: Option<Vec<String>>,
    /// Legacy single-tag filter (AND with `tags` if both set).
    pub tag: Option<String>,
    /// Multi-tag filter: AFile must contain every listed tag.
    pub tags: Option<Vec<String>>,
    pub online_only: Option<bool>,
    pub query: Option<String>,
    /// Inclusive unix-second bounds on effective created time (min birthtime / a.created_at).
    pub created_from: Option<i64>,
    pub created_to: Option<i64>,
    /// Inclusive unix-second bounds on max instance mtime.
    pub modified_from: Option<i64>,
    pub modified_to: Option<i64>,
    /// `name` | `mime` | `size` | `created` | `modified` | `instances`
    pub sort_by: Option<String>,
    /// `asc` | `desc` (default asc)
    pub sort_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FilterFacets {
    pub media_types: Vec<String>,
    pub mime_types: Vec<String>,
    pub extensions: Vec<String>,
    pub tags: Vec<String>,
}

const CREATED_EXPR: &str = "COALESCE(
            (SELECT MIN(fib.birthtime) FROM file_instances fib
             WHERE fib.afile_uuid = a.uuid AND fib.birthtime IS NOT NULL),
            a.created_at
        )";

const MODIFIED_EXPR: &str =
    "(SELECT MAX(fim.mtime) FROM file_instances fim WHERE fim.afile_uuid = a.uuid)";

/// List AFiles with optional filters. Display name = COALESCE(a.name, first instance, uuid).
pub fn list_afiles(conn: &Connection, filter: &AFileFilter) -> Result<Vec<AFileListItem>, DbError> {
    let mut sql = String::from(
        "
        SELECT
            a.uuid,
            COALESCE(
                NULLIF(a.name, ''),
                (
                    SELECT CASE
                        WHEN fi.extension IS NULL OR fi.extension = '' THEN fi.file_name
                        ELSE fi.file_name || '.' || fi.extension
                    END
                    FROM file_instances fi
                    WHERE fi.afile_uuid = a.uuid
                    ORDER BY fi.last_scanned_at ASC, fi.id ASC
                    LIMIT 1
                ),
                a.uuid
            ) AS display_name,
            a.media_type,
            a.mime_type,
            a.logical_size,
            EXISTS(
                SELECT 1 FROM file_instances fi2
                WHERE fi2.afile_uuid = a.uuid AND fi2.is_online = 1
            ) AS is_online,
            (SELECT COUNT(*) FROM file_instances fi3 WHERE fi3.afile_uuid = a.uuid) AS instance_count,
            (SELECT COUNT(*) FROM file_instances fio
             WHERE fio.afile_uuid = a.uuid AND fio.is_online = 1) AS online_instance_count,
            (SELECT COUNT(*) FROM file_instances fic
             WHERE fic.afile_uuid = a.uuid AND fic.controlled_storage_id IS NOT NULL)
                AS controlled_instance_count,
            ",
    );
    sql.push_str(CREATED_EXPR);
    sql.push_str(" AS created_at, ");
    sql.push_str(MODIFIED_EXPR);
    sql.push_str(
        " AS modified_at,
            a.tags,
            (SELECT ai.val_string FROM afile_info ai
             WHERE ai.afile_uuid = a.uuid AND ai.key = 'exif_model' LIMIT 1) AS exif_model
        FROM afiles a
        WHERE 1=1
        ",
    );

    let mut binds: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();

    let media_list = merge_filter_values(filter.media_type.as_deref(), filter.media_types.as_ref());
    push_in_filter(&mut sql, &mut binds, "a.media_type", &media_list);

    let mime_list = merge_filter_values(filter.mime_type.as_deref(), filter.mime_types.as_ref());
    push_in_filter(&mut sql, &mut binds, "a.mime_type", &mime_list);

    let ext_list = merge_filter_values(filter.extension.as_deref(), filter.extensions.as_ref());
    if !ext_list.is_empty() {
        sql.push_str(
            " AND EXISTS (
                SELECT 1 FROM file_instances fx
                WHERE fx.afile_uuid = a.uuid AND ifnull(fx.extension, '') IN (",
        );
        for (i, _) in ext_list.iter().enumerate() {
            if i > 0 {
                sql.push(',');
            }
            sql.push('?');
        }
        sql.push_str("))");
        for ext in ext_list {
            binds.push(Box::new(ext));
        }
    }

    let mut tag_list: Vec<String> = filter.tags.clone().unwrap_or_default();
    if let Some(t) = filter.tag.as_deref() {
        if !t.is_empty() && !tag_list.iter().any(|x| x == t) {
            tag_list.push(t.to_string());
        }
    }
    for tag in tag_list {
        if tag.is_empty() {
            continue;
        }
        // tags stored as JSON array text on afiles; case-insensitive via ulower
        sql.push_str(" AND ulower(a.tags) LIKE ?");
        binds.push(Box::new(format!("%\"{}\"%", tag.to_lowercase())));
    }

    if filter.online_only == Some(true) {
        sql.push_str(
            " AND EXISTS (
                SELECT 1 FROM file_instances fo
                WHERE fo.afile_uuid = a.uuid AND fo.is_online = 1
            )",
        );
    }
    if let Some(q) = filter.query.as_deref() {
        let trimmed = q.trim();
        if !trimmed.is_empty() {
            // ulower = Unicode fold (see n44_db); plain LIKE/NOCASE is ASCII-only
            sql.push_str(
                " AND (
                    ulower(a.uuid) LIKE ?
                    OR ulower(ifnull(a.name, '')) LIKE ?
                    OR ulower(ifnull(a.description, '')) LIKE ?
                    OR EXISTS (
                        SELECT 1 FROM file_instances fq
                        WHERE fq.afile_uuid = a.uuid
                          AND (
                            ulower(fq.file_name) LIKE ?
                            OR ulower(fq.path) LIKE ?
                            OR ulower(ifnull(fq.extension, '')) LIKE ?
                          )
                    )
                )",
            );
            let pattern = format!("%{}%", trimmed.to_lowercase());
            binds.push(Box::new(pattern.clone()));
            binds.push(Box::new(pattern.clone()));
            binds.push(Box::new(pattern.clone()));
            binds.push(Box::new(pattern.clone()));
            binds.push(Box::new(pattern.clone()));
            binds.push(Box::new(pattern));
        }
    }

    if let Some(from) = filter.created_from {
        sql.push_str(" AND ");
        sql.push_str(CREATED_EXPR);
        sql.push_str(" >= ?");
        binds.push(Box::new(from));
    }
    if let Some(to) = filter.created_to {
        sql.push_str(" AND ");
        sql.push_str(CREATED_EXPR);
        sql.push_str(" <= ?");
        binds.push(Box::new(to));
    }
    if let Some(from) = filter.modified_from {
        sql.push_str(" AND ");
        sql.push_str(MODIFIED_EXPR);
        sql.push_str(" >= ?");
        binds.push(Box::new(from));
    }
    if let Some(to) = filter.modified_to {
        sql.push_str(" AND ");
        sql.push_str(MODIFIED_EXPR);
        sql.push_str(" <= ?");
        binds.push(Box::new(to));
    }

    sql.push_str(" ORDER BY ");
    sql.push_str(order_clause(filter));

    let mut stmt = conn.prepare(&sql)?;
    let bind_refs: Vec<&dyn rusqlite::types::ToSql> = binds.iter().map(|b| b.as_ref()).collect();
    let rows = stmt.query_map(bind_refs.as_slice(), |row| {
        let tags_json: Option<String> = row.get(11)?;
        let tags: Vec<String> =
            tags_json.as_deref().and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default();
        Ok(AFileListItem {
            uuid: row.get(0)?,
            name: row.get(1)?,
            media_type: row.get(2)?,
            mime_type: row.get(3)?,
            logical_size: row.get(4)?,
            is_online: row.get::<_, i64>(5)? != 0,
            instance_count: row.get(6)?,
            online_instance_count: row.get(7)?,
            controlled_instance_count: row.get(8)?,
            created_at: row.get(9)?,
            modified_at: row.get(10)?,
            tags,
            exif_model: row.get(12)?,
        })
    })?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

fn merge_filter_values(single: Option<&str>, multi: Option<&Vec<String>>) -> Vec<String> {
    let mut out = multi.cloned().unwrap_or_default();
    if let Some(s) = single {
        if !s.is_empty() && !out.iter().any(|x| x == s) {
            out.push(s.to_string());
        }
    }
    out.retain(|s| !s.is_empty());
    out
}

fn push_in_filter(
    sql: &mut String,
    binds: &mut Vec<Box<dyn rusqlite::types::ToSql>>,
    column: &str,
    values: &[String],
) {
    if values.is_empty() {
        return;
    }
    sql.push_str(" AND ");
    sql.push_str(column);
    sql.push_str(" IN (");
    for (i, _) in values.iter().enumerate() {
        if i > 0 {
            sql.push(',');
        }
        sql.push('?');
    }
    sql.push(')');
    for v in values {
        binds.push(Box::new(v.clone()));
    }
}

fn order_clause(filter: &AFileFilter) -> &'static str {
    let desc = matches!(filter.sort_dir.as_deref(), Some("desc") | Some("DESC"));
    match filter.sort_by.as_deref() {
        Some("mime") => {
            if desc {
                "a.mime_type COLLATE NOCASE DESC, display_name COLLATE NOCASE ASC"
            } else {
                "a.mime_type COLLATE NOCASE ASC, display_name COLLATE NOCASE ASC"
            }
        }
        Some("size") => {
            if desc {
                "a.logical_size DESC, display_name COLLATE NOCASE ASC"
            } else {
                "a.logical_size ASC, display_name COLLATE NOCASE ASC"
            }
        }
        Some("created") => {
            if desc {
                "created_at DESC, display_name COLLATE NOCASE ASC"
            } else {
                "created_at ASC, display_name COLLATE NOCASE ASC"
            }
        }
        Some("modified") => {
            if desc {
                "modified_at DESC, display_name COLLATE NOCASE ASC"
            } else {
                "modified_at ASC, display_name COLLATE NOCASE ASC"
            }
        }
        Some("instances") => {
            if desc {
                "instance_count DESC, display_name COLLATE NOCASE ASC"
            } else {
                "instance_count ASC, display_name COLLATE NOCASE ASC"
            }
        }
        _ => {
            if desc {
                "display_name COLLATE NOCASE DESC"
            } else {
                "display_name COLLATE NOCASE ASC"
            }
        }
    }
}

pub fn get_afile_detail(conn: &Connection, uuid: &str) -> Result<Option<AFileDetail>, DbError> {
    let row = conn
        .query_row(
            "SELECT uuid, logical_size, fast_hash, full_hash, mime_type, media_type,
                    tags, created_at, name, description
             FROM afiles WHERE uuid = ?1",
            params![uuid],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, Option<String>>(5)?,
                    row.get::<_, Option<String>>(6)?,
                    row.get::<_, i64>(7)?,
                    row.get::<_, Option<String>>(8)?,
                    row.get::<_, Option<String>>(9)?,
                ))
            },
        )
        .optional()?;

    let Some((
        uuid,
        logical_size,
        fast_hash,
        full_hash,
        mime_type,
        media_type,
        tags_json,
        created_at,
        stored_name,
        description,
    )) = row
    else {
        return Ok(None);
    };

    let tags: Vec<String> =
        tags_json.as_deref().and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default();

    let mut inst_stmt = conn.prepare(
        "SELECT fi.id, fi.volume_uuid, v.label, ifnull(v.preview_priority, 0), fi.path, fi.file_name, fi.extension,
                fi.system_id, fi.birthtime, fi.mtime, fi.is_sparse, fi.is_readonly,
                fi.last_scanned_at, fi.hash_status, fi.is_online,
                fi.controlled_storage_id, fi.control_status
         FROM file_instances fi
         LEFT JOIN volumes v ON v.volume_uuid = fi.volume_uuid
         WHERE fi.afile_uuid = ?1
         ORDER BY fi.last_scanned_at ASC, fi.id ASC",
    )?;
    let mounts = cached_mount_index();
    let mut instances = inst_stmt
        .query_map(params![uuid], |row| {
            let volume_uuid: String = row.get(1)?;
            let path: String = row.get(4)?;
            let file_name: String = row.get(5)?;
            let extension: Option<String> = row.get(6)?;
            let absolute_path = absolute_path_with_index(
                &mounts,
                &volume_uuid,
                &path,
                &file_name,
                extension.as_deref(),
            )
            .map(|p| p.to_string_lossy().to_string());
            Ok(FileInstanceDto {
                id: row.get(0)?,
                volume_uuid,
                volume_label: row.get(2)?,
                preview_priority: row.get::<_, i64>(3)? != 0,
                path,
                file_name,
                extension,
                system_id: row.get(7)?,
                birthtime: row.get(8)?,
                mtime: row.get(9)?,
                is_sparse: row.get::<_, i64>(10)? != 0,
                is_readonly: row.get::<_, i64>(11)? != 0,
                last_scanned_at: row.get(12)?,
                hash_status: row.get(13)?,
                is_online: row.get::<_, i64>(14)? != 0,
                absolute_path,
                controlled_storage_id: row.get(15)?,
                control_status: row.get(16)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    // Prefer absolute path only when the instance's volume is online.
    for i in &mut instances {
        if !i.is_online {
            i.absolute_path = None;
        }
    }

    let instance_name = instances
        .first()
        .map(|i| match &i.extension {
            Some(ext) if !ext.is_empty() => format!("{}.{}", i.file_name, ext),
            _ => i.file_name.clone(),
        })
        .unwrap_or_else(|| uuid.clone());
    let name = match stored_name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(n) => n.to_string(),
        None => instance_name,
    };

    let is_online = instances.iter().any(|i| i.is_online);
    let created_effective = instances.iter().filter_map(|i| i.birthtime).min().or(Some(created_at));
    let modified_at = instances.iter().map(|i| i.mtime).max();

    let mut info_stmt = conn.prepare(
        "SELECT key, val_string, val_number, val_bool, val_date
         FROM afile_info WHERE afile_uuid = ?1 ORDER BY key COLLATE NOCASE",
    )?;
    let info = info_stmt
        .query_map(params![uuid], |row| {
            let val_bool: Option<i64> = row.get(3)?;
            Ok(AFileInfoEntry {
                key: row.get(0)?,
                val_string: row.get(1)?,
                val_number: row.get(2)?,
                val_bool: val_bool.map(|v| v != 0),
                val_date: row.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut user_stmt = conn.prepare(
        "SELECT key, value FROM afile_user_fields
         WHERE afile_uuid = ?1 ORDER BY key COLLATE NOCASE",
    )?;
    let user_fields = user_stmt
        .query_map(params![uuid], |row| {
            Ok(AFileUserField { key: row.get(0)?, value: row.get(1)? })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut user_dt_stmt = conn.prepare(
        "SELECT key, value FROM afile_user_dt_fields
         WHERE afile_uuid = ?1 ORDER BY key COLLATE NOCASE",
    )?;
    let user_dt_fields = user_dt_stmt
        .query_map(params![uuid], |row| {
            Ok(AFileUserDtField { key: row.get(0)?, value: row.get(1)? })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(Some(AFileDetail {
        uuid,
        name,
        description,
        logical_size,
        fast_hash,
        full_hash,
        mime_type,
        media_type,
        tags,
        created_at: created_effective,
        modified_at,
        is_online,
        instances,
        info,
        user_fields,
        user_dt_fields,
    }))
}

pub fn list_volumes(conn: &Connection) -> Result<Vec<VolumeDto>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT
            v.volume_uuid, v.label, v.fs_type, v.is_removable, v.supports_xattr,
            ifnull(v.preview_priority, 0),
            v.vuuid,
            v.created_at, v.last_mounted_at,
            EXISTS(SELECT 1 FROM file_instances fi WHERE fi.volume_uuid = v.volume_uuid AND fi.is_online = 1),
            (SELECT COUNT(*) FROM file_instances fi2 WHERE fi2.volume_uuid = v.volume_uuid)
         FROM volumes v
         ORDER BY v.preview_priority DESC, ifnull(v.label, v.volume_uuid) COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(VolumeDto {
            volume_uuid: row.get(0)?,
            label: row.get(1)?,
            fs_type: row.get(2)?,
            is_removable: row.get::<_, i64>(3)? != 0,
            supports_xattr: row.get::<_, i64>(4)? != 0,
            preview_priority: row.get::<_, i64>(5)? != 0,
            vuuid: row.get(6)?,
            created_at: row.get(7)?,
            last_mounted_at: row.get(8)?,
            is_online: row.get::<_, i64>(9)? != 0,
            instance_count: row.get(10)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn set_volume_label(
    conn: &Connection,
    volume_uuid: &str,
    label: Option<&str>,
) -> Result<(), DbError> {
    let n = conn.execute(
        "UPDATE volumes SET label = ?1 WHERE volume_uuid = ?2",
        params![label, volume_uuid],
    )?;
    if n == 0 {
        return Err(DbError::Message(format!("volume not found: {volume_uuid}")));
    }
    Ok(())
}

pub fn set_volume_preview_priority(
    conn: &Connection,
    volume_uuid: &str,
    preview_priority: bool,
) -> Result<(), DbError> {
    let n = conn.execute(
        "UPDATE volumes SET preview_priority = ?1 WHERE volume_uuid = ?2",
        params![preview_priority as i64, volume_uuid],
    )?;
    if n == 0 {
        return Err(DbError::Message(format!("volume not found: {volume_uuid}")));
    }
    Ok(())
}

pub fn set_afile_tags(conn: &Connection, afile_uuid: &str, tags: &[String]) -> Result<(), DbError> {
    let json = serde_json::to_string(tags).map_err(|e| DbError::Message(e.to_string()))?;
    let n =
        conn.execute("UPDATE afiles SET tags = ?1 WHERE uuid = ?2", params![json, afile_uuid])?;
    if n == 0 {
        return Err(DbError::Message(format!("afile not found: {afile_uuid}")));
    }
    Ok(())
}

pub fn set_afile_name(
    conn: &Connection,
    afile_uuid: &str,
    name: Option<&str>,
) -> Result<(), DbError> {
    let value = name.map(str::trim).filter(|s| !s.is_empty());
    let n =
        conn.execute("UPDATE afiles SET name = ?1 WHERE uuid = ?2", params![value, afile_uuid])?;
    if n == 0 {
        return Err(DbError::Message(format!("afile not found: {afile_uuid}")));
    }
    Ok(())
}

pub fn set_afile_description(
    conn: &Connection,
    afile_uuid: &str,
    description: Option<&str>,
) -> Result<(), DbError> {
    let value = description.map(str::trim).filter(|s| !s.is_empty());
    let n = conn.execute(
        "UPDATE afiles SET description = ?1 WHERE uuid = ?2",
        params![value, afile_uuid],
    )?;
    if n == 0 {
        return Err(DbError::Message(format!("afile not found: {afile_uuid}")));
    }
    Ok(())
}

fn normalize_user_key(key: &str) -> Result<&str, DbError> {
    let key = key.trim();
    if key.is_empty() {
        return Err(DbError::Message("user field key must not be empty".into()));
    }
    Ok(key)
}

/// Upsert or delete a user string field. `value = None` deletes the key.
pub fn upsert_afile_user_field(
    conn: &Connection,
    afile_uuid: &str,
    key: &str,
    value: Option<&str>,
) -> Result<(), DbError> {
    let key = normalize_user_key(key)?;
    if let Some(v) = value.map(str::trim).filter(|s| !s.is_empty()) {
        conn.execute(
            "INSERT INTO afile_user_fields (afile_uuid, key, value)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(afile_uuid, key) DO UPDATE SET value = excluded.value",
            params![afile_uuid, key, v],
        )?;
    } else {
        conn.execute(
            "DELETE FROM afile_user_fields WHERE afile_uuid = ?1 AND key = ?2",
            params![afile_uuid, key],
        )?;
    }
    Ok(())
}

/// Upsert or delete a user datetime field (Unix seconds). `value = None` deletes the key.
pub fn upsert_afile_user_dt_field(
    conn: &Connection,
    afile_uuid: &str,
    key: &str,
    value: Option<i64>,
) -> Result<(), DbError> {
    let key = normalize_user_key(key)?;
    if let Some(v) = value {
        conn.execute(
            "INSERT INTO afile_user_dt_fields (afile_uuid, key, value)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(afile_uuid, key) DO UPDATE SET value = excluded.value",
            params![afile_uuid, key, v],
        )?;
    } else {
        conn.execute(
            "DELETE FROM afile_user_dt_fields WHERE afile_uuid = ?1 AND key = ?2",
            params![afile_uuid, key],
        )?;
    }
    Ok(())
}

pub fn filter_facets(conn: &Connection) -> Result<FilterFacets, DbError> {
    let mut media_types = Vec::new();
    let mut stmt = conn.prepare(
        "SELECT DISTINCT media_type FROM afiles
         WHERE media_type IS NOT NULL AND media_type != ''
         ORDER BY media_type COLLATE NOCASE",
    )?;
    for row in stmt.query_map([], |r| r.get::<_, String>(0))? {
        media_types.push(row?);
    }

    let mut mime_types = Vec::new();
    let mut stmt = conn.prepare(
        "SELECT DISTINCT mime_type FROM afiles
         WHERE mime_type IS NOT NULL AND mime_type != ''
         ORDER BY mime_type COLLATE NOCASE",
    )?;
    for row in stmt.query_map([], |r| r.get::<_, String>(0))? {
        mime_types.push(row?);
    }

    let mut extensions = Vec::new();
    let mut stmt = conn.prepare(
        "SELECT DISTINCT extension FROM file_instances
         WHERE extension IS NOT NULL AND extension != ''
         ORDER BY extension COLLATE NOCASE",
    )?;
    for row in stmt.query_map([], |r| r.get::<_, String>(0))? {
        extensions.push(row?);
    }

    let mut tags = Vec::new();
    let mut stmt = conn.prepare("SELECT tags FROM afiles WHERE tags IS NOT NULL AND tags != ''")?;
    for row in stmt.query_map([], |r| r.get::<_, String>(0))? {
        let raw = row?;
        if let Ok(list) = serde_json::from_str::<Vec<String>>(&raw) {
            for t in list {
                if !tags.contains(&t) {
                    tags.push(t);
                }
            }
        }
    }
    tags.sort_by_key(|a| a.to_lowercase());

    Ok(FilterFacets { media_types, mime_types, extensions, tags })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::DbSession;
    use tempfile::tempdir;

    #[test]
    fn query_matches_description_case_insensitive_unicode() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("q.sqlite");
        let mut session = DbSession::create(&path).unwrap();
        let conn = session.connection_mut();

        conn.execute(
            "INSERT INTO afiles (uuid, logical_size, created_at, description)
             VALUES ('u1', 1, 1, 'Привет Мир')",
            [],
        )
        .unwrap();

        let hit =
            list_afiles(conn, &AFileFilter { query: Some("привет".into()), ..Default::default() })
                .unwrap();
        assert_eq!(hit.len(), 1);
        assert_eq!(hit[0].uuid, "u1");

        let miss =
            list_afiles(conn, &AFileFilter { query: Some("пока".into()), ..Default::default() })
                .unwrap();
        assert!(miss.is_empty());
    }
}
