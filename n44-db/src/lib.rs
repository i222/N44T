//! SQLite schema, migrations, and low-level access for N44.

mod error;
mod schema;

pub use error::DbError;
pub use schema::{migrate, SCHEMA_VERSION};

use std::path::Path;

use rusqlite::Connection;

/// Open an existing database file and apply migrations.
pub fn open(path: &Path) -> Result<Connection, DbError> {
    let conn = Connection::open(path).map_err(DbError::Sqlite)?;
    configure_connection(&conn)?;
    migrate(&conn)?;
    Ok(conn)
}

/// Create a new empty database at `path` (parent dirs must exist), then migrate.
pub fn create(path: &Path) -> Result<Connection, DbError> {
    if path.exists() {
        return Err(DbError::AlreadyExists(path.display().to_string()));
    }
    let conn = Connection::open(path).map_err(DbError::Sqlite)?;
    configure_connection(&conn)?;
    migrate(&conn)?;
    Ok(conn)
}

/// Open read-only for lightweight metadata (picker counts). Does not migrate.
pub fn open_readonly(path: &Path) -> Result<Connection, DbError> {
    let conn = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(DbError::Sqlite)?;
    Ok(conn)
}

fn configure_connection(conn: &Connection) -> Result<(), DbError> {
    conn.execute_batch(
        "
        PRAGMA foreign_keys = ON;
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        ",
    )
    .map_err(DbError::Sqlite)?;
    register_ulower(conn)?;
    Ok(())
}

/// Unicode case-fold for search (`LIKE`); SQLite `lower`/`NOCASE` only cover ASCII.
fn register_ulower(conn: &Connection) -> Result<(), DbError> {
    use rusqlite::functions::FunctionFlags;
    conn.create_scalar_function(
        "ulower",
        1,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |ctx| {
            let value: Option<String> = ctx.get(0)?;
            Ok(value.map(|s| s.to_lowercase()))
        },
    )
    .map_err(DbError::Sqlite)?;
    Ok(())
}

/// Lightweight picker stats without loading content rows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct DbStats {
    pub schema_version: i32,
    pub afile_count: i64,
    pub instance_count: i64,
}

pub fn read_stats(conn: &Connection) -> Result<DbStats, DbError> {
    let schema_version: i32 =
        conn.query_row("PRAGMA user_version", [], |row| row.get(0)).map_err(DbError::Sqlite)?;
    let afile_count: i64 =
        conn.query_row("SELECT COUNT(*) FROM afiles", [], |row| row.get(0)).unwrap_or(0);
    let instance_count: i64 =
        conn.query_row("SELECT COUNT(*) FROM file_instances", [], |row| row.get(0)).unwrap_or(0);
    Ok(DbStats { schema_version, afile_count, instance_count })
}
