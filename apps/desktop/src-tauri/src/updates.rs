//! Public releases only. Re-resolve the current release before downloading and
//! derive every address and file name locally. Never execute downloaded files.
use crate::process;
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::Read,
    path::Path,
};

const LATEST: &str = "https://api.github.com/repos/xukongwanli/WorkCody/releases/latest";
const RELEASES: &str = "https://github.com/xukongwanli/WorkCody/releases";
const INVALID: &str = "GitHub did not return a valid stable WorkCody release.";
const FAILED: &str = "Download failed. Check your connection and try again.";
const MAX_SIZE: u64 = 256 * 1024 * 1024;

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum Check {
    Available {
        version: String,
        notes: String,
        installer: Option<String>,
    },
    Current {
        version: String,
    },
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    body: Option<String>,
    draft: bool,
    prerelease: bool,
    #[serde(default)]
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    size: u64,
    digest: Option<String>,
}

fn package_name(version: &Version) -> String {
    if cfg!(target_os = "macos") {
        format!("WorkCody_{version}_aarch64.dmg")
    } else {
        format!("WorkCody_{version}_arm64.deb")
    }
}

fn sha256(value: &str) -> Option<&str> {
    value
        .strip_prefix("sha256:")
        .filter(|hex| hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit()))
}

impl Release {
    fn version(&self) -> Result<Version, String> {
        let tag = self.tag_name.strip_prefix('v').unwrap_or(&self.tag_name);
        let version = Version::parse(tag).map_err(|_| INVALID)?;
        if self.draft || self.prerelease || !version.pre.is_empty() || tag.len() > 64 {
            return Err(INVALID.into());
        }
        Ok(version)
    }

    fn installer(&self, latest: &Version) -> Option<&Asset> {
        let name = package_name(latest);
        self.assets.iter().find(|a| {
            a.name == name
                && (1..=MAX_SIZE).contains(&a.size)
                && a.digest.as_deref().and_then(sha256).is_some()
        })
    }

    fn compare(&self, current: &Version) -> Result<Check, String> {
        let latest = self.version()?;
        let version = latest.to_string();
        if latest.cmp_precedence(current).is_gt() {
            Ok(Check::Available {
                installer: self.installer(&latest).map(|a| a.name.clone()),
                version,
                notes: self.body.as_deref().unwrap_or_default().trim().to_owned(),
            })
        } else {
            Ok(Check::Current { version })
        }
    }
}

fn public_response(response: &[u8]) -> Result<Release, String> {
    let text = std::str::from_utf8(response).map_err(|_| INVALID)?;
    let (body, status) = text.rsplit_once('\n').ok_or(INVALID)?;
    match status {
        "200" => serde_json::from_str(body).map_err(|_| INVALID.into()),
        "404" => Err("No public release found. Try again later.".into()),
        "403" | "429" => Err("GitHub denied or rate-limited this request. Try again later.".into()),
        _ => Err("GitHub is unavailable. Try again later.".into()),
    }
}

fn latest_release() -> Result<Release, String> {
    let data = process::run(
        Path::new("/usr/bin/curl"),
        &[
            "-q",
            "-sS",
            "--max-time",
            "10",
            "--header",
            "Accept: application/vnd.github+json",
            "--user-agent",
            "WorkCody",
            "--write-out",
            "\n%{http_code}",
            LATEST,
        ],
        &[],
        12,
    )
    .map_err(|_| "Could not reach GitHub. Check your connection and try again.")?;
    public_response(&data)
}

pub fn check(current: &Version) -> Result<Check, String> {
    latest_release()?.compare(current)
}

fn matches(file: &mut File, asset: &Asset) -> bool {
    let Some(expected) = asset.digest.as_deref().and_then(sha256) else {
        return false;
    };
    let mut hash = Sha256::new();
    if !file
        .metadata()
        .is_ok_and(|m| m.is_file() && m.len() == asset.size)
    {
        return false;
    }
    let mut buffer = [0u8; 65536];
    loop {
        match file.read(&mut buffer) {
            Ok(0) => break,
            Ok(n) => hash.update(&buffer[..n]),
            Err(_) => return false,
        }
    }
    hash.finalize()
        .iter()
        .enumerate()
        .all(|(i, b)| u8::from_str_radix(&expected[2 * i..2 * i + 2], 16) == Ok(*b))
}

fn fetch(
    release: &Release,
    current: &Version,
    requested: &str,
    dir: &Path,
) -> Result<String, String> {
    let latest = release.version()?;
    if !latest.cmp_precedence(current).is_gt() || latest.to_string() != requested {
        return Err("The release changed. Check for updates again.".into());
    }
    let asset = release
        .installer(&latest)
        .ok_or("No verified installer for this device.")?;
    fs::create_dir_all(dir).map_err(|_| "Could not create the Downloads folder.")?;
    let path = dir.join(&asset.name);
    let display = path.display().to_string();
    if let Ok(info) = path.symlink_metadata() {
        if info.is_file() && File::open(&path).is_ok_and(|mut f| matches(&mut f, asset)) {
            return Ok(display);
        }
        return Err(format!(
            "A different file exists at {display}. Move it before downloading."
        ));
    }
    let mut temp = tempfile::Builder::new()
        .prefix(".workcody-")
        .tempfile_in(dir)
        .map_err(|_| "Cannot write to Downloads.")?;
    let url = format!("{RELEASES}/download/{}/{}", release.tag_name, asset.name);
    process::run(
        Path::new("/usr/bin/curl"),
        &[
            "-q",
            "-fsSL",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "--max-redirs",
            "5",
            "--connect-timeout",
            "15",
            "--max-time",
            "180",
            "--max-filesize",
            &asset.size.to_string(),
            "--output",
            temp.path().to_str().ok_or("Unsupported Downloads path.")?,
            &url,
        ],
        &[],
        185,
    )
    .map_err(|_| FAILED)?;
    if !matches(temp.as_file_mut(), asset) {
        return Err("SHA-256 or size mismatch. The incomplete download was discarded.".into());
    }
    temp.persist_noclobber(path)
        .map_err(|_| "Could not save the installer in Downloads.")?;
    Ok(display)
}

pub fn download(current: &Version, requested: &str, dir: &Path) -> Result<String, String> {
    fetch(&latest_release()?, current, requested, dir)
}

pub fn open_releases() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        process::run(Path::new("/usr/bin/open"), &[RELEASES], &[], 5)
            .map(|_| ())
            .map_err(|_| format!("Open {RELEASES} in your browser."))
    }
    #[cfg(target_os = "linux")]
    {
        process::open_browser(RELEASES)
    }
}

#[cfg(test)]
fn compare_response(data: &[u8], current: &Version) -> Result<Check, String> {
    public_response(data)?.compare(current)
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packaged_and_rust_versions_match() {
        let desktop: serde_json::Value =
            serde_json::from_str(include_str!("../../package.json")).unwrap();
        assert_eq!(desktop["version"], env!("CARGO_PKG_VERSION"));
    }

    #[test]
    fn newer_patch_includes_notes_and_compares_numerically() {
        let response = br#"{"tag_name":"v0.1.10","body":"Fix reconnection.\n\nMore details.","draft":false,"prerelease":false}
200"#;
        assert_eq!(
            compare_response(response, &Version::new(0, 1, 9)),
            Ok(Check::Available {
                version: "0.1.10".into(),
                installer: None,
                notes: "Fix reconnection.\n\nMore details.".into(),
            })
        );
    }

    #[test]
    fn same_older_and_build_metadata_never_offer_downgrades() {
        for tag in ["v0.1.2", "0.1.1", "0.1.2+build.2"] {
            let data = format!(
                r#"{{"tag_name":"{tag}","draft":false,"prerelease":false,"body":null}}
200"#
            );
            assert!(matches!(
                compare_response(data.as_bytes(), &Version::new(0, 1, 2)),
                Ok(Check::Current { .. })
            ));
        }
    }

    #[test]
    fn drafts_prereleases_and_invalid_tags_are_not_stable_updates() {
        for data in [
            r#"{"tag_name":"v2.0.0","draft":true,"prerelease":false}"#,
            r#"{"tag_name":"2.0.0","draft":false,"prerelease":true}"#,
            r#"{"tag_name":"v2.0.0-rc.1","draft":false,"prerelease":false}"#,
            r#"{"tag_name":"latest","draft":false,"prerelease":false}"#,
            r#"{"tag_name":"v2.0.0"}"#,
        ] {
            assert!(
                compare_response(format!("{data}\n200").as_bytes(), &Version::new(1, 0, 0))
                    .is_err()
            );
        }
    }

    #[test]
    fn unavailable_public_data_never_claims_current_or_leaks_errors() {
        for code in [403, 404, 429, 502, 200] {
            let response = format!("sensitive diagnostic\n{code}");
            let err = compare_response(response.as_bytes(), &Version::new(0, 1, 2)).unwrap_err();
            assert!(!err.contains("sensitive"));
        }
    }

    #[test]
    fn verifies_only_exact_platform_asset_and_preserves_existing_files() {
        let v = Version::new(1, 2, 3);
        let current = Version::new(1, 1, 0);
        let name = if cfg!(target_os = "macos") {
            "WorkCody_1.2.3_aarch64.dmg"
        } else {
            "WorkCody_1.2.3_arm64.deb"
        };
        let mut release = Release {
            tag_name: "v1.2.3".into(),
            body: None,
            draft: false,
            prerelease: false,
            assets: vec![Asset {
                name: name.into(),
                size: 3,
                digest: Some(
                    "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
                        .into(),
                ),
            }],
        };
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join(name);
        fs::write(&dest, "abc").unwrap();
        assert!(fetch(&release, &current, "1.2.3", dir.path()).is_ok());
        assert!(fetch(&release, &current, "1.2.4", dir.path()).is_err());
        assert!(fetch(&release, &v, "1.2.3", dir.path()).is_err());
        fs::write(&dest, "bad").unwrap();
        assert!(fetch(&release, &current, "1.2.3", dir.path()).is_err());
        assert_eq!(fs::read(&dest).unwrap(), b"bad");
        release.assets[0].name = "../unsafe".into();
        assert!(release.installer(&v).is_none());
        release.assets[0].name = name.into();
        release.assets[0].digest = None;
        assert!(release.installer(&v).is_none());
    }

    #[test]
    #[ignore = "downloads the public installer into a temporary folder"]
    fn public_download() {
        let latest = latest_release().unwrap();
        let v = latest.version().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = fetch(&latest, &Version::new(0, 0, 0), &v.to_string(), dir.path()).unwrap();
        assert!(matches(
            &mut File::open(path).unwrap(),
            latest.installer(&v).unwrap()
        ));
    }
}
