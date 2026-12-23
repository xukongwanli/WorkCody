mod process;
mod relay;
mod t3;
#[cfg(feature = "ui-check")]
mod ui_check;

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
struct Snapshot {
    #[serde(flatten)]
    local: t3::Local,
    #[serde(flatten)]
    relay: relay::View,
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
        let local = t3::inspect();
        let relay = manager.lock().unwrap().view();
        Ok(Snapshot { local, relay })
    })
    .await
}

#[tauri::command]
async fn link(input: t3::LinkInput) -> Result<(), String> {
    background(move || t3::link(input)).await
}

#[tauri::command]
async fn unlink(environment_id: String) -> Result<bool, String> {
    background(move || t3::unlink(environment_id)).await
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

fn main() {
    let option = std::env::args().nth(1);
    if matches!(option.as_deref(), Some("--check-hk" | "--provision-hk")) {
        if let Err(error) = relay::check_hk(option.as_deref() == Some("--provision-hk")) {
            eprintln!("{error}");
            std::process::exit(1);
        }
        return;
    }
    tauri::Builder::default()
        .setup(|app| {
            let manager = Manager::load(
                app.path().app_config_dir()?,
                app.path().resource_dir()?.join("resources"),
            );
            let state = Arc::new(Mutex::new(manager));
            app.manage(state.clone());
            #[cfg(feature = "ui-check")]
            if std::env::args().any(|arg| arg == "--check-ui") {
                ui_check::start(app.handle().clone());
            }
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
            link,
            unlink,
            open_t3,
            save_relay,
            start_tunnel,
            stop_tunnel
        ])
        .build(tauri::generate_context!())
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
    #[ignore = "requires this Mac's live T3 Code and Codex installation"]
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
        let value = serde_json::to_value(Snapshot {
            local,
            relay: manager.view(),
        })
        .unwrap();
        assert_eq!(value["frpcAvailable"], true);
        assert_eq!(value["serviceReady"], true);
        assert!(value["links"].is_array());
        assert!(value["tunnels"].as_array().unwrap().is_empty());
    }
}
