//! App process state: at most one open DB session (plan §3.2).

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use n44_core::{DbSession, RecentDbs, ScanError, SessionError, SettingsError};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error(transparent)]
    Session(#[from] SessionError),
    #[error(transparent)]
    Recent(#[from] n44_core::RecentError),
    #[error(transparent)]
    Db(#[from] n44_core::DbError),
    #[error(transparent)]
    Ingest(#[from] n44_core::IngestError),
    #[error(transparent)]
    Scan(#[from] ScanError),
    #[error(transparent)]
    Settings(#[from] SettingsError),
    #[error(transparent)]
    ControlledStorage(#[from] n44_core::CsError),
    #[error("база не открыта")]
    NoSession,
    #[error("файловая операция уже выполняется")]
    FsJobBusy,
    #[error("файловая операция не выполняется")]
    ScanIdle,
    #[error("{0}")]
    Message(String),
}

impl serde::Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

pub struct AppState {
    pub session: Mutex<Option<DbSession>>,
    pub config_dir: PathBuf,
    /// Shared gate for scan and controlled-storage filesystem jobs.
    fs_job: AtomicBool,
    fs_job_cancel: Arc<AtomicBool>,
    /// Skip only the current file (extract abandoned); scan continues.
    scan_skip: Arc<AtomicBool>,
}

impl AppState {
    pub fn new(config_dir: PathBuf) -> Self {
        Self {
            session: Mutex::new(None),
            config_dir,
            fs_job: AtomicBool::new(false),
            fs_job_cancel: Arc::new(AtomicBool::new(false)),
            scan_skip: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn is_scanning(&self) -> bool {
        self.is_fs_job_running()
    }

    pub fn is_fs_job_running(&self) -> bool {
        self.fs_job.load(Ordering::SeqCst)
    }

    pub fn begin_fs_job(&self) -> Result<Arc<AtomicBool>, AppError> {
        if self.fs_job.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
            return Err(AppError::FsJobBusy);
        }
        self.fs_job_cancel.store(false, Ordering::SeqCst);
        Ok(Arc::clone(&self.fs_job_cancel))
    }

    pub fn end_fs_job(&self) {
        self.fs_job.store(false, Ordering::SeqCst);
        self.fs_job_cancel.store(false, Ordering::SeqCst);
    }

    /// Returns `(cancel, skip)` flags shared with the scan worker.
    pub fn begin_scan(&self) -> Result<(Arc<AtomicBool>, Arc<AtomicBool>), AppError> {
        let cancel = self.begin_fs_job()?;
        self.scan_skip.store(false, Ordering::SeqCst);
        Ok((cancel, Arc::clone(&self.scan_skip)))
    }

    pub fn end_scan(&self) {
        self.end_fs_job();
        self.scan_skip.store(false, Ordering::SeqCst);
    }

    pub fn request_cancel_scan(&self) -> Result<(), AppError> {
        if !self.is_scanning() {
            return Err(AppError::ScanIdle);
        }
        self.fs_job_cancel.store(true, Ordering::SeqCst);
        Ok(())
    }

    pub fn request_skip_scan_file(&self) -> Result<(), AppError> {
        if !self.is_scanning() {
            return Err(AppError::ScanIdle);
        }
        self.scan_skip.store(true, Ordering::SeqCst);
        Ok(())
    }

    pub fn with_session_mut<R>(
        &self,
        f: impl FnOnce(&mut DbSession) -> Result<R, AppError>,
    ) -> Result<R, AppError> {
        let mut guard =
            self.session.lock().map_err(|_| AppError::Message("lock poisoned".into()))?;
        let session = guard.as_mut().ok_or(AppError::NoSession)?;
        f(session)
    }

    pub fn with_session<R>(
        &self,
        f: impl FnOnce(&DbSession) -> Result<R, AppError>,
    ) -> Result<R, AppError> {
        let guard = self.session.lock().map_err(|_| AppError::Message("lock poisoned".into()))?;
        let session = guard.as_ref().ok_or(AppError::NoSession)?;
        f(session)
    }

    pub fn open_path(&self, path: &Path) -> Result<(), AppError> {
        if self.is_scanning() {
            return Err(AppError::FsJobBusy);
        }
        {
            let mut guard =
                self.session.lock().map_err(|_| AppError::Message("lock poisoned".into()))?;
            if guard.as_ref().is_some_and(|s| s.path() == path) {
                drop(guard);
                self.touch_recent(path)?;
                return Ok(());
            }
            *guard = None;
        }
        let session = DbSession::open(path)?;
        self.replace_session(session)?;
        self.touch_recent(path)?;
        Ok(())
    }

    pub fn create_path(&self, path: &Path) -> Result<(), AppError> {
        if self.is_scanning() {
            return Err(AppError::FsJobBusy);
        }
        {
            let mut guard =
                self.session.lock().map_err(|_| AppError::Message("lock poisoned".into()))?;
            *guard = None;
        }
        let session = DbSession::create(path)?;
        self.replace_session(session)?;
        self.touch_recent(path)?;
        Ok(())
    }

    pub fn close(&self) -> Result<(), AppError> {
        if self.is_scanning() {
            return Err(AppError::Message(
                "нельзя закрыть базу во время файловой операции — сначала отмените её".into(),
            ));
        }
        let mut guard =
            self.session.lock().map_err(|_| AppError::Message("lock poisoned".into()))?;
        *guard = None;
        Ok(())
    }

    pub fn current_path(&self) -> Result<Option<PathBuf>, AppError> {
        let guard = self.session.lock().map_err(|_| AppError::Message("lock poisoned".into()))?;
        Ok(guard.as_ref().map(|s| s.path().to_path_buf()))
    }

    fn replace_session(&self, session: DbSession) -> Result<(), AppError> {
        let mut guard =
            self.session.lock().map_err(|_| AppError::Message("lock poisoned".into()))?;
        *guard = Some(session);
        Ok(())
    }

    fn touch_recent(&self, path: &Path) -> Result<(), AppError> {
        let mut recent = RecentDbs::load(&self.config_dir)?;
        recent.touch(path);
        recent.save()?;
        Ok(())
    }

    pub fn load_recent(&self) -> Result<RecentDbs, AppError> {
        Ok(RecentDbs::load(&self.config_dir)?)
    }
}
