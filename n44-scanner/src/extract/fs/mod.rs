use std::fs;
use std::path::Path;

use super::volume::volume_root_for_path;
use super::{ExtractContext, ExtractError, Extractor};

#[derive(Default)]
pub struct FsExtractor;

impl FsExtractor {
    pub fn new() -> Self {
        Self
    }
}

impl Extractor for FsExtractor {
    fn name(&self) -> &'static str {
        "fs"
    }

    fn apply(&self, ctx: &mut ExtractContext) -> Result<(), ExtractError> {
        let meta = fs::metadata(&ctx.file_path)
            .map_err(|e| ExtractError::new(self.name(), format!("metadata read failed: {e}")))?;

        // Directory path relative to the volume root (not the scan root).
        let vol_root = volume_root_for_path(&ctx.file_path);
        let rel_dir = relative_dir(&ctx.file_path, &vol_root);
        let stem =
            ctx.file_path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let ext = ctx.file_path.extension().map(|s| s.to_string_lossy().to_string().to_lowercase());

        ctx.record.path = Some(rel_dir);
        ctx.record.file_name = Some(stem);
        ctx.record.extension = ext;
        ctx.record.logical_size = Some(meta.len());
        ctx.record.scanned_at = Some(ExtractContext::now_unix_sec());
        ctx.record.mtime_ns = filetime_to_ns(meta.modified().ok());
        ctx.record.birthtime_ns = filetime_to_ns(meta.created().ok());
        ctx.record.is_readonly = Some(meta.permissions().readonly());
        ctx.record.is_sparse = Some(false);

        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            ctx.record.system_id = Some(meta.ino());
        }

        #[cfg(not(unix))]
        {
            ctx.record.system_id = None;
        }

        Ok(())
    }
}

/// Parent directory of `path`, relative to `root`, as `/`-separated path with leading `/`.
fn relative_dir(path: &Path, root: &Path) -> String {
    let parent = path.parent().unwrap_or(path);
    let rel = parent.strip_prefix(root).unwrap_or(parent);
    let rendered = rel.to_string_lossy().replace('\\', "/");
    if rendered.is_empty() || rendered == "." {
        "/".to_string()
    } else if rendered.starts_with('/') {
        rendered
    } else {
        format!("/{rendered}")
    }
}

fn filetime_to_ns(time: Option<std::time::SystemTime>) -> Option<i128> {
    let duration = time?.duration_since(std::time::UNIX_EPOCH).ok()?;
    Some(duration.as_nanos() as i128)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[cfg(unix)]
    #[test]
    fn relative_dir_under_volume_root() {
        let root = PathBuf::from("/Volumes/Disk");
        assert_eq!(relative_dir(Path::new("/Volumes/Disk/a.jpg"), &root), "/");
        assert_eq!(
            relative_dir(Path::new("/Volumes/Disk/Photos/trip/a.jpg"), &root),
            "/Photos/trip"
        );
    }

    #[cfg(unix)]
    #[test]
    fn relative_dir_scan_subdir_still_volume_relative() {
        // Even if the user scanned only /Volumes/Disk/Photos, path is from volume root.
        let root = PathBuf::from("/Volumes/Disk");
        assert_eq!(relative_dir(Path::new("/Volumes/Disk/Photos/x.png"), &root), "/Photos");
    }
}
