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
                return !!dialog &&
                  dialog.innerText.includes('Official Servers') &&
                  dialog.innerText.includes('Hong Kong') &&
                  dialog.innerText.includes('My Servers') &&
                  dialog.innerText.includes('hk.relay.workcody.app:7000') &&
                  !dialog.innerText.includes('GitHub') &&
                  /Not checked|Failed/.test(dialog.querySelector('.relay-checks').innerText) &&
                  dialog.querySelector('.relay-checks dd:last-child').innerText === '0';
            })()"#),
            ("test without a credential", "document.querySelector('.relay-test-action button').click(); true"),
            ("failed test does not start a tunnel", r#"(() => {
                const panel = document.querySelector('.relay-checks');
                return !!panel && panel.innerText.includes('Failed') && !!panel.querySelector('time') &&
                   panel.querySelector('dd:last-child').innerText === '0' && !!panel.querySelector('[role=alert]') &&
                   !/\bDirect\b/.test(panel.innerText);
            })()"#),
            ("close relay", "document.querySelector('.close-about').click(); true"),
            ("settings", "document.querySelector('#settings-button').click(); true"),
            ("startup preferences", "Boolean(document.querySelector('dialog[open] select[name=start]'))"),
            ("connection settings", "document.querySelectorAll('dialog nav button')[1].click(); true"),
            ("stcp-only connection preferences", "Boolean(document.querySelector('dialog[open] select[name=direction]') && document.querySelector('dialog[open] select[name=refresh]') && !document.querySelector('select[name=transport]'))"),
            ("relay settings", "document.querySelectorAll('dialog nav button')[2].click(); true"),
            ("selected relay card", "Boolean(document.querySelector('dialog[open] .relay-server-card'))"),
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
            ("link list", "document.querySelector('#tab-connections').click(); true"),
            ("open card", "document.querySelector('.device-card-button').click(); true"),
            ("device details", "document.querySelectorAll('.device-details .device-status-box').length === 3 && Boolean(document.querySelector('.device-details time')) && !document.querySelector('input[name=targetUrl]')"),
            ("back to cards", "document.querySelector('.device-back-btn').click(); true"),
            ("new link", "document.querySelector('#tab-new').click(); true"),
            (
                "create and join entries without direct or url fields",
                r#"Boolean(document.querySelector('#mode-create') && document.querySelector('#mode-join') && !document.querySelector('input[name=targetUrl]') && !document.querySelector('.segmented-btn'))"#,
            ),
            (
                "wizard and three layers",
                r#"document.querySelectorAll('.wizard-step').length === 3 && document.querySelectorAll('.credential-card').length === 3 && document.querySelectorAll('[aria-label="Collaboration direction"] button').length === 3"#,
            ),
            (
                "two-way mode checks local t3 readiness",
                r#"document.querySelectorAll('[aria-label="Collaboration direction"] button')[2].click(); true"#,
            ),
            (
                "local t3 banner shown for two-way",
                r#"Boolean(document.querySelector('.service-status-banner'))"#,
            ),
            ("switch to join connection", "document.querySelector('#mode-join').click(); true"),
            ("enter raw url in invitation field", r#"(() => {
                const field = document.querySelector('input[name=invitation]');
                if (!field) return false;
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'https://example.org');
                field.dispatchEvent(new Event('input',{bubbles:true}));
                return true;
            })()"#),
            ("reject raw url in invitation field", "Boolean(document.querySelector('[role=alert]'))"),
            ("enter creator send invitation", r#"(() => {
                const payload = JSON.stringify({
                  v: 1,
                  relay: { host: 'hk.relay.workcody.app', port: 7000 },
                  group: '0123456789abcdef0123456789abcdef',
                  tunnels: [{ slot: 'a', direction: 'send', secret: 'A'.repeat(43) }]
                });
                const token = 'wc1.' + btoa(payload).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
                const field = document.querySelector('input[name=invitation]');
                if (!field) return false;
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field, token);
                field.dispatchEvent(new Event('input',{bubbles:true}));
                return true;
            })()"#),
            ("parse invitation and reverse creator direction", r#"(() => {
                const review = document.querySelector('.join-review-grid');
                return !!review && review.innerText.includes('Hong Kong') && review.innerText.includes('Receive Tasks');
            })()"#),
            ("enter unknown custom relay invitation", r#"(() => {
                const payload = JSON.stringify({
                  v: 1,
                  relay: { host: 'custom.example.org', port: 7443 },
                  group: '0123456789abcdef0123456789abcdef',
                  tunnels: [
                    { slot: 'a', direction: 'send', secret: 'A'.repeat(43) },
                    { slot: 'b', direction: 'receive', secret: 'B' + 'A'.repeat(42) }
                  ]
                });
                const token = 'wc1.' + btoa(payload).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
                const field = document.querySelector('input[name=invitation]');
                if (!field) return false;
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field, token);
                field.dispatchEvent(new Event('input',{bubbles:true}));
                return true;
            })()"#),
            ("gate unknown custom relay in join review", r#"(() => {
                const checkbox = document.querySelector('input[name=trustUnknownRelay]');
                const submit = document.querySelector('[aria-label="Join Connection"] button[type=submit]');
                return !!checkbox && !checkbox.checked && !!submit && submit.disabled;
            })()"#),
            ("return to create mode", "document.querySelector('#mode-create').click(); true"),
            ("legacy shortcut on connections only", "!document.querySelector('.save-profile') && !!document.querySelector('#mode-create')"),
            ("show shortcuts", "document.querySelector('#tab-connections').click(); true"),
            ("profile form", "document.querySelector('.save-profile').click(); true"),
            ("no credentials in saved connection", "Boolean(document.querySelector('.profile-editor[open] input[required]')) && !document.querySelector('.profile-editor input[type=password]')"),
            ("fill profile", r#"(() => {
                const field = document.querySelector('.profile-editor input[required]');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'desk-visitor');
                field.dispatchEvent(new Event('input',{bubbles:true}));
                return true;
            })()"#),
            ("save profile", "document.querySelector('.profile-editor button[type=submit]').click(); true"),
            ("open reconnect list", "document.querySelector('#tab-new').click(); true"),
            ("reconnect recommended", "!!document.querySelector('.reconnect-priority-panel')"),
            ("list profiles", "document.querySelector('#tab-connections').click(); true"),
            ("reconnect prompt", "document.querySelector('.profile-actions .btn-secondary').click(); true"),
            ("fresh secret required", "document.querySelector('.profile-editor input[type=password]')?.value === '' && !document.querySelector('input[name=targetUrl]')"),
            ("cancel reconnect", "document.querySelector('.profile-editor .dialog-actions .btn-secondary').click(); true"),
            ("edit connection", "document.querySelector('.profile-actions button[aria-label^=Edit]').click(); true"),
            ("rename profile", r#"(() => {
                const field = document.querySelector('.profile-editor input');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'New display name');
                field.dispatchEvent(new Event('input',{bubbles:true}));
                return true;
            })()"#),
            ("save changes", "document.querySelector('.profile-editor button[type=submit]').click(); true"),
            ("renamed connection", "Boolean(document.querySelector('.profile-row')?.innerText.includes('New display name'))"),
            ("forget connection", "document.querySelector('.profile-actions button[aria-label^=Forget]').click(); true"),
            ("confirm forget", "document.querySelector('.profile-editor button[type=submit]').click(); true"),
            ("link preserved", "!document.querySelector('.profile-row') && document.querySelectorAll('.device-card-button').length === 1"),
            ("return to new link", "document.querySelector('#tab-new').click(); true"),
        ] {
            thread::sleep(Duration::from_millis(140));
            if matches!(
                step,
                "failed test does not start a tunnel"
                    | "reject raw url in invitation field"
                    | "parse invitation and reverse creator direction"
                    | "gate unknown custom relay in join review"
                    | "reconnect recommended"
                    | "renamed connection"
                    | "link preserved"
            ) {
                for _ in 0..20 {
                    if check(window, script) {
                        break;
                    }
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
                let (tx, rx) = mpsc::channel();
                let _ = window.eval_with_callback(
                    r#"[...document.querySelectorAll('.toolbar,.sidebar,.workspace-scroll,dialog[open],dialog[open] .release-notes,.settings-main,.device-details,.device-card-button')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.clientWidth,el.scrollWidth])"#,
                    move |value| { let _ = tx.send(value); }
                );
                eprintln!("Horizontal overflow at {width} in {:?}",rx.recv_timeout(Duration::from_secs(2)));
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
