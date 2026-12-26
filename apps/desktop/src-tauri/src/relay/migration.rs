//! Keep address-based credentials separate from the logical Hong Kong visitor.
//! Reading a v0.1.3 file never switches a live endpoint or writes to disk.
use super::*;

const HK_ID: &str = "@hong-kong";
const CONFLICT: &str = "Conflicting visitor ports in relay.json. Close WorkCody and reconcile the reservations before switching or starting a visitor.";

impl Relay {
    pub(super) fn legacy() -> Self {
        Self {
            host: "150.109.74.164".into(),
            port: 7000,
        }
    }

    pub(super) fn official(&self) -> bool {
        *self == Self::hk() || *self == Self::legacy()
    }

    pub(super) fn port_namespace(&self) -> String {
        if self.official() {
            HK_ID.into()
        } else {
            self.account()
        }
    }
}

impl Settings {
    fn upgrade_ports(&mut self) -> Result<(), String> {
        let mut ports = BTreeMap::new();
        let mut owners = BTreeMap::new();
        let old = Relay::legacy().account();
        let new = Relay::hk().account();
        for (key, &port) in &self.ports {
            let (server, name) = key.split_once('/').ok_or(CONFLICT)?;
            validate_name(name)?;
            let key = if server == old || server == new {
                format!("{HK_ID}/{name}")
            } else {
                key.clone()
            };
            if port == 0
                || ports.insert(key.clone(), port).is_some_and(|p| p != port)
                || owners.insert(port, key.clone()).is_some_and(|k| k != key)
            {
                return Err(CONFLICT.into());
            }
        }
        self.ports = ports;
        Ok(())
    }

    pub(super) fn read(path: &Path) -> Result<(Self, Option<Self>), String> {
        const INVALID: &str =
            "Cannot read relay.json. Restore a valid copy before editing connections.";
        let data = match fs::read(path) {
            Ok(data) => data,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok((Self::default(), None)),
            Err(_) => return Err(INVALID.into()),
        };
        let mut settings: Self = serde_json::from_slice(&data).map_err(|_| INVALID)?;
        if settings.schema.is_some_and(|v| v != 1)
            || !settings.relay.valid()
            || settings
                .profiles
                .iter()
                .any(|p| !p.relay.valid() || validate_name(&p.name).is_err())
        {
            return Err(INVALID.into());
        }
        let original = settings.clone();
        settings.upgrade_ports()?;
        settings.schema = Some(1);
        Ok((settings, original.schema.is_none().then_some(original)))
    }

    pub(super) fn backup(&self, dir: &Path) -> io::Result<()> {
        let mut copy = NamedTempFile::new_in(dir)?;
        serde_json::to_writer(&mut copy, self)?;
        copy.as_file().sync_all()?;
        match copy.persist_noclobber(dir.join("relay.pre-v0.1.5.json")) {
            Ok(_) => Ok(()),
            Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists => Ok(()),
            Err(e) => Err(e.error),
        }
    }

    pub(super) fn move_profiles(&mut self) -> Result<(), String> {
        let target = Relay::hk();
        for old in self.profiles.iter().filter(|p| p.relay == Relay::legacy()) {
            if self
                .profiles
                .iter()
                .any(|p| p.relay == target && p.direction == old.direction && p.name == old.name)
            {
                return Err("This tunnel is saved on both servers. Resolve duplicate connections before moving.".into());
            }
        }
        for profile in &mut self.profiles {
            if profile.relay == Relay::legacy() {
                profile.relay = target.clone();
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upgrade_preserves_orphans_custom_and_both_directions_and_rollback() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("relay.json");
        let old = Relay::legacy();
        let data = json!({
            "relay": old, "ports":{"150.109.74.164:7000/forgotten":35281, "150.109.74.164:7000/send":35282, "150.109.74.164:7001/send":35283},
            "profiles":[
                {"id":"1","label":"desk","name":"send","direction":"send","relay":old},
                {"id":"2","label":"back","name":"host","direction":"receive","relay":old},
                {"id":"3","label":"other","name":"send","direction":"send","relay":{"host":old.host,"port":7001}}
            ]
        });
        fs::write(&path, data.to_string()).unwrap();
        let load = || Manager::load(dir.path().into(), PathBuf::new());
        let mut manager = load();
        assert!(manager.settings.relay == old);
        assert_eq!(manager.visitor_name(35281).as_deref(), Some("forgotten"));
        assert!(!dir.path().join("relay.pre-v0.1.5.json").exists());
        manager.save(Relay::hk()).unwrap();
        let mut manager = load();
        assert!(manager.settings.profiles[0].relay == old);
        assert_eq!(manager.visitor_name(35281).as_deref(), Some("forgotten"));
        assert_eq!(manager.visitor_name(35282).as_deref(), Some("send"));
        assert_eq!(manager.visitor_name(35283), None);
        assert!(manager.move_hk_profiles().is_err());
        *manager.login.lock().unwrap() = Some(Login::new(Instant::now(), None));
        manager.move_hk_profiles().unwrap();
        manager.move_hk_profiles().unwrap();
        let updated = load().view();
        assert_eq!(updated.profiles[0].local_port, Some(35282));
        assert_eq!(updated.profiles[1].local_port, None);
        assert_eq!(updated.profiles[2].local_port, Some(35283));
        assert!(updated.profiles[1].profile.relay == Relay::hk());
        assert!(updated.profiles[1].profile.direction == Direction::Receive);
        let backup = dir.path().join("relay.pre-v0.1.5.json");
        assert_eq!(process::read_json(&backup), Some(data));
        fs::copy(backup, path).unwrap();
        assert!(load().settings.relay == old);
    }

    #[test]
    fn upgrade_v014_backs_up_only_safe_settings_once() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("relay.json");
        let backup = dir.path().join("relay.pre-v0.1.5.json");
        let custom = Relay {
            host: "custom.example".into(),
            port: 7443,
        };
        let data = json!({
            "relay":custom,
            "ports":{"@hong-kong/forgotten":33100,"custom.example:7443/a":33101},
            "profiles":[{"id":"1","label":"Lab","name":"a","direction":"send","relay":custom}],
            "extra":"discard-this"
        });
        fs::write(&path, data.to_string()).unwrap();
        let mut m = Manager::load(dir.path().into(), PathBuf::new());
        assert!(m.settings.relay == custom);
        assert!(!backup.exists());
        m.save(Relay::hk()).unwrap();
        let saved = process::read_json(&backup).unwrap();
        assert!(saved.get("extra").is_none() && saved.get("schema").is_none());
        assert_eq!(saved["ports"], data["ports"]);
        assert_eq!(saved["profiles"], data["profiles"]);
        let mut upgraded = Manager::load(dir.path().into(), PathBuf::new());
        assert!(upgraded.backup.is_none());
        assert_eq!(upgraded.visitor_name(33100).as_deref(), Some("forgotten"));
        upgraded.forget_profile("1".into()).unwrap();
        assert_eq!(upgraded.settings.ports.len(), 2);
        assert_eq!(process::read_json(&backup).unwrap(), saved);
    }

    #[test]
    fn conflicting_profiles_do_not_partially_move() {
        let mut settings: Settings = serde_json::from_value(json!({
            "relay":Relay::hk(), "ports":{}, "profiles":[
                {"id":"1","label":"desk","name":"desk","direction":"send","relay":Relay::legacy()},
                {"id":"2","label":"host","name":"host","direction":"receive","relay":Relay::legacy()},
                {"id":"3","label":"new","name":"host","direction":"receive","relay":Relay::hk()}
            ]
        })).unwrap();
        assert!(settings.move_profiles().is_err());
        assert!(settings.profiles[0].relay == Relay::legacy());
        assert!(settings.profiles[1].relay == Relay::legacy());
    }

    #[test]
    fn reject_conflicts_and_corrupt_files_without_writing_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("relay.json");
        for ports in [
            json!({"150.109.74.164:7000/a":30101, "@hong-kong/a":30102}),
            json!({"150.109.74.164:7000/a":30101, "other:7000/b":30101}),
            json!({"150.109.74.164:7000/a":0}),
            json!(null),
        ] {
            let data = json!({"relay":Relay::legacy(),"ports":ports}).to_string();
            fs::write(&path, &data).unwrap();
            let mut manager = Manager::load(dir.path().into(), PathBuf::new());
            assert!(manager.view().settings_error.is_some());
            assert!(manager.save(Relay::hk()).is_err());
            assert!(manager.reserve("a").is_err());
            assert_eq!(fs::read_to_string(&path).unwrap(), data);
        }
    }
}
