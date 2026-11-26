//! Registry of known / recent database paths (app config JSON).

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use thiserror::Error;

const DEFAULT_MAX_RECENT: usize = 20;

#[derive(Debug, Error)]
pub enum RecentError {
    #[error("io error for {path}: {source}")]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },
    #[error("invalid recent config JSON at {path}: {source}")]
    Json {
        path: String,
        #[source]
        source: serde_json::Error,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct RecentFile {
    paths: Vec<String>,
}

/// Recent / known `.sqlite` paths stored as JSON under the app config directory.
#[derive(Debug, Clone)]
pub struct RecentDbs {
    config_path: PathBuf,
    paths: Vec<PathBuf>,
    max: usize,
}

impl RecentDbs {
    /// Load from `config_dir/recent_dbs.json` (missing file → empty list).
    pub fn load(config_dir: &Path) -> Result<Self, RecentError> {
        let config_path = config_dir.join("recent_dbs.json");
        let paths = if config_path.exists() {
            let raw = fs::read_to_string(&config_path).map_err(|source| RecentError::Io {
                path: config_path.display().to_string(),
                source,
            })?;
            let parsed: RecentFile = serde_json::from_str(&raw).map_err(|source| {
                RecentError::Json { path: config_path.display().to_string(), source }
            })?;
            parsed.paths.into_iter().map(PathBuf::from).collect()
        } else {
            Vec::new()
        };
        Ok(Self { config_path, paths, max: DEFAULT_MAX_RECENT })
    }

    pub fn paths(&self) -> &[PathBuf] {
        &self.paths
    }

    /// Insert `path` at the front (most recent), drop duplicates and trim to `max`.
    pub fn touch(&mut self, path: &Path) {
        let path = path.to_path_buf();
        self.paths.retain(|p| p != &path);
        self.paths.insert(0, path);
        if self.paths.len() > self.max {
            self.paths.truncate(self.max);
        }
    }

    pub fn remove(&mut self, path: &Path) {
        self.paths.retain(|p| p != path);
    }

    pub fn save(&self) -> Result<(), RecentError> {
        if let Some(parent) = self.config_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|source| RecentError::Io { path: parent.display().to_string(), source })?;
        }
        let file = RecentFile {
            paths: self.paths.iter().map(|p| p.to_string_lossy().into_owned()).collect(),
        };
        let raw = serde_json::to_string_pretty(&file).map_err(|source| RecentError::Json {
            path: self.config_path.display().to_string(),
            source,
        })?;
        fs::write(&self.config_path, raw).map_err(|source| RecentError::Io {
            path: self.config_path.display().to_string(),
            source,
        })?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn touch_dedupes_and_persists() {
        let dir = tempdir().unwrap();
        let mut recent = RecentDbs::load(dir.path()).unwrap();
        recent.touch(Path::new("/a/one.sqlite"));
        recent.touch(Path::new("/a/two.sqlite"));
        recent.touch(Path::new("/a/one.sqlite"));
        assert_eq!(
            recent.paths(),
            &[PathBuf::from("/a/one.sqlite"), PathBuf::from("/a/two.sqlite")]
        );
        recent.save().unwrap();
        let loaded = RecentDbs::load(dir.path()).unwrap();
        assert_eq!(loaded.paths(), recent.paths());
    }
}
