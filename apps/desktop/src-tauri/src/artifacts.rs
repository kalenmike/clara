use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

/// Destinations chosen while the webview still has the click's user gesture.
/// The web client receives an opaque token, never the path it may write to.
#[derive(Default)]
pub struct ArtifactSaves {
    pending: Mutex<HashMap<String, PathBuf>>,
    next: AtomicU64,
}

/// Pick where an artifact will be saved and hold that path until its bytes
/// arrive. The file itself is only created by `artifact_save_write`.
#[tauri::command]
pub async fn artifact_save_pick(app: AppHandle, name: String) -> Result<Option<String>, String> {
    let (send, receive) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_file_name(safe_file_name(&name))
        .save_file(move |path| {
            let _ = send.send(path);
        });

    let Some(file) = receive
        .await
        .map_err(|_| "The save dialog closed unexpectedly.".to_string())?
    else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|error| error.to_string())?;

    let saves = app.state::<ArtifactSaves>();
    let token = format!("artifact-{}", saves.next.fetch_add(1, Ordering::Relaxed));
    saves
        .pending
        .lock()
        .map_err(|_| "The save could not be prepared.".to_string())?
        .insert(token.clone(), path);
    Ok(Some(token))
}

/// Write the artifact bytes to the destination its token names.
#[tauri::command]
pub async fn artifact_save_write(
    app: AppHandle,
    token: String,
    data: String,
) -> Result<(), String> {
    let path = {
        let saves = app.state::<ArtifactSaves>();
        let mut pending = saves
            .pending
            .lock()
            .map_err(|_| "The save could not be completed.".to_string())?;
        pending
            .remove(&token)
            .ok_or_else(|| "That save has expired.".to_string())?
    };

    tokio::task::spawn_blocking(move || {
        let bytes = STANDARD
            .decode(data.as_bytes())
            .map_err(|_| "The file could not be decoded.".to_string())?;
        std::fs::write(path, bytes).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Forget a destination when the transfer failed or the save was abandoned.
#[tauri::command]
pub fn artifact_save_cancel(app: AppHandle, token: String) {
    if let Ok(mut pending) = app.state::<ArtifactSaves>().pending.lock() {
        pending.remove(&token);
    }
}

fn safe_file_name(name: &str) -> String {
    let leaf = name.rsplit(['/', '\\']).next().unwrap_or_default().trim();
    if leaf.is_empty() || leaf == "." || leaf == ".." {
        "artifact".to_string()
    } else {
        leaf.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::safe_file_name;

    #[test]
    fn suggests_only_a_file_name() {
        expect(safe_file_name("/home/me/report.pdf"), "report.pdf");
        expect(safe_file_name("C:\\Users\\me\\shot.png"), "shot.png");
        expect(safe_file_name("  "), "artifact");
        expect(safe_file_name(".."), "artifact");
    }

    fn expect(actual: String, expected: &str) {
        assert_eq!(actual, expected);
    }
}
