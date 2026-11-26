use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use anyhow::{Context, Result};
use globset::{Glob, GlobSet, GlobSetBuilder};
use walkdir::{DirEntry, WalkDir};

use crate::config::Config;

pub struct Walker {
    root: PathBuf,
    exclude_paths: GlobSet,
    exclude_patterns: GlobSet,
    ignore_smaller_than_bytes: u64,
    ignore_larger_than_bytes: Option<u64>,
    skipped_files: Arc<AtomicU64>,
}

impl Walker {
    pub fn new(root: PathBuf, config: &Config) -> Result<Self> {
        if config
            .ignore_larger_than_bytes
            .is_some_and(|maximum| maximum <= config.ignore_smaller_than_bytes)
        {
            anyhow::bail!(
                "ignore_larger_than_bytes must be greater than ignore_smaller_than_bytes"
            );
        }
        let exclude_paths = build_globset(&config.exclude_paths)
            .with_context(|| "failed to compile exclude_paths globset".to_string())?;
        let exclude_patterns = build_globset(&config.exclude_patterns)
            .with_context(|| "failed to compile exclude_patterns globset".to_string())?;
        Ok(Self {
            root,
            exclude_paths,
            exclude_patterns,
            ignore_smaller_than_bytes: config.ignore_smaller_than_bytes,
            ignore_larger_than_bytes: config.ignore_larger_than_bytes,
            skipped_files: Arc::new(AtomicU64::new(0)),
        })
    }

    /// Number of files skipped by path, pattern, or size rules.
    pub fn skipped_files(&self) -> u64 {
        self.skipped_files.load(Ordering::Relaxed)
    }

    pub fn iter_files(&self) -> impl Iterator<Item = DirEntry> + '_ {
        let root = self.root.clone();
        let exclude_paths = self.exclude_paths.clone();
        let exclude_patterns = self.exclude_patterns.clone();
        let ignore_smaller_than_bytes = self.ignore_smaller_than_bytes;
        let ignore_larger_than_bytes = self.ignore_larger_than_bytes;
        let skipped = Arc::clone(&self.skipped_files);

        let root_for_dirs = root.clone();
        let skipped_for_dirs = Arc::clone(&skipped);

        WalkDir::new(root.clone())
            .follow_links(false)
            .into_iter()
            .filter_entry(move |entry| {
                filter_entry(entry, &root_for_dirs, &exclude_paths, &skipped_for_dirs)
            })
            .filter_map(Result::ok)
            .filter(move |entry| {
                if !entry.file_type().is_file() {
                    return false;
                }
                if matches_file_pattern(entry.path(), &root, &exclude_patterns) {
                    skipped.fetch_add(1, Ordering::Relaxed);
                    return false;
                }
                if entry.metadata().is_ok_and(|metadata| {
                    is_ignored_file_size(
                        metadata.len(),
                        ignore_smaller_than_bytes,
                        ignore_larger_than_bytes,
                    )
                }) {
                    skipped.fetch_add(1, Ordering::Relaxed);
                    return false;
                }
                true
            })
    }
}

fn is_ignored_file_size(size: u64, minimum: u64, maximum: Option<u64>) -> bool {
    size <= minimum || maximum.is_some_and(|maximum| size > maximum)
}

fn build_globset(patterns: &[String]) -> Result<GlobSet> {
    let mut builder = GlobSetBuilder::new();
    for pattern in patterns {
        builder.add(Glob::new(pattern)?);
    }
    Ok(builder.build()?)
}

fn filter_entry(entry: &DirEntry, root: &Path, excludes: &GlobSet, skipped: &AtomicU64) -> bool {
    if entry.path() == root {
        return true;
    }
    let rel = to_rel_string(entry.path(), root);
    if excludes.is_match(&rel) {
        skipped.fetch_add(count_files_under(entry.path()), Ordering::Relaxed);
        return false;
    }
    true
}

fn matches_file_pattern(path: &Path, root: &Path, excludes: &GlobSet) -> bool {
    // Match relative path (`dir/*.tmp`) and basename (`.DS_Store`, `*.log` in any folder).
    if excludes.is_match(to_rel_string(path, root)) {
        return true;
    }
    path.file_name().and_then(|n| n.to_str()).is_some_and(|name| excludes.is_match(name))
}

fn to_rel_string(path: &Path, root: &Path) -> String {
    path.strip_prefix(root).unwrap_or(path).to_string_lossy().replace('\\', "/")
}

/// Counts regular files under `path` (file → 1, dir → recursive file count).
fn count_files_under(path: &Path) -> u64 {
    if path.is_file() {
        return 1;
    }
    WalkDir::new(path)
        .follow_links(false)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .count() as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exclude_patterns_match_basename_in_nested_dirs() {
        let excludes =
            build_globset(&["*.tmp".into(), ".DS_Store".into(), "Thumbs.db".into()]).unwrap();
        let root = Path::new("/media");

        assert!(matches_file_pattern(Path::new("/media/.DS_Store"), root, &excludes));
        assert!(matches_file_pattern(Path::new("/media/a/b/.DS_Store"), root, &excludes));
        assert!(matches_file_pattern(Path::new("/media/a/x.tmp"), root, &excludes));
        assert!(!matches_file_pattern(Path::new("/media/a/photo.jpg"), root, &excludes));
    }

    #[test]
    fn file_size_limits_use_inclusive_minimum_and_exclusive_maximum() {
        assert!(is_ignored_file_size(0, 0, None));
        assert!(!is_ignored_file_size(1, 0, None));

        assert!(is_ignored_file_size(10, 10, Some(20)));
        assert!(!is_ignored_file_size(11, 10, Some(20)));
        assert!(!is_ignored_file_size(20, 10, Some(20)));
        assert!(is_ignored_file_size(21, 10, Some(20)));
    }
}
