//! Running other programs on this computer.

use std::{
    io::{Read, Write},
    path::Path,
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};

pub struct Output {
    pub code: Option<i32>,
    pub stdout: String,
}

/// Run a fixed program without a shell and give up after the timeout.
pub fn run(
    program: &Path,
    args: &[&str],
    input: Option<Vec<u8>>,
    timeout: Duration,
) -> std::io::Result<Output> {
    let mut command = Command::new(program);
    command
        .args(args)
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    // An AppImage points these at its own libraries, which break other programs.
    if std::env::var_os("APPDIR").is_some() {
        command
            .env_remove("LD_LIBRARY_PATH")
            .env_remove("LD_PRELOAD");
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command.spawn()?;
    if let (Some(mut pipe), Some(input)) = (child.stdin.take(), input) {
        // A program that exits early closes the pipe; its exit code says why.
        thread::spawn(move || {
            let _ = pipe.write_all(&input);
        });
    }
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

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn commands_return_output_and_time_out() {
        let shell = Path::new("/bin/sh");
        let limit = Duration::from_secs(5);
        let output = run(shell, &["-c", "echo hi; exit 4"], None, limit).unwrap();
        assert_eq!((output.code, output.stdout.as_str()), (Some(4), "hi\n"));
        let slow = run(shell, &["-c", "exec sleep 5"], None, Duration::from_millis(50));
        assert_eq!(slow.err().unwrap().kind(), std::io::ErrorKind::TimedOut);
    }

    #[test]
    fn input_reaches_the_program() {
        let shell = Path::new("/bin/sh");
        let limit = Duration::from_secs(5);
        let output = run(shell, &["-c", "cat"], Some(b"secret".to_vec()), limit).unwrap();
        assert_eq!(output.stdout, "secret");
        // A program that never reads its input still finishes.
        let ignored = run(shell, &["-c", "exit 2"], Some(vec![b'x'; 1 << 20]), limit).unwrap();
        assert_eq!(ignored.code, Some(2));
    }
}
