use std::fs::File;
use std::io::{Read, Seek, SeekFrom};

use blake3::Hasher;

use super::{ExtractContext, ExtractError, Extractor};

const HEAD_SIZE: usize = 1024 * 1024;
const MIDDLE_SIZE: usize = 1024 * 1024;
const TAIL_SIZE: usize = 4 * 1024 * 1024;
const FAST_HASH_DOMAIN: &[u8] = b"n44-fast-hash-v1\0";

#[derive(Debug, Clone, Copy)]
pub enum HashMode {
    Auto,
    Full,
    Partial,
    Disabled,
}

pub struct HashExtractor {
    mode: HashMode,
}

impl HashExtractor {
    pub fn new(mode: HashMode) -> Self {
        Self { mode }
    }
}

impl Extractor for HashExtractor {
    fn name(&self) -> &'static str {
        "hash"
    }

    fn apply(&self, ctx: &mut ExtractContext) -> Result<(), ExtractError> {
        if matches!(self.mode, HashMode::Disabled) {
            return Ok(());
        }

        let size = ctx.record.logical_size.unwrap_or_default();
        let threshold = ctx.config.full_hash_threshold_bytes();
        let mut file = File::open(&ctx.file_path)
            .map_err(|e| ExtractError::new(self.name(), format!("file open failed: {e}")))?;

        match self.mode {
            HashMode::Full => {
                ctx.record.full_hash = Some(hash_full(&mut file).map_err(to_err(self.name()))?);
            }
            HashMode::Partial => {
                let (fast, head) = hash_fast(&mut file, size).map_err(to_err(self.name()))?;
                ctx.record.fast_hash = Some(fast);
                ctx.head_sample = Some(head);
            }
            HashMode::Auto => {
                if size < threshold {
                    ctx.record.full_hash = Some(hash_full(&mut file).map_err(to_err(self.name()))?);
                } else {
                    let (fast, head) = hash_fast(&mut file, size).map_err(to_err(self.name()))?;
                    ctx.record.fast_hash = Some(fast);
                    ctx.head_sample = Some(head);
                }
            }
            HashMode::Disabled => {}
        }

        Ok(())
    }
}

fn to_err(name: &'static str) -> impl Fn(std::io::Error) -> ExtractError {
    move |e| ExtractError::new(name, format!("hashing failed: {e}"))
}

fn hash_full(file: &mut File) -> std::io::Result<String> {
    let mut hasher = Hasher::new();
    file.seek(SeekFrom::Start(0))?;
    let mut buf = vec![0_u8; 1024 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher.finalize().to_hex().to_string())
}

fn hash_fast(file: &mut File, size: u64) -> std::io::Result<(String, Vec<u8>)> {
    let mut hasher = Hasher::new();
    hasher.update(FAST_HASH_DOMAIN);
    hasher.update(&size.to_le_bytes());

    let head = read_slice(file, 0, HEAD_SIZE)?;
    hasher.update(&head);

    let middle = if size as usize > MIDDLE_SIZE {
        let offset = (size - MIDDLE_SIZE as u64) / 2;
        read_slice(file, offset, MIDDLE_SIZE)?
    } else {
        Vec::new()
    };
    hasher.update(&middle);

    let tail = if size as usize > TAIL_SIZE {
        let offset = size - TAIL_SIZE as u64;
        read_slice(file, offset, TAIL_SIZE)?
    } else {
        Vec::new()
    };
    hasher.update(&tail);

    Ok((hasher.finalize().to_hex().to_string(), head))
}

fn read_slice(file: &mut File, offset: u64, max_size: usize) -> std::io::Result<Vec<u8>> {
    file.seek(SeekFrom::Start(offset))?;
    let mut buf = vec![0_u8; max_size];
    let n = file.read(&mut buf)?;
    buf.truncate(n);
    Ok(buf)
}
