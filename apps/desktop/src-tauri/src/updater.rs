//! Opt-In Desktop App Update Checker (GitHub Releases)
//!
//! Desktop users explicitly choose whether to update the application binary.
//! This module queries the official GitHub Releases API when requested and
//! never downloads or installs updates silently in the background.

use serde::{Deserialize, Serialize};

pub const RELEASES_API_URL: &str =
    "https://api.github.com/repos/dimsumgroup/dimsum-braille-transcribe/releases/latest";
pub const RELEASES_PAGE_URL: &str =
    "https://github.com/dimsumgroup/dimsum-braille-transcribe/releases/latest";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopAppUpdateInfo {
    pub available: bool,
    pub current_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    html_url: String,
    body: Option<String>,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
}

fn split_semver_parts(v: &str) -> ((u64, u64, u64), Option<String>) {
    let cleaned = v.trim().trim_start_matches(['v', 'V']);
    let (core, pre) = match cleaned.split_once('-') {
        Some((c, p)) => (c, Some(p.trim().to_string()).filter(|s| !s.is_empty())),
        None => (cleaned, None),
    };
    let mut parts = core.split('.');
    let major = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    ((major, minor, patch), pre)
}

pub fn parse_semver(v: &str) -> (u64, u64, u64) {
    split_semver_parts(v).0
}

fn compare_prerelease(a: &str, b: &str) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    let mut a_parts = a.split('.');
    let mut b_parts = b.split('.');
    loop {
        match (a_parts.next(), b_parts.next()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(ap), Some(bp)) => {
                let ord = match (ap.parse::<u64>(), bp.parse::<u64>()) {
                    (Ok(an), Ok(bn)) => an.cmp(&bn),
                    (Ok(_), Err(_)) => Ordering::Less,
                    (Err(_), Ok(_)) => Ordering::Greater,
                    (Err(_), Err(_)) => ap.cmp(bp),
                };
                if ord != Ordering::Equal {
                    return ord;
                }
            }
        }
    }
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    let (cur_core, cur_pre) = split_semver_parts(current);
    let (lat_core, lat_pre) = split_semver_parts(latest);
    if lat_core != cur_core {
        return lat_core > cur_core;
    }
    match (cur_pre.as_deref(), lat_pre.as_deref()) {
        (Some(_), None) => true,
        (None, Some(_)) => false,
        (None, None) => false,
        (Some(c), Some(l)) => compare_prerelease(l, c) == std::cmp::Ordering::Greater,
    }
}

fn pick_os_download_url(release: &GitHubRelease) -> String {
    #[cfg(target_os = "windows")]
    let exts = [".msi", ".exe"];
    #[cfg(target_os = "macos")]
    let exts = [".dmg"];
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let exts = [".AppImage", ".deb"];

    for ext in exts {
        if let Some(asset) = release
            .assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase().ends_with(&ext.to_ascii_lowercase()))
        {
            return asset.browser_download_url.clone();
        }
    }
    release.html_url.clone()
}

pub async fn check_latest_release(current_version: &str) -> Result<DesktopAppUpdateInfo, String> {
    let client = reqwest::Client::builder()
        .user_agent(format!("dimsum-braille-transcribe/{}", current_version))
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("建立網路連線失敗：{}", e))?;

    let resp = client
        .get(RELEASES_API_URL)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("無法連線至 GitHub Releases：{}", e))?;

    // If no release has been published yet (404), report up-to-date gracefully.
    if resp.status().as_u16() == 404 {
        return Ok(DesktopAppUpdateInfo {
            available: false,
            current_version: current_version.to_string(),
            latest_version: Some(current_version.to_string()),
            notes: None,
            download_url: Some(RELEASES_PAGE_URL.to_string()),
        });
    }

    if !resp.status().is_success() {
        return Err(format!(
            "查詢主程式版本失敗 (HTTP {})",
            resp.status().as_u16()
        ));
    }

    let release: GitHubRelease = resp
        .json()
        .await
        .map_err(|e| format!("解析版本資訊失敗：{}", e))?;

    let latest = release.tag_name.trim().trim_start_matches(['v', 'V']).to_string();
    let available = is_newer_version(current_version, &latest);
    let download_url = pick_os_download_url(&release);

    Ok(DesktopAppUpdateInfo {
        available,
        current_version: current_version.to_string(),
        latest_version: Some(latest),
        notes: release.body,
        download_url: Some(download_url),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_versions_correctly() {
        assert!(is_newer_version("0.1.0", "0.2.0"));
        assert!(is_newer_version("0.1.0", "v1.0.0"));
        assert!(is_newer_version("0.1.0", "0.1.1"));
        assert!(!is_newer_version("0.1.0", "0.1.0"));
        assert!(!is_newer_version("1.2.0", "1.1.9"));
        assert!(!is_newer_version("0.2.0-beta.1", "0.1.9"));
        assert!(is_newer_version("0.2.0-beta.1", "0.2.0"));
        assert!(!is_newer_version("0.2.0", "0.2.0-beta.1"));
        assert!(is_newer_version("0.2.0-beta.1", "0.2.0-beta.2"));
        assert!(!is_newer_version("0.2.0-beta.2", "0.2.0-beta.1"));
    }
}
