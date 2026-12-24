//! All external programs are launched directly with bounded output and a deadline.
//! Credentials travel over pipes. Neither raw stderr nor command output becomes a UI error.
use std::{
    env, fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    thread,
    time::Duration,
};
use wait_timeout::ChildExt;

pub fn home() -> Option<PathBuf> {
    env::var_os("HOME").map(PathBuf::from)
}

pub fn find(tool: &str) -> Option<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(home) = home() {
        // Finder does not inherit an interactive shell's PATH.
        dirs.extend([".local/bin", ".t3/bin", ".npm-global/bin"].map(|p| home.join(p)));
    }
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
    if let Some(path) = env::var_os("PATH") {
        dirs.extend(env::split_paths(&path).filter(|path| path.is_absolute()));
    }
    dirs.into_iter()
        .map(|d| d.join(tool))
        .find(|path| path.is_file())
}

pub fn stop(child: &mut Child) {
    let _ = child.kill();
    let _ = child.wait();
}

pub fn feed(child: &mut Child, bytes: &[u8]) -> Result<(), String> {
    let Some(mut stdin) = child.stdin.take() else {
        stop(child);
        return Err("Could not open a private input pipe.".into());
    };
    if stdin.write_all(bytes).is_err() {
        stop(child);
        return Err("The helper closed its input pipe.".into());
    }
    Ok(())
}

pub fn run(path: &Path, args: &[&str], input: &[u8], timeout: u64) -> Result<Vec<u8>, String> {
    let mut child = Command::new(path)
        .args(args)
        .current_dir(home().unwrap_or_else(|| PathBuf::from("/")))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Could not start the local helper.")?;
    let stdout = child.stdout.take().expect("stdout was piped");
    let reader = thread::spawn(move || {
        let mut bytes = Vec::new();
        stdout
            .take(1024 * 1024)
            .read_to_end(&mut bytes)
            .map(|_| bytes)
    });
    feed(&mut child, input)?;
    match child.wait_timeout(Duration::from_secs(timeout)) {
        Ok(Some(status)) if status.success() => reader
            .join()
            .ok()
            .and_then(Result::ok)
            .ok_or_else(|| "Could not read the helper response.".into()),
        Ok(Some(_)) => Err("The local helper reported an error.".into()),
        _ => {
            stop(&mut child);
            Err("The local helper timed out.".into())
        }
    }
}

pub fn version(path: Option<&Path>) -> Option<String> {
    let bytes = run(path?, &["--version"], &[], 4).ok()?;
    let text = std::str::from_utf8(&bytes).ok()?.lines().next()?.trim();
    let number = text.split_whitespace().find(|part| {
        part.trim_start_matches('v')
            .starts_with(|ch: char| ch.is_ascii_digit())
    })?;
    (number.len() <= 100).then(|| number.to_owned())
}

pub fn read_json(path: &Path) -> Option<serde_json::Value> {
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

#[cfg(target_os = "linux")]
pub fn open_browser(url: &str) -> Result<(), String> {
    let mut browser = Command::new("/usr/bin/xdg-open")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| format!("Open {url} in your desktop browser."))?;
    match browser.wait_timeout(Duration::from_secs(2)) {
        Ok(Some(status)) if status.success() => Ok(()),
        Ok(Some(_)) => Err(format!("Open {url} in your desktop browser.")),
        _ => {
            thread::spawn(move || {
                let _ = browser.wait();
            });
            Ok(())
        }
    }
}
