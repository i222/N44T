//! Direct controlled-storage file copy with an on-the-fly full BLAKE3 hash.

use std::fs::{self, File, FileTimes, OpenOptions};
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::Path;

use serde::{Deserialize, Serialize};

const COPY_BUFFER_SIZE: usize = 4 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CopyResult {
    pub bytes_copied: u64,
    pub blake3: String,
}

/// Copy directly to `dst`, replacing it when present. No temporary file or durability flush is used.
pub fn copy_file_direct(src: &Path, dst: &Path) -> Result<CopyResult, io::Error> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)?;
    }

    let source = File::open(src)?;
    let source_meta = source.metadata()?;
    let target = OpenOptions::new().create(true).write(true).truncate(true).open(dst)?;
    let mut reader = BufReader::with_capacity(COPY_BUFFER_SIZE, source);
    let mut writer = BufWriter::with_capacity(COPY_BUFFER_SIZE, target);
    let mut buffer = vec![0_u8; COPY_BUFFER_SIZE];
    let mut hasher = blake3::Hasher::new();
    let mut bytes_copied = 0_u64;

    loop {
        let count = reader.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        writer.write_all(&buffer[..count])?;
        hasher.update(&buffer[..count]);
        bytes_copied += count as u64;
    }

    // `into_inner` flushes userspace buffering, but deliberately does not call sync_all.
    let target = writer.into_inner().map_err(|error| error.into_error())?;
    if let Ok(modified) = source_meta.modified() {
        let _ = target.set_times(FileTimes::new().set_modified(modified));
    }

    Ok(CopyResult { bytes_copied, blake3: hasher.finalize().to_hex().to_string() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copy_roundtrip_replaces_and_hashes() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("source.bin");
        let dst = dir.path().join("nested").join("target.bin");
        let bytes = vec![0x5a; 2 * 1024 * 1024 + 17];
        fs::write(&src, &bytes).unwrap();
        fs::create_dir_all(dst.parent().unwrap()).unwrap();
        fs::write(&dst, b"old").unwrap();

        let result = copy_file_direct(&src, &dst).unwrap();

        assert_eq!(result.bytes_copied, bytes.len() as u64);
        assert_eq!(result.blake3, blake3::hash(&bytes).to_hex().to_string());
        assert_eq!(fs::read(dst).unwrap(), bytes);
    }
}
