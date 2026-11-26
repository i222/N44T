//! Volume online detection (OS mount list) → `file_instances.is_online`.
//! Also runs Volume Check: stable `VUUID` / place markers for controlled storage.

use std::collections::HashMap;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use n44_db::DbError;
use n44_scanner::volume_uuid_for_path;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::controlled_storage::{list_storages_for_volume, set_volume_vuuid};
use crate::volume_markers::{
    ensure_place_marker, ensure_volume_marker, read_place_marker, read_volume_marker,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VolumeCheckWarning {
    pub kind: String,
    pub message: String,
    pub volume_uuid: Option<String>,
    pub place_uuid: Option<String>,
    pub path: Option<String>,
}

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OnlineRefreshStats {
    pub mounts_seen: u64,
    pub online_volume_ids: u64,
    pub instances_marked_online: u64,
    pub instances_marked_offline: u64,
    pub volumes_touched: u64,
    pub warnings: Vec<VolumeCheckWarning>,
    /// Runtime `VOL-…` ids where controlled-storage writes must be blocked.
    pub write_blocked_volume_uuids: Vec<String>,
}

/// uuid → mount root. Built once per call site when resolving many paths.
pub type MountIndex = HashMap<String, PathBuf>;

struct MountCache {
    built_at: Instant,
    index: MountIndex,
}

static MOUNT_CACHE: Mutex<Option<MountCache>> = Mutex::new(None);
const MOUNT_CACHE_TTL: Duration = Duration::from_secs(2);

/// Mount roots currently visible to the OS (macOS + Windows; other Unix: `/` only).
pub fn list_mount_roots() -> Vec<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        let mut roots = vec![PathBuf::from("/")];
        if let Ok(entries) = std::fs::read_dir("/Volumes") {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    roots.push(path);
                }
            }
        }
        roots
    }

    #[cfg(target_os = "windows")]
    {
        let mut roots = Vec::new();
        for letter in b'A'..=b'Z' {
            let root = PathBuf::from(format!("{}:\\", letter as char));
            if root.exists() {
                roots.push(root);
            }
        }
        roots
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        vec![PathBuf::from("/")]
    }

    #[cfg(not(any(unix, windows)))]
    {
        Vec::new()
    }
}

/// Build uuid → mount map (no process spawning).
pub fn build_mount_index() -> MountIndex {
    list_mount_roots().into_iter().map(|root| (volume_uuid_for_path(&root), root)).collect()
}

/// Cached mount index (TTL ~2s) — avoids readdir+/Volumes on every detail instance.
pub fn cached_mount_index() -> MountIndex {
    let now = Instant::now();
    if let Ok(guard) = MOUNT_CACHE.lock() {
        if let Some(cache) = guard.as_ref() {
            if now.duration_since(cache.built_at) < MOUNT_CACHE_TTL {
                return cache.index.clone();
            }
        }
    }
    let index = build_mount_index();
    if let Ok(mut guard) = MOUNT_CACHE.lock() {
        *guard = Some(MountCache { built_at: now, index: index.clone() });
    }
    index
}

/// Invalidate cached mounts (after online refresh).
pub fn invalidate_mount_cache() {
    if let Ok(mut guard) = MOUNT_CACHE.lock() {
        *guard = None;
    }
}

/// Volume UUIDs for currently mounted roots (same algorithm as the scanner).
pub fn detect_online_volume_uuids() -> HashSet<String> {
    build_mount_index().into_keys().collect()
}

/// Current OS mount path for `volume_uuid`, if that volume is mounted.
pub fn mount_path_for_volume(volume_uuid: &str) -> Option<PathBuf> {
    cached_mount_index().get(volume_uuid).cloned()
}

/// Absolute filesystem path for an instance (`mount + volume-relative dir + name.ext`).
///
/// `rel_dir` is stored as `/`-separated path from volume root (leading `/`).
pub fn absolute_path_for_instance(
    volume_uuid: &str,
    rel_dir: &str,
    file_name: &str,
    extension: Option<&str>,
) -> Option<PathBuf> {
    absolute_path_with_index(&cached_mount_index(), volume_uuid, rel_dir, file_name, extension)
}

/// Same as [`absolute_path_for_instance`] but reuses a prebuilt mount index.
pub fn absolute_path_with_index(
    mounts: &MountIndex,
    volume_uuid: &str,
    rel_dir: &str,
    file_name: &str,
    extension: Option<&str>,
) -> Option<PathBuf> {
    let mount = mounts.get(volume_uuid)?;
    Some(join_volume_relative(mount, rel_dir, file_name, extension))
}

fn join_volume_relative(
    mount: &Path,
    rel_dir: &str,
    file_name: &str,
    extension: Option<&str>,
) -> PathBuf {
    let mut path = mount.to_path_buf();
    let trimmed = rel_dir.trim_matches(|c| c == '/' || c == '\\');
    if !trimmed.is_empty() {
        for part in trimmed.split(['/', '\\']) {
            if !part.is_empty() && part != "." {
                path.push(part);
            }
        }
    }
    let name = match extension {
        Some(ext) if !ext.is_empty() => format!("{file_name}.{ext}"),
        _ => file_name.to_string(),
    };
    path.push(name);
    path
}

/// OS-probed display name + filesystem type for a mount root.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VolumeProbe {
    pub label: Option<String>,
    pub fs_type: String,
}

/// Fast probe: no `diskutil` / `vol` / `fsutil` (those are multi-hundred-ms each).
///
/// - macOS label: `/Volumes/<Name>` → `Name`; `/` → none (set via UI or later)
/// - macOS fs: one `mount` parse for the whole table
/// - Windows label: drive letter; fs: left `unknown` unless cheaply known
pub fn probe_mount(mount: &Path) -> VolumeProbe {
    probe_mount_with_fs_table(mount, &fs_type_table())
}

fn probe_mount_with_fs_table(mount: &Path, fs_table: &HashMap<String, String>) -> VolumeProbe {
    let key = mount_key(mount);
    VolumeProbe {
        label: fast_volume_label(mount),
        fs_type: fs_table.get(&key).cloned().unwrap_or_else(|| "unknown".into()),
    }
}

/// Fill `label` (only if NULL) and `fs_type` (if unknown/empty) from the current mount.
pub fn enrich_volume_from_mount(
    conn: &Connection,
    volume_uuid: &str,
    mount: &Path,
) -> Result<(), rusqlite::Error> {
    enrich_volume_from_mount_with_table(conn, volume_uuid, mount, &fs_type_table())
}

fn enrich_volume_from_mount_with_table(
    conn: &Connection,
    volume_uuid: &str,
    mount: &Path,
    fs_table: &HashMap<String, String>,
) -> Result<(), rusqlite::Error> {
    // Skip process work when both fields are already set.
    let needs: Option<(bool, bool)> = conn
        .query_row(
            "SELECT
                CASE WHEN label IS NULL OR trim(label) = '' THEN 1 ELSE 0 END,
                CASE WHEN fs_type IS NULL OR fs_type = '' OR fs_type = 'unknown' THEN 1 ELSE 0 END
             FROM volumes WHERE volume_uuid = ?1",
            params![volume_uuid],
            |row| Ok((row.get::<_, i64>(0)? != 0, row.get::<_, i64>(1)? != 0)),
        )
        .optional()?;

    let Some((need_label, need_fs)) = needs else {
        return Ok(());
    };
    if !need_label && !need_fs {
        return Ok(());
    }

    let probe = probe_mount_with_fs_table(mount, fs_table);
    if need_label {
        if let Some(ref label) = probe.label {
            conn.execute(
                "UPDATE volumes SET label = ?1 WHERE volume_uuid = ?2",
                params![label, volume_uuid],
            )?;
        }
    }
    if need_fs && probe.fs_type != "unknown" {
        conn.execute(
            "UPDATE volumes SET fs_type = ?1 WHERE volume_uuid = ?2",
            params![probe.fs_type, volume_uuid],
        )?;
    }
    Ok(())
}

/// Refresh `file_instances.is_online` from OS mounts; bump `volumes.last_mounted_at` for online ids.
/// Also fills missing label/fs_type with a fast OS probe (no diskutil) and runs Volume Check
/// (stable `VUUID` / place markers).
pub fn refresh_volume_online(conn: &Connection) -> Result<OnlineRefreshStats, DbError> {
    invalidate_mount_cache();
    let mounts = list_mount_roots();
    let fs_table = fs_type_table();
    let now = unix_now();

    let total: i64 = conn.query_row("SELECT COUNT(*) FROM file_instances", [], |r| r.get(0))?;

    conn.execute("UPDATE file_instances SET is_online = 0", [])?;

    let mut instances_marked_online: u64 = 0;
    let mut volumes_touched: u64 = 0;
    let mut online_volume_ids: u64 = 0;
    let mut warnings = Vec::new();
    let mut write_blocked: HashSet<String> = HashSet::new();
    // vuuid → list of (runtime volume_uuid, mount path) for duplicate detection
    let mut vuuid_seen: HashMap<String, Vec<(String, String)>> = HashMap::new();
    // place_uuid → (volume_uuid, path) for duplicate detection
    let mut place_seen: HashMap<String, (String, String)> = HashMap::new();

    for mount in &mounts {
        let uuid = volume_uuid_for_path(mount);
        online_volume_ids += 1;
        let n = conn.execute(
            "UPDATE file_instances SET is_online = 1 WHERE volume_uuid = ?1",
            params![uuid],
        )?;
        instances_marked_online += n as u64;
        let v = conn.execute(
            "UPDATE volumes SET last_mounted_at = ?1 WHERE volume_uuid = ?2",
            params![now, uuid],
        )?;
        volumes_touched += v as u64;
        if v > 0 {
            enrich_volume_from_mount_with_table(conn, &uuid, mount, &fs_table)?;
            check_volume_identity(
                conn,
                &uuid,
                mount,
                &mut warnings,
                &mut write_blocked,
                &mut vuuid_seen,
                &mut place_seen,
            )?;
        }
    }

    // Duplicate VUUID across concurrently online mounts → conflict.
    for (vuuid, hits) in &vuuid_seen {
        if hits.len() > 1 {
            let paths: Vec<String> = hits.iter().map(|(_, p)| p.clone()).collect();
            for (vol, path) in hits {
                write_blocked.insert(vol.clone());
                warnings.push(VolumeCheckWarning {
                    kind: "duplicate_vuuid".into(),
                    message: format!(
                        "Одинаковый VUUID {vuuid} на нескольких online-томах: {}",
                        paths.join(", ")
                    ),
                    volume_uuid: Some(vol.clone()),
                    place_uuid: None,
                    path: Some(path.clone()),
                });
            }
        }
    }

    Ok(OnlineRefreshStats {
        mounts_seen: mounts.len() as u64,
        online_volume_ids,
        instances_marked_online,
        instances_marked_offline: (total as u64).saturating_sub(instances_marked_online),
        volumes_touched,
        warnings,
        write_blocked_volume_uuids: write_blocked.into_iter().collect(),
    })
}

fn check_volume_identity(
    conn: &Connection,
    volume_uuid: &str,
    mount: &Path,
    warnings: &mut Vec<VolumeCheckWarning>,
    write_blocked: &mut HashSet<String>,
    vuuid_seen: &mut HashMap<String, Vec<(String, String)>>,
    place_seen: &mut HashMap<String, (String, String)>,
) -> Result<(), DbError> {
    let mount_str = mount.to_string_lossy().to_string();

    let disk_marker = match read_volume_marker(mount) {
        Ok(m) => m,
        Err(e) => {
            write_blocked.insert(volume_uuid.to_string());
            warnings.push(VolumeCheckWarning {
                kind: "volume_marker_invalid".into(),
                message: format!("Не удалось прочитать volume.id: {e}"),
                volume_uuid: Some(volume_uuid.to_string()),
                place_uuid: None,
                path: Some(mount_str),
            });
            return Ok(());
        }
    };

    let vuuid = if let Some(marker) = disk_marker {
        marker.vuuid
    } else {
        match ensure_volume_marker(mount) {
            Ok(m) => m.vuuid,
            Err(e) => {
                // Readable online, but controlled-storage writes blocked without marker.
                write_blocked.insert(volume_uuid.to_string());
                warnings.push(VolumeCheckWarning {
                    kind: "volume_marker_write_failed".into(),
                    message: format!(
                        "Не удалось создать volume.id (запись запрещена или том только для чтения): {e}"
                    ),
                    volume_uuid: Some(volume_uuid.to_string()),
                    place_uuid: None,
                    path: Some(mount_str),
                });
                return Ok(());
            }
        }
    };

    if let Err(e) = set_volume_vuuid(conn, volume_uuid, &vuuid) {
        // UNIQUE conflict: same vuuid already mapped to another volume row.
        write_blocked.insert(volume_uuid.to_string());
        warnings.push(VolumeCheckWarning {
            kind: "vuuid_db_conflict".into(),
            message: format!("Конфликт VUUID в БД: {e}"),
            volume_uuid: Some(volume_uuid.to_string()),
            place_uuid: None,
            path: Some(mount_str.clone()),
        });
    }

    vuuid_seen.entry(vuuid.clone()).or_default().push((volume_uuid.to_string(), mount_str.clone()));

    let storages = list_storages_for_volume(conn, volume_uuid)?;
    for (_id, place_uuid, root_path) in storages {
        let place_root = join_place_root(mount, &root_path);
        let place_path = place_root.to_string_lossy().to_string();

        match read_place_marker(&place_root) {
            Ok(Some(marker)) => {
                if marker.place_uuid != place_uuid || marker.vuuid != vuuid {
                    write_blocked.insert(volume_uuid.to_string());
                    warnings.push(VolumeCheckWarning {
                        kind: "place_marker_mismatch".into(),
                        message: format!(
                            "Несовпадение place.id: диск place={} vuuid={}, ожидалось place={} vuuid={}",
                            marker.place_uuid, marker.vuuid, place_uuid, vuuid
                        ),
                        volume_uuid: Some(volume_uuid.to_string()),
                        place_uuid: Some(place_uuid.clone()),
                        path: Some(place_path.clone()),
                    });
                }
                if let Some((other_vol, other_path)) = place_seen.get(&marker.place_uuid) {
                    if other_vol != volume_uuid || other_path != &place_path {
                        write_blocked.insert(volume_uuid.to_string());
                        write_blocked.insert(other_vol.clone());
                        warnings.push(VolumeCheckWarning {
                            kind: "duplicate_place_uuid".into(),
                            message: format!(
                                "Одинаковый PLACEUUID {} в разных путях: {} и {}",
                                marker.place_uuid, other_path, place_path
                            ),
                            volume_uuid: Some(volume_uuid.to_string()),
                            place_uuid: Some(marker.place_uuid.clone()),
                            path: Some(place_path.clone()),
                        });
                    }
                } else {
                    place_seen
                        .insert(marker.place_uuid.clone(), (volume_uuid.to_string(), place_path));
                }
            }
            Ok(None) => {
                // Place known in DB, volume recognized → restore place.id.
                // But if volume.id was missing we already returned; here vuuid is established.
                match ensure_place_marker(&place_root, &place_uuid, &vuuid) {
                    Ok(_) => {
                        place_seen.insert(place_uuid, (volume_uuid.to_string(), place_path));
                    }
                    Err(e) => {
                        write_blocked.insert(volume_uuid.to_string());
                        warnings.push(VolumeCheckWarning {
                            kind: "place_marker_restore_failed".into(),
                            message: format!("Не удалось восстановить place.id: {e}"),
                            volume_uuid: Some(volume_uuid.to_string()),
                            place_uuid: Some(place_uuid),
                            path: Some(place_path),
                        });
                    }
                }
            }
            Err(e) => {
                write_blocked.insert(volume_uuid.to_string());
                warnings.push(VolumeCheckWarning {
                    kind: "place_marker_invalid".into(),
                    message: format!("Не удалось прочитать place.id: {e}"),
                    volume_uuid: Some(volume_uuid.to_string()),
                    place_uuid: Some(place_uuid),
                    path: Some(place_path),
                });
            }
        }
    }

    Ok(())
}

fn join_place_root(mount: &Path, root_path: &str) -> PathBuf {
    let mut path = mount.to_path_buf();
    let trimmed = root_path.trim_matches(|c| c == '/' || c == '\\');
    if !trimmed.is_empty() {
        for part in trimmed.split(['/', '\\']) {
            if !part.is_empty() && part != "." {
                path.push(part);
            }
        }
    }
    path
}

fn unix_now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs() as i64
}

fn mount_key(mount: &Path) -> String {
    mount.to_string_lossy().replace('\\', "/")
}

fn fast_volume_label(mount: &Path) -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        if let Ok(rest) = mount.strip_prefix("/Volumes") {
            let name = rest.to_string_lossy().trim_matches('/').to_string();
            if !name.is_empty() && !name.contains('/') {
                return Some(name);
            }
        }
        None
    }

    #[cfg(target_os = "windows")]
    {
        mount
            .components()
            .next()
            .map(|c| c.as_os_str().to_string_lossy().trim_end_matches('\\').to_string())
            .filter(|s| !s.is_empty())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = mount;
        None
    }

    #[cfg(not(any(unix, windows)))]
    {
        let _ = mount;
        None
    }
}

/// One subprocess (or none): mount-point → fs type.
fn fs_type_table() -> HashMap<String, String> {
    #[cfg(target_os = "macos")]
    {
        macos_mount_fs_table()
    }

    #[cfg(not(target_os = "macos"))]
    {
        HashMap::new()
    }
}

#[cfg(target_os = "macos")]
fn macos_mount_fs_table() -> HashMap<String, String> {
    let mut table = HashMap::new();
    let Ok(out) = std::process::Command::new("mount").output() else {
        return table;
    };
    let text = String::from_utf8_lossy(&out.stdout);
    for line in text.lines() {
        // /dev/disk3s1 on /Volumes/Foo (apfs, local, nodev, ...)
        let Some(rest) = line.split(" on ").nth(1) else {
            continue;
        };
        let Some((on, attrs)) = rest.split_once(" (") else {
            continue;
        };
        let fs = attrs.split(',').next().unwrap_or("").trim();
        if !fs.is_empty() {
            table.insert(on.replace('\\', "/"), fs.to_string());
        }
    }
    table
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn refresh_marks_unknown_volume_offline() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("t.sqlite");
        let conn = n44_db::create(&path).unwrap();
        conn.execute(
            "INSERT INTO volumes (volume_uuid, label, fs_type, is_removable, supports_xattr, created_at, last_mounted_at)
             VALUES ('VOL-fake', NULL, 'test', 0, 0, 1, 1)",
            [],
        )
        .unwrap();
        conn.execute("INSERT INTO afiles (uuid, logical_size, created_at) VALUES ('a1', 1, 1)", [])
            .unwrap();
        conn.execute(
            "INSERT INTO file_instances (id, afile_uuid, volume_uuid, path, file_name, mtime, last_scanned_at, is_online)
             VALUES ('i1', 'a1', 'VOL-fake', '/', 'x', 1, 1, 1)",
            [],
        )
        .unwrap();

        let stats = refresh_volume_online(&conn).unwrap();
        assert!(stats.mounts_seen >= 1);
        let online: i64 = conn
            .query_row("SELECT is_online FROM file_instances WHERE id = 'i1'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(online, 0);
        assert_eq!(stats.instances_marked_offline, 1);
    }

    #[cfg(unix)]
    #[test]
    fn join_volume_relative_paths() {
        let p = join_volume_relative(Path::new("/Volumes/Disk"), "/Photos/trip", "a", Some("jpg"));
        assert_eq!(p, PathBuf::from("/Volumes/Disk/Photos/trip/a.jpg"));
        let root = join_volume_relative(Path::new("/"), "/", "readme", Some("txt"));
        assert_eq!(root, PathBuf::from("/readme.txt"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn fast_label_from_volumes_path() {
        assert_eq!(fast_volume_label(Path::new("/Volumes/Backup")), Some("Backup".into()));
        assert_eq!(fast_volume_label(Path::new("/")), None);
    }
}
