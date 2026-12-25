//! Wake-word backends installed on this computer that Clara can drive.
//!
//! The web client names a backend by ID, a model ID, and an optional threshold.
//! It never sends a URL, token, path, or command. Blab is the first backend: its
//! configuration, HTTP capabilities, and WebSocket protocol stay here.
//!
//! Tauri commands:
//! - `wake_check` `{ backend }` -> `WakeCheck` (`threshold: { min, max, default }`)
//! - `wake_start` `{ backend, model, threshold? }` -> `null`
//! - `wake_monitor` `{ backend, silenceMs? }` -> `null`
//! - `wake_pause` `{ backend }` -> `null`
//! - `wake_resume` `{ backend }` -> `null`
//! - `wake_stop` `{ backend }` -> `null`
//!
//! Normalized `wake-event` payloads:
//! - `{ "type": "listening" }`
//! - `{ "type": "paused" }`
//! - `{ "type": "resumed" }`
//! - `{ "type": "monitoring", "model": "...", "silenceMs": 1200 }`
//! - `{ "type": "speech" }`
//! - `{ "type": "silence", "reason": "silence", "durationMs": 1200 }`
//! - `{ "type": "wake", "model": "...", "score": 0.9, "timestamp": 123 }`
//! - `{ "type": "error", "code": "...", "message": "..." }`

use std::{
    future::Future,
    pin::Pin,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex, MutexGuard,
    },
    time::Duration,
};

use futures_util::{
    stream::{SplitSink, SplitStream},
    SinkExt, StreamExt,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::{
    connect_async,
    tungstenite::{self, Message},
    MaybeTlsStream, WebSocketStream,
};

use crate::{
    blab::{self, error, trimmed, BlabConfig, BlabError, ErrorCode},
    dictation::Dictation,
};

const CAPABILITIES_TIMEOUT: Duration = Duration::from_secs(5);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const START_TIMEOUT: Duration = Duration::from_secs(5);
const WRITE_TIMEOUT: Duration = Duration::from_secs(5);
const STOP_ACK_GRACE: Duration = Duration::from_millis(250);

const EVENT_NAME: &str = "wake-event";

type Result<T> = std::result::Result<T, BlabError>;
type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

fn no_active_wake() -> BlabError {
    error(ErrorCode::NotReady, "Wake listening is not active.")
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WakeModel {
    id: String,
    name: String,
}

/// Selectable wake threshold range and its default.
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WakeThreshold {
    min: f64,
    max: f64,
    default: f64,
}

/// Capabilities and readiness reported by `wake_check`. Optional `default` and
/// `reason` fields are omitted when absent.
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WakeCheck {
    backend: String,
    reachable: bool,
    available: bool,
    required_model: bool,
    voice_input_ready: bool,
    models: Vec<WakeModel>,
    threshold: WakeThreshold,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    default: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
struct WakeCapabilities {
    models: Vec<WakeModel>,
    threshold: WakeThreshold,
    default: Option<String>,
    reason: Option<String>,
    available: Option<bool>,
    required_model: Option<bool>,
    voice_input_ready: Option<bool>,
}

impl WakeCapabilities {
    fn into_check(self, backend: &str, voice_input_ready: bool) -> WakeCheck {
        WakeCheck {
            backend: backend.to_string(),
            reachable: true,
            available: self.available.unwrap_or(true),
            required_model: self
                .required_model
                .unwrap_or(!self.models.is_empty()),
            voice_input_ready: self.voice_input_ready.unwrap_or(voice_input_ready),
            models: self.models,
            threshold: self.threshold,
            default: self.default,
            reason: self.reason,
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum SilenceReason {
    Silence,
    NoSpeech,
    Max,
}

/// Normalized events emitted to the web client on `wake-event`.
#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum WakeEvent {
    Listening,
    Paused,
    Resumed,
    Monitoring {
        model: String,
        silence_ms: serde_json::Number,
    },
    Speech,
    Silence {
        reason: SilenceReason,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        duration_ms: Option<serde_json::Number>,
    },
    Wake {
        model: String,
        score: f64,
        timestamp: serde_json::Number,
    },
    Error {
        code: String,
        message: String,
    },
}

impl WakeEvent {
    fn failure(code: &str, message: &str) -> Self {
        Self::Error {
            code: code.to_string(),
            message: message.to_string(),
        }
    }
}

trait WakeBackend: Send + Sync {
    fn id(&self) -> &'static str;
    fn capabilities(&self) -> Result<WakeCapabilities>;
    fn start<'a>(
        &'a self,
        model: &'a str,
        threshold: Option<f64>,
    ) -> BoxFuture<'a, Result<WakeConnection>>;
}

struct BlabWake;

impl WakeBackend for BlabWake {
    fn id(&self) -> &'static str {
        "blab"
    }

    fn capabilities(&self) -> Result<WakeCapabilities> {
        fetch_blab_wake_capabilities()
    }

    fn start<'a>(
        &'a self,
        model: &'a str,
        threshold: Option<f64>,
    ) -> BoxFuture<'a, Result<WakeConnection>> {
        let model = model.to_string();
        Box::pin(async move {
            let config = tauri::async_runtime::spawn_blocking(blab::resolve_blab_config)
                .await
                .map_err(|_| {
                    error(
                        ErrorCode::Unknown,
                        "Clara could not read Blab's configuration.",
                    )
                })??;
            connect_blab_wake(config, model, threshold).await
        })
    }
}

static BACKENDS: &[&dyn WakeBackend] = &[&BlabWake];

fn find_backend(id: &str) -> Result<&'static dyn WakeBackend> {
    BACKENDS
        .iter()
        .copied()
        .find(|backend| backend.id() == id)
        .ok_or_else(|| {
            error(
                ErrorCode::NotInstalled,
                "This wake backend is not supported on this computer.",
            )
        })
}

// ---------------------------------------------------------------------------
// Blab wake capabilities

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum BlabWakeModel {
    Id(String),
    Object {
        id: String,
        #[serde(default)]
        name: Option<String>,
    },
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum BlabWakeThreshold {
    Range { min: f64, max: f64, default: f64 },
    Single(f64),
}

fn unreadable_wake_capabilities() -> BlabError {
    error(
        ErrorCode::NotReady,
        "Blab sent an answer Clara cannot read.",
    )
}

fn normalize_wake_threshold(raw: BlabWakeThreshold) -> Result<WakeThreshold> {
    match raw {
        BlabWakeThreshold::Range { min, max, default } => {
            if !min.is_finite()
                || !max.is_finite()
                || !default.is_finite()
                || min > max
                || default < min
                || default > max
            {
                return Err(unreadable_wake_capabilities());
            }
            Ok(WakeThreshold { min, max, default })
        }
        BlabWakeThreshold::Single(default) => {
            if !default.is_finite() || !(0.0..=1.0).contains(&default) {
                return Err(unreadable_wake_capabilities());
            }
            Ok(WakeThreshold {
                min: 0.0,
                max: 1.0,
                default,
            })
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BlabWakeCapabilities {
    models: Vec<BlabWakeModel>,
    threshold: BlabWakeThreshold,
    #[serde(default, rename = "default", alias = "defaultModel")]
    default: Option<String>,
    #[serde(default)]
    reason: Option<String>,
    #[serde(default)]
    available: Option<bool>,
    #[serde(default, rename = "requiredModel", alias = "required")]
    required_model: Option<bool>,
    #[serde(default)]
    voice_input_ready: Option<bool>,
}

fn normalize_wake_model(raw: BlabWakeModel) -> Option<WakeModel> {
    let (id, name) = match raw {
        BlabWakeModel::Id(id) => (id, None),
        BlabWakeModel::Object { id, name } => (id, name),
    };
    let id = id.trim().to_string();
    if id.is_empty() {
        return None;
    }
    let name = trimmed(name).unwrap_or_else(|| id.clone());
    Some(WakeModel { id, name })
}

fn parse_blab_wake_capabilities(body: &str) -> Result<WakeCapabilities> {
    let raw: BlabWakeCapabilities =
        serde_json::from_str(body).map_err(|_| unreadable_wake_capabilities())?;
    Ok(WakeCapabilities {
        models: raw
            .models
            .into_iter()
            .filter_map(normalize_wake_model)
            .collect(),
        threshold: normalize_wake_threshold(raw.threshold)?,
        default: trimmed(raw.default),
        reason: trimmed(raw.reason),
        available: raw.available,
        required_model: raw.required_model,
        voice_input_ready: raw.voice_input_ready,
    })
}

fn wake_capabilities_url(base: &str) -> String {
    blab::http_url(base, "/v1/wake/capabilities")
}

fn wake_ws_url(base: &str) -> String {
    blab::ws_url(base, "/v1/wake")
}

fn fetch_blab_wake_capabilities() -> Result<WakeCapabilities> {
    let config = blab::resolve_blab_config()?;
    let body = blab::http_get(
        &config,
        &wake_capabilities_url(&config.url),
        CAPABILITIES_TIMEOUT,
    )?;
    parse_blab_wake_capabilities(&body)
}

// ---------------------------------------------------------------------------
// Blab wake WebSocket session

type BlabSocket = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;
type BlabSink = SplitSink<BlabSocket, Message>;
type BlabStream = SplitStream<BlabSocket>;

#[derive(Debug, Clone, Copy, PartialEq)]
enum WakeStatus {
    Listening,
    Paused,
    Monitoring,
}

enum WakeControl {
    Pause,
    Resume,
    Monitor(Option<f64>),
    Stop(Option<oneshot::Sender<()>>),
}

fn start_frame(model: &str, threshold: Option<f64>) -> Value {
    let mut frame = json!({
        "type": "start",
        "model": model,
    });
    if let Some(threshold) = threshold {
        frame["threshold"] = json!(threshold);
    }
    frame
}

fn monitor_frame(silence_ms: Option<f64>) -> Value {
    let mut frame = json!({ "type": "monitor" });
    if let Some(silence_ms) = silence_ms {
        if silence_ms.is_finite()
            && silence_ms >= 0.0
            && silence_ms.fract() == 0.0
            && silence_ms <= u64::MAX as f64
        {
            frame["silenceMs"] = json!(silence_ms as u64);
        } else {
            frame["silenceMs"] = json!(silence_ms);
        }
    }
    frame
}

fn validate_monitor_silence(silence_ms: Option<f64>) -> Result<Option<f64>> {
    match silence_ms {
        None => Ok(None),
        Some(silence_ms) if silence_ms.is_finite() && silence_ms > 0.0 => Ok(Some(silence_ms)),
        Some(_) => Err(error(ErrorCode::Unknown, "Choose a valid silence duration.")),
    }
}

fn control_frame(control: &WakeControl) -> Value {
    match control {
        WakeControl::Pause => json!({ "type": "pause" }),
        WakeControl::Resume => json!({ "type": "resume" }),
        WakeControl::Monitor(silence_ms) => monitor_frame(*silence_ms),
        WakeControl::Stop(_) => json!({ "type": "stop" }),
    }
}

#[derive(Default)]
struct WakeTasks {
    aborted: bool,
    handles: Vec<tauri::async_runtime::JoinHandle<()>>,
}

struct WakeShared {
    control: mpsc::UnboundedSender<WakeControl>,
    status: Mutex<WakeStatus>,
    tasks: Mutex<WakeTasks>,
    stopping: AtomicBool,
}

impl WakeShared {
    fn new(control: mpsc::UnboundedSender<WakeControl>) -> Self {
        Self {
            control,
            status: Mutex::new(WakeStatus::Listening),
            tasks: Mutex::new(WakeTasks::default()),
            stopping: AtomicBool::new(false),
        }
    }

    fn set_status(&self, next: WakeStatus) {
        *self
            .status
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = next;
    }

    fn send(&self, control: WakeControl) -> Result<()> {
        self.control.send(control).map_err(|_| no_active_wake())
    }

    fn is_stopping(&self) -> bool {
        self.stopping.load(Ordering::SeqCst)
    }

    fn abort(&self) {
        self.stopping.store(true, Ordering::SeqCst);
        let mut tasks = self
            .tasks
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        tasks.aborted = true;
        for handle in tasks.handles.drain(..) {
            handle.abort();
        }
    }

    async fn shutdown(&self) {
        self.stopping.store(true, Ordering::SeqCst);
        let (done, wait) = oneshot::channel();
        if self.control.send(WakeControl::Stop(Some(done))).is_ok() {
            let _ = tokio::time::timeout(WRITE_TIMEOUT + STOP_ACK_GRACE, wait).await;
        }
        self.abort();
    }

    #[cfg(test)]
    fn tasks_aborted(&self) -> bool {
        self.tasks
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .aborted
    }
}

struct ActiveWake {
    generation: u64,
    shared: Arc<WakeShared>,
}

impl ActiveWake {
    fn new(generation: u64, shared: Arc<WakeShared>) -> Self {
        Self { generation, shared }
    }
}

impl Drop for ActiveWake {
    fn drop(&mut self) {
        self.shared.abort();
    }
}

trait WakeDriver: Send {
    /// Start the reader and writer tasks after the session is registered.
    fn spawn(self: Box<Self>, app: AppHandle, generation: u64);
}

struct WakeConnection {
    shared: Arc<WakeShared>,
    driver: Box<dyn WakeDriver>,
}

/// One active wake session. Dropping it closes the backend connection.
pub struct Wake {
    active: Mutex<Option<ActiveWake>>,
    next_generation: AtomicU64,
    lifecycle: tokio::sync::Mutex<()>,
}

impl Default for Wake {
    fn default() -> Self {
        Self {
            active: Mutex::new(None),
            next_generation: AtomicU64::new(0),
            lifecycle: tokio::sync::Mutex::new(()),
        }
    }
}

impl Wake {
    fn lock_active(&self) -> MutexGuard<'_, Option<ActiveWake>> {
        self.active
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn next_generation(&self) -> u64 {
        self.next_generation.fetch_add(1, Ordering::Relaxed) + 1
    }

    fn insert(&self, active: ActiveWake) -> Option<ActiveWake> {
        self.lock_active().replace(active)
    }

    fn take_active(&self) -> Option<ActiveWake> {
        self.lock_active().take()
    }

    /// Remove the active session only if it is still the generation that ended.
    fn finish(&self, generation: u64) -> Option<ActiveWake> {
        let mut active = self.lock_active();
        let current = active
            .as_ref()
            .is_some_and(|session| session.generation == generation);
        if current {
            active.take()
        } else {
            None
        }
    }

    fn is_current(&self, generation: u64) -> bool {
        self.lock_active()
            .as_ref()
            .is_some_and(|session| session.generation == generation)
    }

    fn snapshot(&self) -> Option<(u64, Arc<WakeShared>)> {
        self.lock_active()
            .as_ref()
            .map(|session| (session.generation, session.shared.clone()))
    }

    async fn stop_active_locked(&self) {
        let Some(active) = self.take_active() else {
            return;
        };
        active.shared.shutdown().await;
        drop(active);
    }

    /// Replace any previous session once the new connection succeeds. A failed
    /// connection leaves no active session and leaves no socket behind.
    async fn prepare_start<F>(&self, connect: F) -> Result<(u64, Box<dyn WakeDriver>)>
    where
        F: Future<Output = Result<WakeConnection>>,
    {
        let _guard = self.lifecycle.lock().await;
        self.stop_active_locked().await;
        let generation = self.next_generation();
        let connection = connect.await?;
        let previous = self.insert(ActiveWake::new(generation, connection.shared));
        drop(previous);
        Ok((generation, connection.driver))
    }

    async fn stop(&self) -> Result<()> {
        let _guard = self.lifecycle.lock().await;
        self.stop_active_locked().await;
        Ok(())
    }

    fn pause_with(
        &self,
        mut on_failure: impl FnMut(u64, &'static str, &'static str),
    ) -> Result<()> {
        let Some((generation, shared)) = self.snapshot() else {
            return Ok(());
        };
        {
            let mut status = shared
                .status
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if *status == WakeStatus::Paused {
                return Ok(());
            }
            *status = WakeStatus::Paused;
        }
        if shared.send(WakeControl::Pause).is_err() {
            on_failure(
                generation,
                "send-failed",
                "Clara could not pause wake listening.",
            );
            return Err(error(
                ErrorCode::NotReady,
                "Clara could not pause wake listening.",
            ));
        }
        Ok(())
    }

    fn monitor_with(
        &self,
        silence_ms: Option<f64>,
        mut on_failure: impl FnMut(u64, &'static str, &'static str),
    ) -> Result<()> {
        let Some((generation, shared)) = self.snapshot() else {
            return Err(no_active_wake());
        };
        {
            let mut status = shared
                .status
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            match *status {
                WakeStatus::Monitoring => return Ok(()),
                WakeStatus::Paused => {
                    return Err(error(
                        ErrorCode::NotReady,
                        "Wake listening is paused. Resume wake listening before monitoring for speech.",
                    ));
                }
                WakeStatus::Listening => *status = WakeStatus::Monitoring,
            }
        }
        if shared.send(WakeControl::Monitor(silence_ms)).is_err() {
            on_failure(
                generation,
                "send-failed",
                "Clara could not start speech monitoring.",
            );
            return Err(error(
                ErrorCode::NotReady,
                "Clara could not start speech monitoring.",
            ));
        }
        Ok(())
    }

    fn resume_with(
        &self,
        mut on_failure: impl FnMut(u64, &'static str, &'static str),
    ) -> Result<()> {
        let Some((generation, shared)) = self.snapshot() else {
            return Ok(());
        };
        {
            let mut status = shared
                .status
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if *status == WakeStatus::Listening {
                return Ok(());
            }
            *status = WakeStatus::Listening;
        }
        if shared.send(WakeControl::Resume).is_err() {
            on_failure(
                generation,
                "send-failed",
                "Clara could not resume wake listening.",
            );
            return Err(error(
                ErrorCode::NotReady,
                "Clara could not resume wake listening.",
            ));
        }
        Ok(())
    }

    /// Close the active session, such as when the page reloads, navigates away,
    /// the window closes, or the app exits. Closing the socket releases the mic.
    pub fn abort_all(&self) {
        let active = self.take_active();
        if let Some(active) = active {
            active.shared.abort();
            drop(active);
        }
    }
}

fn fail_active(app: &AppHandle, generation: u64, code: &str, message: &str) {
    let finished = app.state::<Wake>().finish(generation);
    if let Some(finished) = finished {
        let event = WakeEvent::failure(code, message);
        let _ = app.emit(EVENT_NAME, &event);
        drop(finished);
    }
}

struct BlabWakeDriver {
    shared: Arc<WakeShared>,
    sink: BlabSink,
    stream: BlabStream,
    controls: mpsc::UnboundedReceiver<WakeControl>,
}

impl WakeDriver for BlabWakeDriver {
    fn spawn(self: Box<Self>, app: AppHandle, generation: u64) {
        let Self {
            shared,
            sink,
            stream,
            controls,
        } = *self;
        // Keep the lock until both handles are recorded so an abort cannot
        // race past a freshly spawned task.
        let mut tasks = shared
            .tasks
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if tasks.aborted {
            return;
        }
        let writer_app = app.clone();
        let writer_shared = shared.clone();
        let reader_shared = shared.clone();
        tasks.handles.push(tauri::async_runtime::spawn(async move {
            write_loop(sink, controls, writer_app, writer_shared, generation).await;
        }));
        tasks.handles.push(tauri::async_runtime::spawn(async move {
            read_loop(stream, app, reader_shared, generation).await;
        }));
    }
}

fn map_wake_ws_error(cause: tungstenite::Error) -> BlabError {
    blab::map_ws_error(
        cause,
        "Blab refused the wake connection.",
        "Blab did not accept the wake connection.",
    )
}

fn map_wake_ws_send_error(cause: tungstenite::Error) -> BlabError {
    blab::map_ws_send_error(
        cause,
        "Blab closed the connection before wake listening started.",
    )
}

async fn connect_blab_wake(
    config: BlabConfig,
    model: String,
    threshold: Option<f64>,
) -> Result<WakeConnection> {
    let ws_url = wake_ws_url(&config.url);
    let request = blab::authorized_ws_request(&ws_url, &config.token)?;
    let (mut socket, _) = tokio::time::timeout(CONNECT_TIMEOUT, connect_async(request))
        .await
        .map_err(|_| blab::blab_not_running())?
        .map_err(map_wake_ws_error)?;
    let payload = serde_json::to_string(&start_frame(&model, threshold)).map_err(|_| {
        error(
            ErrorCode::Unknown,
            "Clara could not prepare wake listening for Blab.",
        )
    })?;
    tokio::time::timeout(START_TIMEOUT, socket.send(Message::text(payload)))
        .await
        .map_err(|_| blab::blab_not_running())?
        .map_err(map_wake_ws_send_error)?;

    let (sink, stream) = socket.split();
    let (control, controls) = mpsc::unbounded_channel();
    let shared = Arc::new(WakeShared::new(control));
    let driver = Box::new(BlabWakeDriver {
        shared: shared.clone(),
        sink,
        stream,
        controls,
    });
    Ok(WakeConnection { shared, driver })
}

async fn write_loop(
    mut sink: BlabSink,
    mut controls: mpsc::UnboundedReceiver<WakeControl>,
    app: AppHandle,
    shared: Arc<WakeShared>,
    generation: u64,
) {
    while let Some(control) = controls.recv().await {
        let frame = control_frame(&control);
        let (is_stop, done) = match control {
            WakeControl::Pause => (false, None),
            WakeControl::Resume => (false, None),
            WakeControl::Monitor(_) => (false, None),
            WakeControl::Stop(done) => (true, done),
        };
        let payload = match serde_json::to_string(&frame) {
            Ok(payload) => payload,
            Err(_) => {
                if let Some(done) = done {
                    let _ = done.send(());
                }
                if !shared.is_stopping() {
                    fail_active(
                        &app,
                        generation,
                        "invalid-request",
                        "Clara could not prepare a wake control.",
                    );
                }
                return;
            }
        };
        let sent = tokio::time::timeout(WRITE_TIMEOUT, sink.send(Message::text(payload))).await;
        let sent_ok = matches!(sent, Ok(Ok(())));
        if let Some(done) = done {
            let _ = done.send(());
        }
        if !sent_ok {
            if !shared.is_stopping() {
                fail_active(
                    &app,
                    generation,
                    "send-failed",
                    "Clara could not control wake listening in Blab.",
                );
            }
            return;
        }
        if is_stop {
            break;
        }
    }
    let _ = tokio::time::timeout(WRITE_TIMEOUT, sink.close()).await;
}

async fn read_loop(
    mut stream: BlabStream,
    app: AppHandle,
    shared: Arc<WakeShared>,
    generation: u64,
) {
    while let Some(message) = stream.next().await {
        match message {
            Ok(Message::Text(text)) => match parse_blab_wake_event(&text) {
                Ok(Some(event)) => {
                    match &event {
                        WakeEvent::Listening | WakeEvent::Resumed => {
                            shared.set_status(WakeStatus::Listening);
                        }
                        WakeEvent::Paused => {
                            shared.set_status(WakeStatus::Paused);
                        }
                        WakeEvent::Monitoring { .. }
                        | WakeEvent::Speech
                        | WakeEvent::Silence { .. } => {
                            shared.set_status(WakeStatus::Monitoring);
                        }
                        WakeEvent::Wake { .. } => {}
                        WakeEvent::Error { .. } => {
                            let finished = app.state::<Wake>().finish(generation);
                            if let Some(finished) = finished {
                                let _ = app.emit(EVENT_NAME, &event);
                                drop(finished);
                            }
                            return;
                        }
                    }
                    if app.state::<Wake>().is_current(generation) {
                        let _ = app.emit(EVENT_NAME, &event);
                    }
                }
                Ok(None) => {}
                Err(_) => {
                    if !shared.is_stopping() {
                        fail_active(
                            &app,
                            generation,
                            "invalid-event",
                            "Blab sent an event Clara cannot read.",
                        );
                    }
                    return;
                }
            },
            // Binary frames are reserved for future audio streaming.
            Ok(Message::Binary(_)) => {}
            Ok(Message::Close(_)) => {
                if !shared.is_stopping() {
                    fail_active(
                        &app,
                        generation,
                        "connection-lost",
                        "Blab closed the wake connection.",
                    );
                }
                return;
            }
            Ok(_) => {}
            Err(_) => {
                if !shared.is_stopping() {
                    fail_active(
                        &app,
                        generation,
                        "connection-lost",
                        "The connection to Blab was interrupted.",
                    );
                }
                return;
            }
        }
    }
    if !shared.is_stopping() {
        fail_active(
            &app,
            generation,
            "connection-lost",
            "The connection to Blab closed unexpectedly.",
        );
    }
}

// ---------------------------------------------------------------------------
// Blab wake event normalization

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerWake {
    model: String,
    score: f64,
    timestamp: serde_json::Number,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerWakeError {
    #[serde(default)]
    code: Option<String>,
    #[serde(default)]
    message: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerMonitoring {
    model: String,
    silence_ms: serde_json::Number,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerSilence {
    reason: SilenceReason,
    #[serde(default)]
    duration_ms: Option<serde_json::Number>,
}

fn unreadable_wake_event() -> BlabError {
    error(ErrorCode::NotReady, "Blab sent an event Clara cannot read.")
}

fn valid_millis(number: &serde_json::Number) -> bool {
    number
        .as_f64()
        .is_some_and(|value| value.is_finite() && value >= 0.0)
}

fn decode_event<T: for<'de> Deserialize<'de>>(value: Value) -> Result<T> {
    serde_json::from_value(value)
        .map_err(|_| error(ErrorCode::NotReady, "Blab sent an event Clara cannot read."))
}

/// Turn one Blab text event into the normalized client event. Unknown event
/// types return `None` so newer Blab servers can add events safely.
fn parse_blab_wake_event(text: &str) -> Result<Option<WakeEvent>> {
    let value: Value = serde_json::from_str(text)
        .map_err(|_| error(ErrorCode::NotReady, "Blab sent an event Clara cannot read."))?;
    let Some(kind) = value.get("type").and_then(Value::as_str) else {
        return Err(error(
            ErrorCode::NotReady,
            "Blab sent an event Clara cannot read.",
        ));
    };
    let event = match kind {
        "listening" => WakeEvent::Listening,
        "paused" => WakeEvent::Paused,
        "resumed" => WakeEvent::Resumed,
        "monitoring" => {
            let raw: ServerMonitoring = decode_event(value)?;
            if raw.model.trim().is_empty() || !valid_millis(&raw.silence_ms) {
                return Err(unreadable_wake_event());
            }
            WakeEvent::Monitoring {
                model: raw.model,
                silence_ms: raw.silence_ms,
            }
        }
        "speech" => WakeEvent::Speech,
        "silence" => {
            let raw: ServerSilence = decode_event(value)?;
            if raw
                .duration_ms
                .as_ref()
                .is_some_and(|duration| !valid_millis(duration))
            {
                return Err(unreadable_wake_event());
            }
            WakeEvent::Silence {
                reason: raw.reason,
                duration_ms: raw.duration_ms,
            }
        }
        "wake" => {
            let raw: ServerWake = decode_event(value)?;
            WakeEvent::Wake {
                model: raw.model,
                score: raw.score,
                timestamp: raw.timestamp,
            }
        }
        "error" => {
            let raw: ServerWakeError = decode_event(value)?;
            WakeEvent::Error {
                code: trimmed(raw.code).unwrap_or_else(|| "unknown".to_string()),
                message: trimmed(raw.message)
                    .unwrap_or_else(|| "Blab reported an error.".to_string()),
            }
        }
        _ => return Ok(None),
    };
    Ok(Some(event))
}

/// Tauri commands. The web client names a backend by ID only.
pub mod commands {
    use super::*;

    #[tauri::command]
    pub async fn wake_check(handle: AppHandle, backend: String) -> Result<WakeCheck> {
        let backend_name = backend.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let capabilities = find_backend(&backend)?.capabilities()?;
            let voice_input_ready = handle.state::<Dictation>().ready();
            Ok(capabilities.into_check(&backend_name, voice_input_ready))
        })
        .await
        .unwrap_or_else(|_| {
            Err(error(
                ErrorCode::Unknown,
                "The wake backend did not answer.",
            ))
        })
    }

    #[tauri::command]
    pub async fn wake_start(
        handle: AppHandle,
        backend: String,
        model: String,
        threshold: Option<f64>,
    ) -> Result<()> {
        let backend = find_backend(&backend)?;
        let model = model.trim().to_string();
        if model.is_empty() {
            return Err(error(ErrorCode::Unknown, "Choose a wake model."));
        }
        let connect = backend.start(&model, threshold);
        let (generation, driver) = handle.state::<Wake>().prepare_start(connect).await?;
        driver.spawn(handle.clone(), generation);
        Ok(())
    }

    #[tauri::command]
    pub async fn wake_monitor(
        handle: AppHandle,
        backend: String,
        silence_ms: Option<f64>,
    ) -> Result<()> {
        find_backend(&backend)?;
        let silence_ms = validate_monitor_silence(silence_ms)?;
        handle
            .state::<Wake>()
            .monitor_with(silence_ms, |generation, code, message| {
                fail_active(&handle, generation, code, message)
            })
    }

    #[tauri::command]
    pub async fn wake_pause(handle: AppHandle, backend: String) -> Result<()> {
        find_backend(&backend)?;
        handle
            .state::<Wake>()
            .pause_with(|generation, code, message| fail_active(&handle, generation, code, message))
    }

    #[tauri::command]
    pub async fn wake_resume(handle: AppHandle, backend: String) -> Result<()> {
        find_backend(&backend)?;
        handle
            .state::<Wake>()
            .resume_with(|generation, code, message| {
                fail_active(&handle, generation, code, message)
            })
    }

    #[tauri::command]
    pub async fn wake_stop(handle: AppHandle, backend: String) -> Result<()> {
        find_backend(&backend)?;
        handle.state::<Wake>().stop().await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::sync::mpsc::error::TryRecvError;

    fn shared_with_channel() -> (Arc<WakeShared>, mpsc::UnboundedReceiver<WakeControl>) {
        let (control, controls) = mpsc::unbounded_channel();
        (Arc::new(WakeShared::new(control)), controls)
    }

    struct NoopDriver;

    impl WakeDriver for NoopDriver {
        fn spawn(self: Box<Self>, _app: AppHandle, _generation: u64) {}
    }

    fn connection(shared: Arc<WakeShared>) -> WakeConnection {
        WakeConnection {
            shared,
            driver: Box::new(NoopDriver),
        }
    }

    #[test]
    fn wake_capabilities_normalize_to_the_check_contract() {
        let capabilities = parse_blab_wake_capabilities(
            r#"{
                "models":[{"id":"hey_clara","name":"Hey Clara"},"hey_jarvis"],
                "threshold":{"min":0.3,"max":0.9,"default":0.6},
                "defaultModel":"hey_clara",
                "reason":"Wake models are ready.",
                "available":true,
                "requiredModel":true,
                "voiceInputReady":false
            }"#,
        )
        .unwrap();
        let check = capabilities.into_check("blab", true);
        assert_eq!(
            serde_json::to_value(&check).unwrap(),
            json!({
                "backend":"blab",
                "reachable":true,
                "available":true,
                "requiredModel":true,
                "voiceInputReady":false,
                "models":[
                    {"id":"hey_clara","name":"Hey Clara"},
                    {"id":"hey_jarvis","name":"hey_jarvis"}
                ],
                "threshold":{"min":0.3,"max":0.9,"default":0.6},
                "default":"hey_clara",
                "reason":"Wake models are ready."
            })
        );
    }

    #[test]
    fn wake_capabilities_defaults_and_malformed_answers_are_handled() {
        let capabilities = parse_blab_wake_capabilities(
            r#"{"models":["hey_clara"],"threshold":0.5,"default":"hey_clara"}"#,
        )
        .unwrap();
        let check = capabilities.into_check("blab", true);
        assert!(check.reachable);
        assert!(check.available);
        assert!(check.required_model);
        assert!(check.voice_input_ready);
        assert_eq!(check.default.as_deref(), Some("hey_clara"));
        assert_eq!(check.reason, None);
        assert_eq!(
            check.threshold,
            WakeThreshold {
                min: 0.0,
                max: 1.0,
                default: 0.5,
            }
        );
        let value = serde_json::to_value(&check).unwrap();
        assert_eq!(
            value["threshold"],
            json!({"min":0.0,"max":1.0,"default":0.5})
        );
        assert!(value.get("reason").is_none());

        let unavailable = parse_blab_wake_capabilities(
            r#"{"models":[],"threshold":{"min":0.2,"max":0.8,"default":0.4},"default":"hey_clara","available":false}"#,
        )
        .unwrap()
        .into_check("blab", false);
        assert!(!unavailable.available);
        assert!(!unavailable.voice_input_ready);

        for body in [
            "not json",
            r#"{"models":[]}"#,
            r#"{"models":[],"threshold":{},"default":"hey_clara"}"#,
            r#"{"models":[],"threshold":1.5,"default":"hey_clara"}"#,
            r#"{"models":[],"threshold":{"min":0.8,"max":0.2,"default":0.5},"default":"hey_clara"}"#,
            r#"{"models":[],"threshold":{"min":0.2,"max":0.8,"default":0.9},"default":"hey_clara"}"#,
        ] {
            assert_eq!(
                parse_blab_wake_capabilities(body).unwrap_err().code,
                ErrorCode::NotReady
            );
        }
    }

    #[test]
    fn wake_capabilities_allow_missing_default_and_preserve_reason() {
        let capabilities = parse_blab_wake_capabilities(
            r#"{
                "models":[],
                "threshold":{"min":0.2,"max":0.8,"default":0.4},
                "available":false,
                "reason":"No wake models are installed. Add one in Blab."
            }"#,
        )
        .unwrap();
        let check = capabilities.into_check("blab", false);
        assert_eq!(check.default, None);
        assert_eq!(
            check.reason.as_deref(),
            Some("No wake models are installed. Add one in Blab.")
        );
        assert_eq!(
            serde_json::to_value(&check).unwrap(),
            json!({
                "backend":"blab",
                "reachable":true,
                "available":false,
                "requiredModel":false,
                "voiceInputReady":false,
                "models":[],
                "threshold":{"min":0.2,"max":0.8,"default":0.4},
                "reason":"No wake models are installed. Add one in Blab."
            })
        );

        // Legacy and explicit-null payloads still parse without a default model.
        for body in [
            r#"{"models":[],"threshold":0.5,"defaultModel":null,"reason":"  "}"#,
            r#"{"models":[],"threshold":0.5,"default":"  "}"#,
        ] {
            let check = parse_blab_wake_capabilities(body)
                .unwrap()
                .into_check("blab", false);
            assert_eq!(check.default, None);
            assert_eq!(check.reason, None);
            let value = serde_json::to_value(&check).unwrap();
            assert!(value.get("default").is_none());
            assert!(value.get("reason").is_none());
        }
    }

    #[test]
    fn wake_events_normalize_protocol_messages() {
        let listening = parse_blab_wake_event(r#"{"type":"listening"}"#)
            .unwrap()
            .unwrap();
        assert_eq!(
            serde_json::to_value(&listening).unwrap(),
            json!({"type":"listening"})
        );
        let paused = parse_blab_wake_event(r#"{"type":"paused"}"#)
            .unwrap()
            .unwrap();
        assert_eq!(
            serde_json::to_value(&paused).unwrap(),
            json!({"type":"paused"})
        );
        let resumed = parse_blab_wake_event(r#"{"type":"resumed"}"#)
            .unwrap()
            .unwrap();
        assert_eq!(
            serde_json::to_value(&resumed).unwrap(),
            json!({"type":"resumed"})
        );
        let monitoring = parse_blab_wake_event(
            r#"{"type":"monitoring","model":"hey_clara","silenceMs":1200}"#,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            serde_json::to_value(&monitoring).unwrap(),
            json!({"type":"monitoring","model":"hey_clara","silenceMs":1200})
        );
        let speech = parse_blab_wake_event(r#"{"type":"speech"}"#)
            .unwrap()
            .unwrap();
        assert_eq!(
            serde_json::to_value(&speech).unwrap(),
            json!({"type":"speech"})
        );
        let silence = parse_blab_wake_event(
            r#"{"type":"silence","reason":"silence","durationMs":1450}"#,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            serde_json::to_value(&silence).unwrap(),
            json!({"type":"silence","reason":"silence","durationMs":1450})
        );
        let no_speech = parse_blab_wake_event(r#"{"type":"silence","reason":"no-speech"}"#)
            .unwrap()
            .unwrap();
        assert_eq!(
            serde_json::to_value(&no_speech).unwrap(),
            json!({"type":"silence","reason":"no-speech"})
        );
        let max = parse_blab_wake_event(r#"{"type":"silence","reason":"max","durationMs":0}"#)
            .unwrap()
            .unwrap();
        assert_eq!(
            serde_json::to_value(&max).unwrap(),
            json!({"type":"silence","reason":"max","durationMs":0})
        );

        let wake = parse_blab_wake_event(
            r#"{"type":"wake","model":"hey_clara","score":0.87,"timestamp":1712345678123}"#,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            serde_json::to_value(&wake).unwrap(),
            json!({
                "type":"wake",
                "model":"hey_clara",
                "score":0.87,
                "timestamp":1712345678123_u64
            })
        );

        let failed = parse_blab_wake_event(
            r#"{"type":"error","code":"mic_busy","message":"The microphone is in use."}"#,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            serde_json::to_value(&failed).unwrap(),
            json!({
                "type":"error",
                "code":"mic_busy",
                "message":"The microphone is in use."
            })
        );

        let missing = parse_blab_wake_event(r#"{"type":"error"}"#)
            .unwrap()
            .unwrap();
        assert_eq!(
            serde_json::to_value(&missing).unwrap(),
            json!({
                "type":"error",
                "code":"unknown",
                "message":"Blab reported an error."
            })
        );

        let invalid_silence = parse_blab_wake_event(
            r#"{"type":"error","code":"invalid-silence","message":"bad silence"}"#,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            serde_json::to_value(&invalid_silence).unwrap(),
            json!({
                "type":"error",
                "code":"invalid-silence",
                "message":"bad silence"
            })
        );
    }

    #[test]
    fn bad_or_unknown_wake_events_are_handled() {
        assert_eq!(
            parse_blab_wake_event("not json").unwrap_err().code,
            ErrorCode::NotReady
        );
        assert_eq!(
            parse_blab_wake_event(r#"{"model":"hey_clara"}"#)
                .unwrap_err()
                .code,
            ErrorCode::NotReady
        );
        assert_eq!(
            parse_blab_wake_event(r#"{"type":"wake","model":"hey_clara"}"#)
                .unwrap_err()
                .code,
            ErrorCode::NotReady
        );
        assert_eq!(
            parse_blab_wake_event(r#"{"type":"future_event","x":1}"#).unwrap(),
            None
        );
        for payload in [
            r#"{"type":"monitoring"}"#,
            r#"{"type":"monitoring","model":"hey_clara"}"#,
            r#"{"type":"monitoring","model":"hey_clara","silenceMs":"fast"}"#,
            r#"{"type":"monitoring","model":" ","silenceMs":900}"#,
            r#"{"type":"monitoring","model":"hey_clara","silenceMs":-1}"#,
            r#"{"type":"silence"}"#,
            r#"{"type":"silence","reason":"future"}"#,
            r#"{"type":"silence","reason":"silence","durationMs":"long"}"#,
            r#"{"type":"silence","reason":"silence","durationMs":-1}"#,
        ] {
            assert_eq!(
                parse_blab_wake_event(payload).unwrap_err().code,
                ErrorCode::NotReady
            );
        }
    }

    #[test]
    fn wake_frames_and_urls_match_the_protocol() {
        assert_eq!(
            start_frame("hey_clara", Some(0.5)),
            json!({"type":"start","model":"hey_clara","threshold":0.5})
        );
        assert_eq!(
            start_frame("hey_clara", None),
            json!({"type":"start","model":"hey_clara"})
        );
        assert_eq!(
            monitor_frame(None),
            json!({"type":"monitor"})
        );
        assert_eq!(
            monitor_frame(Some(1200.0)),
            json!({"type":"monitor","silenceMs":1200})
        );
        assert_eq!(
            monitor_frame(Some(1200.5)),
            json!({"type":"monitor","silenceMs":1200.5})
        );
        assert_eq!(
            control_frame(&WakeControl::Monitor(None)),
            json!({"type":"monitor"})
        );
        assert_eq!(
            control_frame(&WakeControl::Monitor(Some(900.0))),
            json!({"type":"monitor","silenceMs":900})
        );
        assert_eq!(control_frame(&WakeControl::Pause), json!({"type":"pause"}));
        assert_eq!(
            control_frame(&WakeControl::Resume),
            json!({"type":"resume"})
        );
        assert_eq!(
            control_frame(&WakeControl::Stop(None)),
            json!({"type":"stop"})
        );
        assert_eq!(
            wake_capabilities_url("http://127.0.0.1:8880/"),
            "http://127.0.0.1:8880/v1/wake/capabilities"
        );
        assert_eq!(
            wake_ws_url("http://127.0.0.1:8880/"),
            "ws://127.0.0.1:8880/v1/wake"
        );
        assert_eq!(validate_monitor_silence(None).unwrap(), None);
        assert_eq!(validate_monitor_silence(Some(1200.0)).unwrap(), Some(1200.0));
        assert_eq!(validate_monitor_silence(Some(1200.5)).unwrap(), Some(1200.5));
        for invalid in [0.0, -1.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            let failure = validate_monitor_silence(Some(invalid)).unwrap_err();
            assert_eq!(failure.code, ErrorCode::Unknown);
            assert!(!failure.message.is_empty());
        }
    }

    #[test]
    fn wake_capabilities_ignore_extra_endpointing_info() {
        let check = parse_blab_wake_capabilities(
            r#"{
                "models":["hey_clara"],
                "threshold":0.5,
                "endpointing":{"min":300,"max":5000,"default":1200}
            }"#,
        )
        .unwrap()
        .into_check("blab", true);
        assert_eq!(check.models[0].id, "hey_clara");
    }

    #[test]
    fn backends_are_listed_and_unknown_ids_are_not_installed() {
        assert_eq!(find_backend("blab").unwrap().id(), "blab");
        let unknown = find_backend("other").err().unwrap();
        assert_eq!(unknown.code, ErrorCode::NotInstalled);
        assert!(!unknown.message.is_empty());
    }

    #[tokio::test]
    async fn pause_resume_and_stop_are_idempotent() {
        let wake = Wake::default();
        let (shared, mut controls) = shared_with_channel();
        let generation = wake.next_generation();
        wake.insert(ActiveWake::new(generation, shared));

        let mut failures = 0;
        wake.pause_with(|_, _, _| failures += 1).unwrap();
        assert!(matches!(controls.try_recv(), Ok(WakeControl::Pause)));
        wake.pause_with(|_, _, _| failures += 1).unwrap();
        assert!(matches!(controls.try_recv(), Err(TryRecvError::Empty)));

        wake.resume_with(|_, _, _| failures += 1).unwrap();
        assert!(matches!(controls.try_recv(), Ok(WakeControl::Resume)));
        wake.resume_with(|_, _, _| failures += 1).unwrap();
        assert!(matches!(controls.try_recv(), Err(TryRecvError::Empty)));

        let consumer = tokio::spawn(async move {
            match controls.recv().await {
                Some(WakeControl::Stop(Some(done))) => {
                    let _ = done.send(());
                }
                _ => panic!("expected stop control"),
            }
        });
        wake.stop().await.unwrap();
        consumer.await.unwrap();
        assert!(!wake.is_current(generation));
        assert_eq!(failures, 0);

        wake.stop().await.unwrap();
        wake.pause_with(|_, _, _| failures += 1).unwrap();
        wake.resume_with(|_, _, _| failures += 1).unwrap();
        assert_eq!(failures, 0);
    }

    #[tokio::test]
    async fn monitor_is_idempotent_latches_until_resume_and_rejects_bad_states() {
        let wake = Wake::default();
        let mut failures = 0;
        let inactive = wake
            .monitor_with(None, |_, _, _| failures += 1)
            .unwrap_err();
        assert_eq!(inactive.code, ErrorCode::NotReady);

        let (shared, mut controls) = shared_with_channel();
        let generation = wake.next_generation();
        wake.insert(ActiveWake::new(generation, shared.clone()));
        let status = || *shared.status.lock().unwrap();

        wake.monitor_with(Some(1200.0), |_, _, _| failures += 1)
            .unwrap();
        assert!(matches!(
            controls.try_recv(),
            Ok(WakeControl::Monitor(Some(ms))) if ms == 1200.0
        ));
        assert_eq!(status(), WakeStatus::Monitoring);

        // Repeating monitor while already monitoring is a no-op.
        wake.monitor_with(None, |_, _, _| failures += 1)
            .unwrap();
        assert!(matches!(controls.try_recv(), Err(TryRecvError::Empty)));

        // Silence leaves Blab latched in monitoring until resume.
        shared.set_status(WakeStatus::Monitoring);
        wake.resume_with(|_, _, _| failures += 1).unwrap();
        assert!(matches!(controls.try_recv(), Ok(WakeControl::Resume)));
        assert_eq!(status(), WakeStatus::Listening);

        // Monitoring may still be paused; monitor from paused sends nothing.
        wake.pause_with(|_, _, _| failures += 1).unwrap();
        assert!(matches!(controls.try_recv(), Ok(WakeControl::Pause)));
        assert_eq!(status(), WakeStatus::Paused);
        let paused = wake
            .monitor_with(None, |_, _, _| failures += 1)
            .unwrap_err();
        assert_eq!(paused.code, ErrorCode::NotReady);
        assert!(matches!(controls.try_recv(), Err(TryRecvError::Empty)));

        wake.resume_with(|_, _, _| failures += 1).unwrap();
        assert!(matches!(controls.try_recv(), Ok(WakeControl::Resume)));
        assert_eq!(status(), WakeStatus::Listening);

        shared.set_status(WakeStatus::Monitoring);
        wake.pause_with(|_, _, _| failures += 1).unwrap();
        assert!(matches!(controls.try_recv(), Ok(WakeControl::Pause)));
        assert_eq!(status(), WakeStatus::Paused);
        assert_eq!(failures, 0);

        wake.abort_all();
        assert!(shared.tasks_aborted());
    }

    #[tokio::test]
    async fn monitor_send_failure_reports_error_and_cleanup_aborts_tasks() {
        let wake = Wake::default();
        let (control, controls) = mpsc::unbounded_channel();
        drop(controls);
        let shared = Arc::new(WakeShared::new(control));
        let generation = wake.next_generation();
        wake.insert(ActiveWake::new(generation, shared.clone()));

        let mut failures = Vec::new();
        let failure = wake
            .monitor_with(None, |generation, code, message| {
                failures.push((generation, code, message));
            })
            .unwrap_err();
        assert_eq!(failure.code, ErrorCode::NotReady);
        assert_eq!(
            failures,
            vec![(
                generation,
                "send-failed",
                "Clara could not start speech monitoring."
            )]
        );

        wake.abort_all();
        assert!(!wake.is_current(generation));
        assert!(shared.tasks_aborted());
    }

    #[tokio::test]
    async fn failed_start_cleans_up_previous_session_and_stays_empty() {
        let wake = Wake::default();
        let (old_shared, mut old_controls) = shared_with_channel();
        let old_generation = wake.next_generation();
        wake.insert(ActiveWake::new(old_generation, old_shared.clone()));

        let consumer = tokio::spawn(async move {
            match old_controls.recv().await {
                Some(WakeControl::Stop(Some(done))) => {
                    let _ = done.send(());
                }
                _ => panic!("expected stop control"),
            }
        });
        let result = wake
            .prepare_start(async {
                Err::<WakeConnection, BlabError>(error(
                    ErrorCode::NotRunning,
                    "Blab is not running. Start Blab and try again.",
                ))
            })
            .await;
        consumer.await.unwrap();

        match result {
            Err(failure) => assert_eq!(failure.code, ErrorCode::NotRunning),
            Ok(_) => panic!("start should fail"),
        }
        assert!(old_shared.tasks_aborted());
        assert!(wake.snapshot().is_none());
    }

    #[tokio::test]
    async fn starting_replaces_the_single_active_session_and_abort_cleans_up() {
        let wake = Wake::default();
        let (old_shared, mut old_controls) = shared_with_channel();
        let old_generation = wake.next_generation();
        wake.insert(ActiveWake::new(old_generation, old_shared.clone()));

        let (new_shared, _new_controls) = shared_with_channel();
        let new_shared_for_connect = new_shared.clone();
        let consumer = tokio::spawn(async move {
            match old_controls.recv().await {
                Some(WakeControl::Stop(Some(done))) => {
                    let _ = done.send(());
                }
                _ => panic!("expected stop control"),
            }
        });
        let (generation, _driver) = wake
            .prepare_start(async move { Ok(connection(new_shared_for_connect)) })
            .await
            .unwrap();
        consumer.await.unwrap();

        assert!(old_shared.tasks_aborted());
        assert!(wake.is_current(generation));
        assert!(Arc::ptr_eq(&wake.snapshot().unwrap().1, &new_shared));

        wake.abort_all();
        assert!(!wake.is_current(generation));
        assert!(new_shared.tasks_aborted());
        wake.abort_all();
    }

    #[test]
    fn finishes_only_the_current_generation_and_drop_aborts() {
        let wake = Wake::default();
        let (first_shared, _first_controls) = shared_with_channel();
        let first_generation = wake.next_generation();
        wake.insert(ActiveWake::new(first_generation, first_shared.clone()));

        let (second_shared, _second_controls) = shared_with_channel();
        let second_generation = wake.next_generation();
        let replaced = wake.insert(ActiveWake::new(second_generation, second_shared.clone()));
        drop(replaced);
        assert!(first_shared.tasks_aborted());
        assert!(!second_shared.tasks_aborted());

        assert!(wake.finish(first_generation).is_none());
        assert!(wake.is_current(second_generation));
        let finished = wake.finish(second_generation).unwrap();
        assert!(!second_shared.tasks_aborted());
        drop(finished);
        assert!(second_shared.tasks_aborted());
    }
}
