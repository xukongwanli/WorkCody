//! Only the coarse status and a sanitized result cross the WebView boundary.
use super::*;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Default, PartialEq)]
pub(super) enum Credential {
    #[default]
    Unchecked,
    Missing,
    Saved(Revision),
}

#[cfg(target_os = "linux")]
type Revision = [u8; 32];
#[cfg(target_os = "macos")]
type Revision = u64;

impl Credential {
    pub(super) fn label(&self) -> &'static str {
        match self {
            Self::Unchecked => "unchecked",
            Self::Missing => "missing",
            Self::Saved(_) => "saved",
        }
    }
}

impl Relay {
    #[cfg(target_os = "linux")]
    pub(super) fn revision(&self) -> Credential {
        use sha2::{Digest, Sha256};
        match self.credential() {
            Ok(Some(bytes)) => Credential::Saved(Sha256::digest(bytes).into()),
            _ => Credential::Missing,
        }
    }

    // Background snapshots must never read a password or trigger repeated
    // password access prompts. Check just this account's modification date.
    #[cfg(target_os = "macos")]
    pub(super) fn revision(&self) -> Credential {
        use core_foundation::{
            base::{CFType, TCFType},
            date::CFDate,
            string::CFString,
        };
        use security_framework::item::{ItemClass, ItemSearchOptions, SearchResult};
        #[cfg(feature = "ui-check")]
        if crate::ui_check::enabled() {
            return Credential::Missing;
        }
        let result = ItemSearchOptions::new()
            .class(ItemClass::generic_password())
            .service(if self.official() {
                GUEST_SERVICE
            } else {
                KEYCHAIN_SERVICE
            })
            .account(&self.account())
            .load_attributes(true)
            .search();
        match result {
            Ok(items) => {
                let Some(SearchResult::Dict(attrs)) = items.first() else {
                    return Credential::Unchecked;
                };
                let key = CFString::new("mdat");
                let Some(value) = attrs.find(key.as_CFTypeRef()) else {
                    return Credential::Unchecked;
                };
                // SecItemCopyMatching returned a retained CFDictionary of CFTypes.
                let value = unsafe { CFType::wrap_under_get_rule(*value) };
                match value.downcast::<CFDate>() {
                    Some(date) => Credential::Saved(date.abs_time().to_bits()),
                    None => Credential::Unchecked,
                }
            }
            Err(e) if e.code() == -25300 => Credential::Missing,
            Err(_) => Credential::Unchecked,
        }
    }
}

pub(super) const TIMEOUT: &str =
    "Connection timed out. Check the network and relay port, then retry.";
pub(super) const NETWORK: &str = "Could not reach the relay. Check DNS, network and port.";
pub(super) const CERTIFICATE: &str =
    "TLS certificate verification failed. Check the server name, clock and trusted certificate.";
pub(super) const REJECTED: &str =
    "Relay login rejected. Ask the operator to check access before retrying.";
pub(super) const PORT_BUSY: &str =
    "The local visitor port is busy. Close its other listener and retry.";
pub(super) const START_ERROR: &str =
    "The tunnel could not start. Check for a duplicate name or a busy port.";
pub(super) const EXITED: &str = "The relay helper exited. Check the installation and retry.";

pub(super) fn failure(line: &str) -> Option<&'static str> {
    let line = line.to_ascii_lowercase();
    if line.contains("x509:") || line.contains("certificate") && line.contains("tls") {
        Some(CERTIFICATE)
    } else if line.contains("guest access denied") {
        Some("Guest access denied. Refresh Hong Kong access before reconnecting.")
    } else if line.contains("tunnel name already reserved") {
        Some("Another guest owns this tunnel. Create a new invitation or use the original guest.")
    } else if line.contains("token in login")
        || line.contains("authentication failed")
        || line.contains("authorization failed")
        || line.contains("invalid token")
        || line.contains("login to server failed")
        || line.contains("login to the server failed")
        || line.contains("permission denied by server")
    {
        Some(REJECTED)
    } else if line.contains("address already in use") || line.contains("bind: permission denied") {
        Some(PORT_BUSY)
    } else if line.contains("start error:") || line.contains("start visitor error") {
        Some(START_ERROR)
    } else if line.contains("i/o timeout")
        || line.contains("deadline exceeded")
        || line.contains("connection timed out")
    {
        Some(TIMEOUT)
    } else if line.contains("connect to server error") {
        Some(NETWORK)
    } else {
        None
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Login {
    pub(super) error: Option<String>,
    checked_at: u64,
    elapsed_ms: u64,
}

impl Login {
    pub(super) fn new(start: Instant, error: Option<String>) -> Self {
        Self {
            error,
            checked_at: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64,
            elapsed_ms: start.elapsed().as_millis() as u64,
        }
    }
}

pub(super) type LastLogin = Arc<Mutex<Option<Login>>>;

pub(super) fn probe(resources: &Path, relay: &Relay, token: Option<&[u8]>) -> Result<(), String> {
    let config = client_config(relay, resources, token);
    // No visitor, proxy, listener, T3 calls or local forwarding.
    let (mut child, _config) = spawn(resources, &config, &json!({}), token, false)?;
    let stdout = child.stdout.take().expect("frpc stdout is piped");
    let (send, recv) = std::sync::mpsc::channel();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let outcome = if let Some(error) = failure(&line) {
                Err(error)
            } else if line.contains("login to server success") {
                Ok(())
            } else {
                continue;
            };
            let _ = send.send(outcome);
            break;
        }
    });
    let outcome = recv.recv_timeout(Duration::from_secs(15));
    process::stop(&mut child);
    match outcome {
        Ok(result) => result.map_err(str::to_owned),
        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => Err(TIMEOUT.into()),
        Err(_) => Err(EXITED.into()),
    }
}

impl Manager {
    pub(super) fn sync_credential(&mut self) {
        // The claim can write a new credential while a snapshot is being read.
        // Let the request reconcile that revision once, under the same lock.
        if !self.access.blocks_switch() {
            self.update_credential(self.settings.relay.revision());
        }
    }

    fn update_credential(&mut self, revision: Credential) {
        if self.credential != revision {
            self.credential = revision;
            self.access = guest::Access::default();
            // Detach old readers too. A late event cannot authenticate a new credential.
            self.login = LastLogin::default();
            for session in self.sessions.values() {
                session.fail("Relay access changed. Check the credential and reconnect.");
            }
        }
    }

    pub fn test_connection(state: &Mutex<Self>, expected: Relay) -> Result<(), String> {
        let (resources, login) = {
            let mut manager = state.lock().unwrap();
            if expected != manager.settings.relay || manager.closing || manager.testing {
                return Err(
                    "Check the selected relay and wait for any current test to finish.".into(),
                );
            }
            manager.sync_credential();
            if let Err(error) = manager.require_guest() {
                *manager.login.lock().unwrap() = Some(Login::new(Instant::now(), Some(error)));
                return Ok(());
            }
            manager.testing = true;
            (manager.resources.clone(), manager.login.clone())
        };
        // Keychain prompts and the bounded control login run outside the manager lock.
        let start = Instant::now();
        let result = expected
            .credential()
            .and_then(|token| probe(&resources, &expected, token.as_deref()));
        let mut manager = state.lock().unwrap();
        manager.testing = false;
        manager.sync_credential();
        if !Arc::ptr_eq(&login, &manager.login) || manager.closing {
            return Err("The relay or credential changed. Test the selected relay again.".into());
        }
        *login.lock().unwrap() = Some(Login::new(start, result.err()));
        Ok(())
    }

    pub fn move_hk_profiles(&mut self) -> Result<(), String> {
        self.sync_credential();
        if self.settings.relay != Relay::hk()
            || !self.sessions.is_empty()
            || self.testing
            || !self
                .login
                .lock()
                .unwrap()
                .as_ref()
                .is_some_and(|v| v.error.is_none())
        {
            return Err("Stop all tunnels and test the new Hong Kong relay before moving saved connections.".into());
        }
        let mut next = self.settings.clone();
        next.move_profiles()?;
        self.persist(&next)?;
        self.settings = next;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probe_errors_are_distinct_and_redacted() {
        for (message, expected) in [
            (
                "connect to server error: x509: certificate has expired",
                CERTIFICATE,
            ),
            (
                "connect to server error: token in login doesn't match token from configuration",
                REJECTED,
            ),
            ("connect to server error: dial tcp: i/o timeout", TIMEOUT),
            ("connect to server error: connection refused", NETWORK),
            (
                "start error: listen tcp: bind: address already in use",
                PORT_BUSY,
            ),
        ] {
            assert_eq!(
                failure(&format!("{message} sensitive-output")),
                Some(expected)
            );
        }
    }

    #[test]
    fn removing_or_replacing_a_credential_clears_the_last_login() {
        let dir = tempfile::tempdir().unwrap();
        let mut manager = Manager::load(dir.path().into(), PathBuf::new());
        manager.update_credential(Credential::Saved(Revision::default()));
        *manager.login.lock().unwrap() = Some(Login::new(Instant::now(), None));
        manager.update_credential(Credential::Saved(Revision::default()));
        assert!(manager.login.lock().unwrap().is_some());
        manager.update_credential(Credential::Missing);
        assert!(manager.login.lock().unwrap().is_none());
        *manager.login.lock().unwrap() = Some(Login::new(Instant::now(), Some(REJECTED.into())));
        manager.update_credential(Credential::Saved(Revision::default()));
        assert!(manager.login.lock().unwrap().is_none());
    }

    #[test]
    fn change_of_address_invalidates_late_results_and_blocks_migration() {
        let dir = tempfile::tempdir().unwrap();
        let mut manager = Manager::load(dir.path().into(), PathBuf::new());
        let old = manager.login.clone();
        manager.save(Relay::legacy()).unwrap();
        manager.save(Relay::hk()).unwrap();
        *old.lock().unwrap() = Some(Login::new(Instant::now(), None));
        assert!(manager.view().authentication.is_none());
        assert!(manager.move_hk_profiles().is_err());
    }
}
