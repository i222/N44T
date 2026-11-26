//! Controlled storage definitions: path helpers and DB queries.
//!
//! FS create/clone/sync live in later modules; this layer owns schema CRUD and overlap checks.

use std::time::{SystemTime, UNIX_EPOCH};

use n44_db::DbError;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::volume_markers::new_place_uuid;

/// Normalize a storage root path relative to volume root: `/`-separated, leading `/`, no trailing `/`
/// (except root `/`).
pub fn normalize_root_path(path: &str) -> String {
    let trimmed = path.trim().replace('\\', "/");
    let parts: Vec<&str> = trimmed.split('/').filter(|p| !p.is_empty() && *p != ".").collect();
    if parts.is_empty() {
        return "/".to_string();
    }
    format!("/{}", parts.join("/"))
}

/// True if two normalized roots are equal or one nests inside the other.
pub fn roots_overlap(a: &str, b: &str) -> bool {
    let a = normalize_root_path(a);
    let b = normalize_root_path(b);
    if a == b {
        return true;
    }
    if a == "/" || b == "/" {
        // Volume root overlaps everything on that volume.
        return true;
    }
    a.starts_with(&(b.clone() + "/")) || b.starts_with(&(a + "/"))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ControlledStorageDto {
    pub id: String,
    pub name: String,
    pub volume_uuid: String,
    pub place_uuid: String,
    pub root_path: String,
    pub description: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    /// AFiles with a controlled instance in this storage (any control_status).
    pub connected_afile_count: i64,
    /// Sum of AFile.logical_size for synchronized controlled instances.
    pub synchronized_bytes: i64,
    /// Sum of AFile.logical_size for connected (not yet synchronized) instances.
    pub needed_bytes: i64,
}

#[derive(Debug, Clone)]
pub struct ControlledStorageInsert {
    pub name: String,
    pub volume_uuid: String,
    pub root_path: String,
    pub description: Option<String>,
    /// When `None`, a new `PL-…` id is generated.
    pub place_uuid: Option<String>,
}

pub fn list_controlled_storages(conn: &Connection) -> Result<Vec<ControlledStorageDto>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT
            s.id, s.name, s.volume_uuid, s.place_uuid, s.root_path, s.description,
            s.created_at, s.updated_at,
            (SELECT COUNT(DISTINCT fi.afile_uuid) FROM file_instances fi
             WHERE fi.controlled_storage_id = s.id) AS connected_afile_count,
            (SELECT COALESCE(SUM(a.logical_size), 0)
             FROM file_instances fi
             JOIN afiles a ON a.uuid = fi.afile_uuid
             WHERE fi.controlled_storage_id = s.id AND fi.control_status = 'synchronized')
                AS synchronized_bytes,
            (SELECT COALESCE(SUM(a.logical_size), 0)
             FROM file_instances fi
             JOIN afiles a ON a.uuid = fi.afile_uuid
             WHERE fi.controlled_storage_id = s.id AND fi.control_status = 'connected')
                AS needed_bytes
         FROM controlled_storages s
         ORDER BY s.name COLLATE NOCASE, s.id",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(ControlledStorageDto {
            id: row.get(0)?,
            name: row.get(1)?,
            volume_uuid: row.get(2)?,
            place_uuid: row.get(3)?,
            root_path: row.get(4)?,
            description: row.get(5)?,
            created_at: row.get(6)?,
            updated_at: row.get(7)?,
            connected_afile_count: row.get(8)?,
            synchronized_bytes: row.get(9)?,
            needed_bytes: row.get(10)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn get_controlled_storage(
    conn: &Connection,
    id: &str,
) -> Result<Option<ControlledStorageDto>, DbError> {
    list_controlled_storages(conn).map(|all| all.into_iter().find(|s| s.id == id))
}

/// Reject if `(volume, root)` exists or any root on the volume nests/overlaps.
pub fn assert_root_allowed(
    conn: &Connection,
    volume_uuid: &str,
    root_path: &str,
    exclude_id: Option<&str>,
) -> Result<(), DbError> {
    let root = normalize_root_path(root_path);
    let mut stmt =
        conn.prepare("SELECT id, root_path FROM controlled_storages WHERE volume_uuid = ?1")?;
    let rows = stmt.query_map(params![volume_uuid], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    for row in rows {
        let (id, other) = row?;
        if exclude_id == Some(id.as_str()) {
            continue;
        }
        if roots_overlap(&root, &other) {
            return Err(DbError::Message(format!(
                "controlled storage root overlaps existing root: {other} (storage {id})"
            )));
        }
    }
    Ok(())
}

/// Insert a storage definition row (markers/mkdir are caller's responsibility).
pub fn insert_controlled_storage(
    conn: &Connection,
    input: &ControlledStorageInsert,
) -> Result<ControlledStorageDto, DbError> {
    let root = normalize_root_path(&input.root_path);
    assert_root_allowed(conn, &input.volume_uuid, &root, None)?;

    let vol_exists: bool = conn
        .query_row(
            "SELECT 1 FROM volumes WHERE volume_uuid = ?1",
            params![input.volume_uuid],
            |_| Ok(true),
        )
        .optional()?
        .unwrap_or(false);
    if !vol_exists {
        return Err(DbError::Message(format!("volume not found: {}", input.volume_uuid)));
    }

    let id = format!("CS-{}", Uuid::new_v4());
    let place_uuid = input.place_uuid.clone().unwrap_or_else(new_place_uuid);
    let now = unix_now();
    conn.execute(
        "INSERT INTO controlled_storages (
            id, name, volume_uuid, place_uuid, root_path, description, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
        params![id, input.name, input.volume_uuid, place_uuid, root, input.description, now],
    )?;
    get_controlled_storage(conn, &id)?
        .ok_or_else(|| DbError::Message("controlled storage insert vanished".into()))
}

pub fn update_controlled_storage_meta(
    conn: &Connection,
    id: &str,
    name: &str,
    description: Option<&str>,
) -> Result<(), DbError> {
    let n = conn.execute(
        "UPDATE controlled_storages
         SET name = ?1, description = ?2, updated_at = ?3
         WHERE id = ?4",
        params![name, description, unix_now(), id],
    )?;
    if n == 0 {
        return Err(DbError::Message(format!("controlled storage not found: {id}")));
    }
    Ok(())
}

/// Delete storage definition and cascade-controlled instances (DB only).
pub fn delete_controlled_storage(conn: &Connection, id: &str) -> Result<(), DbError> {
    let n = conn.execute("DELETE FROM controlled_storages WHERE id = ?1", params![id])?;
    if n == 0 {
        return Err(DbError::Message(format!("controlled storage not found: {id}")));
    }
    Ok(())
}

/// Storages belonging to a runtime volume uuid (legacy `VOL-…` key).
pub fn list_storages_for_volume(
    conn: &Connection,
    volume_uuid: &str,
) -> Result<Vec<(String, String, String)>, DbError> {
    // id, place_uuid, root_path
    let mut stmt = conn.prepare(
        "SELECT id, place_uuid, root_path FROM controlled_storages WHERE volume_uuid = ?1",
    )?;
    let rows =
        stmt.query_map(params![volume_uuid], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn set_volume_vuuid(conn: &Connection, volume_uuid: &str, vuuid: &str) -> Result<(), DbError> {
    let n = conn.execute(
        "UPDATE volumes SET vuuid = ?1 WHERE volume_uuid = ?2",
        params![vuuid, volume_uuid],
    )?;
    if n == 0 {
        return Err(DbError::Message(format!("volume not found: {volume_uuid}")));
    }
    Ok(())
}

pub fn volume_uuid_for_vuuid(conn: &Connection, vuuid: &str) -> Result<Option<String>, DbError> {
    let found = conn
        .query_row("SELECT volume_uuid FROM volumes WHERE vuuid = ?1", params![vuuid], |row| {
            row.get(0)
        })
        .optional()?;
    Ok(found)
}

fn unix_now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs() as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_and_overlap() {
        assert_eq!(normalize_root_path("Photos\\trip/"), "/Photos/trip");
        assert_eq!(normalize_root_path("/"), "/");
        assert!(roots_overlap("/a", "/a/b"));
        assert!(roots_overlap("/a/b", "/a"));
        assert!(!roots_overlap("/a", "/b"));
        assert!(roots_overlap("/", "/anything"));
    }

    #[test]
    fn insert_rejects_nested_roots() {
        let dir = tempfile::tempdir().unwrap();
        let conn = n44_db::create(&dir.path().join("t.sqlite")).unwrap();
        conn.execute(
            "INSERT INTO volumes (volume_uuid, label, fs_type, is_removable, supports_xattr, created_at, last_mounted_at)
             VALUES ('VOL-1', 'T', 'test', 0, 0, 1, 1)",
            [],
        )
        .unwrap();
        insert_controlled_storage(
            &conn,
            &ControlledStorageInsert {
                name: "A".into(),
                volume_uuid: "VOL-1".into(),
                root_path: "/backup".into(),
                description: None,
                place_uuid: Some("PL-a".into()),
            },
        )
        .unwrap();
        let err = insert_controlled_storage(
            &conn,
            &ControlledStorageInsert {
                name: "B".into(),
                volume_uuid: "VOL-1".into(),
                root_path: "/backup/nested".into(),
                description: None,
                place_uuid: Some("PL-b".into()),
            },
        )
        .unwrap_err();
        assert!(matches!(err, DbError::Message(_)));
    }
}
