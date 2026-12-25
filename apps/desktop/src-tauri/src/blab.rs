//! Shared Blab connection settings for speech and wake backends.
//!
//! The web client names a backend by ID and never sends a URL, path, or token.
//! Each backend resolves Blab's own config file and environment overrides here so
//! every Blab integration reads the same address, token, and error contract.

use std::{
    path::{Path, PathBuf},
    time::Duration,
};

use serde::Serialize;
use tokio_tungstenite::tungstenite::{
    self,
    client::IntoClientRequest,
    handshake::client::Request,
    http::{header::AUTHORIZATION, HeaderValue},
};

const BLAB_DEFAULT_PORT: u16 = 8880;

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
pub struct BlabError {
    pub code: ErrorCode,
    pub message: String,
}

pub type Result<T> = std::result::Result<T, BlabError>;

pub fn error(code: ErrorCode, message: impl Into<String>) -> BlabError {
    BlabError {
        code,
        message: message.into(),
    }
}

pub fn blab_not_set_up() -> BlabError {
    error(
        ErrorCode::NotInstalled,
        "Blab is not set up on this computer. Start Blab once to create its configuration.",
    )
}

pub fn blab_not_running() -> BlabError {
    error(
        ErrorCode::NotRunning,
        "Blab is not running. Start Blab and try again.",
    )
}

pub fn blab_refused() -> BlabError {
    error(
        ErrorCode::NotReady,
        "Blab refused the request. Check its token configuration.",
    )
}

pub fn blab_not_ready() -> BlabError {
    error(
        ErrorCode::NotReady,
        "Blab is not ready. Start Blab and try again.",
    )
}

pub fn blab_bad_uri() -> BlabError {
    error(
        ErrorCode::NotInstalled,
        "Blab's address is not valid. Check its configuration.",
    )
}

pub fn trimmed(value: Option<String>) -> Option<String> {
    value
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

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
pub struct BlabConfig {
    pub url: String,
    pub token: String,
}

#[derive(Debug, Default, serde::Deserialize)]
struct BlabFile {
    #[serde(default)]
    host: Option<String>,
    #[serde(default)]
    port: Option<u16>,
    #[serde(default)]
    token: Option<String>,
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

pub fn resolve_blab_config() -> Result<BlabConfig> {
    let env = BlabEnv::from_env();
    resolve_blab(&env, |path| std::fs::read_to_string(path).ok())
}

pub fn http_url(base: &str, path: &str) -> String {
    format!("{}{}", base.trim_end_matches('/'), path)
}

pub fn ws_url(base: &str, path: &str) -> String {
    let base = base.trim_end_matches('/');
    if let Some(rest) = base.strip_prefix("http://") {
        format!("ws://{rest}{path}")
    } else if let Some(rest) = base.strip_prefix("https://") {
        format!("wss://{rest}{path}")
    } else {
        format!("{base}{path}")
    }
}

fn map_http_error(cause: ureq::Error) -> BlabError {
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

pub fn http_get(config: &BlabConfig, url: &str, timeout: Duration) -> Result<String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(timeout))
        .http_status_as_error(false)
        .build()
        .into();
    let mut response = agent
        .get(url)
        .header("Authorization", &format!("Bearer {}", config.token))
        .header("Accept", "application/json")
        .call()
        .map_err(map_http_error)?;
    match response.status().as_u16() {
        200..=299 => response.body_mut().read_to_string().map_err(map_http_error),
        401 | 403 => Err(blab_refused()),
        500..=599 => Err(blab_not_ready()),
        _ => Err(error(
            ErrorCode::Unknown,
            "Blab answered with an unexpected status.",
        )),
    }
}

pub fn authorized_ws_request(ws_url: &str, token: &str) -> Result<Request> {
    let mut request = ws_url.into_client_request().map_err(|_| blab_bad_uri())?;
    let bearer = format!("Bearer {token}");
    let value = HeaderValue::from_str(&bearer).map_err(|_| {
        error(
            ErrorCode::NotInstalled,
            "Blab's saved token is not valid. Start Blab again to update its configuration.",
        )
    })?;
    request.headers_mut().insert(AUTHORIZATION, value);
    Ok(request)
}

pub fn map_ws_error(cause: tungstenite::Error, refused: &str, protocol: &str) -> BlabError {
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
                error(ErrorCode::NotReady, refused)
            }
        }
        tungstenite::Error::Protocol(_) => error(ErrorCode::NotReady, protocol),
        _ => error(ErrorCode::Unknown, "Clara could not connect to Blab."),
    }
}

pub fn map_ws_send_error(cause: tungstenite::Error, before_started: &str) -> BlabError {
    match cause {
        tungstenite::Error::Io(_) => blab_not_running(),
        _ => error(ErrorCode::NotReady, before_started),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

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

    #[test]
    fn urls_keep_paths_and_map_http_to_ws() {
        assert_eq!(
            http_url("http://127.0.0.1:8880/", "/v1/capabilities"),
            "http://127.0.0.1:8880/v1/capabilities"
        );
        assert_eq!(
            ws_url("http://127.0.0.1:8880/", "/v1/speech"),
            "ws://127.0.0.1:8880/v1/speech"
        );
        assert_eq!(
            ws_url("https://blab.example", "/v1/wake"),
            "wss://blab.example/v1/wake"
        );
    }

    #[test]
    fn errors_keep_the_shell_code_shape() {
        let error = blab_not_ready();
        assert_eq!(error.code, ErrorCode::NotReady);
        assert!(!error.message.is_empty());
        assert_eq!(
            serde_json::to_value(error).unwrap(),
            json!({
                "code": "not-ready",
                "message": "Blab is not ready. Start Blab and try again."
            })
        );
    }

    #[test]
    fn http_and_ws_failures_map_to_user_readable_errors() {
        assert_eq!(
            map_http_error(ureq::Error::StatusCode(401)).code,
            ErrorCode::NotReady
        );
        assert_eq!(
            map_http_error(ureq::Error::StatusCode(503)).message,
            blab_not_ready().message
        );
        assert_eq!(
            map_http_error(ureq::Error::StatusCode(404)).code,
            ErrorCode::Unknown
        );
        assert_eq!(
            map_http_error(ureq::Error::HostNotFound).code,
            ErrorCode::NotRunning
        );
        assert_eq!(
            map_http_error(ureq::Error::BadUri("ftp://blab".into())).code,
            ErrorCode::NotInstalled
        );
        assert_eq!(
            map_ws_error(
                tungstenite::Error::ConnectionClosed,
                "Blab refused the wake connection.",
                "Blab did not accept the wake connection."
            )
            .code,
            ErrorCode::Unknown
        );
        assert_eq!(
            map_ws_send_error(
                tungstenite::Error::ConnectionClosed,
                "Blab closed the connection before wake listening started."
            )
            .message,
            "Blab closed the connection before wake listening started."
        );
    }
}
