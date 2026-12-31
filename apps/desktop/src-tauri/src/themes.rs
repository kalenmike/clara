//! Device-local theme files under the Clara config directory.
//!
//! The web client reads and writes theme JSON through these commands instead
//! of touching the filesystem. Every path stays inside `<config>/themes`.

use std::{
    fs,
    io::{self, Write},
    path::{Component, Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

use serde::Serialize;

const MAX_THEME_FILE_BYTES: usize = 64 * 1024;
const MAX_THEME_NAME_CHARS: usize = 64;

/// One theme file read from the local themes directory.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ThemeFile {
    file_name: String,
    content: String,
}

/// Config resolution matching the CLI: `CLARA_CONFIG_DIR` wins, then
/// `XDG_CONFIG_HOME`, then `~/.config`, with `clara` appended to the base.
fn config_dir_from(
    clara_config_dir: Option<&str>,
    xdg_config_home: Option<&str>,
    home_dir: Option<&Path>,
) -> Option<PathBuf> {
    if let Some(configured) = non_empty_path(clara_config_dir) {
        return Some(configured);
    }
    let base =
        non_empty_path(xdg_config_home).or_else(|| home_dir.map(|home| home.join(".config")))?;
    Some(base.join("clara"))
}

fn non_empty_path(value: Option<&str>) -> Option<PathBuf> {
    let value = value?.trim();
    if value.is_empty() {
        None
    } else {
        Some(PathBuf::from(value))
    }
}

fn config_dir() -> Option<PathBuf> {
    let clara = std::env::var("CLARA_CONFIG_DIR").ok();
    let xdg = std::env::var("XDG_CONFIG_HOME").ok();
    let home = dirs::home_dir();
    config_dir_from(clara.as_deref(), xdg.as_deref(), home.as_deref())
}

fn themes_dir_from_config(config_dir: &Path) -> PathBuf {
    config_dir.join("themes")
}

fn themes_dir() -> Option<PathBuf> {
    config_dir().map(|dir| themes_dir_from_config(&dir))
}

fn ensure_themes_dir(dir: &Path) -> Result<(), String> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(dir).map_err(|error| error.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700))
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn is_theme_json_name(file_name: &str) -> bool {
    file_name.len() > ".json".len() && file_name.ends_with(".json")
}

fn list_theme_files(dir: &Path) -> Result<Vec<ThemeFile>, String> {
    ensure_themes_dir(dir)?;
    let entries = fs::read_dir(dir).map_err(|error| error.to_string())?;
    let mut files = Vec::new();
    for entry in entries {
        let entry = match entry {
            Ok(entry) => entry,
            Err(_) => continue,
        };
        let file_name = match entry.file_name().into_string() {
            Ok(name) if is_theme_json_name(&name) => name,
            _ => continue,
        };
        let file_type = match entry.file_type() {
            Ok(file_type) => file_type,
            Err(_) => continue,
        };
        // Do not follow symlinks or descend into directories named `*.json`.
        if !file_type.is_file() {
            continue;
        }
        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };
        if metadata.len() > MAX_THEME_FILE_BYTES as u64 {
            continue;
        }
        let bytes = match fs::read(entry.path()) {
            Ok(bytes) => bytes,
            Err(_) => continue,
        };
        if bytes.len() > MAX_THEME_FILE_BYTES {
            continue;
        }
        let content = match String::from_utf8(bytes) {
            Ok(content) => content,
            Err(_) => continue,
        };
        files.push(ThemeFile { file_name, content });
    }
    files.sort_by(|left, right| left.file_name.cmp(&right.file_name));
    Ok(files)
}

/// Match the CLI's theme file naming: strip an existing `.json` suffix,
/// lowercase, collapse runs of unsupported characters into `-`, trim `-`,
/// and fall back to `theme`.
fn sanitize_theme_name(input: &str) -> String {
    let trimmed = input.trim();
    let without_suffix = if trimmed.len() >= ".json".len()
        && trimmed[trimmed.len() - ".json".len()..].eq_ignore_ascii_case(".json")
    {
        &trimmed[..trimmed.len() - ".json".len()]
    } else {
        trimmed
    };

    let mut name = String::new();
    let mut replacing = false;
    for ch in without_suffix.to_lowercase().chars() {
        if ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '_' || ch == '-' {
            name.push(ch);
            replacing = false;
        } else if !replacing {
            name.push('-');
            replacing = true;
        }
    }

    let trimmed_name = name.trim_matches('-');
    let limited: String = trimmed_name.chars().take(MAX_THEME_NAME_CHARS).collect();
    let limited = limited.trim_matches('-');
    if limited.is_empty() {
        "theme".to_string()
    } else {
        limited.to_string()
    }
}

fn validate_theme_file_name(file_name: &str) -> Result<(), String> {
    if file_name.is_empty()
        || file_name.len() > 255
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains('\0')
        || file_name.contains("..")
    {
        return Err("Invalid theme file name.".to_string());
    }
    if !is_theme_json_name(file_name) {
        return Err("Theme files must end in .json.".to_string());
    }
    let path = Path::new(file_name);
    if path.is_absolute() {
        return Err("Invalid theme file name.".to_string());
    }
    let mut components = path.components();
    match (components.next(), components.next()) {
        (Some(Component::Normal(part)), None) if part == std::ffi::OsStr::new(file_name) => Ok(()),
        _ => Err("Invalid theme file name.".to_string()),
    }
}

fn write_temp_file(dir: &Path, bytes: &[u8]) -> Result<PathBuf, String> {
    static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);
    for _ in 0..16 {
        let sequence = NEXT_TEMP.fetch_add(1, Ordering::Relaxed);
        let temp = dir.join(format!(
            ".clara-theme-{}-{}.tmp",
            std::process::id(),
            sequence
        ));
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        match options.open(&temp) {
            Ok(mut file) => {
                if let Err(error) = file.write_all(bytes).and_then(|()| file.flush()) {
                    drop(file);
                    let _ = fs::remove_file(&temp);
                    return Err(error.to_string());
                }
                return Ok(temp);
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error.to_string()),
        }
    }
    Err("Could not create a temporary theme file.".to_string())
}

fn write_theme_file(dir: &Path, file_name: &str, content: &str) -> Result<String, String> {
    if content.len() > MAX_THEME_FILE_BYTES {
        return Err(format!(
            "Theme files may be at most {} bytes.",
            MAX_THEME_FILE_BYTES
        ));
    }
    let final_name = format!("{}.json", sanitize_theme_name(file_name));
    ensure_themes_dir(dir)?;
    let temp = write_temp_file(dir, content.as_bytes())?;
    let target = dir.join(&final_name);
    if let Err(error) = fs::rename(&temp, &target) {
        let _ = fs::remove_file(&temp);
        return Err(error.to_string());
    }
    Ok(final_name)
}

fn delete_theme_file(dir: &Path, file_name: &str) -> Result<(), String> {
    validate_theme_file_name(file_name)?;
    let path = dir.join(file_name);
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

fn missing_config_error() -> String {
    "Could not resolve the Clara config directory.".to_string()
}

/// List local theme files. Oversized or unreadable individual files are skipped.
#[tauri::command(rename_all = "camelCase")]
pub fn theme_file_list() -> Result<Vec<ThemeFile>, String> {
    let dir = themes_dir().ok_or_else(missing_config_error)?;
    list_theme_files(&dir)
}

/// Write a local theme file atomically and return its sanitized file name.
#[tauri::command(rename_all = "camelCase")]
pub fn theme_file_write(file_name: String, content: String) -> Result<String, String> {
    let dir = themes_dir().ok_or_else(missing_config_error)?;
    write_theme_file(&dir, &file_name, &content)
}

/// Delete a local theme file by its safe leaf name. Missing files succeed.
#[tauri::command(rename_all = "camelCase")]
pub fn theme_file_delete(file_name: String) -> Result<(), String> {
    let dir = themes_dir().ok_or_else(missing_config_error)?;
    delete_theme_file(&dir, &file_name)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestDir {
        path: PathBuf,
    }

    impl TestDir {
        fn new(label: &str) -> Self {
            static NEXT_DIR: AtomicU64 = AtomicU64::new(0);
            let sequence = NEXT_DIR.fetch_add(1, Ordering::Relaxed);
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|duration| duration.as_nanos())
                .unwrap_or(0);
            let path = std::env::temp_dir().join(format!(
                "clara-themes-{}-{}-{}-{}",
                label,
                std::process::id(),
                nanos,
                sequence
            ));
            fs::create_dir_all(&path).expect("create test directory");
            Self { path }
        }

        fn path(&self) -> &Path {
            &self.path
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    #[test]
    fn resolves_config_dir_like_the_cli() {
        let home = Path::new("/home/tester");

        assert_eq!(
            config_dir_from(Some("/custom/config"), Some("/xdg"), Some(home)),
            Some(PathBuf::from("/custom/config"))
        );
        assert_eq!(
            config_dir_from(Some("  /trimmed  "), Some("/xdg"), Some(home)),
            Some(PathBuf::from("/trimmed"))
        );
        assert_eq!(
            config_dir_from(Some("   "), Some("/xdg"), Some(home)),
            Some(PathBuf::from("/xdg/clara"))
        );
        assert_eq!(
            config_dir_from(None, Some(""), Some(home)),
            Some(PathBuf::from("/home/tester/.config/clara"))
        );
        assert_eq!(config_dir_from(None, None, None), None);
        assert_eq!(
            themes_dir_from_config(Path::new("/home/tester/.config/clara")),
            PathBuf::from("/home/tester/.config/clara/themes")
        );
    }

    #[test]
    fn list_creates_missing_directory_privately() {
        let temp = TestDir::new("create");
        let themes = temp.path().join("themes");

        assert_eq!(list_theme_files(&themes).unwrap(), Vec::new());
        assert!(themes.is_dir());

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&themes).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o700);
        }
    }

    #[test]
    fn lists_theme_files_sorted_and_filtered() {
        let temp = TestDir::new("list");
        let themes = temp.path().join("themes");
        fs::create_dir_all(&themes).unwrap();

        fs::write(themes.join("b.json"), "{\"name\":\"B\"}").unwrap();
        fs::write(themes.join("a.json"), "{\"name\":\"A\"}").unwrap();
        fs::write(themes.join("note.txt"), "not a theme").unwrap();
        fs::write(
            themes.join("big.json"),
            "x".repeat(MAX_THEME_FILE_BYTES + 1),
        )
        .unwrap();
        fs::write(themes.join("bad.json"), [0xff, 0xfe, 0xfd]).unwrap();
        fs::write(themes.join(".json"), "{}").unwrap();
        fs::create_dir_all(themes.join("dir.json")).unwrap();
        fs::write(themes.join("dir.json").join("nested.json"), "{}").unwrap();
        let exact = "y".repeat(MAX_THEME_FILE_BYTES);
        fs::write(themes.join("edge.json"), &exact).unwrap();

        let files = list_theme_files(&themes).unwrap();
        assert_eq!(
            files,
            vec![
                ThemeFile {
                    file_name: "a.json".to_string(),
                    content: "{\"name\":\"A\"}".to_string(),
                },
                ThemeFile {
                    file_name: "b.json".to_string(),
                    content: "{\"name\":\"B\"}".to_string(),
                },
                ThemeFile {
                    file_name: "edge.json".to_string(),
                    content: exact,
                },
            ]
        );
        assert_eq!(list_theme_files(&themes).unwrap(), files);
    }

    #[test]
    fn writes_theme_file_round_trip_with_rename() {
        let temp = TestDir::new("write");
        let themes = temp.path().join("themes");

        assert_eq!(
            write_theme_file(&themes, "My Theme.JSON", "{\"name\":\"Mine\"}").unwrap(),
            "my-theme.json"
        );
        assert_eq!(
            list_theme_files(&themes).unwrap(),
            vec![ThemeFile {
                file_name: "my-theme.json".to_string(),
                content: "{\"name\":\"Mine\"}".to_string(),
            }]
        );

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let file_mode = fs::metadata(themes.join("my-theme.json"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(file_mode, 0o600);
            let dir_mode = fs::metadata(&themes).unwrap().permissions().mode() & 0o777;
            assert_eq!(dir_mode, 0o700);
        }

        // Replacing an existing file keeps the round-trip atomic and private.
        assert_eq!(
            write_theme_file(&themes, "my-theme", "{\"name\":\"New\"}").unwrap(),
            "my-theme.json"
        );
        let files = list_theme_files(&themes).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].content, "{\"name\":\"New\"}");

        let entries: Vec<_> = fs::read_dir(&themes)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(entries, vec!["my-theme.json".to_string()]);
    }

    #[test]
    fn sanitizes_names_and_rejects_oversized_content() {
        assert_eq!(sanitize_theme_name("  Hello, World!!  "), "hello-world");
        assert_eq!(sanitize_theme_name("../../../etc/passwd"), "etc-passwd");
        assert_eq!(sanitize_theme_name("My Theme.json"), "my-theme");
        assert_eq!(sanitize_theme_name("already.json"), "already");
        assert_eq!(sanitize_theme_name("***"), "theme");
        assert_eq!(sanitize_theme_name(""), "theme");
        assert_eq!(
            sanitize_theme_name(&"A".repeat(100)).len(),
            MAX_THEME_NAME_CHARS
        );

        let temp = TestDir::new("oversize-and-traversal");
        let themes = temp.path().join("themes");

        assert_eq!(
            write_theme_file(&themes, "../../escape", "{}").unwrap(),
            "escape.json"
        );
        assert!(themes.join("escape.json").exists());
        assert!(!temp.path().join("escape.json").exists());

        let too_big = "x".repeat(MAX_THEME_FILE_BYTES + 1);
        assert!(write_theme_file(&themes, "big", &too_big).is_err());
        assert!(!themes.join("big.json").exists());

        let exact = "x".repeat(MAX_THEME_FILE_BYTES);
        assert_eq!(
            write_theme_file(&themes, "exact", &exact).unwrap(),
            "exact.json"
        );
    }

    #[test]
    fn deletes_idempotently_and_rejects_bad_names() {
        let temp = TestDir::new("delete");
        let themes = temp.path().join("themes");
        write_theme_file(&themes, "keep", "{}").unwrap();
        let outside = temp.path().join("outside.json");
        fs::write(&outside, "{}").unwrap();

        for bad in [
            "",
            ".",
            "..",
            "..json",
            "../outside.json",
            "sub/keep.json",
            "sub\\keep.json",
            "/etc/x.json",
            "keep.txt",
        ] {
            assert!(
                delete_theme_file(&themes, bad).is_err(),
                "expected {bad:?} to be rejected"
            );
        }
        assert!(outside.exists());
        assert!(themes.join("keep.json").exists());

        delete_theme_file(&themes, "keep.json").unwrap();
        assert!(!themes.join("keep.json").exists());
        delete_theme_file(&themes, "keep.json").unwrap();

        let missing = temp.path().join("missing");
        delete_theme_file(&missing, "gone.json").unwrap();
    }
}
