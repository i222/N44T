use std::path::PathBuf;
use std::sync::Arc;

use n44_core::{
    clean_orphans, clone_controlled_storage as core_clone_controlled_storage, connect_afiles,
    create_controlled_storage as core_create_controlled_storage,
    delete_controlled_storage as core_delete_controlled_storage, describe_database,
    disconnect_afiles, execute_sync, export_scanner_settings_to_file, filter_facets,
    get_afile_detail, import_scanner_settings_from_file, ingest_jsonl, ingest_record_counted,
    list_afiles, list_controlled_storages as core_list_controlled_storages, list_known_databases,
    list_orphans, list_volumes, load_scanner_config, precheck_sync, refresh_volume_online,
    run_scan_with, set_afile_description, set_afile_name, set_afile_tags, set_volume_label,
    set_volume_preview_priority,
    update_controlled_storage_meta as core_update_controlled_storage_meta,
    upsert_afile_user_dt_field, upsert_afile_user_field, AFileDetail, AFileFilter, AFileListItem,
    CleanOrphansResult, CloneControlledStorageInput, CloneControlledStorageOutcome, ConflictPolicy,
    ConnectAFileInput, ConnectResult, ControlledStorageDto, CreateControlledStorageInput,
    CreateControlledStorageOutcome, DbListEntry, DisconnectResult, ExecuteSyncResult, FilterFacets,
    IngestStats, OnlineRefreshStats, OrphanAction, ScanError, ScanProgress, ScannerSettings,
    SyncPrecheck, VolumeDto,
};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::pdf_preview::{self, PdfPreviewDto};
use crate::state::{AppError, AppState};

struct FsJobGuard<'a>(&'a AppState);

impl Drop for FsJobGuard<'_> {
    fn drop(&mut self) {
        self.0.end_fs_job();
    }
}

fn begin_synchronous_fs_job(
    state: &AppState,
) -> Result<(FsJobGuard<'_>, Arc<std::sync::atomic::AtomicBool>), AppError> {
    let cancel = state.begin_fs_job()?;
    Ok((FsJobGuard(state), cancel))
}

#[tauri::command]
pub fn list_recent_databases(state: State<'_, AppState>) -> Result<Vec<DbListEntry>, AppError> {
    let recent = state.load_recent()?;
    Ok(list_known_databases(&recent))
}

#[tauri::command]
pub fn describe_db(path: String) -> Result<DbListEntry, AppError> {
    Ok(describe_database(PathBuf::from(path).as_path()))
}

#[tauri::command]
pub fn open_database(state: State<'_, AppState>, path: String) -> Result<DbListEntry, AppError> {
    let path = PathBuf::from(path);
    state.open_path(&path)?;
    Ok(describe_database(&path))
}

#[tauri::command]
pub fn create_database(state: State<'_, AppState>, path: String) -> Result<DbListEntry, AppError> {
    let path = PathBuf::from(path);
    if !path.extension().is_some_and(|e| e.eq_ignore_ascii_case("sqlite")) {
        return Err(AppError::Message("файл базы должен иметь расширение .sqlite".into()));
    }
    state.create_path(&path)?;
    Ok(describe_database(&path))
}

#[tauri::command]
pub fn close_database(state: State<'_, AppState>) -> Result<(), AppError> {
    state.close()
}

#[tauri::command]
pub fn current_database(state: State<'_, AppState>) -> Result<Option<DbListEntry>, AppError> {
    match state.current_path()? {
        Some(path) => Ok(Some(describe_database(&path))),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn list_afile_items(
    state: State<'_, AppState>,
    filter: AFileFilter,
) -> Result<Vec<AFileListItem>, AppError> {
    state.with_session(|session| Ok(list_afiles(session.connection(), &filter)?))
}

#[tauri::command]
pub fn get_afile(
    state: State<'_, AppState>,
    uuid: String,
) -> Result<Option<AFileDetail>, AppError> {
    state.with_session(|session| Ok(get_afile_detail(session.connection(), &uuid)?))
}

#[tauri::command]
pub fn get_filter_facets(state: State<'_, AppState>) -> Result<FilterFacets, AppError> {
    state.with_session(|session| Ok(filter_facets(session.connection())?))
}

#[tauri::command]
pub fn get_volumes(state: State<'_, AppState>) -> Result<Vec<VolumeDto>, AppError> {
    state.with_session(|session| Ok(list_volumes(session.connection())?))
}

#[tauri::command]
pub fn update_volume_label(
    state: State<'_, AppState>,
    volume_uuid: String,
    label: Option<String>,
) -> Result<(), AppError> {
    state.with_session(|session| {
        set_volume_label(session.connection(), &volume_uuid, label.as_deref())?;
        Ok(())
    })
}

#[tauri::command]
pub fn update_volume_preview_priority(
    state: State<'_, AppState>,
    volume_uuid: String,
    preview_priority: bool,
) -> Result<(), AppError> {
    state.with_session(|session| {
        set_volume_preview_priority(session.connection(), &volume_uuid, preview_priority)?;
        Ok(())
    })
}

#[tauri::command]
pub fn refresh_volumes_online(state: State<'_, AppState>) -> Result<OnlineRefreshStats, AppError> {
    state.with_session(|session| Ok(refresh_volume_online(session.connection())?))
}

#[tauri::command]
pub fn list_controlled_storages(
    state: State<'_, AppState>,
) -> Result<Vec<ControlledStorageDto>, AppError> {
    state.with_session(|session| Ok(core_list_controlled_storages(session.connection())?))
}

#[tauri::command]
pub fn create_controlled_storage(
    state: State<'_, AppState>,
    name: String,
    volume_uuid: String,
    root_path: String,
    description: Option<String>,
    force_non_empty: bool,
) -> Result<CreateControlledStorageOutcome, AppError> {
    let (_guard, _cancel) = begin_synchronous_fs_job(&state)?;
    state.with_session(|session| {
        Ok(core_create_controlled_storage(
            session.connection(),
            &CreateControlledStorageInput {
                name,
                volume_uuid,
                root_path,
                description,
                force_non_empty,
            },
        )?)
    })
}

#[tauri::command]
pub fn clone_controlled_storage(
    state: State<'_, AppState>,
    source_id: String,
    name: String,
    volume_uuid: String,
    root_path: String,
    description: Option<String>,
    force_non_empty: bool,
) -> Result<CloneControlledStorageOutcome, AppError> {
    let (_guard, _cancel) = begin_synchronous_fs_job(&state)?;
    state.with_session_mut(|session| {
        Ok(core_clone_controlled_storage(
            session.connection_mut(),
            &CloneControlledStorageInput {
                source_id,
                target: CreateControlledStorageInput {
                    name,
                    volume_uuid,
                    root_path,
                    description,
                    force_non_empty,
                },
            },
        )?)
    })
}

#[tauri::command]
pub fn update_controlled_storage(
    state: State<'_, AppState>,
    storage_id: String,
    name: String,
    description: Option<String>,
) -> Result<(), AppError> {
    // Name/description only — no FS / markers required.
    state.with_session(|session| {
        core_update_controlled_storage_meta(
            session.connection(),
            &storage_id,
            &name,
            description.as_deref(),
        )?;
        Ok(())
    })
}

#[tauri::command]
pub fn delete_controlled_storage(
    state: State<'_, AppState>,
    storage_id: String,
) -> Result<(), AppError> {
    // Definition delete is DB-only; disk files are left untouched.
    state.with_session(|session| {
        core_delete_controlled_storage(session.connection(), &storage_id)?;
        Ok(())
    })
}

#[tauri::command]
pub fn connect_afiles_to_storage(
    state: State<'_, AppState>,
    storage_id: String,
    items: Vec<ConnectAFileInput>,
    sync_after: bool,
    force_multi: bool,
) -> Result<ConnectResult, AppError> {
    let (_guard, _cancel) = begin_synchronous_fs_job(&state)?;
    state.with_session_mut(|session| {
        Ok(connect_afiles(session.connection_mut(), &storage_id, &items, sync_after, force_multi)?)
    })
}

#[tauri::command]
pub fn disconnect_afiles_from_storage(
    state: State<'_, AppState>,
    storage_id: String,
    afile_uuids: Vec<String>,
    clean_after: bool,
) -> Result<DisconnectResult, AppError> {
    let (_guard, _cancel) = begin_synchronous_fs_job(&state)?;
    state.with_session_mut(|session| {
        Ok(disconnect_afiles(session.connection_mut(), &storage_id, &afile_uuids, clean_after)?)
    })
}

#[tauri::command]
pub fn precheck_controlled_sync(
    state: State<'_, AppState>,
    storage_id: String,
    check_hashes: bool,
    full_hash_all: bool,
) -> Result<SyncPrecheck, AppError> {
    let (_guard, _cancel) = begin_synchronous_fs_job(&state)?;
    state.with_session(|session| {
        Ok(precheck_sync(session.connection(), &storage_id, check_hashes, full_hash_all)?)
    })
}

#[tauri::command]
pub fn execute_controlled_sync(
    state: State<'_, AppState>,
    storage_id: String,
    conflict_policy: ConflictPolicy,
    move_conflicts_to: Option<String>,
) -> Result<ExecuteSyncResult, AppError> {
    let (_guard, cancel) = begin_synchronous_fs_job(&state)?;
    state.with_session(|session| {
        execute_sync(
            session.connection(),
            &storage_id,
            conflict_policy,
            move_conflicts_to.as_deref().map(std::path::Path::new),
            &cancel,
            None,
        )
        .map_err(|error| AppError::Message(error.to_string()))
    })
}

#[tauri::command]
pub fn list_controlled_orphans(
    state: State<'_, AppState>,
    storage_id: String,
    keep_system_files: bool,
) -> Result<Vec<String>, AppError> {
    let (_guard, _cancel) = begin_synchronous_fs_job(&state)?;
    state.with_session(|session| {
        Ok(list_orphans(session.connection(), &storage_id, keep_system_files)?)
    })
}

#[tauri::command]
pub fn clean_controlled_orphans(
    state: State<'_, AppState>,
    storage_id: String,
    keep_system_files: bool,
    action: OrphanAction,
) -> Result<CleanOrphansResult, AppError> {
    let (_guard, _cancel) = begin_synchronous_fs_job(&state)?;
    state.with_session(|session| {
        Ok(clean_orphans(session.connection(), &storage_id, keep_system_files, &action)?)
    })
}

#[tauri::command]
pub fn update_afile_tags(
    state: State<'_, AppState>,
    uuid: String,
    tags: Vec<String>,
) -> Result<(), AppError> {
    state.with_session(|session| {
        set_afile_tags(session.connection(), &uuid, &tags)?;
        Ok(())
    })
}

#[tauri::command]
pub fn update_afile_name(
    state: State<'_, AppState>,
    uuid: String,
    name: Option<String>,
) -> Result<(), AppError> {
    state.with_session(|session| {
        set_afile_name(session.connection(), &uuid, name.as_deref())?;
        Ok(())
    })
}

#[tauri::command]
pub fn update_afile_description(
    state: State<'_, AppState>,
    uuid: String,
    description: Option<String>,
) -> Result<(), AppError> {
    state.with_session(|session| {
        set_afile_description(session.connection(), &uuid, description.as_deref())?;
        Ok(())
    })
}

#[tauri::command]
pub fn update_afile_user_field(
    state: State<'_, AppState>,
    uuid: String,
    key: String,
    value: Option<String>,
) -> Result<(), AppError> {
    state.with_session(|session| {
        upsert_afile_user_field(session.connection(), &uuid, &key, value.as_deref())?;
        Ok(())
    })
}

#[tauri::command]
pub fn update_afile_user_dt_field(
    state: State<'_, AppState>,
    uuid: String,
    key: String,
    value: Option<i64>,
) -> Result<(), AppError> {
    state.with_session(|session| {
        upsert_afile_user_dt_field(session.connection(), &uuid, &key, value)?;
        Ok(())
    })
}

/// Import ScanRecord JSONL into the open DB (fixture / offline import).
#[tauri::command]
pub fn ingest_jsonl_file(
    state: State<'_, AppState>,
    path: String,
) -> Result<IngestStats, AppError> {
    let file = std::fs::File::open(&path).map_err(|e| AppError::Message(e.to_string()))?;
    let reader = std::io::BufReader::new(file);
    state.with_session_mut(|session| Ok(ingest_jsonl(session.connection_mut(), reader)?))
}

/// Start in-process scan of `root` into the open DB. Progress via `scan-progress` events.
#[tauri::command]
pub fn start_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    root: String,
) -> Result<(), AppError> {
    let root = PathBuf::from(root);
    if !root.is_dir() {
        return Err(AppError::Message(format!(
            "корень скана не является каталогом: {}",
            root.display()
        )));
    }
    let _ = state.current_path()?.ok_or(AppError::NoSession)?;
    let (cancel, skip) = state.begin_scan()?;

    let config = state
        .with_session(|session| Ok(load_scanner_config(session.connection())?))
        .map_err(|e| AppError::Message(e.to_string()))?;

    let app_for_thread = app.clone();
    std::thread::Builder::new()
        .name("n44-scan".into())
        .spawn(move || {
            let result = scan_worker(app_for_thread.clone(), root, cancel, skip, config);
            if let Some(st) = app_for_thread.try_state::<AppState>() {
                st.end_scan();
            }
            match result {
                Ok(stats) => {
                    let _ = app_for_thread.emit(
                        "scan-finished",
                        ScanProgress {
                            processed: stats.records_seen,
                            skipped_walk: 0,
                            skipped_user: 0,
                            current_path: String::new(),
                            status: n44_core::ScanStatus::Done,
                            stats,
                        },
                    );
                }
                Err(AppError::Scan(ScanError::Cancelled)) => {}
                Err(e) => {
                    let _ = app_for_thread.emit("scan-error", e.to_string());
                }
            }
        })
        .map_err(|e| AppError::Message(format!("не удалось запустить поток скана: {e}")))?;

    Ok(())
}

fn scan_worker(
    app: AppHandle,
    root: PathBuf,
    cancel: Arc<std::sync::atomic::AtomicBool>,
    skip: Arc<std::sync::atomic::AtomicBool>,
    config: n44_core::ScannerConfig,
) -> Result<IngestStats, AppError> {
    let state = app.state::<AppState>();
    let app_progress = app.clone();

    let mut last_emit = std::time::Instant::now();
    let mut last_path = String::new();
    let mut last_skipped_user = 0u64;
    run_scan_with(
        &root,
        &config,
        &cancel,
        &skip,
        |record, stats| {
            state
                .with_session_mut(|session| {
                    ingest_record_counted(session.connection_mut(), record, stats)?;
                    Ok(())
                })
                .map_err(|e| ScanError::Message(e.to_string()))
        },
        |progress| {
            let terminal = matches!(
                progress.status,
                n44_core::ScanStatus::Done | n44_core::ScanStatus::Cancelled
            );
            let path_changed = progress.current_path != last_path;
            if path_changed {
                last_path = progress.current_path.clone();
            }
            let skip_changed = progress.skipped_user != last_skipped_user;
            if skip_changed {
                last_skipped_user = progress.skipped_user;
            }
            // New current file / manual skip → emit immediately for UI.
            if terminal
                || path_changed
                || skip_changed
                || last_emit.elapsed() >= std::time::Duration::from_millis(250)
            {
                let _ = app_progress.emit("scan-progress", progress);
                last_emit = std::time::Instant::now();
            }
        },
    )
    .map_err(AppError::from)
}

#[tauri::command]
pub fn cancel_scan(state: State<'_, AppState>) -> Result<(), AppError> {
    state.request_cancel_scan()
}

#[tauri::command]
pub fn skip_scan_file(state: State<'_, AppState>) -> Result<(), AppError> {
    state.request_skip_scan_file()
}

#[tauri::command]
pub fn is_scan_running(state: State<'_, AppState>) -> bool {
    state.is_scanning()
}

#[tauri::command]
pub fn is_fs_job_running(state: State<'_, AppState>) -> bool {
    state.is_fs_job_running()
}

#[tauri::command]
pub fn get_scanner_settings(state: State<'_, AppState>) -> Result<ScannerSettings, AppError> {
    state.with_session(|session| Ok(n44_core::get_scanner_settings(session.connection())?))
}

#[tauri::command]
pub fn set_scanner_settings(
    state: State<'_, AppState>,
    settings: ScannerSettings,
) -> Result<(), AppError> {
    state.with_session(|session| {
        n44_core::set_scanner_settings(session.connection(), &settings)?;
        Ok(())
    })
}

#[tauri::command]
pub fn reset_scanner_settings(state: State<'_, AppState>) -> Result<ScannerSettings, AppError> {
    state.with_session(|session| Ok(n44_core::reset_scanner_settings(session.connection())?))
}

#[tauri::command]
pub fn export_scanner_settings(state: State<'_, AppState>, path: String) -> Result<(), AppError> {
    state.with_session(|session| {
        export_scanner_settings_to_file(session.connection(), PathBuf::from(path).as_path())?;
        Ok(())
    })
}

#[tauri::command]
pub fn import_scanner_settings(
    state: State<'_, AppState>,
    path: String,
) -> Result<ScannerSettings, AppError> {
    state.with_session(|session| {
        Ok(import_scanner_settings_from_file(session.connection(), PathBuf::from(path).as_path())?)
    })
}

/// Live PDF → Markdown. `full == false` → first 10 text pages; `full == true` → entire doc.
/// No cache. Runs off the main thread so large PDFs do not freeze the UI.
#[tauri::command]
pub async fn preview_pdf_markdown(path: String, full: bool) -> Result<PdfPreviewDto, AppError> {
    let path = PathBuf::from(path);
    tauri::async_runtime::spawn_blocking(move || pdf_preview::preview_pdf_markdown(&path, full))
        .await
        .map_err(|err| AppError::Message(format!("ошибка извлечения PDF: {err}")))?
}
