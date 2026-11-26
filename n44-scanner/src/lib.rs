//! In-process filesystem scanner. Emits [`ScanRecord`] values; no DB or UI knowledge.

pub mod config;
pub mod console;
pub mod extract;
pub mod output;
pub mod record;
pub mod walk;

pub use config::Config;
pub use extract::volume::{volume_root_for_path, volume_uuid_for_path};
pub use record::ScanRecord;
pub use walk::Walker;
