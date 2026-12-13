use std::cell::RefCell;

thread_local! {
    static RESULT_BUF: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static ERROR_BUF: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static VERSION_BUF: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn set_error(msg: impl Into<String>) {
    let bytes = msg.into().into_bytes();
    ERROR_BUF.with(|buf| {
        *buf.borrow_mut() = bytes;
    });
}

unsafe fn read_utf8_arg(ptr: *const u8, len: usize) -> Result<String, String> {
    if len == 0 {
        return Ok(String::new());
    }
    if ptr.is_null() {
        return Err("null pointer".to_string());
    }
    let slice = std::slice::from_raw_parts(ptr, len);
    std::str::from_utf8(slice)
        .map(|s| s.to_string())
        .map_err(|e| format!("invalid UTF-8: {e}"))
}

#[no_mangle]
pub extern "C" fn mathcat_alloc(len: usize) -> *mut u8 {
    let cap = len.max(1);
    let Ok(layout) = std::alloc::Layout::from_size_align(cap, 1) else {
        return std::ptr::null_mut();
    };
    unsafe { std::alloc::alloc(layout) }
}

#[no_mangle]
pub extern "C" fn mathcat_free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        let cap = len.max(1);
        if let Ok(layout) = std::alloc::Layout::from_size_align(cap, 1) {
            unsafe {
                std::alloc::dealloc(ptr, layout);
            }
        }
    }
}

#[no_mangle]
pub extern "C" fn mathcat_init() -> i32 {
    if let Err(e) = libmathcat::interface::set_rules_dir("Rules".to_string()) {
        set_error(format!("set_rules_dir failed: {e}"));
        return 0;
    }
    for (key, val) in [
        ("BrailleCode", "UEB"),
        ("BrailleNavHighlight", "Off"),
        ("Language", "en"),
        ("UEB_START_MODE", "Grade2"),
    ] {
        if let Err(e) = libmathcat::interface::set_preference(key.to_string(), val.to_string()) {
            set_error(format!("set_preference({key}={val}) failed: {e}"));
            return 0;
        }
    }
    let version = libmathcat::interface::get_version().into_bytes();
    VERSION_BUF.with(|buf| {
        *buf.borrow_mut() = version;
    });
    set_error("");
    1
}

#[no_mangle]
pub extern "C" fn mathcat_set_ueb_start_mode(ptr: *const u8, len: usize) -> i32 {
    let mode = match unsafe { read_utf8_arg(ptr, len) } {
        Ok(s) => s,
        Err(e) => {
            set_error(e);
            return 0;
        }
    };
    if let Err(e) = libmathcat::interface::set_preference("UEB_START_MODE".to_string(), mode) {
        set_error(format!("set_preference(UEB_START_MODE) failed: {e}"));
        return 0;
    }
    set_error("");
    1
}

#[no_mangle]
pub extern "C" fn mathcat_mathml_to_ueb(ptr: *const u8, len: usize) -> i32 {
    let mathml = match unsafe { read_utf8_arg(ptr, len) } {
        Ok(s) => s,
        Err(e) => {
            set_error(e);
            return -1;
        }
    };

    if let Err(e) = libmathcat::interface::set_mathml(&mathml) {
        set_error(format!("set_mathml failed: {e}"));
        return -1;
    }

    match libmathcat::interface::get_braille("") {
        Ok(braille) => {
            let bytes = braille.into_bytes();
            let out_len = i32::try_from(bytes.len()).unwrap_or(-1);
            if out_len < 0 {
                set_error("braille output exceeds i32 length");
                return -1;
            }
            RESULT_BUF.with(|buf| {
                *buf.borrow_mut() = bytes;
            });
            set_error("");
            out_len
        }
        Err(e) => {
            set_error(format!("get_braille failed: {e}"));
            -1
        }
    }
}

#[no_mangle]
pub extern "C" fn mathcat_result_ptr() -> *const u8 {
    RESULT_BUF.with(|buf| buf.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn mathcat_result_len() -> usize {
    RESULT_BUF.with(|buf| buf.borrow().len())
}

#[no_mangle]
pub extern "C" fn mathcat_error_ptr() -> *const u8 {
    ERROR_BUF.with(|buf| buf.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn mathcat_error_len() -> usize {
    ERROR_BUF.with(|buf| buf.borrow().len())
}

#[no_mangle]
pub extern "C" fn mathcat_version_ptr() -> *const u8 {
    VERSION_BUF.with(|buf| buf.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn mathcat_version_len() -> usize {
    VERSION_BUF.with(|buf| buf.borrow().len())
}
