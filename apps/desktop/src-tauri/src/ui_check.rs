//! Opt-in checks inside the desktop webview. Never pairs or opens a tunnel.
//! Only an explicit WORKCODY_UI_RELEASE expectation submits a release check.
use std::{sync::mpsc, thread, time::Duration};
use tauri::{AppHandle, Manager, WebviewWindow};

fn check(window: &WebviewWindow, javascript: &str) -> bool {
    let (send, receive) = mpsc::channel();
    if window
        .eval_with_callback(javascript, move |value| {
            let _ = send.send(value);
        })
        .is_err()
    {
        return false;
    }
    receive
        .recv_timeout(Duration::from_secs(2))
        .is_ok_and(|value| value == "true")
}

fn check_release(window: &WebviewWindow, expected: &str) -> Result<(), &'static str> {
    let (via_cli, state) = match expected {
        "public-missing" => (false, "error"),
        "cli-empty" => (true, "unpublished"),
        "cli-update" => (true, "available"),
        "cli-current" => (true, "current"),
        _ => return Err("unknown release expectation"),
    };
    if via_cli
        && !check(
            window,
            r#"document.querySelector('.about input').click(); true"#,
        )
    {
        return Err("GitHub CLI option");
    }
    thread::sleep(Duration::from_millis(100));
    if !check(
        window,
        if cfg!(target_os = "macos") {
            "window.dispatchEvent(new Event('workcody-updates')); true"
        } else {
            "document.querySelector('#check-updates').click(); true"
        },
    ) {
        return Err("start release check");
    }
    let ready =
        format!(r#"Boolean(document.querySelector('.release-result[data-status="{state}"]'))"#);
    if !(0..75).any(|_| {
        thread::sleep(Duration::from_millis(200));
        check(window, &ready)
    }) {
        return Err("release check result");
    }
    if state == "available"
        && !check(
            window,
            r#"Boolean(document.querySelector('.has-update') &&
        document.querySelector('.release-notes')?.textContent.trim() &&
        !document.querySelector('.release-notes *'))"#,
        )
    {
        return Err("update indicator and plain-text notes");
    }
    if state == "error"
        && !check(
            window,
            r#"document.querySelector('.release-result').textContent.includes('No public release')"#,
        )
    {
        return Err("public release unavailable");
    }
    Ok(())
}

fn run(window: &WebviewWindow) -> Result<(), &'static str> {
    #[cfg(target_os = "macos")]
    {
        let menu = window.app_handle().menu().ok_or("application menu")?;
        let items = menu.items().map_err(|_| "macOS menus")?;
        let app_menu = items
            .first()
            .and_then(|item| item.as_submenu())
            .ok_or("WorkCody menu")?;
        if app_menu.get("workcody-updates").is_none() || app_menu.get("workcody-about").is_none() {
            return Err("WorkCody version menu entries");
        }
    }
    let ready = r#"Boolean(document.querySelector('#outbound-links-heading') &&
        document.querySelector('.readiness-list') && !document.querySelector('.fatal-card'))"#;
    if !(0..80).any(|_| {
        thread::sleep(Duration::from_millis(200));
        check(window, ready)
    }) {
        return Err("local snapshot and link list");
    }
    for width in [1040, 820] {
        window
            .set_size(tauri::LogicalSize::new(
                width,
                if width == 820 { 600 } else { 720 },
            ))
            .map_err(|_| "resize")?;
        for (step, script) in [
            (
                "open About WorkCody",
                r#"document.querySelector('#about-workcody')?.click(); Boolean(document.querySelector('#about-workcody'))"#,
            ),
            (
                "about dialog with installed version and a manual check",
                r#"Boolean(document.querySelector('dialog[open] #check-updates') &&
                  document.querySelector('dialog[open] .installed-version')?.textContent.includes(document.querySelector('#about-workcody .version-number').textContent))"#,
            ),
            (
                "close About WorkCody",
                r#"document.querySelector('dialog[open] .close-about').click(); true"#,
            ),
            (
                "link list",
                r#"document.querySelector('#tab-connections').click(); true"#,
            ),
            (
                "new link",
                r#"document.querySelector('#tab-new').click(); true"#,
            ),
            (
                "outbound form",
                r#"Boolean(document.querySelector('.access-grid [aria-checked="true"]') && document.querySelector('input[type=password]'))"#,
            ),
            (
                "outbound relay",
                r#"document.querySelectorAll('.segmented-btn')[1].click(); true"#,
            ),
            (
                "relay selection",
                r#"Boolean(document.querySelector('.relay-summary-bar'))"#,
            ),
            (
                "receive option",
                r#"document.querySelectorAll('.direction-grid button')[1].click(); true"#,
            ),
            (
                "inbound relay",
                r#"document.querySelectorAll('.segmented-btn')[1].click(); true"#,
            ),
            (
                "receive form",
                r#"Boolean(document.querySelector('.relay-summary-bar') && document.querySelector('input[type=password]'))"#,
            ),
        ] {
            thread::sleep(Duration::from_millis(140));
            if !check(window, script) {
                return Err(step);
            }
            if step == "open About WorkCody" && width == 1040 {
                if let Ok(expected) = std::env::var("WORKCODY_UI_RELEASE") {
                    check_release(window, &expected)?;
                }
            }
            thread::sleep(Duration::from_millis(80));
            #[cfg(target_os = "linux")]
            if !check(
                window,
                r#"!/\bthis Mac\b|Keychain|⌘/i.test(document.body.innerText)"#,
            ) {
                return Err("macOS-only copy on Linux");
            }
            if !check(
                window,
                r#"[...document.querySelectorAll('.toolbar,.sidebar,.workspace-scroll,dialog[open],dialog[open] .release-notes')].every(el=>el.scrollWidth<=el.clientWidth+1)"#,
            ) {
                eprintln!("Horizontal overflow at {width}");
                return Err(step);
            }
        }
    }
    Ok(())
}

pub fn start(app: AppHandle) {
    thread::spawn(move || {
        let result = run(&app.get_webview_window("main").unwrap());
        eprintln!("WorkCody UI check: {result:?}");
        app.exit(if result.is_ok() { 0 } else { 1 });
    });
}
