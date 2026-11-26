pub mod fs;
pub mod hash;
pub mod info_rules;
pub mod media;
pub mod mime;
pub mod volume;
pub mod xattr;

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::config::Config;
use crate::record::ScanRecord;

pub type ExtractorRef = Arc<dyn Extractor + Send + Sync>;

pub trait Extractor {
    fn name(&self) -> &'static str;
    fn apply(&self, ctx: &mut ExtractContext) -> Result<(), ExtractError>;
}

#[derive(Debug, Clone)]
pub struct ExtractContext {
    pub root: PathBuf,
    pub file_path: PathBuf,
    pub config: Arc<Config>,
    pub record: ScanRecord,
    pub errors: Vec<ExtractError>,
    pub head_sample: Option<Vec<u8>>,
}

impl ExtractContext {
    pub fn new(root: PathBuf, file_path: PathBuf, config: Arc<Config>) -> Self {
        Self {
            root,
            file_path,
            config,
            record: ScanRecord::default(),
            errors: Vec::new(),
            head_sample: None,
        }
    }

    pub fn now_unix_sec() -> i64 {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
        now as i64
    }
}

#[derive(Debug, Clone)]
pub struct ExtractError {
    pub extractor: &'static str,
    pub message: String,
}

impl ExtractError {
    pub fn new(extractor: &'static str, message: impl Into<String>) -> Self {
        Self { extractor, message: message.into() }
    }
}

impl std::fmt::Display for ExtractError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.extractor, self.message)
    }
}

impl std::error::Error for ExtractError {}

pub fn run_pipeline(
    root: &Path,
    file_path: &Path,
    config: &Arc<Config>,
    record: &mut ScanRecord,
    extractors: &[ExtractorRef],
) {
    let mut ctx =
        ExtractContext::new(root.to_path_buf(), file_path.to_path_buf(), Arc::clone(config));
    for extractor in extractors {
        // Third-party parsers (nom-exif/lofty/lopdf) can panic on corrupt input.
        // Never let that abort the scan: record the failure and continue.
        let name = extractor.name();
        match catch_unwind(AssertUnwindSafe(|| extractor.apply(&mut ctx))) {
            Ok(Ok(())) => {}
            Ok(Err(error)) => ctx.errors.push(error),
            Err(_) => {
                ctx.errors.push(ExtractError::new(name, "panic while extracting (ignored)"));
            }
        }
    }
    *record = ctx.record;
}

/// Best-effort extract for one file. On panic, returns `None` so the caller can skip the instance.
pub fn try_run_pipeline(
    root: &Path,
    file_path: &Path,
    config: &Arc<Config>,
    extractors: &[ExtractorRef],
) -> Option<ScanRecord> {
    let mut record = ScanRecord::default();
    match catch_unwind(AssertUnwindSafe(|| {
        run_pipeline(root, file_path, config, &mut record, extractors);
    })) {
        Ok(()) => Some(record),
        Err(_) => None,
    }
}
