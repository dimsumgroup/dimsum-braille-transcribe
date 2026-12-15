//! 點心點譯工具（Dimsum Braille Transcribe）Tauri v2 Desktop Backend

pub mod menu;
pub mod printer;
pub mod storage;
pub mod updater;

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Mutex};
use tauri::{AppHandle, Manager, State, WindowEvent};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_opener::OpenerExt;

use printer::PrinterInfo;
use updater::DesktopAppUpdateInfo;

#[derive(Default)]
struct StartupFileState {
    pending_path: Mutex<Option<PathBuf>>,
}

#[derive(Default)]
struct AppCloseState {
    has_unsaved: AtomicBool,
    allow_close: AtomicBool,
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

fn is_supported_doc_path(p: &Path) -> bool {
    p.exists()
        && matches!(
            p.extension()
                .and_then(|s| s.to_str())
                .map(|s| s.to_ascii_lowercase())
                .as_deref(),
            Some("bxb" | "brt" | "brf" | "brl" | "docx" | "rtf" | "txt" | "tex" | "md" | "markdown")
        )
}

/// Async non-blocking Open File dialog (runs off the main Win32 UI thread so NVDA/JAWS/VoiceOver
/// stay immediately responsive and never freeze while the OS dialog initializes).
#[tauri::command]
async fn open_document_file(app: AppHandle) -> Result<Option<OpenedFilePayload>, String> {
    let mut builder = app
        .dialog()
        .file()
        .set_title("開啟點字或文字檔案")
        .add_filter(
            "點字及文字檔案",
            &[
                "bxb", "brt", "brf", "brl", "docx", "rtf", "txt", "tex", "md", "markdown",
            ],
        )
        .add_filter("點心點譯專案檔 (*.bxb)", &["bxb"])
        .add_filter("點字檔案 (*.brt)", &["brt"])
        .add_filter("已排版點字 (*.brf)", &["brf"])
        .add_filter("未排版點字 (*.brl)", &["brl"])
        .add_filter(
            "文字與文件 (*.docx;*.rtf;*.tex;*.md;*.markdown;*.txt)",
            &["docx", "rtf", "tex", "md", "markdown", "txt"],
        );

    if let Some(win) = app.get_webview_window("main") {
        builder = builder.set_parent(&win);
    }

    let (tx, rx) = mpsc::channel();
    builder.pick_file(move |picked| {
        let _ = tx.send(picked);
    });

    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .map_err(|e| format!("開啟檔案對話框失敗：{}", e))?;

    let Some(file_path) = picked else {
        return Ok(None);
    };

    let path = file_path_to_pathbuf(file_path)?;
    let data = tauri::async_runtime::spawn_blocking({
        let p = path.clone();
        move || fs::read(&p)
    })
    .await
    .map_err(|e| format!("讀取檔案執行緒錯誤：{}", e))?
    .map_err(|e| format!("讀取檔案失敗：{}", e))?;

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
async fn open_insert_file(app: tauri::AppHandle) -> Result<Option<OpenedFilePayload>, String> {
    let mut builder = app
        .dialog()
        .file()
        .set_title("選擇要插入的點字或文字檔案")
        .add_filter(
            "可插入的檔案（不含 .brt）",
            &[
                "bxb", "docx", "rtf", "tex", "md", "markdown", "brf", "brl", "txt",
            ],
        )
        .add_filter("點心點譯專案檔 (*.bxb)", &["bxb"])
        .add_filter(
            "文字與文件 (*.docx;*.rtf;*.tex;*.md;*.markdown;*.txt)",
            &["docx", "rtf", "tex", "md", "markdown", "txt"],
        )
        .add_filter("點字檔案 (*.brf;*.brl)", &["brf", "brl"]);

    if let Some(win) = app.get_webview_window("main") {
        builder = builder.set_parent(&win);
    }

    let (tx, rx) = mpsc::channel();
    builder.pick_file(move |picked| {
        let _ = tx.send(picked);
    });

    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .map_err(|e| format!("開啟插入檔案對話框失敗：{}", e))?;

    let Some(file_path) = picked else {
        return Ok(None);
    };

    let path = file_path_to_pathbuf(file_path)?;
    let data = tauri::async_runtime::spawn_blocking({
        let p = path.clone();
        move || fs::read(&p)
    })
    .await
    .map_err(|e| format!("讀取檔案執行緒錯誤：{}", e))?
    .map_err(|e| format!("讀取檔案失敗：{}", e))?;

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

fn ensure_single_extension(mut path: PathBuf, extensions: &[String]) -> PathBuf {
    if extensions.len() == 1 {
        let expected = extensions[0].trim_start_matches('.').to_ascii_lowercase();
        if !expected.is_empty() {
            let current_ext = path
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| s.to_ascii_lowercase());
            if current_ext.as_deref() != Some(expected.as_str()) {
                let mut os_name = path.into_os_string();
                os_name.push(".");
                os_name.push(&expected);
                path = PathBuf::from(os_name);
            }
        }
    }
    path
}

/// Async non-blocking Save File dialog (runs off the main Win32 UI thread so NVDA/JAWS/VoiceOver
/// announce the Save dialog immediately without going mute).
#[tauri::command]
async fn save_binary_file(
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

    if let Some(win) = app.get_webview_window("main") {
        builder = builder.set_parent(&win);
    }

    let (tx, rx) = mpsc::channel();
    builder.save_file(move |saved_path| {
        let _ = tx.send(saved_path);
    });

    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .map_err(|e| format!("開啟儲存對話框失敗：{}", e))?;

    let Some(file_path) = picked else {
        return Ok(None);
    };

    let path = ensure_single_extension(file_path_to_pathbuf(file_path)?, &extensions);
    tauri::async_runtime::spawn_blocking({
        let p = path.clone();
        move || fs::write(&p, &data)
    })
    .await
    .map_err(|e| format!("儲存檔案執行緒錯誤：{}", e))?
    .map_err(|e| format!("儲存檔案失敗：{}", e))?;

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
        return Err("快速儲存僅允許寫入 .bxb 專案檔（.brt 必須另存為 .bxb）".to_string());
    }
    fs::write(&target, &data).map_err(|e| format!("寫入 .bxb 檔案失敗：{}", e))
}

#[tauri::command]
fn set_unsaved_changes(dirty: bool, state: State<'_, AppCloseState>) {
    state.has_unsaved.store(dirty, Ordering::SeqCst);
}

#[tauri::command]
fn force_close_app(app: AppHandle, state: State<'_, AppCloseState>) {
    state.has_unsaved.store(false, Ordering::SeqCst);
    state.allow_close.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[tauri::command]
async fn list_printers() -> Result<Vec<PrinterInfo>, String> {
    tauri::async_runtime::spawn_blocking(printer::list_printers)
        .await
        .map_err(|e| format!("查詢打印機執行緒錯誤：{}", e))?
}

#[tauri::command]
async fn print_raw_braille(
    printer_name: String,
    job_name: String,
    data: Vec<u8>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        printer::print_raw_braille(&printer_name, &job_name, &data)
    })
    .await
    .map_err(|e| format!("列印執行緒錯誤：{}", e))?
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
fn reset_cached_table(app: AppHandle, key: String, keep_backup: Option<bool>) -> Result<(), String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("無法取得應用程式資料目錄：{}", e))?;
    storage::reset_single_cached_table_in(&base, &key, keep_backup.unwrap_or(true))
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

#[tauri::command]
fn set_update_available_badge(app: AppHandle, available: bool) {
    menu::set_updates_menu_badge(&app, available);
}

fn find_startup_file_from_args() -> Option<PathBuf> {
    std::env::args_os()
        .skip(1)
        .map(PathBuf::from)
        .find(|p| is_supported_doc_path(p))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_state = StartupFileState {
        pending_path: Mutex::new(find_startup_file_from_args()),
    };

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(startup_state)
        .manage(AppCloseState::default())
        .menu(|handle| menu::build_native_menu(handle))
        .on_menu_event(|app, event| {
            menu::dispatch_menu_event(app, event.id().as_ref());
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let close_state = window.state::<AppCloseState>();
                if close_state.has_unsaved.load(Ordering::SeqCst)
                    && !close_state.allow_close.load(Ordering::SeqCst)
                {
                    api.prevent_close();
                    if let Some(webview_win) = window.app_handle().get_webview_window(window.label())
                    {
                        let _ = webview_win.eval(
                            "if (typeof window.__dimsumRequestClose === 'function') { window.__dimsumRequestClose(); }",
                        );
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_document_file,
            open_insert_file,
            take_startup_file,
            save_binary_file,
            write_binary_path,
            set_unsaved_changes,
            force_close_app,
            list_printers,
            print_raw_braille,
            read_cached_table,
            write_cached_table,
            reset_cached_table,
            reset_cached_tables,
            check_app_update,
            install_app_update,
            open_external_url,
            open_native_menu,
            set_update_available_badge,
        ])
        .build(tauri::generate_context!())
        .expect("建立點心點譯工具桌面版時發生錯誤");

    app.run(|_app_handle, _event| {
        #[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]
        if let tauri::RunEvent::Opened { urls } = _event {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    if is_supported_doc_path(&path) {
                        if let Ok(mut guard) = _app_handle.state::<StartupFileState>().pending_path.lock() {
                            *guard = Some(path);
                        }
                        if let Some(win) = _app_handle.get_webview_window("main") {
                            let _ = win.eval(
                                "if (typeof window.__dimsumOpenPendingFile === 'function') { window.__dimsumOpenPendingFile(); }",
                            );
                        }
                        break;
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appends_single_extension_when_missing_or_dotted() {
        let exts = vec!["bxb".to_string()];
        assert_eq!(
            ensure_single_extension(PathBuf::from("會議記錄"), &exts),
            PathBuf::from("會議記錄.bxb")
        );
        assert_eq!(
            ensure_single_extension(PathBuf::from("2026.12.會議"), &exts),
            PathBuf::from("2026.12.會議.bxb")
        );
        assert_eq!(
            ensure_single_extension(PathBuf::from("會議記錄.bxb"), &exts),
            PathBuf::from("會議記錄.bxb")
        );
        assert_eq!(
            ensure_single_extension(PathBuf::from("會議記錄.BXB"), &exts),
            PathBuf::from("會議記錄.BXB")
        );
    }
}
