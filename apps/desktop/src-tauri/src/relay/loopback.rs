//! Opt-in integration check with a throwaway server and no user credentials.
//! WORKCODY_TEST_FRPS points to the matching FRPS binary, OpenSSL 3 is on PATH.
use super::*;

struct Server(Child);
impl Drop for Server {
    fn drop(&mut self) {
        process::stop(&mut self.0);
    }
}

fn await_status(session: &Session, expected: Status) {
    let start = Instant::now();
    loop {
        let (current, error) = session.status();
        if current == expected {
            return;
        }
        assert!(
            current != Status::Failed && start.elapsed() < Duration::from_secs(12),
            "Expected {expected:?}, got {current:?} {error:?}"
        );
        thread::sleep(Duration::from_millis(50));
    }
}

#[test]
#[ignore = "requires local FRPS and OpenSSL 3"]
fn recover_with_one_helper_then_stop_on_denied_login() {
    let bin = std::env::var("WORKCODY_TEST_FRPS").unwrap();
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path();
    let resources = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources");
    assert!(Command::new("openssl")
        .current_dir(path)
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
            "test.key",
            "-out",
            "test.crt"
        ])
        .stderr(Stdio::null())
        .status()
        .unwrap()
        .success());
    let reserve = || TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let endpoint = reserve();
    let port = endpoint.local_addr().unwrap().port();
    let visitor = reserve();
    let local = visitor.local_addr().unwrap().port();
    let server = |token: &str| {
        fs::write(
            path.join("frps.json"),
            json!({
                "bindAddr":"127.0.0.1","bindPort":port,"auth":{"method":"token","token":token},
                "transport":{"tls":{"force":true,"certFile":"test.crt","keyFile":"test.key"}}
            })
            .to_string(),
        )
        .unwrap();
        let child = Command::new(&bin)
            .current_dir(path)
            .args(["-c", "frps.json"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let guard = Server(child);
        for _ in 0..60 {
            if std::net::TcpStream::connect(("127.0.0.1", port)).is_ok() {
                return guard;
            }
            thread::sleep(Duration::from_millis(50));
        }
        panic!("FRPS did not listen");
    };
    let relay = Relay {
        host: "127.0.0.1".into(),
        port,
    };
    let token = Uuid::new_v4().to_string();
    drop(endpoint);
    let first = server(&token);
    assert_eq!(
        probe(&resources, &relay, Some(token.as_bytes())).unwrap_err(),
        health::CERTIFICATE
    );
    let mut public = client_config(&relay, &resources, Some(token.as_bytes()));
    public["transport"]["tls"] =
        json!({"enable":true,"serverName":relay.host,"trustedCaFile":path.join("test.crt")});
    drop(visitor);
    let visitor_session = || {
        let input = TunnelInput {
            direction: Direction::Send,
            name: "ephemeral".into(),
            secret: Uuid::new_v4().to_string(),
            expected_relay: relay.clone(),
            service_port: None,
        };
        let (child, config) = spawn(
            &resources,
            &public,
            &input.private_config(local),
            Some(token.as_bytes()),
            false,
        )
        .unwrap();
        Session::new(child, config, input, local, LastLogin::default())
    };
    let session = visitor_session();
    await_status(&session, Status::Running);
    assert!(TcpListener::bind(("127.0.0.1", local)).is_err());
    drop(first);
    await_status(&session, Status::Reconnecting);
    let second = server(&token);
    await_status(&session, Status::Running);
    assert!(TcpListener::bind(("127.0.0.1", local)).is_err());
    drop(second);
    await_status(&session, Status::Reconnecting);
    let third = server(&Uuid::new_v4().to_string());
    await_status(&session, Status::Failed);
    assert_eq!(session.status().1, Some(health::REJECTED));
    assert!(TcpListener::bind(("127.0.0.1", local)).is_ok());
    drop(third);

    // Explicit stop while retrying must release the helper, even if the relay returns.
    let fourth = server(&token);
    let mut manager = Manager::load(path.into(), resources.clone());
    let active = visitor_session();
    await_status(&active, Status::Running);
    drop(fourth);
    await_status(&active, Status::Reconnecting);
    manager.sessions.insert("stop".into(), active);
    manager.stop("stop").unwrap();
    let _fifth = server(&token);
    assert!(!manager.active());
    let active = visitor_session();
    await_status(&active, Status::Running);
    manager.sessions.insert("quit".into(), active);
    manager.shutdown();
    assert!(!manager.active());
    assert!(TcpListener::bind(("127.0.0.1", local)).is_ok());
}
