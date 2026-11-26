use std::fs::{File, OpenOptions};
use std::path::{Path, PathBuf};

use fs4::fs_std::FileExt;
use thiserror::Error;

/// Sidecar lock beside a database file (`name.sqlite` → `name.sqlite.lock`).
#[derive(Debug)]
pub struct DbLock {
    _file: File,
    lock_path: PathBuf,
}

#[derive(Debug, Error)]
pub enum LockError {
    #[error("база уже открыта в другом процессе: {0}")]
    AlreadyLocked(String),
    #[error("не удалось создать/открыть lock-файл {path}: {source}")]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },
}

impl DbLock {
    /// Acquire an exclusive OS lock on the sidecar file next to `db_path`.
    ///
    /// Stale `.lock` files on disk are fine: occupancy is the live exclusive lock, not file presence.
    pub fn acquire(db_path: &Path) -> Result<Self, LockError> {
        let lock_path = lock_path_for(db_path);
        let file = OpenOptions::new()
            .create(true)
            .read(true)
            .write(true)
            .truncate(false)
            .open(&lock_path)
            .map_err(|source| LockError::Io { path: lock_path.display().to_string(), source })?;

        match file.try_lock_exclusive() {
            Ok(true) => Ok(Self { _file: file, lock_path }),
            Ok(false) => Err(LockError::AlreadyLocked(db_path.display().to_string())),
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                Err(LockError::AlreadyLocked(db_path.display().to_string()))
            }
            Err(source) => Err(LockError::Io { path: lock_path.display().to_string(), source }),
        }
    }

    pub fn lock_path(&self) -> &Path {
        &self.lock_path
    }
}

impl Drop for DbLock {
    fn drop(&mut self) {
        let _ = self._file.unlock();
    }
}

/// `catalog.sqlite` → `catalog.sqlite.lock` in the same directory.
pub fn lock_path_for(db_path: &Path) -> PathBuf {
    let mut path = db_path.to_path_buf();
    let name = path
        .file_name()
        .map(|n| {
            let mut s = n.to_os_string();
            s.push(".lock");
            s
        })
        .unwrap_or_else(|| "database.sqlite.lock".into());
    path.set_file_name(name);
    path
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn lock_path_appends_lock_suffix() {
        let p = Path::new("/tmp/foo/bar.sqlite");
        assert_eq!(lock_path_for(p), PathBuf::from("/tmp/foo/bar.sqlite.lock"));
    }

    #[test]
    fn second_acquire_fails_while_held() {
        let dir = tempdir().unwrap();
        let db = dir.path().join("t.sqlite");
        fs::write(&db, b"").unwrap();

        let first = DbLock::acquire(&db).unwrap();
        let second = DbLock::acquire(&db);
        assert!(matches!(second, Err(LockError::AlreadyLocked(_))));
        drop(first);
        let third = DbLock::acquire(&db);
        assert!(third.is_ok());
    }
}
