//! Stable volume / place identity markers under `.n44/`.
//!
//! - Volume: `<volume_root>/.n44/volume.id` → `VUUID`
//! - Place:  `<place_root>/.n44/place.id` → `PLACEUUID` + expected `VUUID`
//!
//! Writes are atomic (tmp + rename). Reads use a direct open (no directory walks).

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

pub const MARKER_FORMAT_VERSION: u32 = 1;
pub const N44_DIR: &str = ".n44";
pub const VOLUME_ID_FILE: &str = "volume.id";
pub const PLACE_ID_FILE: &str = "place.id";

#[derive(Debug, Error)]
pub enum MarkerError {
    #[error("marker I/O: {0}")]
    Io(#[from] io::Error),
    #[error("marker JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("unsupported marker format version: {0}")]
    UnsupportedVersion(u32),
    #[error("invalid marker: {0}")]
    Invalid(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VolumeMarker {
    pub format: u32,
    pub vuuid: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlaceMarker {
    pub format: u32,
    pub place_uuid: String,
    pub vuuid: String,
}

pub fn new_vuuid() -> String {
    format!("VU-{}", Uuid::new_v4())
}

pub fn new_place_uuid() -> String {
    format!("PL-{}", Uuid::new_v4())
}

pub fn volume_marker_path(volume_root: &Path) -> PathBuf {
    volume_root.join(N44_DIR).join(VOLUME_ID_FILE)
}

pub fn place_marker_path(place_root: &Path) -> PathBuf {
    place_root.join(N44_DIR).join(PLACE_ID_FILE)
}

/// Read volume marker if the file exists. `Ok(None)` when missing.
pub fn read_volume_marker(volume_root: &Path) -> Result<Option<VolumeMarker>, MarkerError> {
    let path = volume_marker_path(volume_root);
    if !path.is_file() {
        return Ok(None);
    }
    let text = fs::read_to_string(&path)?;
    let marker: VolumeMarker = serde_json::from_str(text.trim())?;
    validate_volume_marker(&marker)?;
    Ok(Some(marker))
}

/// Read place marker if the file exists. `Ok(None)` when missing.
pub fn read_place_marker(place_root: &Path) -> Result<Option<PlaceMarker>, MarkerError> {
    let path = place_marker_path(place_root);
    if !path.is_file() {
        return Ok(None);
    }
    let text = fs::read_to_string(&path)?;
    let marker: PlaceMarker = serde_json::from_str(text.trim())?;
    validate_place_marker(&marker)?;
    Ok(Some(marker))
}

pub fn write_volume_marker(volume_root: &Path, marker: &VolumeMarker) -> Result<(), MarkerError> {
    validate_volume_marker(marker)?;
    let dir = volume_root.join(N44_DIR);
    fs::create_dir_all(&dir)?;
    let target = dir.join(VOLUME_ID_FILE);
    atomic_write_json(&target, marker)
}

pub fn write_place_marker(place_root: &Path, marker: &PlaceMarker) -> Result<(), MarkerError> {
    validate_place_marker(marker)?;
    let dir = place_root.join(N44_DIR);
    fs::create_dir_all(&dir)?;
    let target = dir.join(PLACE_ID_FILE);
    atomic_write_json(&target, marker)
}

/// Ensure a volume marker exists: read existing, or create a new `VUUID` and write it.
pub fn ensure_volume_marker(volume_root: &Path) -> Result<VolumeMarker, MarkerError> {
    if let Some(existing) = read_volume_marker(volume_root)? {
        return Ok(existing);
    }
    let marker = VolumeMarker { format: MARKER_FORMAT_VERSION, vuuid: new_vuuid() };
    write_volume_marker(volume_root, &marker)?;
    Ok(marker)
}

/// Ensure a place marker exists with the expected `VUUID`.
/// Restores from known DB ids when the file is missing.
pub fn ensure_place_marker(
    place_root: &Path,
    place_uuid: &str,
    expected_vuuid: &str,
) -> Result<PlaceMarker, MarkerError> {
    if let Some(existing) = read_place_marker(place_root)? {
        if existing.place_uuid != place_uuid {
            return Err(MarkerError::Invalid(format!(
                "place_uuid mismatch: disk={} expected={}",
                existing.place_uuid, place_uuid
            )));
        }
        if existing.vuuid != expected_vuuid {
            return Err(MarkerError::Invalid(format!(
                "place vuuid mismatch: disk={} expected={}",
                existing.vuuid, expected_vuuid
            )));
        }
        return Ok(existing);
    }
    let marker = PlaceMarker {
        format: MARKER_FORMAT_VERSION,
        place_uuid: place_uuid.to_string(),
        vuuid: expected_vuuid.to_string(),
    };
    write_place_marker(place_root, &marker)?;
    Ok(marker)
}

fn validate_volume_marker(marker: &VolumeMarker) -> Result<(), MarkerError> {
    if marker.format != MARKER_FORMAT_VERSION {
        return Err(MarkerError::UnsupportedVersion(marker.format));
    }
    if marker.vuuid.trim().is_empty() {
        return Err(MarkerError::Invalid("empty vuuid".into()));
    }
    Ok(())
}

fn validate_place_marker(marker: &PlaceMarker) -> Result<(), MarkerError> {
    if marker.format != MARKER_FORMAT_VERSION {
        return Err(MarkerError::UnsupportedVersion(marker.format));
    }
    if marker.place_uuid.trim().is_empty() {
        return Err(MarkerError::Invalid("empty place_uuid".into()));
    }
    if marker.vuuid.trim().is_empty() {
        return Err(MarkerError::Invalid("empty vuuid".into()));
    }
    Ok(())
}

fn atomic_write_json<T: Serialize>(target: &Path, value: &T) -> Result<(), MarkerError> {
    let parent = target.parent().ok_or_else(|| {
        MarkerError::Invalid(format!("marker path has no parent: {}", target.display()))
    })?;
    let tmp_name = format!(
        "{}.tmp-{}",
        target.file_name().and_then(|s| s.to_str()).unwrap_or("marker"),
        Uuid::new_v4()
    );
    let tmp = parent.join(tmp_name);
    let json = serde_json::to_vec_pretty(value)?;
    {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(&json)?;
        file.write_all(b"\n")?;
        file.sync_all()?;
    }
    fs::rename(&tmp, target)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn volume_marker_roundtrip() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        let marker = ensure_volume_marker(root).unwrap();
        assert!(marker.vuuid.starts_with("VU-"));
        let again = read_volume_marker(root).unwrap().unwrap();
        assert_eq!(again, marker);
        let ensured = ensure_volume_marker(root).unwrap();
        assert_eq!(ensured.vuuid, marker.vuuid);
    }

    #[test]
    fn place_marker_restore_and_mismatch() {
        let dir = tempdir().unwrap();
        let root = dir.path().join("place");
        fs::create_dir_all(&root).unwrap();
        let vuuid = "VU-test";
        let place = "PL-test";
        let m = ensure_place_marker(&root, place, vuuid).unwrap();
        assert_eq!(m.place_uuid, place);
        assert_eq!(m.vuuid, vuuid);

        let err = ensure_place_marker(&root, "PL-other", vuuid).unwrap_err();
        assert!(matches!(err, MarkerError::Invalid(_)));
    }

    #[test]
    fn atomic_write_creates_n44_dir() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        write_volume_marker(
            root,
            &VolumeMarker { format: MARKER_FORMAT_VERSION, vuuid: "VU-1".into() },
        )
        .unwrap();
        assert!(volume_marker_path(root).is_file());
    }
}
