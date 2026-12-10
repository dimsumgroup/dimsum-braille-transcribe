//! 點心點譯工具（Dimsum Braille Translator）Tauri v2 Desktop Backend

pub mod menu;
pub mod printer;
pub mod storage;
pub mod updater;

use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_opener::OpenerExt;

use printer::PrinterInfo;
use updater::DesktopAppUpdateInfo;

#[derive(Default)]
struct StartupFileState {
    pending_path: Mutex<Option<PathBuf>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenedFilePayload {
    name: String,
    path: String,
    data: Vec<u8>,
}

fn file_path_to_pathbuf(fp: FilePath) -> Result<PathBuf, String> {
    fp.into_path()
        .map_err(|_| "僅支援讀取或儲存本機檔案系統路徑".to_string())
}

#[tauri::command]
fn open_document_file(app: AppHandle) -> Result<Option<OpenedFilePayload>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("開啟點字或文字檔案")
        .add_filter(
            "點字及文字檔案",
            &["bxb", "brt", "brf", "brl", "docx", "rtf", "txt"],
        )
        .add_filter("點心點譯專案檔 (*.bxb)", &["bxb"])
        .add_filter("亮點舊版專案檔 (*.brt)", &["brt"])
        .add_filter("格式化點字 (*.brf)", &["brf"])
        .add_filter("Unicode 點字 (*.brl)", &["brl"])
        .add_filter("文字與文件 (*.docx;*.rtf;*.txt)", &["docx", "rtf", "txt"])
        .blocking_pick_file();

    let Some(file_path) = picked else {
        return Ok(None);
    };

    let path = file_path_to_pathbuf(file_path)?;
    let data = fs::read(&path).map_err(|e| format!("讀取檔案失敗：{}", e))?;
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("document")
        .to_string();

    Ok(Some(OpenedFilePayload {
        name,
        path: path.to_string_lossy().into_owned(),
        data,
    }))
}

#[tauri::command]
fn take_startup_file(state: State<'_, StartupFileState>) -> Result<Option<OpenedFilePayload>, String> {
    let mut guard = state
        .pending_path
        .lock()
        .map_err(|_| "無法讀取啟動檔案狀態".to_string())?;
    let Some(path) = guard.take() else {
        return Ok(None);
    };
    if !path.exists() {
        return Ok(None);
    }
    let data = fs::read(&path).map_err(|e| format!("讀取啟動檔案失敗：{}", e))?;
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("document")
        .to_string();
    Ok(Some(OpenedFilePayload {
        name,
        path: path.to_string_lossy().into_owned(),
        data,
    }))
}

#[tauri::command]
fn save_binary_file(
    app: AppHandle,
    default_name: String,
    filter_name: String,
    extensions: Vec<String>,
    data: Vec<u8>,
) -> Result<Option<String>, String> {
    let ext_refs: Vec<&str> = extensions.iter().map(|s| s.as_str()).collect();
    let mut builder = app
        .dialog()
        .file()
        .set_title("儲存檔案")
        .set_file_name(&default_name);

    if !ext_refs.is_empty() {
        builder = builder.add_filter(&filter_name, &ext_refs);
    }

    let Some(file_path) = builder.blocking_save_file() else {
        return Ok(None);
    };

    let path = file_path_to_pathbuf(file_path)?;
    fs::write(&path, &data).map_err(|e| format!("儲存檔案失敗：{}", e))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
fn write_binary_path(path: String, data: Vec<u8>) -> Result<(), String> {
    let target = PathBuf::from(path.trim());
    if target.as_os_str().is_empty() {
        return Err("目標路徑無效".to_string());
    }
    let ext = target
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ext != "bxb" {
        return Err("快速儲存僅允許寫入 .bxb 專案檔（舊版 .brt 必須另存為 .bxb）".to_string());
    }
    fs::write(&target, &data).map_err(|e| format!("寫入 .bxb 檔案失敗：{}", e))
}

#[tauri::command]
fn list_printers() -> Result<Vec<PrinterInfo>, String> {
    printer::list_printers()
}

#[tauri::command]
fn print_raw_braille(printer_name: String, job_name: String, data: Vec<u8>) -> Result<(), String> {
    printer::print_raw_braille(&printer_name, &job_name, &data)
}

#[tauri::command]
fn read_cached_table(app: AppHandle, key: String) -> Result<Option<Vec<u8>>, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("無法取得應用程式資料目錄：{}", e))?;
    storage::read_cached_table_in(&base, &key)
}

#[tauri::command]
fn write_cached_table(
    app: AppHandle,
    key: String,
    version: String,
    data: Vec<u8>,
) -> Result<(), String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("無法取得應用程式資料目錄：{}", e))?;
    storage::write_cached_table_in(&base, &key, &version, &data)
}

#[tauri::command]
fn reset_cached_tables(app: AppHandle) -> Result<(), String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("無法取得應用程式資料目錄：{}", e))?;
    storage::reset_cached_tables_in(&base)
}

#[tauri::command]
async fn check_app_update() -> Result<DesktopAppUpdateInfo, String> {
    updater::check_latest_release(env!("CARGO_PKG_VERSION")).await
}

#[tauri::command]
async fn install_app_update(app: AppHandle) -> Result<(), String> {
    let info = updater::check_latest_release(env!("CARGO_PKG_VERSION")).await?;
    let target_url = info
        .download_url
        .unwrap_or_else(|| updater::RELEASES_PAGE_URL.to_string());
    app.opener()
        .open_url(&target_url, None::<&str>)
        .map_err(|e| format!("無法開啟下載頁面：{}", e))?;
    Ok(())
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return Err("僅允許開啟安全的 https:// 外部網址".to_string());
    }
    app.opener()
        .open_url(trimmed, None::<&str>)
        .map_err(|e| format!("無法開啟外部連結：{}", e))
}

#[tauri::command]
fn open_native_menu(app: AppHandle, mnemonic: Option<String>) -> Result<(), String> {
    let ch = mnemonic.and_then(|s| s.chars().next());
    menu::open_native_menu(&app, ch)
}

fn find_startup_file_from_args() -> Option<PathBuf> {
    std::env::args_os()
        .skip(1)
        .map(PathBuf::from)
        .find(|p| {
            p.exists()
                && matches!(
                    p.extension().and_then(|s| s.to_str()).map(|s| s.to_ascii_lowercase()).as_deref(),
                    Some("bxb" | "brt" | "brf" | "brl" | "docx" | "rtf" | "txt")
                )
        })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_state = StartupFileState {
        pending_path: Mutex::new(find_startup_file_from_args()),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(startup_state)
        .menu(|handle| menu::build_native_menu(handle))
        .on_menu_event(|app, event| {
            menu::dispatch_menu_event(app, event.id().as_ref());
        })
        .invoke_handler(tauri::generate_handler![
            open_document_file,
            take_startup_file,
            save_binary_file,
            write_binary_path,
            list_printers,
            print_raw_braille,
            read_cached_table,
            write_cached_table,
            reset_cached_tables,
            check_app_update,
            install_app_update,
            open_external_url,
            open_native_menu,
        ])
        .run(tauri::generate_context!())
        .expect("啟動點心點譯工具桌面版時發生錯誤");
}
