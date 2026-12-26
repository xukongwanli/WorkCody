//! One frpc per direction. Relay settings never contain credentials.
//! A dropped session terminates its own child.
mod health;
#[cfg(test)]
mod loopback;
mod migration;
mod session;

use crate::{process, t3};
use command_fds::{CommandFdExt, FdMapping};
use health::{probe, Credential, LastLogin, Login};
#[cfg(target_os = "macos")]
use security_framework::passwords::get_generic_password;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use session::{Session, Status};
use std::{
    collections::BTreeMap,
    fs,
    io::{self, BufRead, BufReader, Write},
    net::{IpAddr, TcpListener},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
use tempfile::NamedTempFile;
use uuid::Uuid;

pub(crate) const HK: &str = "hk.relay.workcody.app";
pub(crate) const HK_PORT: u16 = 7000;
#[cfg(target_os = "macos")]
const KEYCHAIN_SERVICE: &str = "app.workcody.relay";

#[derive(Clone, Serialize, Deserialize, PartialEq)]
pub struct Relay {
    host: String,
    port: u16,
}

impl Relay {
    fn hk() -> Self {
        Self {
            host: HK.into(),
            port: HK_PORT,
        }
    }
    fn valid(&self) -> bool {
        let host = &self.host;
        self.port > 0
            && (host.parse::<IpAddr>().is_ok()
                || (host.len() <= 253
                    && host.split('.').all(|part| {
                        !part.is_empty()
                            && part.len() <= 63
                            && !part.starts_with('-')
                            && !part.ends_with('-')
                            && part
                                .bytes()
                                .all(|ch| ch.is_ascii_alphanumeric() || ch == b'-')
                    })))
    }

    fn account(&self) -> String {
        format!("{}:{}", self.host, self.port)
    }

    fn credential(&self) -> Result<Option<Vec<u8>>, String> {
        #[cfg(feature = "ui-check")]
        if crate::ui_check::enabled() {
            return Err("Test fixture has no relay credential.".into());
        }
        self.load_credential()
    }

    #[cfg(target_os = "linux")]
    fn load_credential(&self) -> Result<Option<Vec<u8>>, String> {
        // Never send the operator token to a custom host or a different port.
        if *self == Self::legacy() {
            crate::linux_token::load(true).map(Some).map_err(|_| {
                "Legacy relay access is missing. Switch to Hong Kong or use Direct.".into()
            })
        } else if *self == Self::hk() {
            crate::linux_token::load(false).map(Some)
        } else {
            Ok(None)
        }
    }

    #[cfg(target_os = "macos")]
    fn load_credential(&self) -> Result<Option<Vec<u8>>, String> {
        match get_generic_password(KEYCHAIN_SERVICE, &self.account()) {
            Ok(token) if !token.is_empty() && token.len() <= 4096 => Ok(Some(token)),
            Err(e) if e.code() == -25300 && !self.official() => Ok(None),
            _ => Err("Relay access is missing or locked in macOS Keychain. Use an authorized Mac or choose Direct. Never ask a teammate for the server token.".into()),
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
struct Settings {
    relay: Relay,
    ports: BTreeMap<String, u16>,
    #[serde(default)]
    profiles: Vec<Profile>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            relay: Relay::hk(),
            ports: BTreeMap::new(),
            profiles: Vec::new(),
        }
    }
}

#[derive(Serialize, Deserialize, Copy, Clone, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Send,
    Receive,
}

// Persist an explicit allowlist. The visitor port lives in the existing
// relay/name mapping and a receiver always checks the live service again.
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Profile {
    #[serde(default)]
    id: Option<String>,
    label: String,
    name: String,
    direction: Direction,
    relay: Relay,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProfileView {
    #[serde(flatten)]
    profile: Profile,
    local_port: Option<u16>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelInput {
    direction: Direction,
    name: String,
    secret: String,
    expected_relay: Relay,
    service_port: Option<u16>,
}

fn validate_name(name: &str) -> Result<(), String> {
    if name.is_empty()
        || name.len() > 64
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
    {
        return Err(
            "Use 1–64 letters, digits, dots, hyphens or underscores for the tunnel name.".into(),
        );
    }
    Ok(())
}

impl TunnelInput {
    fn validate(&self) -> Result<(), String> {
        validate_name(&self.name)?;
        // FRP expands Go templates before parsing the configuration.
        if !(16..=256).contains(&self.secret.len())
            || self.secret.contains("{{")
            || !self.secret.bytes().all(|b| b.is_ascii_graphic())
        {
            return Err("Use a random secret of 16–256 printable ASCII characters without spaces or template expressions.".into());
        }
        Ok(())
    }
    fn private_config(&self, port: u16) -> Value {
        match self.direction {
            Direction::Send => json!({"visitors":[{
                "name": format!("visit-{}",self.name),"type":"stcp","serverName":self.name,
                "secretKey":self.secret,"bindAddr":"127.0.0.1","bindPort":port
            }]}),
            Direction::Receive => json!({"proxies":[{
                "name":self.name,"type":"stcp","secretKey":self.secret,
                "localIP":"127.0.0.1","localPort":port
            }]}),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tunnel {
    id: String,
    name: String,
    direction: Direction,
    local_port: u16,
    status: Status,
    error: Option<&'static str>,
}

pub struct Manager {
    resources: PathBuf,
    path: PathBuf,
    settings: Settings,
    backup: Option<Settings>,
    settings_error: Option<String>,
    credential: Credential,
    login: LastLogin,
    testing: bool,
    sessions: BTreeMap<String, Session>,
    closing: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub relay: Relay,
    pub official_relay: Relay,
    legacy_relay: Relay,
    settings_error: Option<String>,
    credential: &'static str,
    authentication: Option<Login>,
    pub frpc_available: bool,
    pub tunnels: Vec<Tunnel>,
    profiles: Vec<ProfileView>,
}

#[cfg(target_os = "linux")]
impl View {
    pub fn hk_token_present(&self) -> bool {
        if self.relay == self.official_relay {
            self.credential == "saved"
        } else {
            crate::linux_token::load(false).is_ok()
        }
    }
}

impl Manager {
    pub fn load(dir: PathBuf, resources: PathBuf) -> Self {
        let path = dir.join("relay.json");
        let (settings, backup, settings_error) = match Settings::read(&path) {
            Ok((settings, backup)) => (settings, backup, None),
            Err(error) => (Settings::default(), None, Some(error)),
        };
        Self {
            resources,
            path,
            settings,
            backup,
            settings_error,
            credential: Credential::default(),
            login: LastLogin::default(),
            testing: false,
            sessions: BTreeMap::new(),
            closing: false,
        }
    }

    fn persist(&self, settings: &Settings) -> Result<(), String> {
        if let Some(error) = &self.settings_error {
            return Err(error.clone());
        }
        let dir = self.path.parent().ok_or("Invalid settings path.")?;
        let save = || -> io::Result<()> {
            fs::create_dir_all(dir)?;
            if let Some(original) = &self.backup {
                original.backup(dir)?;
            }
            let mut file = NamedTempFile::new_in(dir)?;
            serde_json::to_writer(&mut file, settings)?;
            file.persist(&self.path)?;
            Ok(())
        };
        save().map_err(|_| "Could not save relay settings on this device.".into())
    }

    pub fn save(&mut self, relay: Relay) -> Result<(), String> {
        if !relay.valid() {
            return Err("Check the relay host and TCP port.".into());
        }
        if !self.sessions.is_empty() && relay != self.settings.relay {
            return Err("Stop all tunnels before changing the relay.".into());
        }
        let next = Settings {
            relay,
            ..self.settings.clone()
        };
        self.persist(&next)?;
        if next.relay != self.settings.relay {
            self.credential = Credential::default();
            self.login = LastLogin::default();
        }
        self.settings = next;
        Ok(())
    }

    pub fn save_profile(&mut self, mut input: Profile) -> Result<(), String> {
        validate_name(&input.name)?;
        input.label = input.label.trim().to_owned();
        if !input.relay.valid()
            || input.label.is_empty()
            || input.label.len() > 160
            || input.label.chars().any(char::is_control)
        {
            return Err("Enter a valid name and relay for this connection.".into());
        }
        let mut next = self.settings.clone();
        if next.profiles.iter().any(|p| {
            p.id != input.id
                && p.relay == input.relay
                && p.direction == input.direction
                && p.name == input.name
        }) {
            return Err(
                "This tunnel is already saved. Edit the existing connection instead.".into(),
            );
        }
        if input.id.is_some() {
            let saved = next
                .profiles
                .iter_mut()
                .find(|p| p.id == input.id)
                .ok_or("Connection no longer exists.")?;
            *saved = input;
        } else {
            input.id = Some(Uuid::new_v4().to_string());
            next.profiles.push(input);
        }
        self.persist(&next)?;
        self.settings = next;
        Ok(())
    }

    pub fn forget_profile(&mut self, id: String) -> Result<(), String> {
        let mut next = self.settings.clone();
        next.profiles.retain(|p| p.id.as_ref() != Some(&id));
        if next.profiles.len() == self.settings.profiles.len() {
            return Err("Connection no longer exists.".into());
        }
        // Keep port reservations because T3 may still reference them.
        self.persist(&next)?;
        self.settings = next;
        Ok(())
    }

    pub fn visitor_name(&self, port: u16) -> Option<String> {
        let prefix = format!("{}/", self.settings.relay.port_namespace());
        self.settings.ports.iter().find_map(|(key, &reserved)| {
            if reserved != port {
                return None;
            }
            key.strip_prefix(&prefix).map(str::to_owned)
        })
    }

    pub fn view(&mut self) -> View {
        self.sync_credential();
        let tunnels = self
            .sessions
            .iter_mut()
            .map(|(id, s)| {
                let (status, error) = s.status();
                Tunnel {
                    id: id.clone(),
                    name: s.name.clone(),
                    direction: s.direction,
                    local_port: s.port,
                    status,
                    error,
                }
            })
            .collect();
        View {
            relay: self.settings.relay.clone(),
            official_relay: Relay::hk(),
            legacy_relay: Relay::legacy(),
            settings_error: self.settings_error.clone(),
            credential: self.credential.label(),
            authentication: self.login.lock().unwrap().clone(),
            frpc_available: self.resources.join("frpc").is_file(),
            tunnels,
            profiles: self
                .settings
                .profiles
                .iter()
                .map(|profile| ProfileView {
                    profile: profile.clone(),
                    local_port: if profile.direction == Direction::Send {
                        self.settings
                            .ports
                            .get(&format!(
                                "{}/{}",
                                profile.relay.port_namespace(),
                                profile.name
                            ))
                            .copied()
                    } else {
                        None
                    },
                })
                .collect(),
        }
    }

    fn reserve(&mut self, name: &str) -> Result<TcpListener, String> {
        let key = format!("{}/{}", self.settings.relay.port_namespace(), name);
        let requested = self.settings.ports.get(&key).copied().unwrap_or_default();
        let bind = |port| TcpListener::bind(("127.0.0.1", port));
        if requested != 0 {
            // A just-closed descriptor can remain busy briefly during process launch.
            for delay in [0, 15, 35, 70] {
                thread::sleep(Duration::from_millis(delay));
                match bind(requested) {
                    Ok(listener) => return Ok(listener),
                    Err(e) if e.kind() == io::ErrorKind::AddrInUse => continue,
                    Err(_) => return Err("Cannot bind the saved local port.".into()),
                }
            }
            return Err(format!(
                "Port {requested} is busy. Close its other listener before restarting this link."
            ));
        }
        for _ in 0..32 {
            let listener = bind(0).map_err(|_| "Could not reserve a local port.")?;
            let port = listener
                .local_addr()
                .map_err(|_| "Could not detect the reserved port.")?
                .port();
            if !self.settings.ports.values().any(|p| *p == port) {
                self.settings.ports.insert(key.clone(), port);
                if let Err(e) = self.persist(&self.settings) {
                    self.settings.ports.remove(&key);
                    return Err(e);
                }
                return Ok(listener);
            }
        }
        Err("No free local port. Close unused local listeners and retry.".into())
    }

    pub fn start(&mut self, input: TunnelInput) -> Result<String, String> {
        input.validate()?;
        if let Some(error) = &self.settings_error {
            return Err(error.clone());
        }
        if input.expected_relay != self.settings.relay {
            return Err("The selected relay changed. Refresh and verify the connection.".into());
        }
        if self.closing {
            return Err("WorkCody is quitting.".into());
        }
        if self.sessions.values().any(|s| s.name == input.name) {
            return Err(
                "Choose a distinct name for each direction, or stop the existing tunnel.".into(),
            );
        }
        if !self.resources.join("frpc").is_file() {
            return Err("Reinstall WorkCody with its FRP helper.".into());
        }
        self.sync_credential();
        let credential = self.settings.relay.credential().inspect_err(|error| {
            *self.login.lock().unwrap() = Some(Login::new(Instant::now(), Some(error.clone())));
        })?;
        let mut reserved = None;
        let port = match input.direction {
            Direction::Send => {
                let listener = self.reserve(&input.name)?;
                let port = listener
                    .local_addr()
                    .map_err(|_| "Could not inspect the listener.")?
                    .port();
                reserved = Some(listener);
                port
            }
            Direction::Receive => {
                let (actual, _) = t3::service()
                    .ok_or("Start T3 Code on this device before accepting a connection.")?;
                if input.service_port.is_some_and(|port| port != actual) {
                    return Err(
                        "Port does not match the verified T3 Code service on this device.".into(),
                    );
                }
                actual
            }
        };
        let public = client_config(&self.settings.relay, &self.resources, credential.is_some());
        let private = input.private_config(port);
        drop(reserved);
        let (child, config) = spawn(
            &self.resources,
            &public,
            &private,
            credential.as_deref(),
            false,
        )?;
        let session = Session::new(child, config, input, port, self.login.clone());
        let id = Uuid::new_v4().to_string();
        self.sessions.insert(id.clone(), session);
        Ok(id)
    }

    pub fn started(&mut self, id: &str) -> Result<bool, String> {
        let session = self.sessions.get_mut(id).ok_or("Tunnel was stopped.")?;
        match session.status() {
            (Status::Starting, _) => Ok(false),
            (Status::Running | Status::Reconnecting, _) => Ok(true),
            (Status::Failed, error) => {
                self.sessions.remove(id);
                Err(error.unwrap_or(health::START_ERROR).into())
            }
        }
    }

    // A previous T3 port can be acquired by a different process after T3 quits.
    pub fn maintain(&mut self, service_port: Option<u16>) {
        self.sync_credential();
        for session in self.sessions.values() {
            session.maintain(service_port);
        }
    }

    pub fn active(&self) -> bool {
        !self.sessions.is_empty()
    }

    pub fn stop(&mut self, id: &str) -> Result<(), String> {
        self.sessions
            .remove(id)
            .ok_or("Tunnel is no longer running.")?;
        Ok(())
    }

    pub fn shutdown(&mut self) {
        self.closing = true;
        self.sessions.clear();
    }
}

fn client_config(relay: &Relay, resources: &Path, auth: bool) -> Value {
    let mut tls = json!({"enable":true,"serverName":relay.host});
    if *relay == Relay::legacy() {
        tls["trustedCaFile"] = json!(resources.join("hong-kong-legacy.crt"));
    } else if *relay == Relay::hk() {
        tls["trustedCaFile"] = json!(resources.join("hong-kong.crt"));
    } else {
        tls["useSystemCa"] = json!(true);
    }
    let mut public = json!({
        "serverAddr":relay.host,"serverPort":relay.port,
        "transport":{"tls":tls},"loginFailExit":true,
        "log":{"to":"console","level":"info","disablePrintColor":true},
        "includes":["/dev/stdin"]
    });
    if auth {
        public["auth"] = json!({
            "method":"token","additionalScopes":["HeartBeats","NewWorkConns"],
            "tokenSource":{"type":"file","file":{"path":"/dev/fd/3"}}
        });
    }
    public
}

// FRP first reads the primary file to detect legacy INI, then reopens it.
// An included file is consumed just once, so a pipe is safe there. The relay
// credential goes to a separate anonymous pipe, never argv, env or the file.
fn spawn(
    resources: &Path,
    public: &Value,
    private: &Value,
    token: Option<&[u8]>,
    verify: bool,
) -> Result<(Child, NamedTempFile), String> {
    let mut config = tempfile::Builder::new()
        .suffix(".json")
        .tempfile()
        .map_err(|_| "Could not create local FRP configuration.")?;
    serde_json::to_writer(&mut config, public)
        .map_err(|_| "Could not write local FRP settings.")?;
    let mut command = Command::new(resources.join("frpc"));
    if verify {
        command.arg("verify");
    }
    command
        .env_clear()
        .arg("-c")
        .arg(config.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    if let Some(bytes) = token {
        let (reader, mut writer) = io::pipe().map_err(|_| "Could not create a credential pipe.")?;
        writer
            .write_all(bytes)
            .map_err(|_| "Could not pass a relay credential.")?;
        command
            .fd_mappings(vec![FdMapping {
                parent_fd: reader.into(),
                child_fd: 3,
            }])
            .map_err(|_| "Could not map the credential pipe.")?;
    }
    let mut child = command
        .spawn()
        .map_err(|_| "Could not start the packaged FRP helper.")?;
    process::feed(&mut child, private.to_string().as_bytes())?;
    Ok((child, config))
}

pub fn check_hk(resources: &Path, provision: bool) -> Result<(), String> {
    if !resources.join("hong-kong.crt").is_file() || !resources.join("frpc").is_file() {
        return Err("Run this check from the packaged WorkCody application.".into());
    }
    if provision {
        #[cfg(target_os = "linux")]
        return Err("Use workcody --setup-hk in a terminal on Linux.".into());
        #[cfg(target_os = "macos")]
        return provision_mac(resources);
    }
    let saved = Relay::hk()
        .credential()?
        .ok_or("Missing Hong Kong relay credential.")?;
    probe(resources, &Relay::hk(), Some(&saved))?;
    println!("Hong Kong login verified using the saved credential. Control connection closed.");
    Ok(())
}

// Operator-only entry point. The credential is never sent over IPC.
#[cfg(target_os = "macos")]
fn provision_mac(resources: &Path) -> Result<(), String> {
    use std::io::{IsTerminal, Read};
    let relay = Relay::hk();
    match get_generic_password(KEYCHAIN_SERVICE, &relay.account()) {
        Err(e) if e.code() == -25300 => (),
        Ok(_) => {
            return Err(
                "Already provisioned. Use --check-hk to verify the saved credential.".into(),
            )
        }
        _ => return Err("Cannot access the login keychain.".into()),
    }
    if io::stdin().is_terminal() {
        return Err("A private input pipe is required.".into());
    }
    let mut bytes = Vec::new();
    io::stdin()
        .take(4097)
        .read_to_end(&mut bytes)
        .map_err(|_| "Could not read the credential pipe.")?;
    if bytes.is_empty() || bytes.len() > 4096 || bytes.iter().any(|b| b.is_ascii_control()) {
        return Err("No usable relay credential on the private pipe.".into());
    }
    probe(resources, &relay, Some(&bytes))?;
    security_framework::passwords::set_generic_password(KEYCHAIN_SERVICE, &relay.account(), &bytes)
        .map_err(|_| "Login succeeded but Keychain did not save the credential.")?;
    let saved = relay.credential()?.ok_or("Could not read Keychain.")?;
    if saved != bytes {
        return Err("Keychain verification failed.".into());
    }
    println!("Hong Kong login verified. This user's Keychain entry was saved and read back.");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use wait_timeout::ChildExt;

    fn resources() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources")
    }

    fn form(direction: Direction) -> TunnelInput {
        TunnelInput {
            direction,
            name: "validation-only".into(),
            secret: "not-a-real-secret-123".into(),
            service_port: None,
            expected_relay: Relay::hk(),
        }
    }

    #[test]
    fn frpc_checks_real_configuration_without_connecting() {
        for relay in [
            Relay::hk(),
            Relay::legacy(),
            Relay {
                host: "relay.example.org".into(),
                port: 7000,
            },
        ] {
            for direction in [Direction::Receive, Direction::Send] {
                let input = form(direction);
                let public = client_config(&relay, &resources(), true);
                let private = input.private_config(45217);
                let (mut child, config) = spawn(
                    &resources(),
                    &public,
                    &private,
                    Some(b"validation-only-credential"),
                    true,
                )
                .unwrap();
                let disk = fs::read_to_string(config.path()).unwrap();
                assert!(!disk.contains(&input.secret));
                assert!(!disk.contains("validation-only-credential"));
                assert!(child
                    .wait_timeout(Duration::from_secs(5))
                    .unwrap()
                    .unwrap()
                    .success());
                assert!(!private.to_string().contains("remotePort"));
                assert!(private.to_string().contains("127.0.0.1"));
            }
        }
    }

    #[test]
    fn reject_invalid_included_configuration() {
        let public = client_config(&Relay::hk(), &resources(), false);
        let (mut child, _config) = spawn(
            &resources(),
            &public,
            &json!({"unknownField":42}),
            None,
            true,
        )
        .unwrap();
        assert!(
            !child.wait().unwrap().success(),
            "FRP must actually read the private pipe"
        );
    }

    #[test]
    fn reject_short_secret_and_template_injection() {
        let mut input = form(Direction::Send);
        assert!(input.validate().is_ok());
        input.secret = "short".into();
        assert!(input.validate().is_err());
        input.secret = "01234567890123456789{{.Envs}}".into();
        assert!(input.validate().is_err());
        assert!(!Relay {
            host: "a/b".into(),
            port: 7000
        }
        .valid());
        assert!(!Relay {
            host: "bad\nhost".into(),
            port: 7000
        }
        .valid());
    }

    #[test]
    fn profiles_upgrade_old_settings_and_do_not_store_credentials() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("relay.json");
        fs::write(&path, r#"{"relay":{"host":"example.org","port":7000},"ports":{"example.org:7000/desk":32123}}"#).unwrap();
        let load = || Manager::load(dir.path().into(), resources());
        let mut manager = load();
        let data = json!({"label":"My desktop","direction":"send","name":"desk","relay":{"host":"example.org","port":7000}});
        let mut bad = data.clone();
        bad["secret"] = json!("never-save-this");
        assert!(serde_json::from_value::<Profile>(bad).is_err());
        let profile: Profile = serde_json::from_value(data).unwrap();
        manager.save_profile(profile.clone()).unwrap();
        assert!(manager.save_profile(profile).is_err());
        let mut manager = load();
        let mut entry = manager.view().profiles.pop().unwrap();
        assert_eq!(entry.local_port, Some(32123));
        assert_eq!(manager.visitor_name(32123).as_deref(), Some("desk"));
        entry.profile.label = "Renamed".into();
        manager.save_profile(entry.profile.clone()).unwrap();
        assert_eq!(load().view().profiles[0].profile.label, "Renamed");
        assert!(manager
            .start(form(Direction::Send))
            .unwrap_err()
            .contains("relay changed"));
        manager.save(Relay::hk()).unwrap();
        assert!(manager.visitor_name(32123).is_none());
        assert_eq!(load().view().profiles.len(), 1);
        manager.forget_profile(entry.profile.id.unwrap()).unwrap();
        assert!(load().view().profiles.is_empty());
        assert!(load().settings.ports.values().any(|p| *p == 32123));
    }

    #[test]
    fn visitor_port_survives_restart_and_refuses_hijack() {
        let dir = tempfile::tempdir().unwrap();
        let load = || Manager::load(dir.path().into(), resources());
        let mut manager = load();
        let listener = manager.reserve("stable").unwrap();
        let port = listener.local_addr().unwrap().port();
        assert!(load().reserve("stable").is_err());
        drop(listener);
        let listener = load().reserve("stable").unwrap();
        assert_eq!(listener.local_addr().unwrap().port(), port);
        assert_ne!(
            load()
                .reserve("other")
                .unwrap()
                .local_addr()
                .unwrap()
                .port(),
            port
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn custom_relays_never_read_the_owner_token() {
        for custom in [
            Relay {
                host: "relay.example.org".into(),
                port: HK_PORT,
            },
            Relay {
                host: HK.into(),
                port: HK_PORT + 1,
            },
        ] {
            assert!(custom.credential().unwrap().is_none());
        }
    }

    #[test]
    fn hong_kong_trust_does_not_apply_to_another_host() {
        let custom = Relay {
            host: "relay.example.org".into(),
            port: 7000,
        };
        let cfg = client_config(&custom, &resources(), false);
        assert_eq!(cfg["transport"]["tls"]["useSystemCa"], true);
        assert!(cfg.get("auth").is_none());
        let cfg = client_config(&Relay::legacy(), &resources(), true);
        assert!(cfg["transport"]["tls"]["trustedCaFile"]
            .as_str()
            .unwrap()
            .ends_with("hong-kong-legacy.crt"));
        let cfg = client_config(&Relay::hk(), &resources(), true);
        assert_eq!(cfg["serverAddr"], "hk.relay.workcody.app");
        assert_eq!(cfg["serverPort"], 7000);
        assert_eq!(
            cfg["transport"]["tls"]["serverName"],
            "hk.relay.workcody.app"
        );
        assert!(cfg["transport"]["tls"]["trustedCaFile"]
            .as_str()
            .unwrap()
            .ends_with("hong-kong.crt"));
    }
}
