//! Read-only release checks. Neither the repository nor any URL comes from the webview.
use crate::process;
use semver::Version;
use serde::{Deserialize, Serialize};
use std::path::Path;

const LATEST: &str = "https://api.github.com/repos/xukongwanli/WorkCody/releases/latest";
const RELEASES: &str = "https://github.com/xukongwanli/WorkCody/releases";
const QUERY: &str = r#"query=query {
  repository(owner: "xukongwanli", name: "WorkCody") {
    latestRelease { tag_name: tagName body: description draft: isDraft prerelease: isPrerelease }
  }
}"#;
const INVALID: &str = "GitHub did not return a valid stable WorkCody release.";

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum Check {
    Available { version: String, notes: String },
    Current { version: String },
    Unpublished,
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    body: Option<String>,
    draft: bool,
    prerelease: bool,
}

fn compare(release: Release, current: &Version) -> Result<Check, String> {
    let tag = release
        .tag_name
        .strip_prefix('v')
        .unwrap_or(&release.tag_name);
    let latest = Version::parse(tag).map_err(|_| INVALID)?;
    if release.draft || release.prerelease || !latest.pre.is_empty() {
        return Err(INVALID.into());
    }
    let version = latest.to_string();
    if latest.cmp_precedence(current).is_gt() {
        Ok(Check::Available {
            version,
            notes: release.body.unwrap_or_default().trim().to_owned(),
        })
    } else {
        Ok(Check::Current { version })
    }
}

fn public_response(response: &[u8], current: &Version) -> Result<Check, String> {
    let text = std::str::from_utf8(response).map_err(|_| INVALID)?;
    let (body, status) = text.rsplit_once('\n').ok_or(INVALID)?;
    match status {
        "200" => compare(serde_json::from_str(body).map_err(|_| INVALID)?, current),
        "404" => Err(
            "No public release found. For a private repository, select GitHub CLI and check again."
                .into(),
        ),
        "403" | "429" => Err("GitHub denied or rate-limited this request. Try again later.".into()),
        _ => Err("GitHub is unavailable. Try again later.".into()),
    }
}

fn cli_response(response: &[u8], current: &Version) -> Result<Check, String> {
    let mut repo: serde_json::Value = serde_json::from_slice(response).map_err(|_| INVALID)?;
    let release = repo.get_mut("latestRelease").ok_or(INVALID)?.take();
    if release.is_null() {
        return Ok(Check::Unpublished);
    }
    compare(
        serde_json::from_value(release).map_err(|_| INVALID)?,
        current,
    )
}

pub fn check(current: &Version, use_cli: bool) -> Result<Check, String> {
    if use_cli {
        // gh handles authentication. WorkCody never requests or stores GitHub tokens.
        let gh = process::find("gh")
            .ok_or("Install GitHub CLI and run gh auth login to check private releases.")?;
        let data = process::run(&gh, &["api", "graphql", "--hostname", "github.com",
            "-f", QUERY, "--jq", ".data.repository"], &[], 12)
            .map_err(|_| "GitHub CLI could not read WorkCody releases. Check your network, gh auth status and repository access.")?;
        cli_response(&data, current)
    } else {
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
        public_response(&data, current)
    }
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
            public_response(response, &Version::new(0, 1, 9)),
            Ok(Check::Available {
                version: "0.1.10".into(),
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
                public_response(data.as_bytes(), &Version::new(0, 1, 2)),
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
                public_response(format!("{data}\n200").as_bytes(), &Version::new(1, 0, 0)).is_err()
            );
        }
    }

    #[test]
    fn unavailable_public_data_never_claims_current_or_leaks_errors() {
        for code in [403, 404, 429, 502, 200] {
            let response = format!("sensitive diagnostic\n{code}");
            let err = public_response(response.as_bytes(), &Version::new(0, 1, 2)).unwrap_err();
            assert!(!err.contains("sensitive"));
        }
    }

    #[test]
    fn private_checks_distinguish_missing_access_from_no_release() {
        let current = Version::new(0, 1, 2);
        assert_eq!(
            cli_response(br#"{"latestRelease":null}"#, &current),
            Ok(Check::Unpublished)
        );
        for data in ["null", "{}", "invalid response"] {
            assert!(cli_response(data.as_bytes(), &current).is_err());
        }
        let response = br#"{"latestRelease":{"tag_name":"v1.0.0","draft":false,"prerelease":false,"body":null}}"#;
        assert_eq!(
            cli_response(response, &current),
            Ok(Check::Available {
                version: "1.0.0".into(),
                notes: String::new()
            })
        );
    }
}
