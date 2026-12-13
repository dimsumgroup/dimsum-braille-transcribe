//! Direct RAW Braille Embosser Printing & Printer Enumeration
//!
//! - Windows: Native Win32 Spooler API (`winspool.drv`: `EnumPrintersW`, `GetDefaultPrinterW`,
//!   `OpenPrinterW`, `StartDocPrinterW` with `RAW` datatype, `WritePrinter`).
//! - macOS & Linux: CUPS (`lpstat -p`, `lpstat -d`, `lp -d <printer> -t <job> -o raw`).
//!
//! Sends pure 7-bit ASCII BRF bytes untouched by GDI/Quartz font rendering so Braille embossers
//! (Index Everest/Basic-D, Juliet, Romeo, Braillo, ViewPlus) emboss exact 6-dot Braille patterns.

use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrinterInfo {
    pub name: String,
    pub is_default: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub driver: Option<String>,
}

/// List all OS-installed printers and Braille embossers.
pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
    #[cfg(target_os = "windows")]
    {
        win32_spooler::list_printers()
    }
    #[cfg(not(target_os = "windows"))]
    {
        cups_spooler::list_printers()
    }
}

/// Send raw ASCII `.brf` bytes directly to a Braille embosser without driver re-encoding.
pub fn print_raw_braille(printer_name: &str, job_name: &str, data: &[u8]) -> Result<(), String> {
    let trimmed_printer = printer_name.trim();
    if trimmed_printer.is_empty() {
        return Err("請先選擇點字打印機名稱".to_string());
    }
    if data.is_empty() {
        return Err("列印內容為空，無法送出點字打印工作".to_string());
    }
    let clean_job = if job_name.trim().is_empty() {
        "Dimsum Braille Job"
    } else {
        job_name.trim()
    };

    #[cfg(target_os = "windows")]
    {
        win32_spooler::print_raw(trimmed_printer, clean_job, data)
    }
    #[cfg(not(target_os = "windows"))]
    {
        cups_spooler::print_raw(trimmed_printer, clean_job, data)
    }
}

#[cfg(target_os = "windows")]
mod win32_spooler {
    use super::PrinterInfo;
    use std::ffi::{c_void, OsStr, OsString};
    use std::os::windows::ffi::{OsStrExt, OsStringExt};

    type Bool = i32;
    type Dword = u32;
    type Handle = *mut c_void;
    type Lpwstr = *mut u16;

    const PRINTER_ENUM_LOCAL: Dword = 0x0000_0002;
    const PRINTER_ENUM_CONNECTIONS: Dword = 0x0000_0004;
    const ERROR_INSUFFICIENT_BUFFER: i32 = 122;

    #[repr(C)]
    struct DocInfo1W {
        p_doc_name: Lpwstr,
        p_output_file: Lpwstr,
        p_datatype: Lpwstr,
    }

    #[repr(C)]
    struct PrinterInfo2W {
        p_server_name: Lpwstr,
        p_printer_name: Lpwstr,
        p_share_name: Lpwstr,
        p_port_name: Lpwstr,
        p_driver_name: Lpwstr,
        p_comment: Lpwstr,
        p_location: Lpwstr,
        p_dev_mode: *mut c_void,
        p_sep_file: Lpwstr,
        p_print_processor: Lpwstr,
        p_datatype: Lpwstr,
        p_parameters: Lpwstr,
        p_security_descriptor: *mut c_void,
        attributes: Dword,
        priority: Dword,
        default_priority: Dword,
        start_time: Dword,
        until_time: Dword,
        status: Dword,
        c_jobs: Dword,
        average_ppm: Dword,
    }

    #[link(name = "winspool")]
    extern "system" {
        fn OpenPrinterW(
            p_printer_name: Lpwstr,
            ph_printer: *mut Handle,
            p_default: *mut c_void,
        ) -> Bool;
        fn ClosePrinter(h_printer: Handle) -> Bool;
        fn StartDocPrinterW(
            h_printer: Handle,
            level: Dword,
            p_doc_info: *const DocInfo1W,
        ) -> Dword;
        fn EndDocPrinter(h_printer: Handle) -> Bool;
        fn AbortPrinter(h_printer: Handle) -> Bool;
        fn StartPagePrinter(h_printer: Handle) -> Bool;
        fn EndPagePrinter(h_printer: Handle) -> Bool;
        fn WritePrinter(
            h_printer: Handle,
            p_buf: *const c_void,
            cb_buf: Dword,
            pc_written: *mut Dword,
        ) -> Bool;
        fn EnumPrintersW(
            flags: Dword,
            name: Lpwstr,
            level: Dword,
            p_printer_enum: *mut u8,
            cb_buf: Dword,
            pcb_needed: *mut Dword,
            pc_returned: *mut Dword,
        ) -> Bool;
        fn GetDefaultPrinterW(psz_buffer: Lpwstr, pcch_buffer: *mut Dword) -> Bool;
    }

    fn to_wide_null(s: &str) -> Vec<u16> {
        OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    unsafe fn from_wide_ptr(ptr: Lpwstr) -> Option<String> {
        if ptr.is_null() {
            return None;
        }
        let mut len = 0usize;
        while *ptr.add(len) != 0 {
            len += 1;
        }
        let slice = std::slice::from_raw_parts(ptr, len);
        Some(OsString::from_wide(slice).to_string_lossy().into_owned())
    }

    fn get_default_printer_name() -> Option<String> {
        let mut needed: Dword = 0;
        unsafe {
            GetDefaultPrinterW(std::ptr::null_mut(), &mut needed);
            if needed == 0 {
                return None;
            }
            let mut buf = vec![0u16; needed as usize];
            if GetDefaultPrinterW(buf.as_mut_ptr(), &mut needed) != 0 {
                let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                Some(OsString::from_wide(&buf[..end]).to_string_lossy().into_owned())
            } else {
                None
            }
        }
    }

    pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
        let default_name = get_default_printer_name();
        let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
        let mut needed: Dword = 0;
        let mut returned: Dword = 0;

        unsafe {
            let probe_ok = EnumPrintersW(
                flags,
                std::ptr::null_mut(),
                2,
                std::ptr::null_mut(),
                0,
                &mut needed,
                &mut returned,
            );
            if probe_ok == 0 {
                let err = std::io::Error::last_os_error();
                if err.raw_os_error() != Some(ERROR_INSUFFICIENT_BUFFER) {
                    return Err(format!("查詢 Windows 打印機清單失敗 ({})", err));
                }
            }
            if needed == 0 {
                return Ok(Vec::new());
            }

            // Retry up to 3 times if a printer is added between probe and read
            let mut aligned_buf: Vec<u64> = Vec::new();
            let mut succeeded = false;
            for _ in 0..3 {
                let words = ((needed as usize) + 7) / 8;
                aligned_buf = vec![0u64; words];
                let ok = EnumPrintersW(
                    flags,
                    std::ptr::null_mut(),
                    2,
                    aligned_buf.as_mut_ptr() as *mut u8,
                    (words * 8) as Dword,
                    &mut needed,
                    &mut returned,
                );
                if ok != 0 {
                    succeeded = true;
                    break;
                }
                let err = std::io::Error::last_os_error();
                if err.raw_os_error() == Some(ERROR_INSUFFICIENT_BUFFER) && needed > 0 {
                    continue;
                }
                return Err(format!("讀取 Windows 打印機清單失敗 ({})", err));
            }
            if !succeeded {
                return Err("讀取 Windows 打印機清單失敗（緩衝區大小持續變動）".to_string());
            }

            let ptr = aligned_buf.as_ptr() as *const PrinterInfo2W;
            let entries = std::slice::from_raw_parts(ptr, returned as usize);
            let mut printers = Vec::with_capacity(entries.len());
            for entry in entries {
                if let Some(name) = from_wide_ptr(entry.p_printer_name) {
                    let driver = from_wide_ptr(entry.p_driver_name).filter(|s| !s.is_empty());
                    let is_default = default_name
                        .as_deref()
                        .map(|d| d.eq_ignore_ascii_case(&name))
                        .unwrap_or(false);
                    printers.push(PrinterInfo {
                        name,
                        is_default,
                        driver,
                    });
                }
            }
            printers.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
            Ok(printers)
        }
    }

    pub fn print_raw(printer_name: &str, job_name: &str, data: &[u8]) -> Result<(), String> {
        let mut printer_wide = to_wide_null(printer_name);
        let mut doc_name_wide = to_wide_null(job_name);
        let mut datatype_wide = to_wide_null("RAW");

        unsafe {
            let mut handle: Handle = std::ptr::null_mut();
            if OpenPrinterW(printer_wide.as_mut_ptr(), &mut handle, std::ptr::null_mut()) == 0
                || handle.is_null()
            {
                return Err(format!(
                    "無法開啟點字打印機「{}」({})",
                    printer_name,
                    std::io::Error::last_os_error()
                ));
            }

            let doc_info = DocInfo1W {
                p_doc_name: doc_name_wide.as_mut_ptr(),
                p_output_file: std::ptr::null_mut(),
                p_datatype: datatype_wide.as_mut_ptr(),
            };

            let job_id = StartDocPrinterW(handle, 1, &doc_info);
            if job_id == 0 {
                let err = std::io::Error::last_os_error();
                ClosePrinter(handle);
                return Err(format!("無法建立 RAW 點字打印工作 ({})", err));
            }

            if StartPagePrinter(handle) == 0 {
                let err = std::io::Error::last_os_error();
                AbortPrinter(handle);
                ClosePrinter(handle);
                return Err(format!("無法啟動點字打印頁面 ({})", err));
            }

            let mut offset = 0usize;
            while offset < data.len() {
                let chunk = &data[offset..];
                let chunk_len = chunk.len().min(u32::MAX as usize) as Dword;
                let mut written: Dword = 0;
                if WritePrinter(
                    handle,
                    chunk.as_ptr() as *const c_void,
                    chunk_len,
                    &mut written,
                ) == 0
                {
                    let err = std::io::Error::last_os_error();
                    AbortPrinter(handle);
                    ClosePrinter(handle);
                    return Err(format!("寫入 RAW 點字資料失敗 ({})", err));
                }
                if written == 0 {
                    AbortPrinter(handle);
                    ClosePrinter(handle);
                    return Err(format!(
                        "寫入 RAW 點字資料中斷（僅寫入 {}/{} 位元組）",
                        offset,
                        data.len()
                    ));
                }
                offset += written as usize;
            }

            EndPagePrinter(handle);
            EndDocPrinter(handle);
            ClosePrinter(handle);
            Ok(())
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod cups_spooler {
    use super::PrinterInfo;
    use std::io::Write;
    use std::process::{Command, Stdio};

    pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
        let default_name = Command::new("lpstat")
            .env("LC_ALL", "C")
            .arg("-d")
            .output()
            .ok()
            .filter(|o| o.status.success())
            .and_then(|o| parse_lpstat_default(&String::from_utf8_lossy(&o.stdout)));

        let out = match Command::new("lpstat").env("LC_ALL", "C").arg("-p").output() {
            Ok(o) => o,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                return Ok(Vec::new());
            }
            Err(err) => {
                return Err(format!("無法執行 lpstat 查詢打印機：{}", err));
            }
        };

        if !out.status.success() {
            // CUPS returns exit code 1 when zero printers are configured; treat gracefully.
            return Ok(Vec::new());
        }

        let stdout = String::from_utf8_lossy(&out.stdout);
        let mut printers = parse_lpstat_printers(&stdout, default_name.as_deref());
        printers.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.cmp(&b.name)));
        Ok(printers)
    }

    pub fn print_raw(printer_name: &str, job_name: &str, data: &[u8]) -> Result<(), String> {
        let mut child = Command::new("lp")
            .arg("-d")
            .arg(printer_name)
            .arg("-t")
            .arg(job_name)
            .arg("-o")
            .arg("raw")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("無法啟動 CUPS 列印命令 lp：{}", e))?;

        let mut write_err: Option<std::io::Error> = None;
        if let Some(mut stdin) = child.stdin.take() {
            if let Err(e) = stdin.write_all(data) {
                write_err = Some(e);
            }
        }

        // Always reap child process so lp never leaks as a zombie and stderr is surfaced
        let output = child
            .wait_with_output()
            .map_err(|e| format!("等待打印工作回傳失敗：{}", e))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if stderr.is_empty() {
                format!("CUPS 列印失敗 (exit {})", output.status)
            } else {
                format!("CUPS 列印失敗：{}", stderr)
            });
        }

        if let Some(err) = write_err {
            return Err(format!("傳送 RAW 點字資料至打印機失敗：{}", err));
        }

        Ok(())
    }

    pub(crate) fn parse_lpstat_default(stdout: &str) -> Option<String> {
        for line in stdout.lines() {
            let trimmed = line.trim();
            if let Some((_, rest)) = trimmed.split_once(':') {
                let name = rest.trim();
                if !name.is_empty() {
                    return Some(name.to_string());
                }
            }
        }
        None
    }

    pub(crate) fn parse_lpstat_printers(stdout: &str, default_name: Option<&str>) -> Vec<PrinterInfo> {
        let mut out = Vec::new();
        for line in stdout.lines() {
            let trimmed = line.trim();
            // Standard LC_ALL=C output: "printer Index_Basic_D is idle.  enabled since ..."
            let mut parts = trimmed.split_whitespace();
            if parts.next() == Some("printer") {
                if let Some(name) = parts.next() {
                    let is_default = default_name.map(|d| d == name).unwrap_or(false);
                    out.push(PrinterInfo {
                        name: name.to_string(),
                        is_default,
                        driver: Some("CUPS RAW".to_string()),
                    });
                }
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_empty_printer_or_data() {
        assert!(print_raw_braille("", "Job", b"ABC").is_err());
        assert!(print_raw_braille("Index_Everest", "Job", b"").is_err());
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn parses_cups_lpstat_output() {
        let def = cups_spooler::parse_lpstat_default("system default destination: Index_Basic_D\n");
        assert_eq!(def.as_deref(), Some("Index_Basic_D"));

        let sample = "\
printer Index_Basic_D is idle.  enabled since Mon 01 Jan 2026
printer Juliet_Pro_60 disabled since Mon 01 Jan 2026 -
\tPaused
";
        let printers = cups_spooler::parse_lpstat_printers(sample, def.as_deref());
        assert_eq!(printers.len(), 2);
        assert_eq!(printers[0].name, "Index_Basic_D");
        assert!(printers[0].is_default);
        assert_eq!(printers[1].name, "Juliet_Pro_60");
        assert!(!printers[1].is_default);
    }
}
