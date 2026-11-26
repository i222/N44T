mod commands;
mod pdf_preview;
mod state;

use std::fs;

use tauri::Manager;

use crate::state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let config_dir = app.path().app_config_dir().expect("app config dir").join("n44");
            fs::create_dir_all(&config_dir)?;
            app.manage(AppState::new(config_dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_recent_databases,
            commands::describe_db,
            commands::open_database,
            commands::create_database,
            commands::close_database,
            commands::current_database,
            commands::list_afile_items,
            commands::get_afile,
            commands::get_filter_facets,
            commands::get_volumes,
            commands::update_volume_label,
            commands::update_volume_preview_priority,
            commands::refresh_volumes_online,
            commands::list_controlled_storages,
            commands::create_controlled_storage,
            commands::clone_controlled_storage,
            commands::update_controlled_storage,
            commands::delete_controlled_storage,
            commands::connect_afiles_to_storage,
            commands::disconnect_afiles_from_storage,
            commands::precheck_controlled_sync,
            commands::execute_controlled_sync,
            commands::list_controlled_orphans,
            commands::clean_controlled_orphans,
            commands::update_afile_tags,
            commands::update_afile_name,
            commands::update_afile_description,
            commands::update_afile_user_field,
            commands::update_afile_user_dt_field,
            commands::ingest_jsonl_file,
            commands::start_scan,
            commands::cancel_scan,
            commands::skip_scan_file,
            commands::is_scan_running,
            commands::is_fs_job_running,
            commands::get_scanner_settings,
            commands::set_scanner_settings,
            commands::reset_scanner_settings,
            commands::export_scanner_settings,
            commands::import_scanner_settings,
            commands::preview_pdf_markdown,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
