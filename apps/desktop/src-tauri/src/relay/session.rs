//! FRPC 0.72.1 retries an established control connection with exponential
//! backoff (up to 20s). Keep that single process, its port and private input.
//! A deadline or terminal error ends the process and requires an explicit retry.
use super::health::*;
use super::*;

const RECOVERY_LIMIT: Duration = Duration::from_secs(90);
const SERVICE_CHANGED: &str =
    "The local T3 service stopped or changed port. Start T3 Code and retry.";
const RETRY: &str = "Recovery timed out. Check the network and retry this tunnel.";

#[derive(Clone, Copy, Serialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(super) enum Status {
    Starting,
    Running,
    Reconnecting,
    Failed,
}

struct Progress {
    status: Status,
    since: Instant,
    attempt: Instant,
    error: Option<&'static str>,
}

impl Progress {
    fn new() -> Self {
        let now = Instant::now();
        Self {
            status: Status::Starting,
            since: now,
            attempt: now,
            error: None,
        }
    }

    fn fail(&mut self, reason: &'static str) {
        self.status = Status::Failed;
        self.error.get_or_insert(reason);
    }

    fn tick(&mut self) {
        match self.status {
            Status::Reconnecting if self.since.elapsed() >= RECOVERY_LIMIT => self.fail(RETRY),
            Status::Starting if self.since.elapsed() >= Duration::from_secs(25) => {
                self.fail(TIMEOUT)
            }
            _ => (),
        }
    }

    fn observe(&mut self, line: &str, login: &LastLogin) {
        self.tick();
        if self.status == Status::Failed {
            return;
        }
        if let Some(reason) = failure(line) {
            if !matches!(reason, PORT_BUSY | START_ERROR) {
                *login.lock().unwrap() = Some(Login::new(self.attempt, Some(reason.into())));
            }
            if self.status == Status::Starting || !matches!(reason, NETWORK | TIMEOUT) {
                self.fail(reason);
            } else {
                self.reconnecting();
            }
        } else if line.contains("login to server success") {
            *login.lock().unwrap() = Some(Login::new(self.attempt, None));
        } else if line.contains("start visitor success") || line.contains("start proxy success") {
            self.status = Status::Running;
        } else if line.contains("try to connect to server")
            || line.contains("control connection closed")
        {
            self.attempt = Instant::now();
            self.reconnecting();
        }
    }

    fn reconnecting(&mut self) {
        if self.status == Status::Running {
            self.status = Status::Reconnecting;
            self.since = Instant::now();
        }
    }
}

struct Live {
    child: Child,
    progress: Progress,
}

impl Live {
    fn fail(&mut self, reason: &'static str) {
        self.progress.fail(reason);
        process::stop(&mut self.child);
    }
}

pub(super) struct Session {
    live: Arc<Mutex<Live>>,
    pub(super) direction: Direction,
    pub(super) name: String,
    pub(super) port: u16,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.fail("Tunnel stopped.");
    }
}

impl Session {
    pub(super) fn new(
        mut child: Child,
        config: NamedTempFile,
        input: TunnelInput,
        port: u16,
        login: LastLogin,
    ) -> Self {
        let stdout = child.stdout.take().expect("frpc stdout is piped");
        let live = Arc::new(Mutex::new(Live {
            child,
            progress: Progress::new(),
        }));
        let reader = live.clone();
        let direction = input.direction;
        thread::spawn(move || {
            let mut config = Some(config);
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                config.take();
                // Recheck the live descriptor before reporting a receiver recovered.
                let valid = direction != Direction::Receive
                    || !line.contains("start proxy success")
                    || t3::service().is_some_and(|(actual, _)| actual == port);
                let mut state = reader.lock().unwrap();
                if !valid {
                    state.fail(SERVICE_CHANGED);
                    return;
                }
                state.progress.observe(&line, &login);
                if state.progress.status == Status::Failed {
                    process::stop(&mut state.child);
                    return;
                }
            }
            reader.lock().unwrap().fail(EXITED);
        });
        Self {
            live,
            direction,
            name: input.name,
            port,
        }
    }

    pub(super) fn fail(&self, reason: &'static str) {
        self.live.lock().unwrap().fail(reason);
    }

    pub(super) fn maintain(&self, service_port: Option<u16>) {
        if self.direction == Direction::Receive && service_port != Some(self.port) {
            self.fail(SERVICE_CHANGED);
        }
        self.status();
    }

    pub(super) fn status(&self) -> (Status, Option<&'static str>) {
        let mut live = self.live.lock().unwrap();
        live.progress.tick();
        if live.progress.status == Status::Failed {
            process::stop(&mut live.child);
        }
        (live.progress.status, live.progress.error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn disconnect_recovery_deadline_and_no_resurrection() {
        let login = LastLogin::default();
        let mut state = Progress::new();
        state.observe("try to connect to server...", &login);
        assert_eq!(state.status, Status::Starting);
        state.observe("login to server success", &login);
        state.observe("start visitor success", &login);
        state.observe("control connection closed", &login);
        let since = state.since;
        state.observe("try to connect to server...", &login);
        state.observe("connect to server error: i/o timeout", &login);
        assert_eq!(state.status, Status::Reconnecting);
        assert_eq!(state.since, since);
        state.observe("login to server success", &login);
        state.observe("start visitor success", &login);
        assert_eq!(state.status, Status::Running);
        assert!(login.lock().unwrap().as_ref().unwrap().error.is_none());
        state.observe("try to connect to server...", &login);
        state.since -= RECOVERY_LIMIT;
        state.tick();
        state.observe("start visitor success", &login);
        assert_eq!(state.status, Status::Failed);
        assert_eq!(state.error, Some(RETRY));
    }

    #[test]
    fn terminal_failures_never_retry_or_disclose_logs() {
        for line in [
            "connect to server error: x509: bad certificate",
            "connect to server error: token in login doesn't match",
            "start error: address already in use",
        ] {
            let mut state = Progress::new();
            let login = LastLogin::default();
            for event in [
                "start proxy success",
                "control connection closed",
                line,
                "try to connect to server...",
                "start proxy success",
            ] {
                state.observe(event, &login);
            }
            assert_eq!(state.status, Status::Failed);
            assert_eq!(state.error, failure(line));
        }
    }
}
