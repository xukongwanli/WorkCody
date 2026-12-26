//! Isolated WebView with a static card fixture. No peers, pairing or FRP login.
//! WORKCODY_UI_RELEASE can additionally assert a live public GitHub result.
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

pub fn enabled() -> bool {
    std::env::args().nth(1).as_deref() == Some("--check-ui")
}

pub fn card_fixture() -> crate::t3::Local {
    crate::t3::Local {
        device_name: "UI test".into(), t3_version: None, codex_version: None,
        service_port: None, service_ready: false, links_error: None,
        links: crate::t3::parse_links(br#"[{"environmentId":"display-only","label":"A long label for a disconnected device on a narrow screen","urls":["https://example.org"],"access":"read-only","status":"unreachable","lastReachedAt":"2026-12-23T09:30:00Z"}]"#).unwrap(),
    }
}

fn check_release(window: &WebviewWindow, expected: &str) -> Result<(), &'static str> {
    let state = match expected {
        "available" => "available",
        "current" => "current",
        _ => return Err("unknown release expectation"),
    };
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
            ("open relay details", "document.querySelector('.relay-details-button').click(); true"),
            ("relay states", r#"(() => {
                const dialog = document.querySelector('dialog[open]');
                return !!dialog && dialog.innerText.includes('hk.relay.workcody.app:7000') &&
                  dialog.querySelector('.relay-checks dd').innerText === 'Missing' &&
                  /Not checked|Failed/.test(dialog.querySelector('.relay-checks').innerText) &&
                  dialog.querySelector('.relay-checks dd:last-child').innerText === '0';
            })()"#),
            ("test without a credential", "document.querySelector('.relay-test-action button').click(); true"),
            ("failed test does not start a tunnel", r#"(() => {
                const panel = document.querySelector('.relay-checks');
                return panel.innerText.includes('Failed') && !!panel.querySelector('time') &&
                   panel.querySelector('dd:last-child').innerText === '0' && !!panel.querySelector('[role=alert]');
            })()"#),
            ("close relay", "document.querySelector('.close-about').click(); true"),
            (
                "settings", "document.querySelector('#settings-button').click(); true"
            ),
            ("startup preferences", "Boolean(document.querySelector('dialog[open] select[name=start]'))"),
            ("connection settings", "document.querySelectorAll('dialog nav button')[1].click(); true"),
            ("default transport", "Boolean(document.querySelector('select[name=transport]'))"),
            ("relay settings", "document.querySelectorAll('dialog nav button')[2].click(); true"),
            ("selected relay", "Boolean(document.querySelector('dialog[open] .relay-summary-bar'))"),
            ("update settings", "document.querySelectorAll('dialog nav button')[3].click(); true"),
            ("check frequency", "Boolean(document.querySelector('select[name=frequency]'))"),
            ("close settings", "document.querySelector('.close-about').click(); true"),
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
                "open card", "document.querySelector('.device-card-button').click(); true"
            ),
            ("device details", "document.querySelectorAll('.device-details .device-status-box').length === 3 && Boolean(document.querySelector('.device-details time'))"),
            ("back to cards", "document.querySelector('.device-back-btn').click(); true"),
            (
                "new link",
                r#"document.querySelector('#tab-new').click(); true"#,
            ),
            (
                "outbound form",
                r#"Boolean(document.querySelector('.access-grid [aria-checked="true"]') && document.querySelector('input[type=password]'))"#,
            ),
            ("wizard", "document.querySelectorAll('.wizard-step').length === 3 && document.querySelectorAll('.credential-card').length === 3"),
            ("show two-way checklist", "document.querySelector('.one-way-callout-bar button').click(); true"),
            ("separate grants", "document.querySelectorAll('.twoway-leg').length === 2"),
            ("close two-way checklist", "document.querySelector('.one-way-callout-bar button').click(); true"),
            ("match direct link", r#"(() => {
                const field = document.querySelector('input[name=targetUrl]');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'https://EXAMPLE.ORG:443/');
                field.dispatchEvent(new Event('input',{bubbles:true}));
                return true;
            })()"#),
            ("skip pairing", "!!document.querySelector('.skip-pairing-card') && !document.querySelector('.access-grid')"),
            (
                "outbound relay",
                r#"document.querySelectorAll('.segmented-btn')[1].click(); true"#,
            ),
            (
                "relay selection",
                r#"Boolean(document.querySelector('.relay-summary-bar'))"#,
            ),
            (
                "profile form", "document.querySelector('.save-profile').click(); true"
            ),
            ("no credentials in saved connection", "Boolean(document.querySelector('.profile-editor[open] input[required]')) && !document.querySelector('.profile-editor input[type=password]')"),
            ("fill profile", r#"(() => {
                const field = document.querySelector('.profile-editor input[required]');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'desk-visitor');
                field.dispatchEvent(new Event('input',{bubbles:true}));
                return true;
            })()"#),
            ("save profile", "document.querySelector('.profile-editor button[type=submit]').click(); true"),
            ("reconnect recommended", "!!document.querySelector('.reconnect-priority-panel')"),
            ("list profiles", "document.querySelector('#tab-connections').click(); true"),
            ("reconnect prompt", "document.querySelector('.profile-actions .btn-secondary').click(); true"),
            ("fresh secret required", "document.querySelector('.profile-editor input[type=password]').value === ''"),
            ("cancel reconnect", "document.querySelector('.profile-editor .btn-secondary').click(); true"),
            ("edit connection", "document.querySelector('.profile-actions button[aria-label^=Edit]').click(); true"),
            ("rename profile", r#"(() => {
                const field = document.querySelector('.profile-editor input');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'New display name');
                field.dispatchEvent(new Event('input',{bubbles:true}));
                return true;
            })()"#),
            ("save changes", "document.querySelector('.profile-editor button[type=submit]').click(); true"),
            ("renamed connection", "document.querySelector('.profile-row').innerText.includes('New display name')"),
            ("forget connection", "document.querySelector('.profile-actions button[aria-label^=Forget]').click(); true"),
            ("confirm forget", "document.querySelector('.profile-editor button[type=submit]').click(); true"),
            ("link preserved", "!document.querySelector('.profile-row') && !!document.querySelector('.device-card-button')"),
            ("return to new link", "document.querySelector('#tab-new').click(); true"),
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
            if matches!(step, "failed test does not start a tunnel" | "skip pairing" | "reconnect recommended") {
                for _ in 0..15 {
                    if check(window, script) { break; }
                    thread::sleep(Duration::from_millis(100));
                }
            }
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
                r#"[...document.querySelectorAll('.toolbar,.sidebar,.workspace-scroll,dialog[open],dialog[open] .release-notes,.settings-main,.device-details,.device-card-button')].every(el=>el.scrollWidth<=el.clientWidth+1)"#,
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
