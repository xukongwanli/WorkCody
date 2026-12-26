use crate::process::{find, home, read_json, run, version};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    env, fs,
    path::{Path, PathBuf},
};
use url::{Host, Url};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Local {
    pub device_name: String,
    pub t3_version: Option<String>,
    pub codex_version: Option<String>,
    pub service_port: Option<u16>,
    pub service_ready: bool,
    pub links: Vec<Link>,
    pub links_error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Link {
    pub method: Option<&'static str>,
    pub tunnel_name: Option<String>,
    #[serde(skip)]
    pub visitor_port: Option<u16>,
    #[serde(skip)]
    origin: Option<String>,
    last_connected: Option<String>,
    t3_version: Option<String>,
    pub id: String,
    pub name: String,
    pub reachable: Option<bool>,
    pub access: Option<String>,
    pub expired: bool,
}

#[derive(Deserialize)]
pub struct LinkInput {
    url: String,
    code: String,
    access: Access,
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Access {
    ApprovalRequired,
    ReadOnly,
}

fn cli() -> Result<PathBuf, String> {
    find("t3").ok_or_else(|| "Install the t3 command from T3 Code first.".into())
}

pub fn service() -> Option<(u16, String)> {
    let data = env::var_os("T3CODE_HOME")
        .map(PathBuf::from)
        .or_else(|| home().map(|p| p.join(".t3")))?
        .join("userdata");
    let runtime = read_json(&data.join("server-runtime.json"))?;
    let port = u16::try_from(runtime.get("port")?.as_u64()?)
        .ok()
        .filter(|p| *p > 0)?;
    let expected = fs::read_to_string(data.join("environment-id")).ok()?;
    let address = format!("http://127.0.0.1:{port}/.well-known/t3/environment");
    let bytes = run(
        Path::new("/usr/bin/curl"),
        &["-q", "--noproxy", "*", "-fsS", "--max-time", "2", &address],
        &[],
        3,
    )
    .ok()?;
    verify_descriptor(&bytes, expected.trim()).map(|label| (port, label))
}

fn verify_descriptor(bytes: &[u8], expected: &str) -> Option<String> {
    let value: Value = serde_json::from_slice(bytes).ok()?;
    if expected.is_empty() || value["environmentId"].as_str()? != expected {
        return None;
    }
    Some(value["label"].as_str()?.to_owned())
}

pub(crate) fn parse_links(data: &[u8]) -> Option<Vec<Link>> {
    let rows: Vec<Value> = serde_json::from_slice(data).ok()?;
    rows.into_iter()
        .map(|item| {
            let status = item["status"].as_str();
            // A list of alternate origins gives no proof of which was used.
            // Pass only a transport classification to the webview, never URLs.
            let origin = item["urls"]
                .as_array()
                .filter(|urls| urls.len() == 1)
                .and_then(|urls| urls[0].as_str())
                .and_then(|raw| endpoint(raw).ok())
                .and_then(|raw| Url::parse(&raw).ok());
            let method = origin.as_ref().map(|url| {
                if url.scheme() == "https" {
                    "https"
                } else {
                    "loopback"
                }
            });
            let visitor_port = origin
                .as_ref()
                .filter(|url| url.scheme() == "http" && url.host_str() == Some("127.0.0.1"))
                .and_then(|url| url.port());
            Some(Link {
                method,
                visitor_port,
                origin: origin.map(|url| url.origin().ascii_serialization()),
                tunnel_name: None,
                last_connected: item["lastReachedAt"].as_str().map(str::to_owned),
                t3_version: item["t3Version"]
                    .as_str()
                    .and_then(|s| semver::Version::parse(s.trim_start_matches('v')).ok())
                    .map(|v| v.to_string()),
                id: item["environmentId"].as_str()?.to_string(),
                name: item["label"].as_str()?.to_string(),
                access: item["access"].as_str().map(str::to_owned),
                reachable: match status {
                    Some("reachable") => Some(true),
                    Some("unreachable") => Some(false),
                    _ => None,
                },
                expired: status == Some("expired"),
            })
        })
        .collect()
}

// Keep normalized addresses in the native process. The wizard can ask for
// the ID of a unique match without receiving T3 URLs or refreshing the CLI.
#[derive(Default)]
pub struct LinkIndex(Vec<(String, String)>);

impl LinkIndex {
    pub fn refresh(&mut self, links: &[Link]) {
        self.0 = links
            .iter()
            .filter_map(|link| Some((link.origin.clone()?, link.id.clone())))
            .collect();
    }

    pub fn lookup(&self, raw: &str) -> Option<String> {
        let candidate = endpoint(raw).ok()?;
        let mut hits = self.0.iter().filter(|(origin, _)| origin == &candidate);
        let (_, id) = hits.next()?;
        hits.next().is_none().then(|| id.clone())
    }
}

fn list(path: &Path) -> Result<Vec<Link>, String> {
    let bytes = run(path, &["environment", "list", "--json"], &[], 12)
        .map_err(|_| "Could not list links. Check T3 Code and refresh.")?;
    parse_links(&bytes)
        .ok_or_else(|| "Unrecognized T3 response. Check the installed version.".into())
}

pub fn inspect() -> Local {
    let cli = find("t3");
    let service = service();
    let (t3_version, codex_version, links) = std::thread::scope(|scope| {
        let t3 = scope.spawn(|| version(cli.as_deref()));
        let codex = scope.spawn(|| version(find("codex").as_deref()));
        let links = match (cli.as_deref(), service.as_ref()) {
            (Some(path), Some(_)) => list(path),
            (None, _) => Err("Install the t3 CLI from T3 Code to view links.".into()),
            (_, None) => Err("Open T3 Code to check your links.".into()),
        };
        (
            t3.join().unwrap_or_default(),
            codex.join().unwrap_or_default(),
            links,
        )
    });
    Local {
        device_name: service
            .as_ref()
            .map(|s| s.1.clone())
            .unwrap_or_else(|| "This device".into()),
        t3_version,
        codex_version,
        service_port: service.as_ref().map(|s| s.0),
        service_ready: service.is_some(),
        links_error: links.as_ref().err().cloned(),
        links: links.unwrap_or_default(),
    }
}

fn endpoint(raw: &str) -> Result<String, String> {
    let error = "Use an HTTPS address or HTTP on localhost, without a pairing token or path.";
    let trimmed = raw.trim();
    if trimmed.contains(['\\', '@']) || trimmed.chars().any(char::is_whitespace) {
        return Err(error.into());
    }
    let url = Url::parse(trimmed).map_err(|_| error)?;
    let local = match url.host() {
        Some(Host::Domain(name)) => name == "localhost",
        Some(Host::Ipv4(ip)) => ip.is_loopback(),
        Some(Host::Ipv6(ip)) => ip.is_loopback(),
        _ => false,
    };
    if !(url.scheme() == "https" || (url.scheme() == "http" && local))
        || url.host().is_none()
        || url.port() == Some(0)
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
    {
        return Err(error.into());
    }
    Ok(url.origin().ascii_serialization())
}

fn batch(input: LinkInput) -> Result<(String, &'static str), String> {
    let url = endpoint(&input.url)?;
    let code = input.code.trim();
    if code.is_empty()
        || code.len() > 2048
        || !code.bytes().all(|b| b.is_ascii_graphic())
        || code.contains(['#', '/', '?'])
    {
        return Err("Paste just the one-time pairing code, without the URL.".into());
    }
    let mode = match input.access {
        Access::ApprovalRequired => "approval-required",
        Access::ReadOnly => "read-only",
    };
    Ok((format!("{url} {code}\n"), mode))
}

pub fn link(input: LinkInput) -> Result<(), String> {
    let (line, mode) = batch(input)?;
    let output = run(
        &cli()?,
        &["environment", "link", "--from", "-", "--access", mode],
        line.as_bytes(),
        30,
    )
    .map_err(|_| "Link failed. Check the address, service and one-time code in T3 Code.")?;
    // Batch mode skips existing links. Never report a skipped pairing as a grant.
    if String::from_utf8_lossy(&output).contains("already linked") {
        return Err("Already linked. Review the existing access in T3 Code.".into());
    }
    Ok(())
}

pub fn unlink(id: String) -> Result<bool, String> {
    if id.is_empty()
        || id.starts_with('-')
        || id.len() > 160
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
    {
        return Err("Invalid T3 environment ID.".into());
    }
    let message = run(&cli()?, &["environment", "unlink", &id], &[], 20)
        .map_err(|_| "Could not remove the link. Check T3 Code and refresh.")?;
    let text = String::from_utf8_lossy(&message);
    if text.contains("No linked environment") {
        return Err("Link no longer exists. Refresh the list.".into());
    }
    Ok(text.contains("and ended its session there"))
}

#[cfg(target_os = "linux")]
pub fn open() -> Result<(), String> {
    let (port, _) = service().ok_or(
        "Start T3 Code on this device first. For a CLI installation, run t3 serve in a terminal.",
    )?;
    // Open only the verified T3 loopback origin. Keep authentication material
    // out of the URL and the process list.
    let url = format!("http://127.0.0.1:{port}/");
    crate::process::open_browser(&url)
}

#[cfg(target_os = "macos")]
pub fn open() -> Result<(), String> {
    for app in ["T3 Code (Beta)", "T3 Code"] {
        if run(Path::new("/usr/bin/open"), &["-a", app], &[], 5).is_ok() {
            return Ok(());
        }
    }
    Err("Could not open T3 Code. Check that the desktop app is installed.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn require_actual_t3_identity() {
        let data = br#"{"environmentId":"local","label":"Laptop"}"#;
        assert!(verify_descriptor(data, "other").is_none());
        assert_eq!(verify_descriptor(data, "local").as_deref(), Some("Laptop"));
        assert!(verify_descriptor(b"{}", "").is_none());
    }
    #[test]
    fn metadata_does_not_infer_a_running_tunnel_or_expose_origins() {
        let links=parse_links(br#"[{"environmentId":"one","label":"Desk","urls":["http://127.0.0.1:12345"],"lastReachedAt":"2026-05-06T03:22:00Z"},{"environmentId":"two","label":"Laptop","urls":["https://example.org","http://127.0.0.1:12345"]}]"#).unwrap();
        assert_eq!(links[0].visitor_port, Some(12345));
        assert_eq!(links[0].method, Some("loopback"));
        assert_eq!(
            links[0].last_connected.as_deref(),
            Some("2026-05-06T03:22:00Z")
        );
        assert!(links[1].method.is_none());
        assert!(!serde_json::to_string(&links).unwrap().contains("12345"));
    }
    #[test]
    fn only_unique_normalized_origins_identify_a_link() {
        let mut index = LinkIndex::default();
        let links = parse_links(br#"[{"environmentId":"one","label":"Desk","urls":["https://example.org/"]},{"environmentId":"two","label":"Other","urls":["https://example.org"]}]"#).unwrap();
        index.refresh(&links[..1]);
        assert_eq!(
            index.lookup("https://EXAMPLE.ORG:443").as_deref(),
            Some("one")
        );
        assert!(index.lookup("https://example.org:8443").is_none());
        assert!(index.lookup("https://example.org/?token=ignored").is_none());
        assert!(!serde_json::to_string(&links)
            .unwrap()
            .contains("example.org"));
        index.refresh(&links);
        assert!(index.lookup("https://example.org").is_none());
        index.refresh(&[]);
        assert!(index.lookup("https://example.org").is_none());
    }

    #[test]
    fn status_is_not_inferred_from_saved_links() {
        let links = parse_links(
            br#"[{"environmentId":"id","label":"Desk","status":"expired","access":"read-only"}]"#,
        )
        .unwrap();
        assert!(links[0].expired);
        assert_eq!(links[0].reachable, None);
        assert!(parse_links(br#"{"v2":[]}"#).is_none());
    }
    #[test]
    fn only_safe_origins() {
        for raw in [
            "http://127.0.0.1:4567",
            "http://[::1]:321",
            "https://example.com/",
        ] {
            assert!(endpoint(raw).is_ok(), "{raw}");
        }
        for raw in [
            "http://192.168.1.2",
            "https://user@domain",
            "http://127.0.0.1.evil",
            "https://domain/#token=s",
            "https://domain?token=s",
            "file:///tmp/a",
            "https://a\nhttps://b",
        ] {
            assert!(endpoint(raw).is_err(), "{raw}");
        }
    }
    #[test]
    fn prevent_extra_batch_rows() {
        let row = |code: &str| {
            batch(LinkInput {
                url: "http://localhost:4422/".into(),
                code: code.into(),
                access: Access::ApprovalRequired,
            })
        };
        assert!(row("code\nhttps://elsewhere other").is_err());
        assert!(row("https://host/#token=secret").is_err());
        assert_eq!(
            row("one-code").unwrap(),
            (
                "http://localhost:4422 one-code\n".into(),
                "approval-required"
            )
        );
    }
}
