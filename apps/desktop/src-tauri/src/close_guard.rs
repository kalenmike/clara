//! Desktop close guard for threads that are still running.
//!
//! When the guard is armed, closing the window or quitting the app pauses the
//! close and asks the web client to run its active-thread flow. The client
//! acknowledges the event before showing its modal; that acknowledgement
//! cancels the fallback timer so the shell waits for the client's decision.
//! Without an acknowledgement the shell exits after [`ACK_TIMEOUT`] instead of
//! trapping the user.
//!
//! Web contract:
//! - Event `clara-close-requested` with payload `{ requestId: number }`.
//! - Commands (Tauri maps Rust `snake_case` arguments to JS camelCase):
//!   - `set_close_guard` with `{ enabled: boolean }`
//!   - `acknowledge_close_request` with `{ requestId: number }`
//!   - `cancel_close_request` with `{ requestId: number }`
//!   - `finish_close` with `{ requestId: number }`

use std::{
    sync::{Mutex, MutexGuard},
    time::Duration,
};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

pub const EVENT_NAME: &str = "clara-close-requested";
pub const ACK_TIMEOUT: Duration = Duration::from_millis(2000);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloseDecision {
    /// The close or exit may proceed normally.
    Allow,
    /// A close request is already pending; suppress this duplicate event.
    Wait,
    /// A new request was created with this positive id and must be emitted.
    Prompt(u64),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct PendingRequest {
    id: u64,
    acknowledged: bool,
}

#[derive(Debug)]
pub struct GuardState {
    enabled: bool,
    next_request_id: u64,
    pending: Option<PendingRequest>,
    allow_exit: bool,
}

impl Default for GuardState {
    fn default() -> Self {
        Self {
            enabled: false,
            next_request_id: 0,
            pending: None,
            allow_exit: false,
        }
    }
}

impl GuardState {
    fn set_enabled(&mut self, enabled: bool) {
        // Disarming affects later close requests only. A close already in
        // progress must still be finishable, even if the preference turns off
        // (for example from the dialog's "Don't ask again" checkbox) before
        // the finish command reaches the shell.
        self.enabled = enabled;
    }

    fn request_close(&mut self) -> CloseDecision {
        if self.allow_exit {
            return CloseDecision::Allow;
        }
        if self.pending.is_some() {
            return CloseDecision::Wait;
        }
        if !self.enabled {
            return CloseDecision::Allow;
        }

        let id = self
            .next_request_id
            .checked_add(1)
            .filter(|id| *id > 0)
            .unwrap_or(1);
        self.next_request_id = id;
        self.pending = Some(PendingRequest {
            id,
            acknowledged: false,
        });
        CloseDecision::Prompt(id)
    }

    fn acknowledge(&mut self, request_id: u64) -> bool {
        match self.pending.as_mut() {
            Some(pending) if pending.id == request_id => {
                pending.acknowledged = true;
                true
            }
            _ => false,
        }
    }

    fn cancel(&mut self, request_id: u64) -> bool {
        if self.pending.is_some_and(|pending| pending.id == request_id) {
            self.pending = None;
            true
        } else {
            false
        }
    }

    fn finish(&mut self, request_id: u64) -> bool {
        if self.pending.is_some_and(|pending| pending.id == request_id) {
            self.pending = None;
            self.allow_exit = true;
            true
        } else {
            false
        }
    }

    fn timeout_elapsed(&mut self, request_id: u64) -> bool {
        match self.pending {
            Some(pending) if pending.id == request_id && !pending.acknowledged => {
                self.pending = None;
                self.allow_exit = true;
                true
            }
            _ => false,
        }
    }
}

#[derive(Default)]
pub struct CloseGuard {
    state: Mutex<GuardState>,
}

impl CloseGuard {
    fn lock(&self) -> MutexGuard<'_, GuardState> {
        self.state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    pub fn request_close(&self) -> CloseDecision {
        self.lock().request_close()
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CloseRequestedPayload {
    request_id: u64,
}

/// Ask the close guard what to do with a window close or app quit.
///
/// Call this before `prevent_close`/`prevent_exit`; when it returns
/// [`CloseDecision::Prompt`], suppress the close and call [`prompt_for_close`]
/// with the returned id.
pub fn request_close(app: &AppHandle) -> CloseDecision {
    app.state::<CloseGuard>().request_close()
}

/// Emit the close request to the web client and arm its fallback timeout.
pub fn prompt_for_close(app: &AppHandle, request_id: u64) {
    let _ = app.emit(EVENT_NAME, CloseRequestedPayload { request_id });
    schedule_timeout(app.clone(), request_id);
}

fn schedule_timeout(app: AppHandle, request_id: u64) {
    let thread_app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("close-guard-timeout".into())
        .spawn(move || {
            std::thread::sleep(ACK_TIMEOUT);
            let should_exit = thread_app
                .state::<CloseGuard>()
                .lock()
                .timeout_elapsed(request_id);
            if should_exit {
                thread_app.exit(0);
            }
        });
    if spawned.is_err() {
        // Never trap the user just because the fallback thread could not start.
        let should_exit = app.state::<CloseGuard>().lock().timeout_elapsed(request_id);
        if should_exit {
            app.exit(0);
        }
    }
}

/// Arm or disarm the close guard. Invoke with `{ enabled: boolean }`.
#[tauri::command(rename_all = "camelCase")]
pub fn set_close_guard(app: AppHandle, enabled: bool) {
    app.state::<CloseGuard>().lock().set_enabled(enabled);
}

/// Acknowledge receipt of a close request and cancel its fallback timeout.
/// Invoke with `{ requestId: number }`.
#[tauri::command(rename_all = "camelCase")]
pub fn acknowledge_close_request(app: AppHandle, request_id: u64) {
    app.state::<CloseGuard>().lock().acknowledge(request_id);
}

/// Cancel a pending close request and leave the app open.
/// Invoke with `{ requestId: number }`.
#[tauri::command(rename_all = "camelCase")]
pub fn cancel_close_request(app: AppHandle, request_id: u64) {
    app.state::<CloseGuard>().lock().cancel(request_id);
}

/// Accept a pending close request and exit the app.
/// Invoke with `{ requestId: number }`.
#[tauri::command(rename_all = "camelCase")]
pub fn finish_close(app: AppHandle, request_id: u64) {
    let should_exit = app.state::<CloseGuard>().lock().finish(request_id);
    if should_exit {
        app.exit(0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unarmed_close_passes_through() {
        let mut state = GuardState::default();

        assert_eq!(state.request_close(), CloseDecision::Allow);
        assert_eq!(state.request_close(), CloseDecision::Allow);
        assert!(!state.acknowledge(1));
        assert!(!state.cancel(1));
        assert!(!state.finish(1));
        assert!(!state.timeout_elapsed(1));
    }

    #[test]
    fn armed_close_prompts_once_per_request() {
        let mut state = GuardState::default();
        state.set_enabled(true);

        assert_eq!(state.request_close(), CloseDecision::Prompt(1));
        assert_eq!(state.request_close(), CloseDecision::Wait);
        assert_eq!(state.request_close(), CloseDecision::Wait);

        assert!(state.cancel(1));
        assert_eq!(state.request_close(), CloseDecision::Prompt(2));
    }

    #[test]
    fn disarm_keeps_a_pending_request_finishable_but_allows_later_closes() {
        let mut state = GuardState::default();
        state.set_enabled(true);
        assert_eq!(state.request_close(), CloseDecision::Prompt(1));

        state.set_enabled(false);

        // The already-started close flow can still finish or cancel.
        assert_eq!(state.request_close(), CloseDecision::Wait);
        assert!(state.finish(1));

        // The disarm applies once that request is resolved.
        assert_eq!(state.request_close(), CloseDecision::Allow);
    }

    #[test]
    fn disarm_while_waiting_lets_a_later_close_pass_after_cancel() {
        let mut state = GuardState::default();
        state.set_enabled(true);
        assert_eq!(state.request_close(), CloseDecision::Prompt(1));

        state.set_enabled(false);
        assert!(state.cancel(1));

        assert_eq!(state.request_close(), CloseDecision::Allow);
    }

    #[test]
    fn acknowledgement_cancels_timeout_but_keeps_waiting() {
        let mut state = GuardState::default();
        state.set_enabled(true);
        assert_eq!(state.request_close(), CloseDecision::Prompt(1));

        assert!(state.acknowledge(1));
        assert!(!state.timeout_elapsed(1));
        assert_eq!(state.request_close(), CloseDecision::Wait);

        assert!(state.cancel(1));
        assert!(!state.cancel(1));
    }

    #[test]
    fn cancel_keeps_app_open_and_ignores_stale_ids() {
        let mut state = GuardState::default();
        state.set_enabled(true);
        assert_eq!(state.request_close(), CloseDecision::Prompt(1));

        assert!(!state.cancel(2));
        assert!(!state.finish(2));
        assert!(!state.timeout_elapsed(2));
        assert_eq!(state.request_close(), CloseDecision::Wait);

        assert!(state.cancel(1));
        assert!(!state.timeout_elapsed(1));
        assert_eq!(state.request_close(), CloseDecision::Prompt(2));
    }

    #[test]
    fn finish_allows_exit_and_ignores_duplicates() {
        let mut state = GuardState::default();
        state.set_enabled(true);
        assert_eq!(state.request_close(), CloseDecision::Prompt(1));

        assert!(!state.finish(2));
        assert_eq!(state.request_close(), CloseDecision::Wait);

        assert!(state.finish(1));
        assert!(!state.finish(1));
        assert!(!state.cancel(1));
        assert_eq!(state.request_close(), CloseDecision::Allow);
        assert_eq!(state.request_close(), CloseDecision::Allow);
    }

    #[test]
    fn timeout_allows_exit_only_without_acknowledgement() {
        let mut state = GuardState::default();
        state.set_enabled(true);
        assert_eq!(state.request_close(), CloseDecision::Prompt(1));

        assert!(state.timeout_elapsed(1));
        assert!(!state.timeout_elapsed(1));
        assert!(!state.acknowledge(1));
        assert!(!state.cancel(1));
        assert_eq!(state.request_close(), CloseDecision::Allow);
    }

    #[test]
    fn close_payload_uses_camel_case_request_id() {
        let payload = serde_json::to_value(CloseRequestedPayload { request_id: 7 }).unwrap();
        assert_eq!(payload, serde_json::json!({ "requestId": 7 }));
    }
}
