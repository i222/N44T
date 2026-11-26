use thiserror::Error;

#[derive(Debug, Error)]
pub enum DbError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("database already exists: {0}")]
    AlreadyExists(String),
    #[error("unsupported schema version {found} (supported max {supported})")]
    UnsupportedVersion { found: i32, supported: i32 },
    #[error("{0}")]
    Message(String),
}
