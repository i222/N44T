use std::path::{Component, Path, PathBuf};

use blake3::Hasher;

use super::{ExtractContext, ExtractError, Extractor};

#[derive(Default)]
pub struct VolumeExtractor;

impl VolumeExtractor {
    pub fn new() -> Self {
        Self
    }
}

/// Mount root of the volume that contains `path`.
///
/// - **Windows:** drive prefix (`C:\`)
/// - **macOS:** `/` or `/Volumes/<name>`
/// - **other Unix:** `/`
pub fn volume_root_for_path(path: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        let mut comps = path.components();
        match comps.next() {
            Some(Component::Prefix(prefix)) => {
                let mut root = PathBuf::from(prefix.as_os_str());
                if let Some(Component::RootDir) = comps.next() {
                    root.push("\\");
                }
                root
            }
            Some(Component::RootDir) => PathBuf::from("\\"),
            _ => PathBuf::from("C:\\"),
        }
    }

    #[cfg(target_os = "macos")]
    {
        let mut comps = path.components();
        if comps.next() != Some(Component::RootDir) {
            return PathBuf::from("/");
        }
        match comps.next() {
            Some(Component::Normal(first)) if first == "Volumes" => match comps.next() {
                Some(Component::Normal(name)) => PathBuf::from("/Volumes").join(name),
                _ => PathBuf::from("/Volumes"),
            },
            _ => PathBuf::from("/"),
        }
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = path;
        PathBuf::from("/")
    }

    #[cfg(not(any(unix, windows)))]
    {
        let _ = path;
        PathBuf::from("/")
    }
}

/// Stable volume id used by the scanner (`VOL-{blake3(volume_root)}`).
/// Shared with the app for mount → online matching.
pub fn volume_uuid_for_path(path: &Path) -> String {
    let root = volume_root_for_path(path);
    let anchor = root.to_string_lossy().replace('\\', "/");
    let mut hasher = Hasher::new();
    hasher.update(anchor.as_bytes());
    let id = hasher.finalize().to_hex().to_string();
    format!("VOL-{id}")
}

impl Extractor for VolumeExtractor {
    fn name(&self) -> &'static str {
        "volume"
    }

    fn apply(&self, ctx: &mut ExtractContext) -> Result<(), ExtractError> {
        ctx.record.volume_uuid = Some(volume_uuid_for_path(&ctx.file_path));
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn volume_root_macos_style_paths() {
        assert_eq!(volume_root_for_path(Path::new("/Users/a/b")), PathBuf::from("/"));
        assert_eq!(
            volume_root_for_path(Path::new("/Volumes/Disk/Photos/x.jpg")),
            PathBuf::from("/Volumes/Disk")
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn distinct_external_volumes_get_distinct_uuids() {
        let a = volume_uuid_for_path(Path::new("/Volumes/A/file.txt"));
        let b = volume_uuid_for_path(Path::new("/Volumes/B/file.txt"));
        assert_ne!(a, b);
        assert_eq!(a, volume_uuid_for_path(Path::new("/Volumes/A")));
    }

    #[cfg(windows)]
    #[test]
    fn volume_root_windows_drive() {
        assert_eq!(volume_root_for_path(Path::new(r"D:\Photos\a.jpg")), PathBuf::from(r"D:\"));
        assert_ne!(
            volume_uuid_for_path(Path::new(r"C:\a.txt")),
            volume_uuid_for_path(Path::new(r"D:\a.txt"))
        );
    }
}
