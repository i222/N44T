use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};

use crate::record::ScanRecord;

const DEFAULT_OUT_PREFIX: &str = "scan";
const DEFAULT_OUT_EXT: &str = "jsonl";

pub struct JsonlWriter {
    path: PathBuf,
    writer: BufWriter<File>,
}

impl JsonlWriter {
    /// Open writer for an explicit path, or the next free `scan-NNN.jsonl` in cwd.
    pub fn create(explicit: Option<&Path>) -> Result<Self> {
        let path = match explicit {
            Some(path) => path.to_path_buf(),
            None => next_default_output_path()?,
        };
        let file = File::create(&path)
            .with_context(|| format!("failed to create output file: {}", path.display()))?;
        Ok(Self { path, writer: BufWriter::new(file) })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn write_record(&mut self, record: &ScanRecord) -> Result<()> {
        serde_json::to_writer(&mut self.writer, record)?;
        self.writer.write_all(b"\n")?;
        Ok(())
    }

    pub fn flush(&mut self) -> Result<()> {
        self.writer.flush().context("failed to flush output writer")
    }
}

/// Picks `scan-001.jsonl`, `scan-002.jsonl`, … skipping existing files.
pub fn next_default_output_path() -> Result<PathBuf> {
    for n in 1..=9_999 {
        let path = PathBuf::from(format!("{DEFAULT_OUT_PREFIX}-{n:03}.{DEFAULT_OUT_EXT}"));
        if !path.exists() {
            return Ok(path);
        }
    }
    bail!("no free default output name (scan-001.jsonl … scan-9999.jsonl all exist)")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn next_default_skips_existing() {
        let dir = std::env::temp_dir().join(format!("n44-scanner-out-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let prev = std::env::current_dir().unwrap();
        std::env::set_current_dir(&dir).unwrap();

        fs::write("scan-001.jsonl", "").unwrap();
        fs::write("scan-002.jsonl", "").unwrap();
        let next = next_default_output_path().unwrap();
        assert_eq!(next, PathBuf::from("scan-003.jsonl"));

        std::env::set_current_dir(prev).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }
}
