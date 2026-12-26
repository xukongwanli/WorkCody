//! Two temporary T3 homes, two Guests, two STCP directions. Never use the
//! operator's Keychain, saved links, live T3 runtime or public relay.
use super::*;
use std::{env, net::TcpStream};

struct ChildGuard(Child);
impl Drop for ChildGuard {
    fn drop(&mut self) {
        process::stop(&mut self.0)
    }
}

fn free() -> u16 {
    TcpListener::bind(("127.0.0.1", 0))
        .unwrap()
        .local_addr()
        .unwrap()
        .port()
}
fn launch(cmd: &mut Command, port: u16) -> ChildGuard {
    let mut child = ChildGuard(
        cmd.stdin(Stdio::null())
            .stderr(Stdio::null())
            .stdout(Stdio::null())
            .spawn()
            .unwrap(),
    );
    for _ in 0..200 {
        if TcpStream::connect(("127.0.0.1", port)).is_ok() {
            return child;
        }
        assert!(child.0.try_wait().unwrap().is_none(), "server exited");
        thread::sleep(Duration::from_millis(100));
    }
    panic!("server did not start");
}

fn client(home: &Path) -> Command {
    let mut cmd = Command::new("t3");
    cmd.env_clear()
        .current_dir(home)
        .env("HOME", home)
        .env("PATH", env::var_os("PATH").unwrap())
        .env("T3CODE_HOME", home.join(".t3"));
    cmd
}

#[test]
#[ignore = "requires WORKCODY_GUEST_FRPS, bundled FRPC, OpenSSL 3 and t3 on PATH"]
fn guest_pairing() {
    // Re-exec the test in an isolated HOME before invoking the native adapter.
    let dir = tempfile::tempdir().unwrap();
    let work = dir.path();
    if env::var_os("WORKCODY_PAIR_SANDBOX").is_none() {
        let path = env::var_os("PATH").unwrap();
        let exe = env::current_exe().unwrap();
        let result = Command::new(exe)
            .env_clear()
            .current_dir(work)
            .env("HOME", work)
            .env("T3CODE_HOME", work.join(".t3"))
            .env("PATH", path)
            .env(
                "WORKCODY_GUEST_FRPS",
                fs::canonicalize(env::var_os("WORKCODY_GUEST_FRPS").unwrap()).unwrap(),
            )
            .env("WORKCODY_PAIR_SANDBOX", work)
            .args([
                "--ignored",
                "--exact",
                "relay::guest::loopback::guest_pairing",
            ])
            .status()
            .unwrap();
        assert!(result.success());
        return;
    }
    let local = PathBuf::from(env::var_os("WORKCODY_PAIR_SANDBOX").unwrap());
    assert_eq!(process::home().as_ref(), Some(&local));
    assert!(!local.join(".t3").exists());
    assert_eq!(env::var_os("T3CODE_HOME").unwrap(), local.join(".t3"));
    let peer = work.join("peer");
    fs::create_dir(&peer).unwrap();
    let local_port = free();
    let _local = launch(
        client(&local).args([
            "serve",
            "--no-browser",
            "--host",
            "127.0.0.1",
            "--port",
            &local_port.to_string(),
        ]),
        local_port,
    );
    let peer_port = free();
    let _peer = launch(
        client(&peer).args([
            "serve",
            "--no-browser",
            "--host",
            "127.0.0.1",
            "--port",
            &peer_port.to_string(),
        ]),
        peer_port,
    );
    for _ in 0..100 {
        if t3::service().is_some() && peer.join(".t3/userdata/server-runtime.json").is_file() {
            break;
        }
        thread::sleep(Duration::from_millis(100));
    }
    assert!(t3::service().is_some_and(|s| s.0 == local_port));

    assert!(Command::new("openssl")
        .current_dir(work)
        .args([
            "req",
            "-new",
            "-x509",
            "-newkey",
            "ec",
            "-pkeyopt",
            "ec_paramgen_curve:prime256v1",
            "-nodes",
            "-days",
            "1",
            "-subj",
            "/CN=localhost",
            "-addext",
            "subjectAltName=IP:127.0.0.1",
            "-keyout",
            "server.key",
            "-out",
            "hong-kong.crt"
        ])
        .stderr(Stdio::null())
        .status()
        .unwrap()
        .success());
    fs::write(
        work.join("instance.key"),
        Uuid::new_v4().simple().to_string(),
    )
    .unwrap();
    let port = free();
    let api = free();
    let _server = launch(
        Command::new(env::var_os("WORKCODY_GUEST_FRPS").unwrap())
            .current_dir(work)
            .args([
                "-cert",
                "hong-kong.crt",
                "-port",
                &port.to_string(),
                "-api",
                &api.to_string(),
            ]),
        api,
    );
    let request =
        |body| send_request(work, &format!("https://127.0.0.1:{api}/v1/guest"), body).unwrap();
    let claim = || {
        request(json!({"action":"claim","seed":format!("{}{}",Uuid::new_v4().simple(),Uuid::new_v4().simple())})).token.unwrap()
    };
    let a = claim();
    let b = claim();
    assert!(a != b);
    let resources = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources");
    let mut children = Vec::new();
    let mut forward =
        |token: &str, name: &str, secret: &str, direction: Direction, local_port: u16| {
            let input = TunnelInput {
                name: name.into(),
                direction,
                expected_relay: Relay::hk(),
                secret: secret.into(),
                service_port: None,
            };
            let mut cfg = client_config(&Relay::hk(), work, Some(token.as_bytes()));
            cfg["serverAddr"] = json!("127.0.0.1");
            cfg["serverPort"] = json!(port);
            cfg["transport"]["tls"]["serverName"] = json!("127.0.0.1");
            let (child, config) = spawn(
                &resources,
                &cfg,
                &input.private_config(local_port),
                Some(token.as_bytes()),
                false,
            )
            .unwrap();
            let mut guard = ChildGuard(child);
            let output = guard.0.stdout.take().unwrap();
            let (tx, rx) = std::sync::mpsc::channel();
            thread::spawn(move || {
                for line in BufReader::new(output).lines().map_while(Result::ok) {
                    if line.contains("start visitor success")
                        || line.contains("start proxy success")
                    {
                        let _ = tx.send(());
                    }
                }
            });
            rx.recv_timeout(Duration::from_secs(10))
                .expect("FRPC start");
            drop(config);
            children.push(guard);
        };
    let fwd = Uuid::new_v4().to_string();
    let rev = Uuid::new_v4().to_string();
    forward(&a, "to-a", &fwd, Direction::Receive, peer_port);
    let visitor = free();
    forward(&b, "to-a", &fwd, Direction::Send, visitor);
    forward(&b, "to-b", &rev, Direction::Receive, local_port);
    let reverse = free();
    forward(&a, "to-b", &rev, Direction::Send, reverse);
    let pair = |home: &Path| {
        let mut command = client(home);
        command.arg("pair");
        if home == peer {
            command.args(["--scope", "orchestration:read"]);
        }
        let output = command.output().unwrap();
        assert!(output.status.success());
        let stdout = String::from_utf8(output.stdout).unwrap();
        stdout
            .lines()
            .find_map(|line| line.strip_prefix("Token: "))
            .expect("T3 pair format")
            .trim()
            .to_string()
    };
    for p in [visitor, reverse] {
        for _ in 0..30 {
            if t3::verify(p).is_ok() {
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
        t3::verify(p).unwrap();
    }
    let verify = || serde_json::to_value(t3::verify(visitor).unwrap()).unwrap();
    let target = verify();
    assert!(target["access"].is_null());
    let input = |id: Value, code: String| {
        serde_json::from_value(
            json!({"id":"visitor","environmentId":id,"access":"read-only","code":code}),
        )
        .unwrap()
    };
    assert!(t3::link(
        input(target["environmentId"].clone(), "invalid-on-purpose".into()),
        |_| Ok(visitor)
    )
    .is_err());
    assert!(verify()["access"].is_null());
    let code = pair(&peer);
    assert!(t3::link(input(json!("changed"), code.clone()), |_| Ok(visitor)).is_err());
    t3::link(input(target["environmentId"].clone(), code), |_| {
        Ok(visitor)
    })
    .unwrap();
    assert_eq!(verify()["access"], "read-only");
    assert!(t3::link(
        input(target["environmentId"].clone(), "already-linked".into()),
        |_| Ok(visitor)
    )
    .is_err());
    let mut other = client(&peer)
        .args([
            "environment",
            "link",
            "--from",
            "-",
            "--access",
            "approval-required",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    process::feed(
        &mut other,
        format!("http://127.0.0.1:{reverse} {}\n", pair(&local)).as_bytes(),
    )
    .unwrap();
    use wait_timeout::ChildExt;
    let mut other = ChildGuard(other);
    assert!(other
        .0
        .wait_timeout(Duration::from_secs(30))
        .unwrap()
        .is_some_and(|s| s.success()));
    let list = || {
        t3::parse_links(
            &client(&peer)
                .args(["environment", "list", "--json"])
                .output()
                .unwrap()
                .stdout,
        )
        .unwrap()
    };
    assert_eq!(list()[0].access.as_deref(), Some("approval-required"));
    assert_eq!(
        request(json!({"action":"renew","token":a,"renewal":1}))
            .grant
            .renewals_left,
        2
    );
    assert_eq!(verify()["access"], "read-only");
    drop(children.remove(0));
    assert!(t3::verify(visitor).is_err());
    assert_eq!(list()[0].reachable, Some(true));
}
