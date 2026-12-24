//! First-run setup of the hub on this computer.
//!
//! The shell runs `clara onboard` with fixed arguments and returns its JSON
//! unread. The web client cannot name a program, add an argument, or pair with
//! a hub that already has an account.

use std::{
    path::{Path, PathBuf},
    time::Duration,
};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{env_path, process};

const STATUS_TIMEOUT: Duration = Duration::from_secs(45);
/// A first start can take ninety seconds, then the hub opens its listener.
const SETUP_TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Debug, Serialize, PartialEq)]
pub struct OnboardingError {
    code: &'static str,
    message: &'static str,
}

const NOT_INSTALLED: OnboardingError = OnboardingError {
    code: "not_installed",
    message: "Clara is not installed on this computer.",
};
const OUTDATED: OnboardingError = OnboardingError {
    code: "outdated",
    message: "Update Clara on this computer, then try again.",
};
const TIMEOUT: OnboardingError = OnboardingError {
    code: "timeout",
    message: "The hub on this computer did not answer in time.",
};
const FAILED: OnboardingError = OnboardingError {
    code: "command_failed",
    message: "Clara on this computer stopped unexpectedly.",
};

type Result<T> = std::result::Result<T, OnboardingError>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimInput {
    username: String,
    password: String,
    token: Option<String>,
    start_at_login: bool,
}

#[cfg(windows)]
const BINARY: &str = "clara.exe";
#[cfg(not(windows))]
const BINARY: &str = "clara";

/// The installed command. An app opened from the desktop often has no
/// `~/.local/bin` in its PATH, so look where the installer puts it first.
fn find_clara() -> Option<PathBuf> {
    if let Some(explicit) = env_path("CLARA_BIN") {
        return Some(explicit).filter(|path| path.is_file());
    }
    let path = std::env::var_os("PATH").unwrap_or_default();
    installed_clara(config_dir().as_deref(), data_dir().as_deref())
        .into_iter()
        .chain(bin_dir().map(|dir| dir.join(BINARY)))
        .chain(std::env::split_paths(&path).map(|dir| dir.join(BINARY)))
        .find(|candidate| candidate.is_file())
}

/// The version the installer recorded as active.
fn installed_clara(config: Option<&Path>, data: Option<&Path>) -> Option<PathBuf> {
    let record = std::fs::read_to_string(config?.join("install.json")).ok()?;
    let record: Value = serde_json::from_str(&record).ok()?;
    let version = record.get("version")?.as_str()?;
    let plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '+');
    if version.starts_with('.') || !version.chars().all(plain) {
        return None;
    }
    let binary = data?.join("versions").join(version).join(BINARY);
    binary.is_file().then_some(binary)
}

fn config_dir() -> Option<PathBuf> {
    env_path("CLARA_CONFIG_DIR").or_else(|| {
        env_path("XDG_CONFIG_HOME")
            .or_else(|| dirs::home_dir().map(|home| home.join(".config")))
            .map(|base| base.join("clara"))
    })
}

fn data_dir() -> Option<PathBuf> {
    env_path("CLARA_DATA_DIR").or_else(|| {
        env_path("XDG_DATA_HOME")
            .or_else(|| dirs::home_dir().map(|home| home.join(".local").join("share")))
            .map(|base| base.join("clara"))
    })
}

fn bin_dir() -> Option<PathBuf> {
    if let Some(configured) = env_path("CLARA_BIN_DIR") {
        return Some(configured);
    }
    #[cfg(windows)]
    {
        env_path("LOCALAPPDATA")
            .or_else(dirs::data_local_dir)
            .map(|base| base.join("Clara").join("bin"))
    }
    #[cfg(not(windows))]
    {
        dirs::home_dir().map(|home| home.join(".local").join("bin"))
    }
}

fn onboard(
    program: Option<PathBuf>,
    args: &[&str],
    input: Option<Vec<u8>>,
    timeout: Duration,
) -> Result<Value> {
    let program = program.ok_or(NOT_INSTALLED)?;
    let output = process::run(&program, args, input, timeout).map_err(|cause| {
        if cause.kind() == std::io::ErrorKind::TimedOut {
            TIMEOUT
        } else {
            FAILED
        }
    })?;
    // A refusal is JSON too. A command without `onboard` prints its help and
    // exits 2.
    serde_json::from_str(output.stdout.trim()).map_err(|_| {
        if output.code == Some(2) {
            OUTDATED
        } else {
            FAILED
        }
    })
}

/// Tauri commands. Each one waits on another program, so none may run on the
/// window's thread.
pub mod commands {
    use super::*;

    async fn background(work: impl FnOnce() -> Result<Value> + Send + 'static) -> Result<Value> {
        tauri::async_runtime::spawn_blocking(work)
            .await
            .unwrap_or(Err(FAILED))
    }

    #[tauri::command]
    pub async fn onboarding_status() -> Result<Value> {
        background(|| onboard(find_clara(), &["onboard", "status"], None, STATUS_TIMEOUT)).await
    }

    #[tauri::command]
    pub async fn onboarding_start() -> Result<Value> {
        background(|| onboard(find_clara(), &["onboard", "start"], None, SETUP_TIMEOUT)).await
    }

    #[tauri::command]
    pub async fn onboarding_claim(input: ClaimInput) -> Result<Value> {
        background(move || {
            let mut args = vec!["onboard", "claim"];
            if !input.start_at_login {
                args.push("--no-service");
            }
            // The password goes over stdin so no process list can show it.
            let credentials = serde_json::json!({
                "username": input.username,
                "password": input.password,
                "token": input.token,
            });
            let credentials = credentials.to_string().into_bytes();
            onboard(find_clara(), &args, Some(credentials), SETUP_TIMEOUT)
        })
        .await
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn answer(script: &str) -> Result<Value> {
        let shell = Some(PathBuf::from("/bin/sh"));
        onboard(shell, &["-c", script], None, Duration::from_secs(5))
    }

    #[test]
    fn answers_and_refusals_pass_through() {
        assert_eq!(
            answer(r#"echo '{"state":"ready"}'"#).unwrap()["state"],
            "ready"
        );
        let refused = answer(r#"echo '{"error":{"code":"already_claimed"}}'; exit 1"#).unwrap();
        assert_eq!(refused["error"]["code"], "already_claimed");
    }

    #[test]
    fn missing_old_and_broken_commands_differ() {
        let limit = Duration::from_secs(1);
        assert_eq!(onboard(None, &[], None, limit), Err(NOT_INSTALLED));
        assert_eq!(answer("echo 'Usage: clara'; exit 2"), Err(OUTDATED));
        assert_eq!(answer("exit 1"), Err(FAILED));
    }

    #[test]
    fn the_recorded_version_must_stay_in_the_install_directory() {
        let root = std::env::temp_dir().join(format!("clara-onboarding-{}", std::process::id()));
        let find = |version: &str| {
            let record = format!(r#"{{"version":"{version}"}}"#);
            std::fs::write(root.join("install.json"), record).unwrap();
            installed_clara(Some(&root), Some(&root))
        };
        let binary = root.join("versions").join("1.2.3").join(BINARY);
        std::fs::create_dir_all(binary.parent().unwrap()).unwrap();
        std::fs::write(&binary, "").unwrap();
        std::fs::write(root.join(BINARY), "").unwrap();
        assert_eq!(find("1.2.3"), Some(binary));
        assert_eq!(find("9.9.9"), None);
        assert_eq!(find(".."), None);
        std::fs::remove_dir_all(&root).unwrap();
    }
}
