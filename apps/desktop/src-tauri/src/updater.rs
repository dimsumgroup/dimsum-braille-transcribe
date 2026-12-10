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

pub fn parse_semver(v: &str) -> (u64, u64, u64) {
    let cleaned = v.trim().trim_start_matches(['v', 'V']);
    let core = cleaned.split('-').next().unwrap_or(cleaned);
    let mut parts = core.split('.');
    let major = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    (major, minor, patch)
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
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
    }
}
