mod artifacts;
mod blab;
mod clipboard;
mod close_guard;
mod dictation;
mod notification;
mod onboarding;
mod process;
mod themes;
mod wake;

use std::{path::PathBuf, sync::Mutex};

use dictation::Dictation;
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, Url,
    webview::{NewWindowResponse, PageLoadEvent},
};
use tauri_plugin_deep_link::DeepLinkExt;
use wake::Wake;

struct AppState {
    pending_link: Mutex<Option<String>>,
}

/// Release recordings and wake listening that belong to the page.
fn release_media(app: &AppHandle) {
    app.state::<Dictation>().cancel();
    app.state::<Wake>().abort_all();
}

/// The bundled client is served from a custom protocol on macOS and Linux, and
/// from `http://tauri.localhost` on Windows. The Vite dev server replaces both
/// while running `tauri dev`.
fn is_app_url(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => true,
        "http" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

fn is_dev_server(url: &Url) -> bool {
    url.scheme() == "http" && matches!(url.host_str(), Some("localhost") | Some("127.0.0.1"))
}

/// Only web and mail links leave the app, so a model cannot launch local files
/// or other app protocols from a message.
fn allowed_external_url(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "mailto")
}

fn open_externally(url: &Url) -> Result<(), String> {
    if !allowed_external_url(url) {
        return Err(format!("unsupported URL scheme: {}", url.scheme()));
    }
    tauri_plugin_opener::open_url(url.as_str(), None::<&str>).map_err(|error| error.to_string())
}

/// Open a link from the web client in the system browser. The client routes
/// external anchors here because some WebViews drop target="_blank" requests
/// without invoking the new-window handler.
#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|error| error.to_string())?;
    open_externally(&parsed)
}

/**
 * Report this machine's OS hostname so the web client can match harness hosts
 * to the computer running the desktop app. Hostnames never change at runtime,
 * so the client asks once per app session.
 */
#[tauri::command]
fn local_hostname() -> Option<String> {
    let hostname = gethostname::gethostname().into_string().ok()?;
    let trimmed = hostname.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/**
 * Let the desktop web client discover a local hub whose port changed. The hub
 * writes this file; the webview never reads it directly.
 */
#[tauri::command]
fn hub_runtime() -> Option<serde_json::Value> {
    let path = runtime_file()?;
    let text = std::fs::read_to_string(path).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    if value.get("state")?.as_str()? != "running" {
        return None;
    }
    Some(value)
}

/// A `clara://adapter?code=…` link the shell received before the webview asked.
#[tauri::command]
fn adapter_take_link(state: tauri::State<'_, AppState>) -> Option<String> {
    state.pending_link.lock().ok().and_then(|mut link| link.take())
}

/// Bring the app forward after a native notification is clicked.
#[tauri::command]
fn focus_main_window(app: AppHandle) {
    focus_main(&app);
}

fn focus_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn runtime_file() -> Option<PathBuf> {
    if let Some(configured) = env_path("CLARA_RUNTIME_FILE") {
        return Some(configured);
    }

    #[cfg(target_os = "macos")]
    {
        return dirs::home_dir().map(|home| {
            home.join("Library")
                .join("Application Support")
                .join("Clara")
                .join("runtime.json")
        });
    }

    #[cfg(target_os = "windows")]
    {
        let base = env_path("LOCALAPPDATA")
            .or_else(|| env_path("APPDATA"))
            .or_else(dirs::data_local_dir)?;
        return Some(base.join("Clara").join("runtime.json"));
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        // Keep these lowercase: packages/runtime-state writes
        // <XDG_RUNTIME_DIR|XDG_DATA_HOME>/clara/runtime.json.
        if let Some(runtime) = env_path("XDG_RUNTIME_DIR") {
            return Some(runtime.join("clara").join("runtime.json"));
        }
        let base = env_path("XDG_DATA_HOME").or_else(dirs::data_dir)?;
        return Some(base.join("clara").join("runtime.json"));
    }

    #[allow(unreachable_code)]
    None
}

fn env_path(name: &str) -> Option<PathBuf> {
    let value = std::env::var(name).ok()?;
    let trimmed = value.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(PathBuf::from(trimmed))
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![
            clipboard::clipboard_image,
            local_hostname,
            hub_runtime,
            adapter_take_link,
            focus_main_window,
            open_external_url,
            close_guard::set_close_guard,
            close_guard::acknowledge_close_request,
            close_guard::cancel_close_request,
            close_guard::finish_close,
            notification::show_desktop_notification,
            artifacts::artifact_save_pick,
            artifacts::artifact_save_write,
            artifacts::artifact_save_cancel,
            themes::theme_file_list,
            themes::theme_file_write,
            themes::theme_file_delete,
            onboarding::commands::onboarding_status,
            onboarding::commands::onboarding_start,
            onboarding::commands::onboarding_claim,
            dictation::commands::dictation_apps,
            dictation::commands::dictation_check,
            dictation::commands::dictation_microphones,
            dictation::commands::dictation_set_microphone,
            dictation::commands::dictation_start,
            dictation::commands::dictation_stop,
            dictation::commands::dictation_cancel,
            wake::commands::wake_check,
            wake::commands::wake_start,
            wake::commands::wake_monitor,
            wake::commands::wake_pause,
            wake::commands::wake_resume,
            wake::commands::wake_stop,
        ])
        .setup(|app| {
            app.manage(AppState {
                pending_link: Mutex::new(None),
            });
            app.manage(Dictation::default());
            app.manage(Wake::default());
            app.manage(artifacts::ArtifactSaves::default());
            app.manage(close_guard::CloseGuard::default());

            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    if let Ok(mut link) = handle.state::<AppState>().pending_link.lock() {
                        *link = Some(url.to_string());
                    }
                    let _ = handle.emit("adapter-link", url.to_string());
                    focus_main(&handle);
                }
            });
            #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
            {
                let _ = app.deep_link().register_all();
            }

            let window = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .title("Clara")
            .inner_size(1280.0, 860.0)
            .min_inner_size(960.0, 640.0)
            .center()
            .on_navigation(|url| {
                if is_app_url(url) || (tauri::is_dev() && is_dev_server(url)) {
                    return true;
                }
                let _ = open_externally(url);
                false
            })
            // Without a handler, macOS drops downloads such as a thread's artifacts.
            .on_download(|_webview, _event| true)
            .on_page_load(|window, payload| {
                // A reload or navigation forgets the page's media, so it must not keep running.
                if payload.event() == PageLoadEvent::Started {
                    let app = window.app_handle().clone();
                    std::thread::spawn(move || release_media(&app));
                }
            })
            .on_new_window(|url, _features| {
                let _ = open_externally(&url);
                NewWindowResponse::Deny
            })
            .build()?;
            let closing = window.clone();
            window.on_window_event(move |event| match event {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    let app = closing.app_handle();
                    match close_guard::request_close(app) {
                        close_guard::CloseDecision::Allow => release_media(app),
                        close_guard::CloseDecision::Wait => api.prevent_close(),
                        close_guard::CloseDecision::Prompt(request_id) => {
                            api.prevent_close();
                            close_guard::prompt_for_close(app, request_id);
                        }
                    }
                }
                tauri::WindowEvent::Destroyed => release_media(closing.app_handle()),
                _ => {}
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running Clara")
        .run(|app, event| match event {
            RunEvent::ExitRequested { api, .. } => match close_guard::request_close(app) {
                close_guard::CloseDecision::Allow => {}
                close_guard::CloseDecision::Wait => api.prevent_exit(),
                close_guard::CloseDecision::Prompt(request_id) => {
                    api.prevent_exit();
                    close_guard::prompt_for_close(app, request_id);
                }
            },
            RunEvent::Exit => release_media(app),
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_web_and_mail_links_only() {
        for url in [
            "https://example.com",
            "http://localhost:8788",
            "mailto:user@example.com",
        ] {
            assert!(
                allowed_external_url(&Url::parse(url).unwrap()),
                "expected {url} to be allowed"
            );
        }

        for url in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/plain,hello",
            "clara://adapter?code=test",
        ] {
            assert!(
                !allowed_external_url(&Url::parse(url).unwrap()),
                "expected {url} to be rejected"
            );
        }
    }

    #[test]
    fn open_external_url_rejects_unsupported_links() {
        assert!(open_external_url("file:///etc/passwd".into()).is_err());
        assert!(open_external_url("not a url".into()).is_err());
    }
}
