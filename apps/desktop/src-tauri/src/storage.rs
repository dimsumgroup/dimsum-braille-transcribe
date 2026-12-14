//! Desktop Table Cache Storage with Per-Table Previous-Version Backup & Safe Rollback
//!
//! Stores user-approved updates or pinned historical versions of the Cantonese dictionary
//! (`cantonese`) and official liblouis English tables (`english`) inside
//! `<app_data_dir>/tables_cache/` while keeping bundled resources immutable and preserving
//! a local `.prev.bin` backup so users can roll back offline at any time without affecting
//! their personal custom dictionary.

use std::fs;
use std::path::{Path, PathBuf};

fn validate_table_key(key: &str) -> Result<&'static str, String> {
    match key {
        "cantonese" => Ok("cantonese"),
        "english" => Ok("english"),
        "cantonese_prev" => Ok("cantonese_prev"),
        "english_prev" => Ok("english_prev"),
        _ => Err(format!("不支援的字表類型：{}", key)),
    }
}

fn validate_primary_table_key(key: &str) -> Result<&'static str, String> {
    match key {
        "cantonese" => Ok("cantonese"),
        "english" => Ok("english"),
        _ => Err(format!("不支援的字表類型：{}", key)),
    }
}

pub fn cache_dir(base_data_dir: &Path) -> PathBuf {
    base_data_dir.join("tables_cache")
}

pub fn read_cached_table_in(base_data_dir: &Path, key: &str) -> Result<Option<Vec<u8>>, String> {
    let safe_key = validate_table_key(key)?;
    let path = cache_dir(base_data_dir).join(format!("{}.bin", safe_key));
    if !path.exists() {
        return Ok(None);
    }
    fs::read(&path)
        .map(Some)
        .map_err(|e| format!("讀取已更新字表快取失敗 ({}): {}", safe_key, e))
}

pub fn write_cached_table_in(
    base_data_dir: &Path,
    key: &str,
    version: &str,
    data: &[u8],
) -> Result<(), String> {
    let safe_key = validate_table_key(key)?;
    if data.is_empty() {
        return Err("字表內容為空，拒絕寫入快取".to_string());
    }
    let dir = cache_dir(base_data_dir);
    fs::create_dir_all(&dir).map_err(|e| format!("建立字表快取資料夾失敗：{}", e))?;

    let tmp_path = dir.join(format!("{}.bin.tmp", safe_key));
    let final_path = dir.join(format!("{}.bin", safe_key));
    let version_path = dir.join(format!("{}.version", safe_key));

    // When updating a primary table (`cantonese` / `english`), automatically back up the
    // existing cached file into `<key>_prev.bin` so the user can roll back offline.
    if safe_key == "cantonese" || safe_key == "english" {
        if final_path.exists() {
            let prev_path = dir.join(format!("{}_prev.bin", safe_key));
            let prev_version_path = dir.join(format!("{}_prev.version", safe_key));
            let _ = fs::copy(&final_path, &prev_path);
            if version_path.exists() {
                let _ = fs::copy(&version_path, &prev_version_path);
            }
        }
    }

    fs::write(&tmp_path, data).map_err(|e| format!("寫入暫存字表失敗：{}", e))?;
    fs::rename(&tmp_path, &final_path).map_err(|e| format!("替換字表快取失敗：{}", e))?;
    fs::write(&version_path, version.trim().as_bytes())
        .map_err(|e| format!("記錄字表版本號失敗：{}", e))?;

    Ok(())
}

/// Remove a single cached table (`cantonese` or `english`) without touching the other table.
/// Also preserves the removed table as `<key>_prev.bin` when requested so the user can undo.
pub fn reset_single_cached_table_in(
    base_data_dir: &Path,
    key: &str,
    keep_backup: bool,
) -> Result<(), String> {
    let safe_key = validate_primary_table_key(key)?;
    let dir = cache_dir(base_data_dir);
    let final_path = dir.join(format!("{}.bin", safe_key));
    let version_path = dir.join(format!("{}.version", safe_key));
    let prev_path = dir.join(format!("{}_prev.bin", safe_key));
    let prev_version_path = dir.join(format!("{}_prev.version", safe_key));

    if keep_backup && final_path.exists() {
        let _ = fs::copy(&final_path, &prev_path);
        if version_path.exists() {
            let _ = fs::copy(&version_path, &prev_version_path);
        }
    }
    if final_path.exists() {
        fs::remove_file(&final_path).map_err(|e| format!("清除字表快取失敗 ({}): {}", safe_key, e))?;
    }
    if version_path.exists() {
        let _ = fs::remove_file(&version_path);
    }
    if !keep_backup {
        if prev_path.exists() {
            let _ = fs::remove_file(&prev_path);
        }
        if prev_version_path.exists() {
            let _ = fs::remove_file(&prev_version_path);
        }
    }
    Ok(())
}

pub fn reset_cached_tables_in(base_data_dir: &Path) -> Result<(), String> {
    let dir = cache_dir(base_data_dir);
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| format!("清除字表快取失敗：{}", e))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn round_trips_and_rolls_back_cached_tables() {
        let dir = tempdir().unwrap();
        assert_eq!(read_cached_table_in(dir.path(), "cantonese").unwrap(), None);

        write_cached_table_in(dir.path(), "cantonese", "7.0.1", b"gzip-dict-v1").unwrap();
        write_cached_table_in(dir.path(), "english", "3.40.0", b"gzip-liblouis-v1").unwrap();

        // Overwriting cantonese automatically saves previous version to cantonese_prev
        write_cached_table_in(dir.path(), "cantonese", "7.1.1", b"gzip-dict-v2").unwrap();
        assert_eq!(
            read_cached_table_in(dir.path(), "cantonese").unwrap().as_deref(),
            Some(b"gzip-dict-v2".as_slice())
        );
        assert_eq!(
            read_cached_table_in(dir.path(), "cantonese_prev").unwrap().as_deref(),
            Some(b"gzip-dict-v1".as_slice())
        );

        // Resetting only cantonese leaves english intact and keeps backup when requested
        reset_single_cached_table_in(dir.path(), "cantonese", true).unwrap();
        assert_eq!(read_cached_table_in(dir.path(), "cantonese").unwrap(), None);
        assert_eq!(
            read_cached_table_in(dir.path(), "cantonese_prev").unwrap().as_deref(),
            Some(b"gzip-dict-v2".as_slice())
        );
        assert_eq!(
            read_cached_table_in(dir.path(), "english").unwrap().as_deref(),
            Some(b"gzip-liblouis-v1".as_slice())
        );

        reset_cached_tables_in(dir.path()).unwrap();
        assert_eq!(read_cached_table_in(dir.path(), "cantonese").unwrap(), None);
        assert_eq!(read_cached_table_in(dir.path(), "english").unwrap(), None);
    }

    #[test]
    fn rejects_path_traversal_keys() {
        let dir = tempdir().unwrap();
        assert!(read_cached_table_in(dir.path(), "../secret").is_err());
        assert!(write_cached_table_in(dir.path(), "custom", "1.0", b"abc").is_err());
        assert!(write_cached_table_in(dir.path(), "cantonese", "1.0", b"").is_err());
        assert!(reset_single_cached_table_in(dir.path(), "cantonese_prev", false).is_err());
    }
}
