//! Dictation apps installed on this computer that Clara can drive.
//!
//! The web client names an app by ID and never sends a path, URL, or command.
//! To support another app, implement `DictationApp` and add it to `APPS` for
//! the platforms where it works; the web client needs no change.

use std::{
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

use serde::Serialize;
use serde_json::Value;

/// Control commands answer at once; a transcription can take a while.
const COMMAND_TIMEOUT: Duration = Duration::from_secs(5);
const TRANSCRIBE_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum ErrorCode {
    NotInstalled,
    NotRunning,
    NotReady,
    Busy,
    Unknown,
}

/// The message is shown to the user as written.
#[derive(Debug, Serialize, PartialEq)]
pub struct DictationError {
    code: ErrorCode,
    message: String,
}

type Result<T> = std::result::Result<T, DictationError>;

fn error(code: ErrorCode, message: impl Into<String>) -> DictationError {
    DictationError {
        code,
        message: message.into(),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    id: &'static str,
    name: &'static str,
    installed: bool,
    privacy: &'static str,
    microphone_note: &'static str,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Microphones {
    /// The app's current choice; none follows the system default.
    selected: Option<String>,
    names: Vec<String>,
}

trait DictationApp: Sync {
    fn id(&self) -> &'static str;
    fn name(&self) -> &'static str;
    /// Where the audio goes, shown before the user turns voice input on.
    fn privacy(&self) -> &'static str;
    /// What choosing a microphone in Clara changes in the app.
    fn microphone_note(&self) -> &'static str;
    fn installed(&self) -> bool;
    /// Succeeds only when the app could start recording right now.
    fn check(&self) -> Result<()>;
    fn microphones(&self) -> Result<Microphones>;
    fn set_microphone(&self, name: Option<&str>) -> Result<()>;
    fn start(&self) -> Result<()>;
    /// Finish recording and return the words; empty when nothing was heard.
    fn stop(&self) -> Result<String>;
    fn cancel(&self) -> Result<()>;
}

#[cfg(target_os = "linux")]
static APPS: &[&dyn DictationApp] = &[&Hex];
#[cfg(not(target_os = "linux"))]
static APPS: &[&dyn DictationApp] = &[];

fn find_app(id: &str) -> Result<&'static dyn DictationApp> {
    APPS.iter()
        .copied()
        .find(|app| app.id() == id)
        .ok_or_else(|| {
            error(
                ErrorCode::NotInstalled,
                "This dictation app is not supported on this computer.",
            )
        })
}

/// The recording Clara started, so it never ends one the user began elsewhere.
#[derive(Default)]
pub struct Dictation {
    active: Mutex<Option<&'static str>>,
}

impl Dictation {
    fn start(&self, id: &str) -> Result<()> {
        let app = find_app(id)?;
        self.cancel();
        app.check()?;
        app.start()?;
        self.set_active(Some(app.id()));
        Ok(())
    }

    fn stop(&self, id: &str) -> Result<String> {
        let app = find_app(id)?;
        if self.take_active() != Some(app.id()) {
            return Ok(String::new());
        }
        app.stop()
    }

    /// Discard the recording Clara started, if it is still running.
    pub fn cancel(&self) {
        if let Some(app) = self.take_active().and_then(|id| find_app(id).ok()) {
            let _ = app.cancel();
        }
    }

    fn set_active(&self, id: Option<&'static str>) {
        if let Ok(mut active) = self.active.lock() {
            *active = id;
        }
    }

    fn take_active(&self) -> Option<&'static str> {
        self.active.lock().ok().and_then(|mut active| active.take())
    }
}

struct Output {
    code: Option<i32>,
    stdout: String,
}

/// Run a fixed program without a shell and give up after the timeout.
fn run(program: &Path, args: &[&str], timeout: Duration) -> std::io::Result<Output> {
    let mut command = Command::new(program);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    // An AppImage points these at its own libraries, which break other programs.
    if std::env::var_os("APPDIR").is_some() {
        command
            .env_remove("LD_LIBRARY_PATH")
            .env_remove("LD_PRELOAD");
    }

    let mut child = command.spawn()?;
    let mut pipe = child.stdout.take();
    let reader = thread::spawn(move || {
        let mut bytes = Vec::new();
        if let Some(pipe) = pipe.as_mut() {
            let _ = pipe.read_to_end(&mut bytes);
        }
        bytes
    });

    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if started.elapsed() >= timeout {
            let _ = child.kill();
            let _ = child.wait();
            return Err(std::io::ErrorKind::TimedOut.into());
        }
        thread::sleep(Duration::from_millis(15));
    };
    Ok(Output {
        code: status.code(),
        stdout: String::from_utf8_lossy(&reader.join().unwrap_or_default()).into_owned(),
    })
}

/// Hex, a local dictation app with a control command.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
struct Hex;

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
impl Hex {
    /// Hex installs its command here, and an app started from the desktop often
    /// has no `~/.local/bin` in its PATH.
    fn program() -> Option<PathBuf> {
        let managed = dirs::home_dir().map(|home| home.join(".local/bin/hex"));
        let path = std::env::var_os("PATH").unwrap_or_default();
        managed
            .into_iter()
            .chain(std::env::split_paths(&path).map(|dir| dir.join("hex")))
            .find(|candidate| candidate.is_file())
    }

    fn call(args: &[&str], timeout: Duration) -> Result<Output> {
        let program = Self::program().ok_or_else(|| {
            error(
                ErrorCode::NotInstalled,
                "Hex is not installed on this computer.",
            )
        })?;
        let output = run(&program, args, timeout)
            .map_err(|_| error(ErrorCode::Unknown, "Hex did not answer."))?;
        hex_exit(output)
    }
}

/// Exit codes from `hex --help`: 1 refused or failed, 2 usage, 3 not running,
/// and 4 from `dictation stop --print` when no speech was heard.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn hex_exit(output: Output) -> Result<Output> {
    match output.code {
        Some(0) => Ok(output),
        Some(4) => Ok(Output {
            code: Some(4),
            stdout: String::new(),
        }),
        Some(3) => Err(error(
            ErrorCode::NotRunning,
            "Hex is not running. Open Hex and try again.",
        )),
        _ => Err(error(ErrorCode::Unknown, "Hex refused the request.")),
    }
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn hex_ready(status: &str) -> Result<()> {
    let status: Value = serde_json::from_str(status)
        .map_err(|_| error(ErrorCode::Unknown, "Hex sent an answer Clara cannot read."))?;
    if status.pointer("/permissions/ready") != Some(&Value::Bool(true)) {
        return Err(error(
            ErrorCode::NotReady,
            "Hex is not ready. Open Hex and finish its setup.",
        ));
    }
    let idle = |path: &str| status.pointer(path).and_then(Value::as_str) == Some("idle");
    if !idle("/capture/state") || !idle("/meeting/state") {
        return Err(error(ErrorCode::Busy, "Hex is already recording."));
    }
    Ok(())
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn hex_microphone(setting: &str) -> Option<String> {
    let name = setting.trim();
    match name {
        "" | "none" | "system-default" => None,
        _ => Some(name.to_string()),
    }
}

impl DictationApp for Hex {
    fn id(&self) -> &'static str {
        "hex"
    }

    fn name(&self) -> &'static str {
        "Hex"
    }

    fn privacy(&self) -> &'static str {
        "Hex turns speech into text on this computer."
    }

    fn microphone_note(&self) -> &'static str {
        "This changes the microphone Hex uses everywhere, not only in Clara."
    }

    fn installed(&self) -> bool {
        Self::program().is_some()
    }

    fn check(&self) -> Result<()> {
        hex_ready(&Self::call(&["status", "--json"], COMMAND_TIMEOUT)?.stdout)
    }

    fn microphones(&self) -> Result<Microphones> {
        let selected = Self::call(&["settings", "get", "microphone"], COMMAND_TIMEOUT)?;
        let devices = Self::call(&["devices"], COMMAND_TIMEOUT)?;
        Ok(Microphones {
            selected: hex_microphone(&selected.stdout),
            names: devices
                .stdout
                .lines()
                .map(str::trim)
                .filter(|line| !line.is_empty())
                .map(String::from)
                .collect(),
        })
    }

    fn set_microphone(&self, name: Option<&str>) -> Result<()> {
        // A name that looks like an option must not be read as one.
        let args = [
            "settings",
            "set",
            "--",
            "microphone",
            name.unwrap_or("system-default"),
        ];
        Self::call(&args, COMMAND_TIMEOUT).map(|_| ())
    }

    fn start(&self) -> Result<()> {
        Self::call(&["dictation", "start"], COMMAND_TIMEOUT).map(|_| ())
    }

    fn stop(&self) -> Result<String> {
        // `--print` returns the words instead of pasting them into some window.
        Self::call(&["dictation", "stop", "--print"], TRANSCRIBE_TIMEOUT)
            .map(|output| output.stdout.trim().to_string())
    }

    fn cancel(&self) -> Result<()> {
        Self::call(&["dictation", "cancel"], COMMAND_TIMEOUT).map(|_| ())
    }
}

/// Tauri commands. Each one waits on another program, so none may run on the
/// window's thread.
pub mod commands {
    use super::*;
    use tauri::{AppHandle, Manager};

    async fn background<T: Send + 'static>(
        work: impl FnOnce() -> Result<T> + Send + 'static,
    ) -> Result<T> {
        tauri::async_runtime::spawn_blocking(work)
            .await
            .unwrap_or_else(|_| Err(error(ErrorCode::Unknown, "The dictation app failed.")))
    }

    #[tauri::command]
    pub async fn dictation_apps() -> Result<Vec<AppInfo>> {
        background(|| {
            Ok(APPS
                .iter()
                .map(|app| AppInfo {
                    id: app.id(),
                    name: app.name(),
                    installed: app.installed(),
                    privacy: app.privacy(),
                    microphone_note: app.microphone_note(),
                })
                .collect())
        })
        .await
    }

    #[tauri::command]
    pub async fn dictation_check(app: String) -> Result<()> {
        background(move || find_app(&app)?.check()).await
    }

    #[tauri::command]
    pub async fn dictation_microphones(app: String) -> Result<Microphones> {
        background(move || find_app(&app)?.microphones()).await
    }

    #[tauri::command]
    pub async fn dictation_set_microphone(app: String, name: Option<String>) -> Result<()> {
        background(move || find_app(&app)?.set_microphone(name.as_deref())).await
    }

    #[tauri::command]
    pub async fn dictation_start(handle: AppHandle, app: String) -> Result<()> {
        background(move || handle.state::<Dictation>().start(&app)).await
    }

    #[tauri::command]
    pub async fn dictation_stop(handle: AppHandle, app: String) -> Result<String> {
        background(move || handle.state::<Dictation>().stop(&app)).await
    }

    #[tauri::command]
    pub async fn dictation_cancel(handle: AppHandle) -> Result<()> {
        background(move || {
            handle.state::<Dictation>().cancel();
            Ok(())
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn status(ready: bool, capture: &str, meeting: &str) -> String {
        format!(
            r#"{{"capture":{{"state":"{capture}"}},"meeting":{{"state":"{meeting}"}},"permissions":{{"ready":{ready}}}}}"#
        )
    }

    fn exit(code: Option<i32>) -> Result<String> {
        hex_exit(Output {
            code,
            stdout: "words".into(),
        })
        .map(|output| output.stdout)
    }

    #[test]
    fn hex_must_be_ready_and_idle() {
        assert_eq!(hex_ready(&status(true, "idle", "idle")), Ok(()));
        let code = |text: &str| hex_ready(text).unwrap_err().code;
        assert_eq!(code(&status(false, "idle", "idle")), ErrorCode::NotReady);
        assert_eq!(code(&status(true, "recording", "idle")), ErrorCode::Busy);
        assert_eq!(code(&status(true, "idle", "recording")), ErrorCode::Busy);
        assert_eq!(code("not json"), ErrorCode::Unknown);
    }

    #[test]
    fn hex_exit_codes_become_results() {
        assert_eq!(exit(Some(0)), Ok("words".into()));
        assert_eq!(exit(Some(4)), Ok(String::new()));
        assert_eq!(exit(Some(3)).unwrap_err().code, ErrorCode::NotRunning);
        assert_eq!(exit(Some(1)).unwrap_err().code, ErrorCode::Unknown);
        assert_eq!(exit(None).unwrap_err().code, ErrorCode::Unknown);
    }

    #[test]
    fn hex_default_microphone_has_no_name() {
        assert_eq!(hex_microphone("system-default\n"), None);
        assert_eq!(hex_microphone("none\n"), None);
        assert_eq!(hex_microphone("Desk mic\n"), Some("Desk mic".into()));
    }

    #[test]
    fn unknown_apps_are_refused() {
        assert_eq!(
            find_app("/bin/sh").err().map(|error| error.code),
            Some(ErrorCode::NotInstalled)
        );
    }

    #[test]
    fn stopping_without_a_recording_returns_nothing() {
        if let Some(app) = APPS.first() {
            assert_eq!(Dictation::default().stop(app.id()), Ok(String::new()));
        }
    }

    #[cfg(unix)]
    #[test]
    fn commands_return_output_and_time_out() {
        let shell = Path::new("/bin/sh");
        let output = run(shell, &["-c", "echo hi; exit 4"], COMMAND_TIMEOUT).unwrap();
        assert_eq!((output.code, output.stdout.as_str()), (Some(4), "hi\n"));
        let slow = run(shell, &["-c", "exec sleep 5"], Duration::from_millis(50));
        assert_eq!(slow.err().unwrap().kind(), std::io::ErrorKind::TimedOut);
    }
}
