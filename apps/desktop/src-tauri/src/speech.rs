//! Speech output servers installed on this computer that Clara can drive.
//!
//! The web client names a backend by ID and never sends a URL, path, token, or
//! command. To support another speech backend, implement `SpeechBackend` and
//! add it to `BACKENDS`; the web client needs no change. Blab is the first
//! backend: its configuration, HTTP capabilities, and WebSocket protocol stay
//! in this module.

use std::{
    collections::HashMap,
    future::Future,
    path::{Path, PathBuf},
    pin::Pin,
    sync::{
        atomic::{AtomicU64, Ordering},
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
use tokio::sync::mpsc;
use tokio_tungstenite::{
    connect_async,
    tungstenite::{
        self,
        client::IntoClientRequest,
        http::{header::AUTHORIZATION, HeaderValue},
        Message,
    },
    MaybeTlsStream, WebSocketStream,
};

const CAPABILITIES_TIMEOUT: Duration = Duration::from_secs(5);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const START_TIMEOUT: Duration = Duration::from_secs(5);
const WRITE_TIMEOUT: Duration = Duration::from_secs(5);

const BLAB_DEFAULT_PORT: u16 = 8880;
const EVENT_NAME: &str = "speech-event";

#[derive(Debug, Serialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum ErrorCode {
    NotInstalled,
    NotRunning,
    NotReady,
    Unknown,
}

/// The message is shown to the user as written.
#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct SpeechError {
    code: ErrorCode,
    message: String,
}

type Result<T> = std::result::Result<T, SpeechError>;

fn error(code: ErrorCode, message: impl Into<String>) -> SpeechError {
    SpeechError {
        code,
        message: message.into(),
    }
}

fn blab_not_set_up() -> SpeechError {
    error(
        ErrorCode::NotInstalled,
        "Blab is not set up on this computer. Start Blab once to create its configuration.",
    )
}

fn blab_not_running() -> SpeechError {
    error(
        ErrorCode::NotRunning,
        "Blab is not running. Start Blab and try again.",
    )
}

fn blab_refused() -> SpeechError {
    error(
        ErrorCode::NotReady,
        "Blab refused the request. Check its token configuration.",
    )
}

fn blab_not_ready() -> SpeechError {
    error(
        ErrorCode::NotReady,
        "Blab is not ready. Start Blab and try again.",
    )
}

fn blab_bad_uri() -> SpeechError {
    error(
        ErrorCode::NotInstalled,
        "Blab's address is not valid. Check its configuration.",
    )
}

fn no_active_speech() -> SpeechError {
    error(
        ErrorCode::Unknown,
        "Speech is not active for this utterance.",
    )
}

#[derive(Debug, Serialize, PartialEq)]
pub struct SpeechBackendInfo {
    id: &'static str,
    name: &'static str,
    description: &'static str,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SpeechCapabilities {
    voices: Vec<SpeechVoice>,
    default_voice: String,
    speed: SpeechSpeed,
    sample_rate: u32,
    outputs: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SpeechVoice {
    id: String,
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    language: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    gender: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct SpeechSpeed {
    min: f64,
    max: f64,
    default: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SpeechWord {
    text: String,
    start: f64,
    end: f64,
    start_offset: f64,
    end_offset: f64,
}

/// Normalized events emitted to the web client on `speech-event`.
#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum SpeechEvent {
    Started {
        utterance_id: String,
        output: String,
        sample_rate: u32,
        format: Value,
    },
    Segment {
        utterance_id: String,
        index: u64,
        text: String,
        start: f64,
        duration: f64,
        source_start: f64,
        source_end: f64,
        words: Vec<SpeechWord>,
    },
    Ended {
        utterance_id: String,
    },
    Cancelled {
        utterance_id: String,
    },
    Error {
        utterance_id: String,
        code: String,
        message: String,
    },
}

impl SpeechEvent {
    fn is_terminal(&self) -> bool {
        matches!(
            self,
            Self::Ended { .. } | Self::Cancelled { .. } | Self::Error { .. }
        )
    }

    fn failure(utterance_id: &str, code: &str, message: &str) -> Self {
        Self::Error {
            utterance_id: utterance_id.to_string(),
            code: code.to_string(),
            message: message.to_string(),
        }
    }
}

trait SpeechSession: Send + Sync {
    fn append(&self, text: &str) -> Result<()>;
    fn end(&self) -> Result<()>;
    fn stop(&self) -> Result<()>;
    /// Close the connection without reporting more events.
    fn abort(&self);
}

trait SpeechDriver: Send {
    /// Start the reader and writer tasks after the session is registered.
    fn spawn(self: Box<Self>, app: AppHandle, utterance_id: String, generation: u64);
}

struct SpeechConnection {
    session: Box<dyn SpeechSession>,
    driver: Box<dyn SpeechDriver>,
}

type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

trait SpeechBackend: Send + Sync {
    fn id(&self) -> &'static str;
    fn name(&self) -> &'static str;
    fn description(&self) -> &'static str;
    fn capabilities(&self) -> Result<SpeechCapabilities>;
    fn start<'a>(
        &'a self,
        utterance_id: &'a str,
        voice: &'a str,
        speed: f64,
    ) -> BoxFuture<'a, Result<SpeechConnection>>;
}

struct Blab;

impl SpeechBackend for Blab {
    fn id(&self) -> &'static str {
        "blab"
    }

    fn name(&self) -> &'static str {
        "Blab"
    }

    fn description(&self) -> &'static str {
        "Blab speaks text on this computer."
    }

    fn capabilities(&self) -> Result<SpeechCapabilities> {
        fetch_blab_capabilities()
    }

    fn start<'a>(
        &'a self,
        utterance_id: &'a str,
        voice: &'a str,
        speed: f64,
    ) -> BoxFuture<'a, Result<SpeechConnection>> {
        let utterance_id = utterance_id.to_string();
        let voice = voice.to_string();
        Box::pin(async move {
            let config = tauri::async_runtime::spawn_blocking(resolve_blab_config)
                .await
                .map_err(|_| {
                    error(
                        ErrorCode::Unknown,
                        "Clara could not read Blab's configuration.",
                    )
                })??;
            connect_blab(config, utterance_id, voice, speed).await
        })
    }
}

static BACKENDS: &[&dyn SpeechBackend] = &[&Blab];

fn find_backend(id: &str) -> Result<&'static dyn SpeechBackend> {
    BACKENDS
        .iter()
        .copied()
        .find(|backend| backend.id() == id)
        .ok_or_else(|| {
            error(
                ErrorCode::NotInstalled,
                "This speech backend is not supported on this computer.",
            )
        })
}

/// One active utterance. Dropping it closes the backend connection.
struct ActiveSession {
    generation: u64,
    session: Box<dyn SpeechSession>,
}

impl Drop for ActiveSession {
    fn drop(&mut self) {
        self.session.abort();
    }
}

/// Active utterances keyed by the web client's utterance ID.
#[derive(Default)]
pub struct Speech {
    sessions: Mutex<HashMap<String, ActiveSession>>,
    next_generation: AtomicU64,
}

impl Speech {
    fn lock(&self) -> MutexGuard<'_, HashMap<String, ActiveSession>> {
        self.sessions
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn next_generation(&self) -> u64 {
        self.next_generation.fetch_add(1, Ordering::Relaxed) + 1
    }

    fn take(&self, utterance_id: &str) -> Option<ActiveSession> {
        self.lock().remove(utterance_id)
    }

    fn insert(&self, utterance_id: String, active: ActiveSession) -> Option<ActiveSession> {
        self.lock().insert(utterance_id, active)
    }

    /// Remove a session only if it is still the generation that finished.
    fn finish(&self, utterance_id: &str, generation: u64) -> Option<ActiveSession> {
        let mut sessions = self.lock();
        let current = sessions
            .get(utterance_id)
            .is_some_and(|active| active.generation == generation);
        if current {
            sessions.remove(utterance_id)
        } else {
            None
        }
    }

    fn is_current(&self, utterance_id: &str, generation: u64) -> bool {
        self.lock()
            .get(utterance_id)
            .is_some_and(|active| active.generation == generation)
    }

    fn append(&self, app: &AppHandle, utterance_id: &str, text: &str) -> Result<()> {
        let (generation, result) = {
            let sessions = self.lock();
            let active = sessions.get(utterance_id).ok_or_else(no_active_speech)?;
            (active.generation, active.session.append(text))
        };
        if result.is_err() {
            fail_active(
                app,
                utterance_id,
                generation,
                "send-failed",
                "Clara could not send speech to Blab.",
            );
        }
        result
    }

    fn end(&self, app: &AppHandle, utterance_id: &str) -> Result<()> {
        let (generation, result) = {
            let sessions = self.lock();
            let active = sessions.get(utterance_id).ok_or_else(no_active_speech)?;
            (active.generation, active.session.end())
        };
        if result.is_err() {
            fail_active(
                app,
                utterance_id,
                generation,
                "send-failed",
                "Clara could not finish speech in Blab.",
            );
        }
        result
    }

    fn stop(&self, app: &AppHandle, utterance_id: &str) -> Result<()> {
        let current = {
            let sessions = self.lock();
            sessions
                .get(utterance_id)
                .map(|active| (active.generation, active.session.stop()))
        };
        let Some((generation, result)) = current else {
            return Ok(());
        };
        if result.is_err() {
            fail_active(
                app,
                utterance_id,
                generation,
                "send-failed",
                "Clara could not stop speech in Blab.",
            );
        }
        Ok(())
    }

    /// Close every active utterance, such as when the page reloads or the app
    /// exits. Closing the connection cancels the utterance on the server.
    pub fn abort_all(&self) {
        let sessions = std::mem::take(&mut *self.lock());
        drop(sessions);
    }
}

async fn start_utterance(
    app: &AppHandle,
    utterance_id: &str,
    backend_id: &str,
    voice: &str,
    speed: f64,
) -> Result<()> {
    let backend = find_backend(backend_id)?;
    // Replace a prior utterance with the same ID before connecting anew.
    let previous = app.state::<Speech>().take(utterance_id);
    drop(previous);
    let generation = app.state::<Speech>().next_generation();
    let connection = backend.start(utterance_id, voice, speed).await?;
    let previous = app.state::<Speech>().insert(
        utterance_id.to_string(),
        ActiveSession {
            generation,
            session: connection.session,
        },
    );
    drop(previous);
    connection
        .driver
        .spawn(app.clone(), utterance_id.to_string(), generation);
    Ok(())
}

fn fail_active(app: &AppHandle, utterance_id: &str, generation: u64, code: &str, message: &str) {
    let finished = app.state::<Speech>().finish(utterance_id, generation);
    if let Some(finished) = finished {
        let event = SpeechEvent::failure(utterance_id, code, message);
        let _ = app.emit(EVENT_NAME, &event);
        drop(finished);
    }
}

/// Tauri commands. The web client names a backend by ID only.
pub mod commands {
    use super::*;

    #[tauri::command]
    pub fn speech_backends() -> Vec<SpeechBackendInfo> {
        BACKENDS
            .iter()
            .map(|backend| SpeechBackendInfo {
                id: backend.id(),
                name: backend.name(),
                description: backend.description(),
            })
            .collect()
    }

    #[tauri::command]
    pub async fn speech_check(backend: String) -> Result<SpeechCapabilities> {
        tauri::async_runtime::spawn_blocking(move || find_backend(&backend)?.capabilities())
            .await
            .unwrap_or_else(|_| {
                Err(error(
                    ErrorCode::Unknown,
                    "The speech backend did not answer.",
                ))
            })
    }

    #[tauri::command]
    pub async fn speech_start(
        handle: AppHandle,
        utterance_id: String,
        backend: String,
        voice: String,
        speed: f64,
    ) -> Result<()> {
        start_utterance(&handle, &utterance_id, &backend, &voice, speed).await
    }

    #[tauri::command]
    pub async fn speech_append(
        handle: AppHandle,
        utterance_id: String,
        text: String,
    ) -> Result<()> {
        handle
            .state::<Speech>()
            .append(&handle, &utterance_id, &text)
    }

    #[tauri::command]
    pub async fn speech_end(handle: AppHandle, utterance_id: String) -> Result<()> {
        handle.state::<Speech>().end(&handle, &utterance_id)
    }

    #[tauri::command]
    pub async fn speech_stop(handle: AppHandle, utterance_id: String) -> Result<()> {
        handle.state::<Speech>().stop(&handle, &utterance_id)
    }
}

// ---------------------------------------------------------------------------
// Blab configuration

#[derive(Debug, Default, Clone)]
struct BlabEnv {
    config_dir: Option<PathBuf>,
    xdg_config_home: Option<PathBuf>,
    home_dir: Option<PathBuf>,
    url: Option<String>,
    token: Option<String>,
}

impl BlabEnv {
    fn from_env() -> Self {
        Self {
            config_dir: crate::env_path("BLAB_CONFIG_DIR"),
            xdg_config_home: crate::env_path("XDG_CONFIG_HOME"),
            home_dir: dirs::home_dir(),
            url: std::env::var("BLAB_URL").ok(),
            token: std::env::var("BLAB_TOKEN").ok(),
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
struct BlabConfig {
    url: String,
    token: String,
}

#[derive(Debug, Default, Deserialize)]
struct BlabFile {
    #[serde(default)]
    host: Option<String>,
    #[serde(default)]
    port: Option<u16>,
    #[serde(default)]
    token: Option<String>,
}

fn trimmed(value: Option<String>) -> Option<String> {
    value
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

fn blab_config_path(env: &BlabEnv) -> Option<PathBuf> {
    if let Some(dir) = &env.config_dir {
        return Some(dir.join("config.json"));
    }
    if let Some(base) = &env.xdg_config_home {
        return Some(base.join("blab").join("config.json"));
    }
    env.home_dir
        .as_ref()
        .map(|home| home.join(".config").join("blab").join("config.json"))
}

fn derive_blab_url(host: &str, port: u16) -> String {
    let host = match host.trim() {
        "" | "0.0.0.0" | "::" | "[::]" => "127.0.0.1",
        other => other,
    };
    let host = if host.contains(':') && !host.starts_with('[') {
        format!("[{host}]")
    } else {
        host.to_string()
    };
    format!("http://{host}:{port}")
}

fn normalize_blab_url(raw: &str) -> Result<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    let rest = trimmed.strip_prefix("http://").unwrap_or("");
    if rest.is_empty() || rest.starts_with('/') {
        return Err(blab_bad_uri());
    }
    Ok(trimmed.to_string())
}

fn resolve_blab(env: &BlabEnv, read: impl FnOnce(&Path) -> Option<String>) -> Result<BlabConfig> {
    let path = blab_config_path(env);
    let file = path
        .as_deref()
        .and_then(read)
        .and_then(|text| serde_json::from_str::<BlabFile>(&text).ok())
        .unwrap_or_default();
    let token = trimmed(env.token.clone())
        .or_else(|| trimmed(file.token.clone()))
        .ok_or_else(blab_not_set_up)?;
    let url = match trimmed(env.url.clone()) {
        Some(url) => normalize_blab_url(&url)?,
        None => derive_blab_url(
            file.host.as_deref().unwrap_or("127.0.0.1"),
            file.port.unwrap_or(BLAB_DEFAULT_PORT),
        ),
    };
    Ok(BlabConfig { url, token })
}

fn resolve_blab_config() -> Result<BlabConfig> {
    let env = BlabEnv::from_env();
    resolve_blab(&env, |path| std::fs::read_to_string(path).ok())
}

fn capabilities_url(base: &str) -> String {
    format!("{}/v1/capabilities", base.trim_end_matches('/'))
}

fn speech_ws_url(base: &str) -> String {
    let base = base.trim_end_matches('/');
    if let Some(rest) = base.strip_prefix("http://") {
        format!("ws://{rest}/v1/speech")
    } else if let Some(rest) = base.strip_prefix("https://") {
        format!("wss://{rest}/v1/speech")
    } else {
        format!("{base}/v1/speech")
    }
}

// ---------------------------------------------------------------------------
// Blab HTTP capabilities

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BlabCapabilities {
    voices: Vec<BlabVoice>,
    default_voice: String,
    speed: BlabSpeed,
    sample_rate: u32,
    outputs: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct BlabVoice {
    id: String,
    name: String,
    #[serde(default)]
    language: Option<String>,
    #[serde(default)]
    gender: Option<String>,
}

#[derive(Debug, Deserialize)]
struct BlabSpeed {
    min: f64,
    max: f64,
    default: f64,
}

impl From<BlabCapabilities> for SpeechCapabilities {
    fn from(raw: BlabCapabilities) -> Self {
        Self {
            voices: raw
                .voices
                .into_iter()
                .map(|voice| SpeechVoice {
                    id: voice.id,
                    name: voice.name,
                    language: trimmed(voice.language),
                    gender: trimmed(voice.gender),
                })
                .collect(),
            default_voice: raw.default_voice,
            speed: SpeechSpeed {
                min: raw.speed.min,
                max: raw.speed.max,
                default: raw.speed.default,
            },
            sample_rate: raw.sample_rate,
            outputs: raw.outputs,
        }
    }
}

fn parse_blab_capabilities(body: &str) -> Result<SpeechCapabilities> {
    let raw: BlabCapabilities = serde_json::from_str(body).map_err(|_| {
        error(
            ErrorCode::NotReady,
            "Blab sent an answer Clara cannot read.",
        )
    })?;
    Ok(raw.into())
}

fn map_http_error(cause: ureq::Error) -> SpeechError {
    match cause {
        ureq::Error::StatusCode(401 | 403) => blab_refused(),
        ureq::Error::StatusCode(500..=599) => blab_not_ready(),
        ureq::Error::StatusCode(_) => error(
            ErrorCode::Unknown,
            "Blab answered with an unexpected status.",
        ),
        ureq::Error::Io(_)
        | ureq::Error::Timeout(_)
        | ureq::Error::HostNotFound
        | ureq::Error::ConnectionFailed => blab_not_running(),
        ureq::Error::BadUri(_) => blab_bad_uri(),
        _ => error(ErrorCode::Unknown, "Clara could not ask Blab."),
    }
}

fn fetch_blab_capabilities() -> Result<SpeechCapabilities> {
    let config = resolve_blab_config()?;
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(CAPABILITIES_TIMEOUT))
        .http_status_as_error(false)
        .build()
        .into();
    let mut response = agent
        .get(&capabilities_url(&config.url))
        .header("Authorization", &format!("Bearer {}", config.token))
        .header("Accept", "application/json")
        .call()
        .map_err(map_http_error)?;
    match response.status().as_u16() {
        200..=299 => {
            let body = response
                .body_mut()
                .read_to_string()
                .map_err(map_http_error)?;
            parse_blab_capabilities(&body)
        }
        401 | 403 => Err(blab_refused()),
        500..=599 => Err(blab_not_ready()),
        _ => Err(error(
            ErrorCode::Unknown,
            "Blab answered with an unexpected status.",
        )),
    }
}

// ---------------------------------------------------------------------------
// Blab WebSocket session

type BlabSocket = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;
type BlabSink = SplitSink<BlabSocket, Message>;
type BlabStream = SplitStream<BlabSocket>;

enum Control {
    Append(String),
    End,
    Stop,
}

fn start_frame(utterance_id: &str, voice: &str, speed: f64) -> Value {
    json!({
        "type": "start",
        "utteranceId": utterance_id,
        "voice": voice,
        "speed": speed,
        "output": "device",
    })
}

fn control_frame(utterance_id: &str, control: Control) -> Value {
    match control {
        Control::Append(text) => json!({
            "type": "append",
            "utteranceId": utterance_id,
            "text": text,
        }),
        Control::End => json!({
            "type": "end",
            "utteranceId": utterance_id,
        }),
        Control::Stop => json!({
            "type": "stop",
            "utteranceId": utterance_id,
        }),
    }
}

#[derive(Default)]
struct BlabTasks {
    aborted: bool,
    handles: Vec<tauri::async_runtime::JoinHandle<()>>,
}

struct BlabShared {
    control: mpsc::UnboundedSender<Control>,
    tasks: Mutex<BlabTasks>,
}

impl BlabShared {
    fn new(control: mpsc::UnboundedSender<Control>) -> Self {
        Self {
            control,
            tasks: Mutex::new(BlabTasks::default()),
        }
    }

    fn send(&self, control: Control) -> Result<()> {
        self.control.send(control).map_err(|_| no_active_speech())
    }

    fn abort(&self) {
        let mut tasks = self
            .tasks
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        tasks.aborted = true;
        for handle in tasks.handles.drain(..) {
            handle.abort();
        }
    }
}

struct BlabSession {
    shared: Arc<BlabShared>,
}

impl SpeechSession for BlabSession {
    fn append(&self, text: &str) -> Result<()> {
        self.shared.send(Control::Append(text.to_string()))
    }

    fn end(&self) -> Result<()> {
        self.shared.send(Control::End)
    }

    fn stop(&self) -> Result<()> {
        self.shared.send(Control::Stop)
    }

    fn abort(&self) {
        self.shared.abort();
    }
}

struct BlabDriver {
    shared: Arc<BlabShared>,
    sink: BlabSink,
    stream: BlabStream,
    controls: mpsc::UnboundedReceiver<Control>,
}

impl SpeechDriver for BlabDriver {
    fn spawn(self: Box<Self>, app: AppHandle, utterance_id: String, generation: u64) {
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
        let writer = {
            let app = app.clone();
            let utterance_id = utterance_id.clone();
            tauri::async_runtime::spawn(async move {
                write_loop(sink, controls, app, utterance_id, generation).await;
            })
        };
        tasks.handles.push(writer);
        tasks.handles.push(tauri::async_runtime::spawn(async move {
            read_loop(stream, app, utterance_id, generation).await;
        }));
    }
}

fn map_ws_error(cause: tungstenite::Error) -> SpeechError {
    match cause {
        tungstenite::Error::Io(_) => blab_not_running(),
        tungstenite::Error::Url(_) => blab_bad_uri(),
        tungstenite::Error::Http(response) => {
            let status = response.status().as_u16();
            if matches!(status, 401 | 403) {
                blab_refused()
            } else if (500..600).contains(&status) {
                blab_not_ready()
            } else {
                error(ErrorCode::NotReady, "Blab refused the speech connection.")
            }
        }
        tungstenite::Error::Protocol(_) => error(
            ErrorCode::NotReady,
            "Blab did not accept the speech connection.",
        ),
        _ => error(ErrorCode::Unknown, "Clara could not connect to Blab."),
    }
}

fn map_ws_send_error(cause: tungstenite::Error) -> SpeechError {
    match cause {
        tungstenite::Error::Io(_) => blab_not_running(),
        _ => error(
            ErrorCode::NotReady,
            "Blab closed the connection before speech started.",
        ),
    }
}

async fn connect_blab(
    config: BlabConfig,
    utterance_id: String,
    voice: String,
    speed: f64,
) -> Result<SpeechConnection> {
    let ws_url = speech_ws_url(&config.url);
    let mut request = ws_url
        .as_str()
        .into_client_request()
        .map_err(map_ws_error)?;
    let bearer = format!("Bearer {}", config.token);
    let value = HeaderValue::from_str(&bearer).map_err(|_| {
        error(
            ErrorCode::NotInstalled,
            "Blab's saved token is not valid. Start Blab again to update its configuration.",
        )
    })?;
    request.headers_mut().insert(AUTHORIZATION, value);

    let (mut socket, _) = tokio::time::timeout(CONNECT_TIMEOUT, connect_async(request))
        .await
        .map_err(|_| blab_not_running())?
        .map_err(map_ws_error)?;
    let payload =
        serde_json::to_string(&start_frame(&utterance_id, &voice, speed)).map_err(|_| {
            error(
                ErrorCode::Unknown,
                "Clara could not prepare speech for Blab.",
            )
        })?;
    tokio::time::timeout(START_TIMEOUT, socket.send(Message::text(payload)))
        .await
        .map_err(|_| blab_not_running())?
        .map_err(map_ws_send_error)?;

    let (sink, stream) = socket.split();
    let (control, controls) = mpsc::unbounded_channel();
    let shared = Arc::new(BlabShared::new(control));
    let session = Box::new(BlabSession {
        shared: shared.clone(),
    });
    let driver = Box::new(BlabDriver {
        shared,
        sink,
        stream,
        controls,
    });
    Ok(SpeechConnection { session, driver })
}

async fn write_loop(
    mut sink: BlabSink,
    mut controls: mpsc::UnboundedReceiver<Control>,
    app: AppHandle,
    utterance_id: String,
    generation: u64,
) {
    while let Some(control) = controls.recv().await {
        let frame = control_frame(&utterance_id, control);
        let payload = match serde_json::to_string(&frame) {
            Ok(payload) => payload,
            Err(_) => {
                fail_active(
                    &app,
                    &utterance_id,
                    generation,
                    "invalid-request",
                    "Clara could not prepare a speech control.",
                );
                return;
            }
        };
        let sent = tokio::time::timeout(WRITE_TIMEOUT, sink.send(Message::text(payload))).await;
        if !matches!(sent, Ok(Ok(()))) {
            fail_active(
                &app,
                &utterance_id,
                generation,
                "send-failed",
                "Clara could not send speech to Blab.",
            );
            return;
        }
    }
    let _ = tokio::time::timeout(WRITE_TIMEOUT, sink.close()).await;
}

async fn read_loop(mut stream: BlabStream, app: AppHandle, utterance_id: String, generation: u64) {
    while let Some(message) = stream.next().await {
        match message {
            Ok(Message::Text(text)) => match parse_blab_event(&utterance_id, &text) {
                Ok(Some(event)) => {
                    if event.is_terminal() {
                        let finished = app.state::<Speech>().finish(&utterance_id, generation);
                        if let Some(finished) = finished {
                            let _ = app.emit(EVENT_NAME, &event);
                            drop(finished);
                        }
                        return;
                    }
                    if app.state::<Speech>().is_current(&utterance_id, generation) {
                        let _ = app.emit(EVENT_NAME, &event);
                    }
                }
                Ok(None) => {}
                Err(_) => {
                    fail_active(
                        &app,
                        &utterance_id,
                        generation,
                        "invalid-event",
                        "Blab sent an event Clara cannot read.",
                    );
                    return;
                }
            },
            // Binary frames are reserved for future audio streaming.
            Ok(Message::Binary(_)) => {}
            Ok(Message::Close(_)) => {
                fail_active(
                    &app,
                    &utterance_id,
                    generation,
                    "connection-lost",
                    "Blab closed the connection before speech finished.",
                );
                return;
            }
            Ok(_) => {}
            Err(_) => {
                fail_active(
                    &app,
                    &utterance_id,
                    generation,
                    "connection-lost",
                    "The connection to Blab was interrupted.",
                );
                return;
            }
        }
    }
    fail_active(
        &app,
        &utterance_id,
        generation,
        "connection-lost",
        "The connection to Blab closed unexpectedly.",
    );
}

// ---------------------------------------------------------------------------
// Blab event normalization

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerStarted {
    #[serde(default)]
    utterance_id: Option<String>,
    output: String,
    sample_rate: u32,
    format: Value,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerSegment {
    #[serde(default)]
    utterance_id: Option<String>,
    index: u64,
    text: String,
    start: f64,
    duration: f64,
    source_start: f64,
    source_end: f64,
    words: Vec<ServerWord>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerWord {
    text: String,
    start: f64,
    end: f64,
    start_offset: f64,
    end_offset: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerTerminal {
    #[serde(default)]
    utterance_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerError {
    #[serde(default)]
    utterance_id: Option<String>,
    code: String,
    message: String,
}

fn event_utterance(fallback_id: &str, reported: Option<String>) -> String {
    trimmed(reported).unwrap_or_else(|| fallback_id.to_string())
}

fn decode_event<T: for<'de> Deserialize<'de>>(value: Value) -> Result<T> {
    serde_json::from_value(value)
        .map_err(|_| error(ErrorCode::NotReady, "Blab sent an event Clara cannot read."))
}

/// Turn one Blab text event into the normalized client event. Unknown event
/// types return `None` so newer Blab servers can add events safely.
fn parse_blab_event(fallback_id: &str, text: &str) -> Result<Option<SpeechEvent>> {
    let value: Value = serde_json::from_str(text)
        .map_err(|_| error(ErrorCode::NotReady, "Blab sent an event Clara cannot read."))?;
    let Some(kind) = value.get("type").and_then(Value::as_str) else {
        return Err(error(
            ErrorCode::NotReady,
            "Blab sent an event Clara cannot read.",
        ));
    };
    let event = match kind {
        "started" => {
            let raw: ServerStarted = decode_event(value)?;
            SpeechEvent::Started {
                utterance_id: event_utterance(fallback_id, raw.utterance_id),
                output: raw.output,
                sample_rate: raw.sample_rate,
                format: raw.format,
            }
        }
        "segment" => {
            let raw: ServerSegment = decode_event(value)?;
            SpeechEvent::Segment {
                utterance_id: event_utterance(fallback_id, raw.utterance_id),
                index: raw.index,
                text: raw.text,
                start: raw.start,
                duration: raw.duration,
                source_start: raw.source_start,
                source_end: raw.source_end,
                words: raw
                    .words
                    .into_iter()
                    .map(|word| SpeechWord {
                        text: word.text,
                        start: word.start,
                        end: word.end,
                        start_offset: word.start_offset,
                        end_offset: word.end_offset,
                    })
                    .collect(),
            }
        }
        "ended" => {
            let raw: ServerTerminal = decode_event(value)?;
            SpeechEvent::Ended {
                utterance_id: event_utterance(fallback_id, raw.utterance_id),
            }
        }
        "cancelled" => {
            let raw: ServerTerminal = decode_event(value)?;
            SpeechEvent::Cancelled {
                utterance_id: event_utterance(fallback_id, raw.utterance_id),
            }
        }
        "error" => {
            let raw: ServerError = decode_event(value)?;
            SpeechEvent::Error {
                utterance_id: event_utterance(fallback_id, raw.utterance_id),
                code: raw.code,
                message: raw.message,
            }
        }
        _ => return Ok(None),
    };
    Ok(Some(event))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicBool;

    fn capability_json() -> &'static str {
        r#"{
            "name":"blab",
            "version":"0.1.0",
            "apiVersion":1,
            "voices":[{"id":"af_heart","name":"Heart","language":"en-US","gender":"female"}],
            "defaultVoice":"af_heart",
            "speed":{"min":0.5,"max":2.0,"default":1.0},
            "sampleRate":24000,
            "outputs":["device"],
            "audioFormat":{"encoding":"f32le","sampleRate":24000,"channels":1}
        }"#
    }

    #[test]
    fn blab_capabilities_normalize_to_the_client_contract() {
        let capabilities = parse_blab_capabilities(capability_json()).unwrap();
        assert_eq!(
            capabilities,
            SpeechCapabilities {
                voices: vec![SpeechVoice {
                    id: "af_heart".into(),
                    name: "Heart".into(),
                    language: Some("en-US".into()),
                    gender: Some("female".into()),
                }],
                default_voice: "af_heart".into(),
                speed: SpeechSpeed {
                    min: 0.5,
                    max: 2.0,
                    default: 1.0,
                },
                sample_rate: 24000,
                outputs: vec!["device".into()],
            }
        );
        let value = serde_json::to_value(&capabilities).unwrap();
        assert_eq!(
            value,
            json!({
                "voices":[{"id":"af_heart","name":"Heart","language":"en-US","gender":"female"}],
                "defaultVoice":"af_heart",
                "speed":{"min":0.5,"max":2.0,"default":1.0},
                "sampleRate":24000,
                "outputs":["device"]
            })
        );
    }

    #[test]
    fn optional_voice_details_are_omitted_and_bad_json_is_not_ready() {
        let capabilities = parse_blab_capabilities(
            r#"{"voices":[{"id":"v","name":"Voice","language":"  "}],"defaultVoice":"v","speed":{"min":0.5,"max":2.0,"default":1.0},"sampleRate":24000,"outputs":["device"]}"#,
        )
        .unwrap();
        assert_eq!(capabilities.voices[0].language, None);
        assert_eq!(capabilities.voices[0].gender, None);
        let value = serde_json::to_value(&capabilities).unwrap();
        assert!(value["voices"][0].get("language").is_none());
        assert!(value["voices"][0].get("gender").is_none());

        assert_eq!(
            parse_blab_capabilities("not json").unwrap_err().code,
            ErrorCode::NotReady
        );
        assert_eq!(
            parse_blab_capabilities(r#"{"voices":[]}"#)
                .unwrap_err()
                .code,
            ErrorCode::NotReady
        );
    }

    #[test]
    fn blab_events_normalize_to_camel_case() {
        let started = parse_blab_event(
            "u1",
            r#"{"type":"started","utteranceId":"u1","output":"device","sampleRate":24000,"format":{"encoding":"f32le","sampleRate":24000,"channels":1}}"#,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            serde_json::to_value(&started).unwrap(),
            json!({
                "type":"started",
                "utteranceId":"u1",
                "output":"device",
                "sampleRate":24000,
                "format":{"encoding":"f32le","sampleRate":24000,"channels":1}
            })
        );

        let segment = parse_blab_event(
            "u1",
            r#"{"type":"segment","utteranceId":"u1","index":0,"text":"Hello.","start":0.0,"duration":0.4,"sourceStart":0.0,"sourceEnd":0.5,"words":[{"text":"Hello","start":0.0,"end":0.4,"startOffset":0.0,"endOffset":1.0}]}"#,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            serde_json::to_value(&segment).unwrap(),
            json!({
                "type":"segment",
                "utteranceId":"u1",
                "index":0,
                "text":"Hello.",
                "start":0.0,
                "duration":0.4,
                "sourceStart":0.0,
                "sourceEnd":0.5,
                "words":[{
                    "text":"Hello",
                    "start":0.0,
                    "end":0.4,
                    "startOffset":0.0,
                    "endOffset":1.0
                }]
            })
        );

        let ended = parse_blab_event("u1", r#"{"type":"ended"}"#)
            .unwrap()
            .unwrap();
        assert_eq!(
            serde_json::to_value(&ended).unwrap(),
            json!({"type":"ended","utteranceId":"u1"})
        );

        let cancelled = parse_blab_event("u1", r#"{"type":"cancelled","utteranceId":"u1"}"#)
            .unwrap()
            .unwrap();
        assert_eq!(
            serde_json::to_value(&cancelled).unwrap(),
            json!({"type":"cancelled","utteranceId":"u1"})
        );

        let failed = parse_blab_event(
            "u1",
            r#"{"type":"error","code":"voice_unknown","message":"No such voice."}"#,
        )
        .unwrap()
        .unwrap();
        assert_eq!(
            serde_json::to_value(&failed).unwrap(),
            json!({
                "type":"error",
                "utteranceId":"u1",
                "code":"voice_unknown",
                "message":"No such voice."
            })
        );
        assert!(failed.is_terminal());
        assert!(!started.is_terminal());
        assert!(!segment.is_terminal());
        assert!(ended.is_terminal());
        assert!(cancelled.is_terminal());
    }

    #[test]
    fn bad_or_unknown_blab_events_are_handled() {
        assert_eq!(
            parse_blab_event("u1", "not json").unwrap_err().code,
            ErrorCode::NotReady
        );
        assert_eq!(
            parse_blab_event("u1", r#"{"utteranceId":"u1"}"#)
                .unwrap_err()
                .code,
            ErrorCode::NotReady
        );
        assert_eq!(
            parse_blab_event("u1", r#"{"type":"segment","utteranceId":"u1"}"#)
                .unwrap_err()
                .code,
            ErrorCode::NotReady
        );
        assert_eq!(
            parse_blab_event("u1", r#"{"type":"future_event","x":1}"#).unwrap(),
            None
        );
    }

    #[test]
    fn blab_frames_match_the_frozen_protocol() {
        assert_eq!(
            start_frame("u1", "af_heart", 1.0),
            json!({
                "type":"start",
                "utteranceId":"u1",
                "voice":"af_heart",
                "speed":1.0,
                "output":"device"
            })
        );
        assert_eq!(
            control_frame("u1", Control::Append("Hello".into())),
            json!({"type":"append","utteranceId":"u1","text":"Hello"})
        );
        assert_eq!(
            control_frame("u1", Control::End),
            json!({"type":"end","utteranceId":"u1"})
        );
        assert_eq!(
            control_frame("u1", Control::Stop),
            json!({"type":"stop","utteranceId":"u1"})
        );
        assert_eq!(
            capabilities_url("http://127.0.0.1:8880/"),
            "http://127.0.0.1:8880/v1/capabilities"
        );
        assert_eq!(
            speech_ws_url("http://127.0.0.1:8880/"),
            "ws://127.0.0.1:8880/v1/speech"
        );
    }

    #[test]
    fn backends_are_listed_and_unknown_ids_are_not_installed() {
        assert_eq!(find_backend("blab").unwrap().id(), "blab");
        assert_eq!(find_backend("blab").unwrap().name(), "Blab");
        let unknown = find_backend("other").err().unwrap();
        assert_eq!(unknown.code, ErrorCode::NotInstalled);
        assert!(!unknown.message.is_empty());
    }

    fn env_with_config() -> BlabEnv {
        BlabEnv {
            config_dir: Some(PathBuf::from("/tmp/blab-env")),
            xdg_config_home: Some(PathBuf::from("/tmp/xdg")),
            home_dir: Some(PathBuf::from("/home/tester")),
            url: None,
            token: None,
        }
    }

    #[test]
    fn config_dir_takes_precedence_and_normalizes_wildcard_hosts() {
        let env = env_with_config();
        let config = resolve_blab(&env, |path| {
            assert_eq!(path, Path::new("/tmp/blab-env/config.json"));
            Some(r#"{"host":"0.0.0.0","port":9001,"token":"file-token"}"#.into())
        })
        .unwrap();
        assert_eq!(
            config,
            BlabConfig {
                url: "http://127.0.0.1:9001".into(),
                token: "file-token".into(),
            }
        );
    }

    #[test]
    fn config_falls_back_to_xdg_then_home_and_defaults() {
        let xdg = BlabEnv {
            xdg_config_home: Some(PathBuf::from("/tmp/xdg")),
            home_dir: Some(PathBuf::from("/home/tester")),
            ..Default::default()
        };
        let config = resolve_blab(&xdg, |path| {
            assert_eq!(path, Path::new("/tmp/xdg/blab/config.json"));
            Some(r#"{"host":"::","token":"xdg-token"}"#.into())
        })
        .unwrap();
        assert_eq!(
            config,
            BlabConfig {
                url: "http://127.0.0.1:8880".into(),
                token: "xdg-token".into(),
            }
        );

        let home = BlabEnv {
            home_dir: Some(PathBuf::from("/home/tester")),
            ..Default::default()
        };
        let config = resolve_blab(&home, |path| {
            assert_eq!(path, Path::new("/home/tester/.config/blab/config.json"));
            Some(r#"{"host":"::1","port":8899,"token":"home-token"}"#.into())
        })
        .unwrap();
        assert_eq!(
            config,
            BlabConfig {
                url: "http://[::1]:8899".into(),
                token: "home-token".into(),
            }
        );
    }

    #[test]
    fn env_overrides_url_and_token_but_config_still_supplies_defaults() {
        let env = BlabEnv {
            config_dir: Some(PathBuf::from("/tmp/blab-env")),
            url: Some(" http://127.0.0.1:7777/ ".into()),
            token: Some(" env-token ".into()),
            ..Default::default()
        };
        let config = resolve_blab(&env, |_| {
            Some(r#"{"host":"0.0.0.0","port":9001,"token":"file-token"}"#.into())
        })
        .unwrap();
        assert_eq!(
            config,
            BlabConfig {
                url: "http://127.0.0.1:7777".into(),
                token: "env-token".into(),
            }
        );

        // Environment credentials work even without a readable config file.
        let env_only = BlabEnv {
            config_dir: Some(PathBuf::from("/tmp/missing")),
            url: Some("http://127.0.0.1:8880".into()),
            token: Some("env-token".into()),
            ..Default::default()
        };
        let config = resolve_blab(&env_only, |_| None).unwrap();
        assert_eq!(config.token, "env-token");

        let env_token_only = BlabEnv {
            config_dir: Some(PathBuf::from("/tmp/blab-env")),
            token: Some("env-token".into()),
            ..Default::default()
        };
        let config = resolve_blab(&env_token_only, |_| {
            Some(r#"{"host":"0.0.0.0","port":9002,"token":"file-token"}"#.into())
        })
        .unwrap();
        assert_eq!(config.url, "http://127.0.0.1:9002");
        assert_eq!(config.token, "env-token");
    }

    #[test]
    fn missing_token_and_bad_url_are_not_installed() {
        let env = BlabEnv {
            config_dir: Some(PathBuf::from("/tmp/blab-env")),
            ..Default::default()
        };
        let missing = resolve_blab(&env, |_| Some(r#"{"host":"127.0.0.1"}"#.into())).unwrap_err();
        assert_eq!(missing.code, ErrorCode::NotInstalled);
        assert!(missing.message.contains("Start Blab once"));
        assert_eq!(
            resolve_blab(&env, |_| None).unwrap_err().code,
            ErrorCode::NotInstalled
        );

        let bad_url = BlabEnv {
            url: Some("ftp://127.0.0.1".into()),
            token: Some("env-token".into()),
            ..Default::default()
        };
        assert_eq!(
            resolve_blab(&bad_url, |_| None).unwrap_err().code,
            ErrorCode::NotInstalled
        );
    }

    struct FakeSession(Arc<AtomicBool>);

    impl SpeechSession for FakeSession {
        fn append(&self, _text: &str) -> Result<()> {
            Ok(())
        }
        fn end(&self) -> Result<()> {
            Ok(())
        }
        fn stop(&self) -> Result<()> {
            Ok(())
        }
        fn abort(&self) {
            self.0.store(true, Ordering::SeqCst);
        }
    }

    #[test]
    fn replacing_an_utterance_aborts_the_previous_session() {
        let speech = Speech::default();
        let first = Arc::new(AtomicBool::new(false));
        let first_generation = speech.next_generation();
        speech.insert(
            "u1".into(),
            ActiveSession {
                generation: first_generation,
                session: Box::new(FakeSession(first.clone())),
            },
        );

        let second = Arc::new(AtomicBool::new(false));
        let second_generation = speech.next_generation();
        let replaced = speech.insert(
            "u1".into(),
            ActiveSession {
                generation: second_generation,
                session: Box::new(FakeSession(second.clone())),
            },
        );
        drop(replaced);
        assert!(first.load(Ordering::SeqCst));
        assert!(!second.load(Ordering::SeqCst));

        // An older generation cannot remove the replacement.
        assert!(speech.finish("u1", first_generation).is_none());
        assert!(speech.is_current("u1", second_generation));
        let finished = speech.finish("u1", second_generation).unwrap();
        drop(finished);
        assert!(second.load(Ordering::SeqCst));
        assert!(!speech.is_current("u1", second_generation));
    }

    #[test]
    fn abort_all_closes_every_session() {
        let speech = Speech::default();
        let flags: Vec<_> = (0..2).map(|_| Arc::new(AtomicBool::new(false))).collect();
        for (index, flag) in flags.iter().enumerate() {
            let generation = speech.next_generation();
            speech.insert(
                format!("u{index}"),
                ActiveSession {
                    generation,
                    session: Box::new(FakeSession(flag.clone())),
                },
            );
        }
        speech.abort_all();
        assert!(flags.iter().all(|flag| flag.load(Ordering::SeqCst)));
        assert!(!speech.is_current("u0", 1));
        assert!(!speech.is_current("u1", 2));
    }
}
