//! Native desktop notifications for Clara Desktop.
//!
//! The notification plugin does not expose urgency or timeout on desktop, so
//! Clara posts notifications through `notify-rust` directly. This keeps the
//! Clara icon, maps attention severity to the platform's persistent hint, and
//! reports taps back to the web client.
//!
//! Tauri commands:
//! - `show_desktop_notification` `{ request: { title, body?, kind?, extra? } }`
//!
//! Emits `notification-action` with the notification's `extra` payload when the
//! notification is clicked.

use std::{fs, path::Path};

#[cfg(not(target_os = "macos"))]
use notify_rust::Urgency;
use notify_rust::{Notification, Timeout};
use serde::Deserialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, Url};

const EVENT_NAME: &str = "notification-action";
const ICON_FILE: &str = "notification-icon.png";
const ICON_BYTES: &[u8] = include_bytes!("../icons/128x128.png");

/// The payload the web client sends for one notification.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopNotificationRequest {
    title: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    extra: Option<Value>,
}

/// Errors and waiting-for-input alerts ask the person to act, so the operating
/// system is asked to keep them visible until dismissed or clicked.
fn is_persistent(kind: Option<&str>) -> bool {
    matches!(kind, Some("error" | "question"))
}

fn apply_severity(notification: &mut Notification, kind: Option<&str>) {
    #[cfg(not(target_os = "macos"))]
    {
        notification.urgency(if is_persistent(kind) {
            Urgency::Critical
        } else {
            Urgency::Normal
        });
    }
    if is_persistent(kind) {
        notification.timeout(Timeout::Never);
    }
}

fn ensure_icon_file(dir: &Path) -> Option<std::path::PathBuf> {
    let path = dir.join(ICON_FILE);
    if fs::read(&path).ok().as_deref() == Some(ICON_BYTES) {
        return Some(path);
    }
    fs::create_dir_all(dir).ok()?;
    fs::write(&path, ICON_BYTES).ok()?;
    Some(path)
}

fn notification_icon(app: &AppHandle) -> Option<String> {
    let dir = app.path().app_cache_dir().ok()?;
    let path = ensure_icon_file(&dir)?;
    Url::from_file_path(path).ok().map(|url| url.to_string())
}

fn build_notification(app: &AppHandle, request: &DesktopNotificationRequest) -> Notification {
    let mut notification = Notification::new();
    notification.appname("Clara").summary(&request.title);
    if let Some(body) = request.body.as_deref() {
        notification.body(body);
    }
    if let Some(icon) = notification_icon(app) {
        notification.icon(&icon);
    } else {
        notification.auto_icon();
    }
    // Opening the notification itself reports this action on FreeDesktop.
    notification.action("default", "");
    apply_severity(&mut notification, request.kind.as_deref());

    #[cfg(windows)]
    {
        use std::path::MAIN_SEPARATOR as SEP;

        if let Ok(exe) = tauri::utils::platform::current_exe() {
            let exe_dir = exe.parent().map(|parent| parent.display().to_string());
            let is_build_dir = exe_dir.is_some_and(|dir| {
                dir.ends_with(format!("{SEP}target{SEP}debug").as_str())
                    || dir.ends_with(format!("{SEP}target{SEP}release").as_str())
            });
            // The AppUserModelID only resolves when the app is installed.
            if !is_build_dir {
                notification.app_id(&app.config().identifier);
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        let _ = notify_rust::set_application(if tauri::is_dev() {
            "com.apple.Terminal"
        } else {
            &app.config().identifier
        });
    }

    notification
}

fn is_click(response: &notify_rust::NotificationResponse) -> bool {
    match response {
        notify_rust::NotificationResponse::Default => true,
        notify_rust::NotificationResponse::Action(action) => action == "default",
        _ => false,
    }
}

#[tauri::command]
pub async fn show_desktop_notification(
    app: AppHandle,
    request: DesktopNotificationRequest,
) -> Result<(), String> {
    let notification = build_notification(&app, &request);
    let handle = tauri::async_runtime::spawn_blocking(move || notification.show())
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())?;

    let app_for_click = app.clone();
    let extra = request.extra;
    std::thread::Builder::new()
        .name("notification".into())
        .spawn(move || {
            let _ = handle.wait_for_response(|response: &notify_rust::NotificationResponse| {
                if is_click(response) {
                    let _ = app_for_click.emit(EVENT_NAME, extra.unwrap_or(Value::Null));
                }
            });
        })
        .map_err(|error| error.to_string())?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn persistent_for_errors_and_waiting_input_only() {
        assert!(is_persistent(Some("error")));
        assert!(is_persistent(Some("question")));
        assert!(!is_persistent(Some("plan")));
        assert!(!is_persistent(Some("review")));
        assert!(!is_persistent(None));
    }

    #[test]
    fn writes_the_embedded_icon_once() {
        let dir =
            std::env::temp_dir().join(format!("clara-notification-icon-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);

        let path = ensure_icon_file(&dir).expect("icon path");
        assert_eq!(fs::read(&path).expect("icon bytes"), ICON_BYTES);
        assert_eq!(ensure_icon_file(&dir), Some(path.clone()));

        let _ = fs::remove_dir_all(&dir);
    }
}
