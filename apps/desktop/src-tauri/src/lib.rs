//! Kodo desktop: a window around Kodo's core.
//!
//! The app starts the bundled core (`runtime/core/sidecar.mjs`) with the
//! user's own Node, reads the `{ url, token }` line it prints once it is
//! listening on 127.0.0.1, and points the window at that URL. The core serves
//! the web UI there with the token already in the page. That page may
//! only use the title bar controls and the update commands below
//! (capabilities/core-ui.json).
//! Quitting the app stops the core. The pattern is depstorm desktop's.

use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{mpsc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};

/// Opening the database and the first migration are quick; anything slower is stuck.
const START_TIMEOUT: Duration = Duration::from_secs(60);

/// The core process, and the write end of its stdin. Nothing is ever written:
/// holding it open keeps the core alive (`KODO_EXIT_WITH_STDIN`), and the OS
/// closes it when this process ends, however it ends.
struct Core(Mutex<Option<(Child, ChildStdin)>>);

// ---------- Updates ----------
//
// The commands behind Settings > Updates, the pattern of fujin's desktop app.
// The updater plugin installs only a build whose signature matches the public
// key in tauri.conf.json, fetched from Kodo's latest GitHub release.

/// The update the last check found, kept so "Install" installs exactly what was shown.
struct PendingUpdate(Mutex<Option<tauri_plugin_updater::Update>>);

#[derive(Serialize)]
struct UpdateInfo {
    version: String,
    notes: Option<String>,
    date: Option<String>,
}

/// The running version. The page also takes an answer as "this app can update itself".
#[tauri::command]
fn update_status(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// The newer release, or None when this is the latest.
#[tauri::command]
async fn check_update(app: AppHandle, pending: tauri::State<'_, PendingUpdate>) -> Result<Option<UpdateInfo>, String> {
    use tauri_plugin_updater::UpdaterExt;
    // On Windows the installer starts and this process ends at once, with no
    // Exit event, so the core is stopped here: it closes the database first.
    let handle = app.clone();
    let updater = app
        .updater_builder()
        .on_before_exit(move || {
            stop(&handle);
            handle.cleanup_before_exit();
        })
        .build()
        .map_err(|e| e.to_string())?;
    let update = updater.check().await.map_err(|e| e.to_string())?;
    let info = update.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        notes: u.body.clone(),
        date: u.date.map(|d| d.date().to_string()),
    });
    *pending.0.lock().unwrap() = update;
    Ok(info)
}

/// Downloads and installs the update the last check found, then restarts into
/// it. The core stops first, as it does on any quit.
#[tauri::command]
async fn install_update(app: AppHandle, pending: tauri::State<'_, PendingUpdate>) -> Result<(), String> {
    // Kept until it has worked, so a download that failed can be tried again.
    let update = pending.0.lock().unwrap().clone().ok_or("Check for updates first.")?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    app.restart();
}

/// The first line the core prints.
#[derive(Deserialize)]
struct Ready {
    url: String,
}

/// The core's address, if the line is its ready line and the address is loopback.
fn parse_ready(line: &str) -> Option<Url> {
    let ready: Ready = serde_json::from_str(line.trim()).ok()?;
    let url = Url::parse(&ready.url).ok()?;
    (url.scheme() == "http" && url.host_str() == Some("127.0.0.1") && url.port().is_some()).then_some(url)
}

/// The PATH a terminal would have. Apps opened from the Finder or Dock get a
/// bare PATH without nvm, Homebrew or pnpm, which would hide Node, git, gh and
/// the package managers the audits drive.
#[cfg(unix)]
fn login_path() -> Option<String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let out = Command::new(shell)
        .args(["-ilc", "printf '__KODO_PATH__%s__KODO_PATH__' \"$PATH\""])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let mut parts = text.split("__KODO_PATH__");
    parts.next()?;
    parts.next().map(str::to_owned).filter(|p| !p.is_empty())
}

#[cfg(not(unix))]
fn login_path() -> Option<String> {
    None
}

fn search_path() -> String {
    let inherited = std::env::var("PATH").unwrap_or_default();
    match login_path() {
        Some(login) if !inherited.is_empty() => {
            let sep = if cfg!(windows) { ";" } else { ":" };
            format!("{login}{sep}{inherited}")
        }
        Some(login) => login,
        None => inherited,
    }
}

fn find_node(path: &str) -> Option<PathBuf> {
    let exe = if cfg!(windows) { "node.exe" } else { "node" };
    std::env::split_paths(path).map(|dir| dir.join(exe)).find(|candidate| candidate.is_file())
}

/// On Windows the resource folder comes back as a verbatim path (`\\?\C:\...`),
/// which Node cannot load a script from (depstorm desktop, 2026-12-14).
fn plain_path(path: &Path) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path.to_path_buf()
    }
}

fn tail(path: &Path, bytes: u64) -> String {
    let Ok(mut file) = File::open(path) else {
        return String::new();
    };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let _ = file.seek(SeekFrom::Start(len.saturating_sub(bytes)));
    let mut out = String::new();
    let _ = file.read_to_string(&mut out);
    out
}

fn show_error(app: &AppHandle, title: &str, detail: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let call = format!(
            "window.showError && window.showError({}, {})",
            serde_json::to_string(title).unwrap_or_default(),
            serde_json::to_string(detail).unwrap_or_default()
        );
        let _ = window.eval(&call);
    }
}

/// Start the core and return its URL once it is listening.
fn start(app: &AppHandle) -> Result<Url, (String, String)> {
    let paths = app.path();
    let fail = |title: &str, detail: String| (title.to_owned(), detail);

    let runtime = paths
        .resource_dir()
        .map_err(|e| fail("Could not find the app's files", e.to_string()))?
        .join("runtime");
    let sidecar = plain_path(&runtime.join("core").join("sidecar.mjs"));
    let mcp = plain_path(&runtime.join("mcp").join("kodo-mcp.mjs"));
    let web = plain_path(&runtime.join("web"));
    if !sidecar.is_file() || !web.join("index.html").is_file() {
        return Err(fail(
            "Kodo's files are missing",
            format!(
                "Expected {} and {}.\nRun `pnpm -r build` and `pnpm --filter @kodo/desktop runtime` at the repository root, then start the app again.",
                sidecar.display(),
                web.join("index.html").display()
            ),
        ));
    }

    let path = search_path();
    let node = find_node(&path).ok_or_else(|| {
        fail(
            "Node.js was not found",
            format!("Kodo runs on Node 22.18 or newer. Install it, or check that your shell's PATH includes it.\n\nSearched:\n{path}"),
        )
    })?;

    let log_dir = paths
        .app_log_dir()
        .map_err(|e| fail("Could not find the log folder", e.to_string()))?;
    fs::create_dir_all(&log_dir).map_err(|e| fail("Could not create the log folder", e.to_string()))?;
    let log_path = log_dir.join("core.log");
    let log = File::create(&log_path).map_err(|e| fail("Could not write the log", e.to_string()))?;
    let log_err = log.try_clone().map_err(|e| fail("Could not write the log", e.to_string()))?;

    let home = paths.home_dir().unwrap_or_else(|_| PathBuf::from("."));
    let mut cmd = Command::new(&node);
    cmd.arg("--no-warnings=ExperimentalWarning")
        .arg(&sidecar)
        .current_dir(&home)
        .env("PATH", &path)
        .env("KODO_PORT", "0")
        .env("KODO_WEB_DIR", &web)
        .env("KODO_MCP_SCRIPT", &mcp)
        .env("KODO_EXIT_WITH_STDIN", "1")
        .env("NO_COLOR", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(log_err);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| fail("Could not start Kodo's core", format!("{}: {e}", node.display())))?;
    let lifeline = child.stdin.take().expect("stdin is piped");
    let stdout = child.stdout.take().expect("stdout is piped");
    let state = app.state::<Core>();
    *state.0.lock().unwrap() = Some((child, lifeline));

    // The first line is the ready line; everything after it goes to the log.
    let (tx, rx) = mpsc::channel::<String>();
    thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        let mut first = String::new();
        if reader.read_line(&mut first).is_ok() {
            let _ = tx.send(first);
        }
        let mut log = log;
        for line in reader.lines().map_while(Result::ok) {
            let _ = writeln!(log, "{line}");
        }
    });

    let started = Instant::now();
    loop {
        if let Ok(line) = rx.recv_timeout(Duration::from_millis(200)) {
            return parse_ready(&line).ok_or_else(|| {
                fail(
                    "Kodo's core said something unexpected",
                    format!("{}\n\n{}\nLog: {}", line.trim(), tail(&log_path, 4000), log_path.display()),
                )
            });
        }
        let exited = state.0.lock().unwrap().as_mut().and_then(|(c, _)| c.try_wait().ok().flatten());
        if let Some(status) = exited {
            return Err(fail(
                "Kodo's core stopped while starting",
                format!("{status}\n\n{}\nLog: {}", tail(&log_path, 4000), log_path.display()),
            ));
        }
        if started.elapsed() > START_TIMEOUT {
            return Err(fail(
                "Kodo's core took too long to start",
                format!("{}\nLog: {}", tail(&log_path, 4000), log_path.display()),
            ));
        }
    }
}

/// Open a web link in the user's browser. Only http(s): the UI links to CI
/// runs and advisories, and nothing else should leave the app.
fn open_external(url: &Url) {
    if !matches!(url.scheme(), "http" | "https") {
        return;
    }
    let url = url.as_str();
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(url).spawn();
    #[cfg(target_os = "windows")]
    let result = Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(url).spawn();
    let _ = result;
}

/// The window may show the bundled loading page and the local core; any
/// other address goes to the browser instead.
fn stays_in_app(url: &Url) -> bool {
    match url.scheme() {
        "tauri" | "asset" => true,
        "http" | "https" => matches!(url.host_str(), Some("127.0.0.1") | Some("tauri.localhost")),
        _ => false,
    }
}

/// The script behind the window's title bar (see chrome.js), with this
/// build's OS filled in.
fn chrome_script() -> String {
    include_str!("chrome.js").replace("__KODO_OS__", std::env::consts::OS)
}

fn stop(app: &AppHandle) {
    if let Some((mut child, lifeline)) = app.state::<Core>().0.lock().unwrap().take() {
        drop(lifeline);
        // Closing stdin asks the core to stop; give it a moment to close the database cleanly.
        let deadline = Instant::now() + Duration::from_secs(2);
        while Instant::now() < deadline {
            if let Ok(Some(_)) = child.try_wait() {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Core(Mutex::new(None)))
        .manage(PendingUpdate(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![update_status, check_update, install_update])
        .setup(|app| {
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Kodo")
                .inner_size(1280.0, 820.0)
                .min_inner_size(400.0, 560.0)
                .center()
                .on_navigation(|url| {
                    let stay = stays_in_app(url);
                    if !stay {
                        open_external(url);
                    }
                    stay
                })
                .on_new_window(|url, _features| {
                    open_external(&url);
                    NewWindowResponse::Deny
                })
                .initialization_script(chrome_script());
            // The page's top bar is the title bar, as in fujin. macOS keeps its
            // frame and draws the traffic lights over that 48px bar; elsewhere
            // the frame is off and chrome.js draws the caption buttons.
            #[cfg(target_os = "macos")]
            let window = window
                .title_bar_style(tauri::TitleBarStyle::Overlay)
                .hidden_title(true)
                .traffic_light_position(tauri::LogicalPosition::new(16.0, 28.0));
            #[cfg(not(target_os = "macos"))]
            let window = window.decorations(false);
            window.build()?;

            let handle = app.handle().clone();
            thread::spawn(move || match start(&handle) {
                Ok(url) => {
                    if let Some(window) = handle.get_webview_window("main") {
                        let _ = window.navigate(url);
                    }
                }
                Err((title, detail)) => show_error(&handle, &title, &detail),
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Kodo desktop");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            stop(handle);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_core_and_loader_stay_in_the_window() {
        let ok = |s: &str| stays_in_app(&Url::parse(s).unwrap());
        assert!(ok("http://127.0.0.1:7420/"));
        assert!(ok("tauri://localhost/index.html"));
        assert!(ok("http://tauri.localhost/index.html"));
        assert!(!ok("https://github.com/arbxz/kodo/actions/runs/1"));
        assert!(!ok("http://localhost.evil.example/"));
        assert!(!ok("file:///etc/passwd"));
    }

    #[test]
    fn the_chrome_script_knows_which_os_it_runs_on() {
        let script = chrome_script();
        assert!(!script.contains("__KODO_OS__"));
        assert!(script.contains(&format!("\"{}\" === \"macos\"", std::env::consts::OS)));
    }

    /// The board is a web page: it gets the title bar and the updater, never
    /// files, a shell or the updater plugin's own commands.
    #[test]
    fn the_board_may_only_move_the_window_and_update_kodo() {
        let capability: serde_json::Value = serde_json::from_str(include_str!("../capabilities/core-ui.json")).unwrap();
        let granted: Vec<&str> = capability["permissions"].as_array().unwrap().iter().map(|p| p.as_str().unwrap()).collect();
        let own: Vec<&str> = granted.iter().copied().filter(|p| !p.starts_with("core:window:allow-")).collect();
        assert_eq!(own, ["allow-update-status", "allow-check-update", "allow-install-update"]);
        assert_eq!(capability["remote"]["urls"], serde_json::json!(["http://127.0.0.1:*/*"]));
    }

    #[test]
    fn reads_the_ready_line() {
        let url = parse_ready("{\"url\":\"http://127.0.0.1:52011\",\"token\":\"abc\"}\n").unwrap();
        assert_eq!(url.port(), Some(52011));
    }

    #[test]
    fn refuses_a_ready_line_that_points_anywhere_but_loopback() {
        assert!(parse_ready("{\"url\":\"http://example.com:80\",\"token\":\"x\"}").is_none());
        assert!(parse_ready("{\"url\":\"http://127.0.0.1\",\"token\":\"x\"}").is_none());
        assert!(parse_ready("{\"url\":\"file:///etc/passwd\",\"token\":\"x\"}").is_none());
        assert!(parse_ready("Error: Cannot find module").is_none());
    }

    #[test]
    fn finds_node_on_a_path() {
        let dir = std::env::temp_dir().join(format!("kodo-node-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let exe = if cfg!(windows) { "node.exe" } else { "node" };
        fs::write(dir.join(exe), "").unwrap();
        let path = std::env::join_paths([Path::new("/nonexistent"), dir.as_path()]).unwrap();
        assert_eq!(find_node(path.to_str().unwrap()), Some(dir.join(exe)));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn hands_node_an_ordinary_path() {
        assert_eq!(
            plain_path(Path::new(r"\\?\C:\Program Files\Kodo\runtime\core\sidecar.mjs")),
            PathBuf::from(r"C:\Program Files\Kodo\runtime\core\sidecar.mjs")
        );
        assert_eq!(plain_path(Path::new(r"\\?\UNC\server\share\x.mjs")), PathBuf::from(r"\\server\share\x.mjs"));
        assert_eq!(plain_path(Path::new("/Applications/Kodo.app/x.mjs")), PathBuf::from("/Applications/Kodo.app/x.mjs"));
    }
}
