//! Active database session: sidecar lock + SQLite connection.

use std::path::{Path, PathBuf};

use n44_db::{DbError, DbStats};
use rusqlite::Connection;
use thiserror::Error;

use crate::lock::{DbLock, LockError};

#[derive(Debug, Error)]
pub enum SessionError {
    #[error(transparent)]
    Lock(#[from] LockError),
    #[error(transparent)]
    Db(#[from] DbError),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
}

/// One open `.sqlite` with exclusive sidecar lock (v1: single session per process).
pub struct DbSession {
    path: PathBuf,
    _lock: DbLock,
    conn: Connection,
}

impl DbSession {
    /// Create a new empty database, acquire lock, open connection.
    pub fn create(path: &Path) -> Result<Self, SessionError> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        let lock = DbLock::acquire(path)?;
        let conn = n44_db::create(path)?;
        Ok(Self { path: path.to_path_buf(), _lock: lock, conn })
    }

    /// Acquire lock and open an existing database (runs migrations).
    pub fn open(path: &Path) -> Result<Self, SessionError> {
        let lock = DbLock::acquire(path)?;
        let conn = n44_db::open(path)?;
        Ok(Self { path: path.to_path_buf(), _lock: lock, conn })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn connection(&self) -> &Connection {
        &self.conn
    }

    pub fn connection_mut(&mut self) -> &mut Connection {
        &mut self.conn
    }

    pub fn stats(&self) -> Result<DbStats, DbError> {
        n44_db::read_stats(&self.conn)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn create_empty_db_has_zero_afiles() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("empty.sqlite");
        let session = DbSession::create(&path).unwrap();
        let stats = session.stats().unwrap();
        assert_eq!(stats.afile_count, 0);
        assert_eq!(stats.instance_count, 0);
        assert_eq!(stats.schema_version, n44_db::SCHEMA_VERSION);
        assert!(path.exists());
        assert!(crate::lock::lock_path_for(&path).exists());
    }

    #[test]
    fn second_session_on_same_file_is_rejected() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("busy.sqlite");
        let _first = DbSession::create(&path).unwrap();
        let second = DbSession::open(&path);
        assert!(matches!(second, Err(SessionError::Lock(LockError::AlreadyLocked(_)))));
    }
}
