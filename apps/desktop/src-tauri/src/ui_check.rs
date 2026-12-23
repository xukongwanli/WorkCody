//! Opt-in checks inside the packaged desktop webview. No peers or simulated data.
//! Only reads local state and navigates forms. No action is submitted.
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

fn run(window: &WebviewWindow) -> Result<(), &'static str> {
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
                r#"[...document.querySelectorAll('.toolbar,.sidebar,.workspace-scroll')].every(el=>el.scrollWidth<=el.clientWidth+1)"#,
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
