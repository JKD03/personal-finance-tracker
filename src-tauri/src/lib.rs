//! finance_tracker desktop shell. The window, local SQLite storage and backups.
//! No network access, no telemetry, no background services: when the window closes the
//! database connection is released and the process exits.

mod store;

use serde::Serialize;
use serde_json::{Map, Value};
use std::path::PathBuf;
use store::{AuthStatus, BackupInfo, ExecResult, Statement, Store};
use tauri::{Manager, RunEvent, State};

type R<T> = Result<T, String>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    name: &'static str,
    version: &'static str,
    data_dir: String,
    db_path: String,
    backups_dir: String,
    exports_dir: String,
    db_size: u64,
}

#[tauri::command]
fn app_info(store: State<Store>) -> AppInfo {
    AppInfo {
        name: "finance_tracker",
        version: env!("CARGO_PKG_VERSION"),
        data_dir: store.paths.root.to_string_lossy().into(),
        db_path: store.paths.db.to_string_lossy().into(),
        backups_dir: store.paths.backups.to_string_lossy().into(),
        exports_dir: store.paths.exports.to_string_lossy().into(),
        db_size: store.db_size(),
    }
}

#[tauri::command]
fn auth_status(store: State<Store>) -> R<AuthStatus> {
    store.auth_status()
}

#[tauri::command]
fn auth_unlock(store: State<Store>, password: String) -> R<bool> {
    store.unlock(&password)
}

#[tauri::command]
fn auth_lock(store: State<Store>) -> R<()> {
    store.lock()
}

#[tauri::command]
fn auth_set_name(store: State<Store>, name: String) -> R<()> {
    store.set_name(&name)
}

#[tauri::command]
fn auth_set_password(store: State<Store>, current: String, new: Option<String>) -> R<()> {
    store.set_password(&current, new.as_deref())
}

#[tauri::command]
fn db_select(store: State<Store>, sql: String, params: Vec<Value>) -> R<Vec<Map<String, Value>>> {
    store.guard()?;
    store.select(&sql, &params)
}

#[tauri::command]
fn db_execute(store: State<Store>, sql: String, params: Vec<Value>) -> R<ExecResult> {
    store.guard()?;
    store.execute(&sql, &params)
}

#[tauri::command]
fn db_batch(store: State<Store>, statements: Vec<Statement>) -> R<()> {
    store.guard()?;
    store.batch(&statements)
}

#[tauri::command]
fn settings_read(store: State<Store>) -> R<Value> {
    store.settings_read()
}

#[tauri::command]
fn settings_write(store: State<Store>, settings: Value) -> R<()> {
    store.guard()?;
    store.settings_write(&settings)
}

#[tauri::command]
fn backup_create(store: State<Store>, reason: String, automatic: bool, retention: usize) -> R<BackupInfo> {
    store.guard()?;
    store.backup_create(&reason, automatic, retention)
}

#[tauri::command]
fn backup_list(store: State<Store>) -> R<Vec<BackupInfo>> {
    store.guard()?;
    store.backup_list()
}

#[tauri::command]
fn backup_delete(store: State<Store>, name: String) -> R<()> {
    store.guard()?;
    store.backup_delete(&name)
}

#[tauri::command]
fn backup_restore(store: State<Store>, name: String, retention: usize) -> R<BackupInfo> {
    store.guard()?;
    store.restore_backup(&name, retention)
}

#[tauri::command]
fn backup_restore_bytes(store: State<Store>, bytes: Vec<u8>, retention: usize) -> R<BackupInfo> {
    store.guard()?;
    store.restore_from_bytes(&bytes, retention)
}

#[tauri::command]
fn export_save(store: State<Store>, filename: String, bytes: Vec<u8>) -> R<String> {
    store.guard()?;
    store.export_save(&filename, &bytes)
}

/// Opens Explorer at a file or folder — only inside finance_tracker's own data directory.
#[tauri::command]
fn reveal_path(store: State<Store>, path: String) -> R<()> {
    store.guard()?;
    let p = PathBuf::from(&path);
    let canon_root = store.paths.root.canonicalize().map_err(|e| e.to_string())?;
    let canon = p.canonicalize().map_err(|e| e.to_string())?;
    if !canon.starts_with(&canon_root) {
        return Err("Only finance_tracker folders can be opened.".into());
    }
    #[cfg(target_os = "windows")]
    {
        let arg = if canon.is_dir() { canon.to_string_lossy().trim_start_matches(r"\\?\").to_string() } else { format!("/select,{}", canon.to_string_lossy().trim_start_matches(r"\\?\")) };
        std::process::Command::new("explorer").arg(arg).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn data_root(app: &tauri::App) -> PathBuf {
    if let Ok(dir) = std::env::var("FINANCE_TRACKER_DATA_DIR") {
        return PathBuf::from(dir);
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        return PathBuf::from(local).join("finance_tracker");
    }
    app.path().local_data_dir().map(|d| d.join("finance_tracker")).unwrap_or_else(|_| PathBuf::from("finance_tracker"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let root = data_root(app);
            let store = Store::open(root).map_err(|e| Box::<dyn std::error::Error>::from(e))?;
            app.manage(store);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            auth_status,
            auth_unlock,
            auth_lock,
            auth_set_name,
            auth_set_password,
            db_select,
            db_execute,
            db_batch,
            settings_read,
            settings_write,
            backup_create,
            backup_list,
            backup_delete,
            backup_restore,
            backup_restore_bytes,
            export_save,
            reveal_path
        ])
        .build(tauri::generate_context!())
        .expect("failed to start finance_tracker");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(store) = handle.try_state::<Store>() {
                store.close();
            }
        }
    });
}
