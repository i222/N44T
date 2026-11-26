//! In-process scan + ingest orchestration (Walker → ScanRecord → SQLite).

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Arc;
use std::time::Duration;

use n44_scanner::config::Config;
use n44_scanner::extract::fs::FsExtractor;
use n44_scanner::extract::hash::{HashExtractor, HashMode};
use n44_scanner::extract::info_rules::InfoRulesExtractor;
use n44_scanner::extract::media::MediaExtractor;
use n44_scanner::extract::mime::MimeExtractor;
use n44_scanner::extract::volume::VolumeExtractor;
use n44_scanner::extract::xattr::XattrExtractor;
use n44_scanner::extract::{try_run_pipeline, ExtractorRef};
use n44_scanner::record::ScanRecord;
use n44_scanner::walk::Walker;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::ingest::{ingest_record_counted, IngestError, IngestStats};

#[derive(Debug, Error)]
pub enum ScanError {
    #[error(transparent)]
    Ingest(#[from] IngestError),
    #[error("scanner: {0}")]
    Scanner(#[from] anyhow::Error),
    #[error("скан отменён")]
    Cancelled,
    #[error("{0}")]
    Message(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScanStatus {
    Running,
    Cancelled,
    Done,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanProgress {
    pub processed: u64,
    pub skipped_walk: u64,
    /// Files skipped via UI «Пропустить» (current file abandoned).
    pub skipped_user: u64,
    pub current_path: String,
    pub status: ScanStatus,
    pub stats: IngestStats,
}

/// Walk + extract; call `ingest` per record (caller may lock DB briefly).
///
/// `skip`: when set, abandon the **current** file (even mid-extract) and continue.
/// Extract runs on a helper thread so a hung parser does not block the skip flag.
pub fn run_scan_with(
    root: &Path,
    config: &Config,
    cancel: &AtomicBool,
    skip: &AtomicBool,
    mut ingest: impl FnMut(&ScanRecord, &mut IngestStats) -> Result<(), ScanError>,
    mut on_progress: impl FnMut(&ScanProgress),
) -> Result<IngestStats, ScanError> {
    if !root.is_dir() {
        return Err(ScanError::Message(format!(
            "корень скана не является каталогом: {}",
            root.display()
        )));
    }

    let config = Arc::new(config.clone());
    let extractors = build_extractors(&config)?;
    let walker = Walker::new(root.to_path_buf(), &config)?;

    let mut stats = IngestStats::default();
    let mut processed: u64 = 0;
    let mut skipped_user: u64 = 0;

    for entry in walker.iter_files() {
        if cancel.load(Ordering::Relaxed) {
            on_progress(&ScanProgress {
                processed,
                skipped_walk: walker.skipped_files(),
                skipped_user,
                current_path: entry.path().display().to_string(),
                status: ScanStatus::Cancelled,
                stats: stats.clone(),
            });
            return Err(ScanError::Cancelled);
        }

        // Clear a stale skip from the previous file.
        skip.store(false, Ordering::SeqCst);

        let path = entry.path().to_path_buf();
        let path_display = path.display().to_string();

        // Emit current file *before* extract so UI can show / skip a hung path.
        on_progress(&ScanProgress {
            processed,
            skipped_walk: walker.skipped_files(),
            skipped_user,
            current_path: path_display.clone(),
            status: ScanStatus::Running,
            stats: stats.clone(),
        });

        match extract_interruptible(root, &path, &config, &extractors, cancel, skip) {
            Ok(ExtractOutcome::Record(record)) => {
                ingest(&record, &mut stats)?;
                processed += 1;
            }
            Ok(ExtractOutcome::SoftSkip) => {
                processed += 1;
            }
            Ok(ExtractOutcome::UserSkip) => {
                skipped_user += 1;
                processed += 1;
            }
            Err(ScanError::Cancelled) => {
                on_progress(&ScanProgress {
                    processed,
                    skipped_walk: walker.skipped_files(),
                    skipped_user,
                    current_path: path_display,
                    status: ScanStatus::Cancelled,
                    stats: stats.clone(),
                });
                return Err(ScanError::Cancelled);
            }
            Err(e) => return Err(e),
        }

        on_progress(&ScanProgress {
            processed,
            skipped_walk: walker.skipped_files(),
            skipped_user,
            current_path: path_display,
            status: ScanStatus::Running,
            stats: stats.clone(),
        });
    }

    on_progress(&ScanProgress {
        processed,
        skipped_walk: walker.skipped_files(),
        skipped_user,
        current_path: String::new(),
        status: ScanStatus::Done,
        stats: stats.clone(),
    });
    Ok(stats)
}

enum ExtractOutcome {
    Record(Box<ScanRecord>),
    /// Panic / empty soft-fail from pipeline.
    SoftSkip,
    /// User pressed «Пропустить» while extract was in flight.
    UserSkip,
}

/// Run extract on a helper thread; poll cancel/skip without waiting forever.
fn extract_interruptible(
    root: &Path,
    path: &Path,
    config: &Arc<Config>,
    extractors: &[ExtractorRef],
    cancel: &AtomicBool,
    skip: &AtomicBool,
) -> Result<ExtractOutcome, ScanError> {
    let root = root.to_path_buf();
    let path = path.to_path_buf();
    let config = Arc::clone(config);
    let extractors = extractors.to_vec();

    let (tx, rx) = mpsc::channel();
    std::thread::Builder::new()
        .name("n44-extract".into())
        .spawn(move || {
            let result = try_run_pipeline(&root, &path, &config, &extractors);
            let _ = tx.send(result);
        })
        .map_err(|e| ScanError::Message(format!("не удалось запустить поток extract: {e}")))?;

    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(ScanError::Cancelled);
        }
        if skip.swap(false, Ordering::SeqCst) {
            // Abandon helper thread (may still run in background).
            return Ok(ExtractOutcome::UserSkip);
        }
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(Some(record)) => return Ok(ExtractOutcome::Record(Box::new(record))),
            Ok(None) => return Ok(ExtractOutcome::SoftSkip),
            Err(RecvTimeoutError::Timeout) => continue,
            Err(RecvTimeoutError::Disconnected) => return Ok(ExtractOutcome::SoftSkip),
        }
    }
}

/// Run scan ingesting directly into `conn` (tests / single-threaded).
pub fn run_scan(
    conn: &mut Connection,
    root: &Path,
    config: &Config,
    cancel: &AtomicBool,
    skip: &AtomicBool,
    on_progress: impl FnMut(&ScanProgress),
) -> Result<IngestStats, ScanError> {
    run_scan_with(
        root,
        config,
        cancel,
        skip,
        |record, stats| {
            ingest_record_counted(conn, record, stats)?;
            Ok(())
        },
        on_progress,
    )
}

fn build_extractors(config: &Config) -> Result<Vec<ExtractorRef>, ScanError> {
    let info_rules = InfoRulesExtractor::new(&config.info_rules)
        .map_err(|e| ScanError::Message(format!("invalid info_rules: {e}")))?;

    Ok(vec![
        Arc::new(FsExtractor::new()),
        Arc::new(VolumeExtractor::new()),
        Arc::new(XattrExtractor::new()),
        Arc::new(HashExtractor::new(HashMode::Auto)),
        Arc::new(MimeExtractor::new()),
        Arc::new(info_rules),
        Arc::new(MediaExtractor::new()),
    ])
}

/// Convenience: embedded defaults config.
pub fn run_scan_defaults(
    conn: &mut Connection,
    root: PathBuf,
    cancel: &AtomicBool,
    on_progress: impl FnMut(&ScanProgress),
) -> Result<IngestStats, ScanError> {
    let skip = AtomicBool::new(false);
    let config = Config::app_defaults();
    run_scan(conn, &root, &config, cancel, &skip, on_progress)
}
