#[cfg(target_os = "linux")]
mod linux_token;
mod process;
mod relay;
mod t3;
#[cfg(feature = "ui-check")]
mod ui_check;
mod updates;

use relay::{Manager, Relay, TunnelInput};
use serde::Serialize;
use std::{
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};
use tauri::Manager as _;

type Shared = Arc<Mutex<Manager>>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    platform: &'static str,
    hk_token_present: Option<bool>,
    #[serde(flatten)]
    local: t3::Local,
    #[serde(flatten)]
    relay: relay::View,
}

impl Snapshot {
    fn new(local: t3::Local, relay: relay::View) -> Self {
        Self {
            platform: std::env::consts::OS,
            #[cfg(target_os = "linux")]
            hk_token_present: Some(relay.hk_token_present()),
            #[cfg(target_os = "macos")]
            hk_token_present: None,
            local,
            relay,
        }
    }
}

async fn background<T: Send + 'static>(
    run: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(run)
        .await
        .map_err(|_| "WorkCody could not complete this request.")?
}

#[tauri::command]
async fn snapshot(state: tauri::State<'_, Shared>) -> Result<Snapshot, String> {
    let manager = state.inner().clone();
    background(move || {
        #[cfg(feature = "ui-check")]
        if ui_check::enabled() {
            return Ok(Snapshot::new(
                ui_check::card_fixture(),
                manager.lock().unwrap().view(),
            ));
        }
        let mut local = t3::inspect();
        let mut manager = manager.lock().unwrap();
        for link in &mut local.links {
            if let Some(name) = link
                .visitor_port
                .and_then(|port| manager.visitor_name(port))
            {
                link.method = Some("stcp");
                link.tunnel_name = Some(name);
            }
        }
        let relay = manager.view();
        Ok(Snapshot::new(local, relay))
    })
    .await
}

#[tauri::command]
async fn verify_tunnel(id: String, state: tauri::State<'_, Shared>) -> Result<t3::Target, String> {
    let state = state.inner().clone();
    background(move || {
        let port = state.lock().unwrap().visitor_port(&id)?;
        let result = t3::verify(port)?;
        state.lock().unwrap().visitor_port(&id)?;
        Ok(result)
    })
    .await
}

#[tauri::command]
async fn link(input: t3::LinkInput, state: tauri::State<'_, Shared>) -> Result<(), String> {
    let state = state.inner().clone();
    background(move || t3::link(input, |id| state.lock().unwrap().visitor_port(id))).await
}

#[tauri::command]
async fn unlink(environment_id: String) -> Result<bool, String> {
    background(move || t3::unlink(environment_id)).await
}

#[tauri::command]
async fn check_for_updates(app: tauri::AppHandle) -> Result<updates::Check, String> {
    let current = app.package_info().version.clone();
    background(move || updates::check(&current)).await
}

#[tauri::command]
async fn download_update(app: tauri::AppHandle, version: String) -> Result<String, String> {
    let current = app.package_info().version.clone();
    let dir = app
        .path()
        .download_dir()
        .map_err(|_| "Could not locate Downloads.")?;
    background(move || updates::download(&current, &version, &dir)).await
}

#[tauri::command]
async fn open_releases() -> Result<(), String> {
    background(updates::open_releases).await
}

#[tauri::command]
async fn open_t3() -> Result<(), String> {
    background(t3::open).await
}

#[tauri::command]
async fn save_relay(input: Relay, state: tauri::State<'_, Shared>) -> Result<(), String> {
    let state = state.inner().clone();
    background(move || state.lock().unwrap().save(input)).await
}

#[tauri::command]
async fn guest_access(
    action: relay::guest::Action,
    state: tauri::State<'_, Shared>,
) -> Result<(), String> {
    let state = state.inner().clone();
    background(move || Manager::guest_access(&state, action)).await
}

#[tauri::command]
async fn test_relay(input: Relay, state: tauri::State<'_, Shared>) -> Result<(), String> {
    let state = state.inner().clone();
    background(move || Manager::test_connection(&state, input)).await
}

#[tauri::command]
async fn move_hk_profiles(state: tauri::State<'_, Shared>) -> Result<(), String> {
    let state = state.inner().clone();
    background(move || state.lock().unwrap().move_hk_profiles()).await
}

#[tauri::command]
async fn save_profile(
    input: relay::Profile,
    state: tauri::State<'_, Shared>,
) -> Result<(), String> {
    let state = state.inner().clone();
    background(move || state.lock().unwrap().save_profile(input)).await
}
#[tauri::command]
async fn forget_profile(id: String, state: tauri::State<'_, Shared>) -> Result<(), String> {
    let state = state.inner().clone();
    background(move || state.lock().unwrap().forget_profile(id)).await
}

#[tauri::command]
async fn start_tunnel(input: TunnelInput, state: tauri::State<'_, Shared>) -> Result<(), String> {
    let state = state.inner().clone();
    background(move || {
        let id = state.lock().unwrap().start(input)?;
        // Allow other directions, stop requests and shutdown during FRP login.
        while !state.lock().unwrap().started(&id)? {
            thread::sleep(Duration::from_millis(120));
        }
        Ok(())
    })
    .await
}

#[tauri::command]
async fn stop_tunnel(id: String, state: tauri::State<'_, Shared>) -> Result<(), String> {
    let state = state.inner().clone();
    background(move || state.lock().unwrap().stop(&id)).await
}

#[cfg(target_os = "macos")]
fn version_menu(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::MenuItem;
    let Some(menu) = app.menu() else {
        return Ok(());
    };
    let items = menu.items()?;
    let Some(submenu) = items.first().and_then(|item| item.as_submenu()) else {
        return Ok(());
    };
    // Replace the default About panel so the menu and toolbar share the same state.
    if submenu
        .items()?
        .first()
        .is_some_and(|item| item.as_predefined_menuitem().is_some())
    {
        submenu.remove_at(0)?;
    }
    let about = MenuItem::with_id(app, "workcody-about", "About WorkCody", true, None::<&str>)?;
    let updates = MenuItem::with_id(
        app,
        "workcody-updates",
        "Check for Updates…",
        true,
        None::<&str>,
    )?;
    submenu.insert_items(&[&about, &updates], 0)?;
    app.on_menu_event(|app, event| {
        let script = match event.id().as_ref() {
            "workcody-about" => "window.dispatchEvent(new Event('workcody-about'))",
            "workcody-updates" => "window.dispatchEvent(new Event('workcody-updates'))",
            _ => return,
        };
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_focus();
            let _ = window.eval(script);
        }
    });
    Ok(())
}

fn main() {
    let context = tauri::generate_context!();
    // CLI helpers run without a display and use the same bundled FRPC as the GUI.
    let option = std::env::args().nth(1);
    let action = match option.as_deref() {
        Some("--setup-hk" | "--provision-hk") => Some(Err("Open WorkCody and choose Continue as Guest. Shared credentials are no longer accepted.".into())),
        Some("--check-hk") => Some(
            tauri::utils::platform::resource_dir(context.package_info(), &Default::default())
                .map_err(|_| "Could not locate the WorkCody resources.".to_string())
                .and_then(|dir| relay::check_hk(&dir.join("resources"))),
        ),
        _ => None,
    };
    if let Some(result) = action {
        if let Err(error) = result {
            eprintln!("{error}");
            std::process::exit(1);
        }
        return;
    }
    #[cfg(feature = "ui-check")]
    let context = {
        let mut context = context;
        if ui_check::enabled() {
            context.config_mut().app.windows[0].incognito = true;
        }
        context
    };
    tauri::Builder::default()
        .setup(|app| {
            #[cfg(target_os = "macos")]
            version_menu(app)?;
            let config = app.path().app_config_dir()?;
            #[cfg(feature = "ui-check")]
            let config = if ui_check::enabled() {
                let dir = tempfile::tempdir()?;
                let path = dir.path().to_owned();
                app.manage(dir);
                path
            } else {
                config
            };
            let manager = Manager::load(config, app.path().resource_dir()?.join("resources"));
            let state = Arc::new(Mutex::new(manager));
            app.manage(state.clone());
            #[cfg(feature = "ui-check")]
            if ui_check::enabled() {
                ui_check::start(app.handle().clone());
            }
            let access = state.clone();
            thread::spawn(move || loop {
                if access.lock().unwrap().refresh_due() {
                    let _ = Manager::guest_access(&access, relay::guest::Action::Background);
                }
                thread::sleep(Duration::from_secs(3));
            });
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(3));
                if state.lock().unwrap().active() {
                    let port = t3::service().map(|s| s.0);
                    state.lock().unwrap().maintain(port);
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            snapshot,
            verify_tunnel,
            link,
            unlink,
            open_t3,
            check_for_updates,
            download_update,
            open_releases,
            save_relay,
            test_relay,
            guest_access,
            move_hk_profiles,
            save_profile,
            forget_profile,
            start_tunnel,
            stop_tunnel
        ])
        .build(context)
        .expect("Could not initialize WorkCody")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<Shared>().lock().unwrap().shutdown();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires live T3 Code and Codex installation"]
    fn local_installation_responds() {
        let local = t3::inspect();
        assert!(local.t3_version.is_some() && local.codex_version.is_some());
        assert!(local.service_ready && local.service_port.is_some());
        assert!(local.links_error.is_none());
        let dir = tempfile::tempdir().unwrap();
        let mut manager = Manager::load(
            dir.path().into(),
            std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources"),
        );
        let value = serde_json::to_value(Snapshot::new(local, manager.view())).unwrap();
        assert_eq!(value["frpcAvailable"], true);
        assert_eq!(value["serviceReady"], true);
        assert!(value["links"].is_array());
        assert!(value["tunnels"].as_array().unwrap().is_empty());
    }
}
