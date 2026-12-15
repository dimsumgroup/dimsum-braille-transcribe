//! Native OS Menu Bar for Windows (Win32) & macOS (AppKit)
//!
//! Provides authentic OS-level menu accessibility for NVDA, JAWS, and VoiceOver:
//! - Windows: Native Win32 mnemonics `Alt+F` (檔案), `Alt+E` (編輯), `Alt+T` (翻譯),
//!   `Alt+O` (格式), `Alt+V` (工具與檢視), `Alt+H` (說明) and `F10` / `Alt`.
//! - macOS: Native top-of-screen Menu Bar (`VO+M`), plus standard App/Edit clipboard items
//!   so `Cmd+C / V / X / A` work natively in WKWebView.

use tauri::menu::{Menu, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Manager, Runtime};

fn m<R: Runtime>(
    app: &AppHandle<R>,
    id: &str,
    text: &str,
    accel: Option<&str>,
) -> tauri::Result<tauri::menu::MenuItem<R>> {
    let mut b = MenuItemBuilder::with_id(id, text);
    if let Some(a) = accel {
        b = b.accelerator(a);
    }
    b.build(app)
}

pub fn build_native_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    #[cfg(target_os = "windows")]
    let (lbl_file, lbl_edit, lbl_trans, lbl_fmt, lbl_view, lbl_help) = (
        "檔案(&F)",
        "編輯(&E)",
        "翻譯(&T)",
        "格式(&O)",
        "工具與檢視(&V)",
        "說明(&H)",
    );

    #[cfg(not(target_os = "windows"))]
    let (lbl_file, lbl_edit, lbl_trans, lbl_fmt, lbl_view, lbl_help) = (
        "檔案",
        "編輯",
        "翻譯",
        "格式",
        "工具與檢視",
        "說明",
    );

    // 1. 檔案 (File)
    let file_menu = SubmenuBuilder::new(app, lbl_file)
        .item(&m(app, "file:new", "開新檔案 (.bxb)", Some("CmdOrCtrl+N"))?)
        .item(&m(
            app,
            "file:open",
            "開啟檔案 (.bxb / .brt / .brf / .docx / .rtf / .tex / .md / .txt)…",
            Some("CmdOrCtrl+O"),
        )?)
        .item(&m(
            app,
            "file:insert",
            "插入檔案 (.bxb / .docx / .rtf / .tex / .md / .brf / .brl / .txt)…",
            Some("CmdOrCtrl+I"),
        )?)
        .separator()
        .item(&m(app, "file:save", "儲存 .bxb 專案檔", Some("CmdOrCtrl+S"))?)
        .item(&m(
            app,
            "file:save-as",
            "另存新 .bxb 專案檔…",
            Some("CmdOrCtrl+Shift+S"),
        )?)
        .separator()
        .item(&m(app, "file:export-braille", "匯出點字檔…", None)?)
        .item(&m(app, "file:export-txt", "匯出印刷字檔 (.txt)…", None)?)
        .separator()
        .item(&m(
            app,
            "file:print",
            "列印預覽與點字列印 (RAW / .brf)…",
            Some("CmdOrCtrl+P"),
        )?)
        .separator()
        .item(&m(app, "file:quit", "結束點心點譯工具", Some("CmdOrCtrl+Q"))?)
        .build()?;

    // 2. 編輯 (Edit) — includes PredefinedMenuItem clipboard for native Windows/macOS editing
    let edit_menu = SubmenuBuilder::new(app, lbl_edit)
        .item(&m(app, "edit:undo", "復原", Some("CmdOrCtrl+Z"))?)
        .item(&m(app, "edit:redo", "重做", Some("CmdOrCtrl+Y"))?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, Some("剪下"))?)
        .item(&PredefinedMenuItem::copy(app, Some("複製"))?)
        .item(&PredefinedMenuItem::paste(app, Some("貼上"))?)
        .item(&PredefinedMenuItem::select_all(app, Some("全選"))?)
        .separator()
        .item(&m(app, "edit:find", "尋找…", Some("CmdOrCtrl+F"))?)
        .item(&m(app, "edit:replace", "取代…", Some("CmdOrCtrl+H"))?)
        .item(&m(app, "edit:goto", "跳至指定頁、行、欄…", Some("CmdOrCtrl+G"))?)
        .separator()
        .item(&m(app, "edit:switch-pane", "切換點字區 / 文字區 (F6)", None)?)
        .build()?;

    // 3. 翻譯 (Translate & Braille Modes)
    let trans_menu = SubmenuBuilder::new(app, lbl_trans)
        .item(&m(app, "trans:auto", "自動重新翻譯整份文件 (F11)", None)?)
        .item(&m(app, "trans:manual", "手動翻譯 / 切換多音詞候選 (Shift+F11)…", None)?)
        .item(&m(app, "trans:lock", "鎖定 / 解鎖目前詞元翻譯 (F12)", None)?)
        .item(&m(app, "trans:custom-dict", "管理自訂詞庫…", Some("CmdOrCtrl+F11"))?)
        .item(&m(
            app,
            "trans:math-symbols",
            "插入數學符號與公式（UEB）…",
            Some("CmdOrCtrl+Shift+M"),
        )?)
        .separator()
        .item(&m(app, "mode:C", "廣東話點字模式 (Alt+4)", None)?)
        .item(&m(app, "mode:ueb-g2", "二級統一英文點字模式 UEB Grade 2", None)?)
        .item(&m(app, "mode:ueb-g1", "一級統一英文點字模式 UEB Grade 1", None)?)
        .item(&m(app, "mode:us-g2", "二級美國英文點字模式 US Grade 2 (Alt+2)", None)?)
        .item(&m(app, "mode:us-g1", "一級美國英文點字模式 US Grade 1 (Alt+1)", None)?)
        .item(&m(app, "mode:comp6", "電腦點字模式 6 點 (Alt+3)", None)?)
        .item(&m(app, "mode:comp8", "電腦點字模式 8 點", None)?)
        .separator()
        .item(&m(app, "mode:math-exam", "開關數學試卷（算式優先）模式 (Alt+5)", None)?)
        .item(&m(app, "mode:perkins", "開關 Perkins 六鍵輸入模式 (Alt+6)", None)?)
        .item(&m(app, "mode:halfwidth", "開關自動全形轉半形 (Alt+0)", None)?)
        .build()?;

    // 4. 格式 (Format)
    let fmt_menu = SubmenuBuilder::new(app, lbl_fmt)
        .item(&m(app, "fmt:left", "段落靠左對齊", Some("CmdOrCtrl+L"))?)
        .item(&m(app, "fmt:center", "段落置中對齊", Some("CmdOrCtrl+E"))?)
        .item(&m(app, "fmt:right", "段落靠右對齊", Some("CmdOrCtrl+R"))?)
        .separator()
        .item(&m(app, "fmt:indent-inc", "增加首行縮排 (F8)", None)?)
        .item(&m(app, "fmt:indent-dec", "減少首行縮排 (Shift+F8)", None)?)
        .item(&m(app, "fmt:hang-inc", "增加段點（懸掛）縮排 (F7)", None)?)
        .item(&m(app, "fmt:hang-dec", "減少段點（懸掛）縮排 (Shift+F7)", None)?)
        .separator()
        .item(&m(app, "fmt:page-break", "插入 / 取消段前分頁 (Ctrl+Enter)", None)?)
        .separator()
        .item(&m(app, "fmt:layout", "點字頁面與排版設定 (40×26)…", None)?)
        .build()?;

    // 5. 工具與檢視 (Tools & View)
    let view_menu = SubmenuBuilder::new(app, lbl_view)
        .item(&m(app, "view:ascii", "切換點字顯示：Unicode 6點 / ASCII 碼", None)?)
        .item(&m(app, "view:split", "切換上下 / 左右並排顯示", None)?)
        .separator()
        .item(&m(app, "view:theme-light", "淺色紙感主題（高對比）", None)?)
        .item(&m(app, "view:theme-dark", "深色護眼主題", None)?)
        .item(&m(app, "view:theme-hc", "黃黑超高對比主題（低視力）", None)?)
        .separator()
        .item(&m(app, "view:font-up", "放大字體 (+15%)", None)?)
        .item(&m(app, "view:font-down", "縮小字體 (-15%)", None)?)
        .separator()
        .item(&m(app, "view:updates", "字表與程式更新中心…", None)?)
        .build()?;

    // 6. 說明 (Help)
    let help_menu = SubmenuBuilder::new(app, lbl_help)
        .item(&m(app, "help:guide", "使用者說明文件…", Some("F1"))?)
        .item(&m(app, "help:math-guide", "數學與 LaTeX 使用指南…", None)?)
        .item(&m(app, "help:shortcuts", "快捷鍵一覽表…", None)?)
        .separator()
        .item(&m(app, "help:speak-page", "語音報讀目前頁碼 (Alt+Shift+P)", None)?)
        .item(&m(app, "help:speak-mode", "語音報讀點字模式 (Alt+Shift+B)", None)?)
        .item(&m(app, "help:speak-win", "語音報讀視窗狀態 (Alt+Shift+W)", None)?)
        .separator()
        .item(&m(
            app,
            "help:updates",
            "檢查字表與程式更新…",
            Some("CmdOrCtrl+Shift+U"),
        )?)
        .item(&m(app, "help:about", "關於點心點譯工具與版權說明…", None)?)
        .item(&m(
            app,
            "help:website",
            "Dimsum Group 官方網站 (www.dimsumbrl.work)",
            None,
        )?)
        .build()?;

    #[allow(unused_mut)]
    let mut builder = MenuBuilder::new(app);

    // On macOS, prepend standard application menu so About / Hide / Quit follow macOS guidelines
    #[cfg(target_os = "macos")]
    {
        let app_menu = SubmenuBuilder::new(app, "點心點譯工具")
            .item(&m(app, "help:about", "關於點心點譯工具與版權說明…", None)?)
            .separator()
            .item(&m(app, "view:updates", "字表與程式更新中心…", None)?)
            .separator()
            .item(&PredefinedMenuItem::hide(app, Some("隱藏點心點譯工具"))?)
            .item(&PredefinedMenuItem::hide_others(app, Some("隱藏其他"))?)
            .item(&PredefinedMenuItem::show_all(app, Some("顯示全部"))?)
            .separator()
            .item(&m(app, "file:quit", "結束點心點譯工具", Some("CmdOrCtrl+Q"))?)
            .build()?;
        builder = builder.item(&app_menu);
    }

    builder
        .item(&file_menu)
        .item(&edit_menu)
        .item(&trans_menu)
        .item(&fmt_menu)
        .item(&view_menu)
        .item(&help_menu)
        .build()
}

/// Update native menu item labels to reflect whether app/table updates are available.
pub fn set_updates_menu_badge<R: Runtime>(app: &AppHandle<R>, available: bool) {
    let Some(menu) = app.menu() else {
        return;
    };
    let help_label = if available {
        "檢查字表與程式更新（有新版本）…"
    } else {
        "檢查字表與程式更新…"
    };
    let view_label = if available {
        "字表與程式更新中心（有新版本）…"
    } else {
        "字表與程式更新中心…"
    };

    if let Ok(items) = menu.items() {
        for kind in items {
            if let Some(sub) = kind.as_submenu() {
                if let Some(item) = sub.get("help:updates").and_then(|k| k.as_menuitem().cloned()) {
                    let _ = item.set_text(help_label);
                }
                if let Some(item) = sub.get("view:updates").and_then(|k| k.as_menuitem().cloned()) {
                    let _ = item.set_text(view_label);
                }
            }
        }
    }
}

/// Forward a native OS menu click/shortcut directly to the React frontend handler.
pub fn dispatch_menu_event<R: Runtime>(app: &AppHandle<R>, menu_id: &str) {
    // Allow only safe menu ID characters (`a-z`, `A-Z`, `0-9`, `:`, `-`, `_`)
    if !menu_id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '-' | '_'))
    {
        return;
    }
    if let Some(win) = app.get_webview_window("main") {
        let js = format!(
            "if (typeof window.__dimsumMenuAction === 'function') {{ window.__dimsumMenuAction('{}'); }}",
            menu_id
        );
        let _ = win.eval(&js);
    }
}

/// Programmatically activate the native Windows OS menu bar (e.g. `Alt+F`, `Alt+E`, `F10`)
/// when WebView2 intercepts `WM_SYSKEYDOWN` while keyboard focus is inside an editor.
pub fn open_native_menu<R: Runtime>(
    app: &AppHandle<R>,
    mnemonic: Option<char>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::ffi::c_void;

        const WM_SYSCOMMAND: u32 = 0x0112;
        const SC_KEYMENU: usize = 0xF100;

        #[link(name = "user32")]
        extern "system" {
            fn PostMessageW(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> i32;
        }

        let win = app
            .get_webview_window("main")
            .ok_or_else(|| "找不到主視窗".to_string())?;
        let hwnd = win
            .hwnd()
            .map_err(|e| format!("無法取得 Windows 視窗句柄：{}", e))?;
        let lparam: isize = match mnemonic {
            Some(c) if c.is_ascii_alphabetic() => c.to_ascii_uppercase() as isize,
            _ => 0,
        };
        unsafe {
            PostMessageW(hwnd.0 as *mut c_void, WM_SYSCOMMAND, SC_KEYMENU, lparam);
        }
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, mnemonic);
        Ok(())
    }
}
