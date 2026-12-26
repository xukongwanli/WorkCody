//! Guest API traffic is bound to the official instance. No URL, token or
//! client clock supplied by the webview participates in an authorization.
#[cfg(test)]
mod loopback;
use super::*;
use sha2::{Digest, Sha256};

const UNAVAILABLE: &str =
    "Could not verify Hong Kong guest access. Check your network and refresh before retrying.";
const INVALID: &str = "Unexpected guest response. Refresh Hong Kong access.";
const SAVE: &str = "Could not save guest access securely. Retry on this device.";
const EXPIRED: &str = "Guest access expired. Renew if available, then reconnect manually.";

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Claim,
    Refresh,
    Renew,
    #[serde(skip)]
    Background,
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum State {
    Active,
    Expired,
    Banned,
    Revoked,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Grant {
    status: State,
    expires_at: u64,
    remaining_seconds: u64,
    renewals_left: u8,
}

#[derive(Deserialize)]
struct Reply {
    #[serde(flatten)]
    grant: Grant,
    token: Option<String>,
}

#[derive(Default)]
pub(super) struct Access {
    grant: Option<Grant>,
    checked: Option<Instant>,
    last_attempt: Option<Instant>,
    pending: Option<(Uuid, Action)>,
    pub(super) error: Option<String>,
}

impl Access {
    pub(super) fn blocks_switch(&self) -> bool {
        self.pending
            .is_some_and(|(_, action)| matches!(action, Action::Claim | Action::Renew))
    }
    pub(super) fn checking(&self) -> bool {
        self.pending.is_some()
    }
    pub(super) fn current(&self) -> Option<Grant> {
        let mut view = self.grant.clone()?;
        view.remaining_seconds = view
            .remaining_seconds
            .saturating_sub(self.checked?.elapsed().as_secs());
        if view.remaining_seconds == 0 && view.status == State::Active {
            view.status = State::Expired;
        }
        Some(view)
    }
    fn denial(&self) -> Option<&'static str> {
        match self.current()?.status {
            State::Active => None,
            State::Expired => Some(EXPIRED),
            State::Banned => Some("This guest has been banned from Hong Kong."),
            State::Revoked => Some("Hong Kong guest access was revoked."),
        }
    }
}

pub(crate) fn selector(token: &[u8]) -> Option<&str> {
    let (id, signature) = std::str::from_utf8(token).ok()?.split_once('.')?;
    let valid = |s: &str| {
        s.len() == 64
            && s.bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    };
    (valid(id) && valid(signature)).then_some(id)
}

pub(super) fn load() -> Result<Option<Vec<u8>>, String> {
    #[cfg(target_os = "macos")]
    let value = match get_generic_password(GUEST_SERVICE, &Relay::hk().account()) {
        Ok(bytes) => Some(bytes),
        Err(e) if e.code() == -25300 => None,
        Err(_) => return Err("Unlock macOS Keychain to check guest access.".into()),
    };
    #[cfg(target_os = "linux")]
    let value = crate::linux_token::load()?;
    if value.as_ref().is_some_and(|t| selector(t).is_none()) {
        return Err("Invalid saved guest credential. Check this device’s guest storage.".into());
    }
    Ok(value)
}

// A locked keychain or a signature change must never cause periodic prompts.
// A user-initiated refresh can ask macOS to authorize a read.
#[cfg(target_os = "macos")]
fn background_load() -> Result<Option<Vec<u8>>, String> {
    use security_framework::item::{ItemClass, ItemSearchOptions, SearchResult};
    let records = ItemSearchOptions::new()
        .class(ItemClass::generic_password())
        .service(GUEST_SERVICE)
        .account(&Relay::hk().account())
        .load_data(true)
        .skip_authenticated_items(true)
        .search();
    if let Ok(mut records) = records {
        if let Some(SearchResult::Data(bytes)) = records.pop() {
            if selector(&bytes).is_some() {
                return Ok(Some(bytes));
            }
        }
    }
    Err("Refresh guest access to authorize the Keychain read.".into())
}

fn store(bytes: &[u8]) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return security_framework::passwords::set_generic_password(
        GUEST_SERVICE,
        &Relay::hk().account(),
        bytes,
    )
    .map_err(|_| SAVE.into());
    #[cfg(target_os = "linux")]
    return crate::linux_token::store(bytes);
}

fn request(resources: &Path, body: Value) -> Result<Reply, String> {
    send_request(resources, "https://hk.relay.workcody.app/v1/guest", body)
}

fn send_request(resources: &Path, url: &str, body: Value) -> Result<Reply, String> {
    let ca = resources.join("hong-kong.crt");
    let bytes = process::run(
        Path::new("/usr/bin/curl"),
        &[
            "-q",
            "--noproxy",
            "*",
            "-fsS",
            "--max-time",
            "8",
            "--max-filesize",
            "4096",
            "--cacert",
            ca.to_str().ok_or(UNAVAILABLE)?,
            "-H",
            "Content-Type: application/json",
            "--data-binary",
            "@-",
            url,
        ],
        body.to_string().as_bytes(),
        10,
    )
    .map_err(|_| UNAVAILABLE)?;
    let reply: Reply = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    if reply.grant.renewals_left > 3
        || reply.grant.remaining_seconds > 86400
        || (reply.grant.status == State::Active && reply.grant.remaining_seconds == 0)
    {
        return Err(INVALID.into());
    }
    Ok(reply)
}

fn identity(seed: &str) -> String {
    use std::fmt::Write;
    Sha256::digest(seed.as_bytes())
        .iter()
        .fold(String::with_capacity(64), |mut s, b| {
            write!(s, "{b:02x}").unwrap();
            s
        })
}

// Reuse the registration seed if a reply was lost or saving failed.
// Only the final credential goes in the Keychain, once.
fn pending(path: &Path) -> Result<String, String> {
    let dir = path.parent().ok_or(SAVE)?;
    fs::create_dir_all(dir).map_err(|_| SAVE)?;
    let mut file = NamedTempFile::new_in(dir).map_err(|_| SAVE)?;
    let seed = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    file.write_all(seed.as_bytes())
        .and_then(|_| file.as_file().sync_all())
        .map_err(|_| SAVE)?;
    match file.persist_noclobber(path) {
        Ok(_) => Ok(seed),
        Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists => {
            use std::os::unix::fs::MetadataExt;
            let meta = fs::symlink_metadata(path).map_err(|_| SAVE)?;
            if !meta.is_file() || meta.mode() & 0o077 != 0 || meta.nlink() != 1 || meta.len() != 64
            {
                return Err(SAVE.into());
            }
            let seed = fs::read_to_string(path).map_err(|_| SAVE)?;
            if !seed.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err(SAVE.into());
            }
            Ok(seed)
        }
        _ => Err(SAVE.into()),
    }
}

fn access(
    action: Action,
    previous: Option<Grant>,
    token: Option<Vec<u8>>,
    path: &Path,
    call: impl Fn(Value) -> Result<Reply, String>,
    save: impl Fn(&[u8]) -> Result<(), String>,
) -> Result<Option<Grant>, String> {
    let Some(bytes) = token else {
        if matches!(action, Action::Refresh | Action::Background) {
            return Ok(None);
        }
        if action != Action::Claim {
            return Err("Continue as Guest first.".into());
        }
        let seed = pending(path)?;
        let expected = identity(&seed);
        let reply = call(json!({"action":"claim","seed":seed}))?;
        let token = reply.token.ok_or(INVALID)?;
        if selector(token.as_bytes()) != Some(expected.as_str()) {
            return Err(INVALID.into());
        }
        save(token.as_bytes())?;
        let _ = fs::remove_file(path);
        return Ok(Some(reply.grant));
    };
    let token = std::str::from_utf8(&bytes).map_err(|_| INVALID)?;
    let status = || call(json!({"action":"status","token":token}));
    let reply = if action == Action::Renew {
        let before = previous.ok_or("Refresh guest access before renewing.")?;
        if before.renewals_left == 0 || matches!(before.status, State::Banned | State::Revoked) {
            return Err("No guest renewals available.".into());
        }
        let ordinal = 4 - before.renewals_left;
        // Never automatically issue another renewal after a lost reply.
        match call(json!({"action":"renew","token":token,"renewal":ordinal})) {
            Ok(r) => r,
            Err(e) => {
                let current = status()?;
                if current.grant.renewals_left >= before.renewals_left
                    && !matches!(current.grant.status, State::Banned | State::Revoked)
                {
                    return Err(e);
                }
                current
            }
        }
    } else {
        status()?
    };
    if reply.token.is_some() {
        return Err(INVALID.into());
    }
    Ok(Some(reply.grant))
}

impl Manager {
    pub(super) fn require_guest(&self) -> Result<(), String> {
        if self.settings.relay == Relay::hk() {
            if let Some(e) = self.access.denial() {
                return Err(e.into());
            }
            if self.access.grant.is_none() {
                return Err("Continue as Guest or refresh Hong Kong access first.".into());
            }
        }
        Ok(())
    }

    pub fn refresh_due(&mut self) -> bool {
        #[cfg(feature = "ui-check")]
        if crate::ui_check::enabled() {
            return false;
        }
        if self.closing || self.settings.relay != Relay::hk() || self.access.checking() {
            return false;
        }
        self.sync_credential();
        if !matches!(self.credential, Credential::Saved(_)) {
            return false;
        }
        self.access
            .last_attempt
            .is_none_or(|at| at.elapsed() >= Duration::from_secs(60))
    }

    pub fn guest_access(state: &Mutex<Self>, action: Action) -> Result<(), String> {
        #[cfg(feature = "ui-check")]
        if crate::ui_check::enabled() {
            return Err("Guest access is disabled in UI checks.".into());
        }
        let request_id = Uuid::new_v4();
        let (resources, path, previous) = {
            let mut m = state.lock().unwrap();
            if m.closing || m.settings.relay != Relay::hk() || m.access.checking() {
                return Err("Select Hong Kong and wait for the current check to finish.".into());
            }
            m.sync_credential();
            m.access.pending = Some((request_id, action));
            (
                m.resources.clone(),
                m.path.with_file_name("guest.pending"),
                m.access.current(),
            )
        };
        let start = Instant::now();
        let token = match action {
            #[cfg(target_os = "macos")]
            Action::Background => background_load(),
            _ => load(),
        };
        let result = token.and_then(|token| {
            access(
                action,
                previous,
                token,
                &path,
                |body| request(&resources, body),
                store,
            )
        });
        let mut m = state.lock().unwrap();
        if m.access.pending != Some((request_id, action))
            || m.settings.relay != Relay::hk()
            || m.closing
        {
            return Err("The relay changed. Refresh guest access.".into());
        }
        m.access.pending = None;
        let login = m.login.clone();
        m.sync_credential();
        if action != Action::Claim && !Arc::ptr_eq(&login, &m.login) {
            return Err("The saved credential changed. Refresh guest access.".into());
        }
        m.access.last_attempt = Some(start);
        match result {
            Ok(grant) => {
                m.access.grant = grant;
                m.access.checked = Some(start);
                m.access.error = None;
                m.enforce_guest();
                Ok(())
            }
            Err(e) => {
                // A failed refresh must never reset the monotonic countdown.
                m.access.error = Some(e.clone());
                Err(e)
            }
        }
    }

    pub(super) fn enforce_guest(&self) {
        if self.settings.relay == Relay::hk() && !self.access.blocks_switch() {
            if let Some(reason) = self.access.denial() {
                for session in self.sessions.values() {
                    session.fail(reason)
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn reply(left: u8) -> Reply {
        Reply {
            grant: Grant {
                status: State::Active,
                renewals_left: left,
                expires_at: 86400,
                remaining_seconds: 21600,
            },
            token: None,
        }
    }
    #[test]
    fn one_write_and_recover_lost_replies() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("guest.pending");
        let first = pending(&path).unwrap();
        let token = format!("{}.{}", identity(&first), "a".repeat(64));
        assert!(access(
            Action::Background,
            None,
            None,
            &path,
            |_| panic!(),
            |_| panic!()
        )
        .unwrap()
        .is_none());
        let saved = std::cell::Cell::new(0);
        let save = |bytes: &[u8]| {
            assert!(bytes == token.as_bytes());
            saved.set(saved.get() + 1);
            Ok(())
        };
        assert!(
            access(Action::Refresh, None, None, &path, |_| panic!(), save)
                .unwrap()
                .is_none()
        );
        assert!(access(
            Action::Claim,
            None,
            None,
            &path,
            |_| Err("lost".into()),
            save
        )
        .is_err());
        let mut grant = access(
            Action::Claim,
            None,
            None,
            &path,
            |v| {
                assert!(v["seed"] == first);
                Ok(Reply {
                    token: Some(token.clone()),
                    ..reply(3)
                })
            },
            save,
        )
        .unwrap();
        assert!(!path.exists());
        for left in (0..3).rev() {
            grant = access(
                Action::Renew,
                grant,
                Some(token.clone().into_bytes()),
                &path,
                |v| {
                    assert!(v["token"] == token);
                    if v["action"] == "renew" {
                        assert_eq!(v["renewal"], 3 - left);
                        if left == 2 {
                            return Err("lost".into());
                        }
                    }
                    Ok(reply(left))
                },
                save,
            )
            .unwrap();
        }
        assert_eq!(saved.get(), 1);
        assert!(!serde_json::to_string(&grant).unwrap().contains(&token));
        assert!(access(
            Action::Renew,
            grant,
            Some(token.into_bytes()),
            &path,
            |_| panic!(),
            |_| panic!()
        )
        .is_err());
    }
    #[test]
    fn clock_and_credentials_are_isolated() {
        let mut a = Access {
            checked: Some(Instant::now() - Duration::from_secs(21601)),
            grant: Some(reply(0).grant),
            ..Access::default()
        };
        assert_eq!(a.denial(), Some(EXPIRED));
        a.grant.as_mut().unwrap().status = State::Banned;
        assert!(a.denial().unwrap().contains("banned"));
        assert!(selector(b"legacy-secret").is_none());
        let token = format!("{}.{}", "a".repeat(64), "b".repeat(64));
        let config = client_config(&Relay::hk(), Path::new("."), Some(token.as_bytes()));
        assert_eq!(config["metadatas"]["guest"], "a".repeat(64));
        assert!(!config.to_string().contains(&token));
    }
}
