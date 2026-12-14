//! Lumen's desktop shell: one window that shows the page server.py serves. The shell starts and stops the server
//! and does what a browser would around the page: asks it before quitting, lets drops through, opens links to other
//! sites in the default browser and saves downloads. For a YouTube video saved as a note, it opens a small window that
//! reads the video's transcript (read_transcript).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod server;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::ipc::CapabilityBuilder;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

/// The page opens this (static/app.js, QUIT.go) when the user still wants to quit after it asked.
const QUIT_PATH: &str = "/__lumen/quit";

/// The loading page's line: what to show is kept until the page has loaded, then passed to its say().
#[derive(Default)]
struct Line {
    loaded: bool,
    pending: Option<server::Show>,
}

impl Line {
    fn show(&mut self, win: &WebviewWindow, what: server::Show) {
        if self.loaded {
            let _ = win.eval(format!("say({:?})", what.name()));
        } else {
            self.pending = Some(what);
        }
    }

    fn page_loaded(&mut self, win: &WebviewWindow) {
        self.loaded = true;
        if let Some(what) = self.pending.take() {
            self.show(win, what);
        }
    }
}

static QUITTING: AtomicBool = AtomicBool::new(false);
static ASKED: AtomicU64 = AtomicU64::new(0); // the latest request to quit
static ANSWERED: AtomicU64 = AtomicU64::new(0); // the latest one the page answered

fn quit(app: &AppHandle) {
    QUITTING.store(true, Ordering::SeqCst);
    app.exit(0);
}

/// The window's close button, ⌘W and ⌘Q: the page's lumenBeforeQuit() says "quit" when nothing would be lost, or
/// "ask" when it asks the user itself (it then opens QUIT_PATH to go on). The loading page, or a page that doesn't
/// answer within 5 seconds, quits at once: a page that hangs can't save anything anyway.
fn before_quit(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else { return quit(app) };
    let n = ASKED.fetch_add(1, Ordering::SeqCst) + 1;
    let js = r#"(function () { try { return typeof lumenBeforeQuit === "function" ? lumenBeforeQuit() : "quit"; } catch (e) { return "quit"; } })()"#;
    let a = app.clone();
    if win.eval_with_callback(js, move |r| {
        ANSWERED.fetch_max(n, Ordering::SeqCst);
        if r.trim() != "\"ask\"" {
            quit(&a);
        }
    }).is_err() {
        return quit(app);
    }
    let a = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(5));
        if ANSWERED.load(Ordering::SeqCst) < n {
            quit(&a);
        }
    });
}

/// ⌘Q asks the page first too: the default menu's Quit item would end Lumen at once.
#[cfg(target_os = "macos")]
fn own_quit_item(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, MenuItemKind};
    let menu = Menu::default(app.handle())?;
    if let Some(MenuItemKind::Submenu(first)) = menu.items()?.first() {
        if let Some(MenuItemKind::Predefined(q)) = first.items()?.last() {
            if q.text()?.starts_with("Quit") {
                first.remove(q)?;
                first.append(&MenuItem::with_id(app, "quit", "Quit Lumen", true, Some("CmdOrCtrl+Q"))?)?;
            }
        }
    }
    app.set_menu(menu)?;
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn own_quit_item(_: &tauri::App) -> tauri::Result<()> {
    Ok(())
}

/// A link to another site, in the default browser (only web and mail links; never a file or a program).
fn open_in_browser(url: &Url) {
    if !matches!(url.scheme(), "http" | "https" | "mailto") {
        return;
    }
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg(url.as_str()).spawn();
    #[cfg(windows)]
    let r = {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url.as_str()])
            .creation_flags(0x0800_0000).spawn() // CREATE_NO_WINDOW
    };
    #[cfg(not(any(target_os = "macos", windows)))]
    let r = std::process::Command::new("xdg-open").arg(url.as_str()).spawn();
    if let Ok(mut c) = r {
        std::thread::spawn(move || c.wait());
    }
}

static READERS: AtomicU64 = AtomicU64::new(0);

/// The page (static/addsrc.js readTranscript) asks for a YouTube video's transcript: a small window opens the video,
/// youtube.js presses 「顯示轉錄稿」 there and reads the panel, and the window closes itself. Answers youtube.js's JSON,
/// {"lines": [[seconds, text], ...]} or {"error": "none" | "timeout"}; "closed" when the person closed the window.
#[tauri::command]
async fn read_transcript(app: AppHandle, vid: String, hl: String, title: String) -> Result<String, String> {
    if vid.len() != 11 || !vid.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("not a video".into());
    }
    let hl: String = hl.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(10).collect();
    let url: Url = format!("https://www.youtube.com/watch?v={vid}&hl={hl}").parse().map_err(|e| format!("{e}"))?;
    let label = format!("youtube-{}", READERS.fetch_add(1, Ordering::SeqCst));
    let mut b = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(url))
        .title(title)
        .inner_size(560.0, 400.0)
        .focused(false)
        .initialization_script(include_str!("../youtube.js"))
        // YouTube and Google's sign-in and consent pages only; links and pop-ups go nowhere
        .on_navigation(|u| {
            let h = u.host_str().unwrap_or("");
            u.scheme() == "https" && [".youtube.com", ".google.com"].iter().any(|d| h.ends_with(d) || h == &d[1..])
        })
        .on_new_window(|_, _| NewWindowResponse::Deny);
    if let Some((x, y)) = app.get_webview_window("main").and_then(|m| {
        let (p, s, k) = (m.outer_position().ok()?, m.outer_size().ok()?, m.scale_factor().ok()?);
        Some(((p.x as f64 + s.width as f64) / k - 600.0, p.y as f64 / k + 60.0)) // the main window's top right corner
    }) {
        b = b.position(x.max(0.0), y.max(0.0));
    }
    let win = b.build().map_err(|e| format!("{e}"))?;
    let a = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let end = std::time::Instant::now() + Duration::from_secs(50); // youtube.js gives up after 40 s
        let answer = loop {
            if a.get_webview_window(&label).is_none() {
                break Err("closed".to_string());
            }
            if std::time::Instant::now() > end {
                break Ok(r#"{"error":"timeout"}"#.to_string());
            }
            let (tx, rx) = mpsc::channel();
            let asked = win.eval_with_callback("window.__lumenTranscript || null", move |r| {
                let _ = tx.send(r);
            });
            if asked.is_ok() {
                if let Ok(r) = rx.recv_timeout(Duration::from_secs(2)) {
                    if r.trim_start().starts_with('{') {
                        break Ok(r);
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(500));
        };
        let _ = win.destroy();
        answer
    })
    .await
    .map_err(|e| format!("{e}"))?
}

/// SIGTERM or SIGINT (a plain `kill`, Ctrl-C, the launcher test) quits like closing the window, so the server
/// is stopped too.
#[cfg(unix)]
fn quit_on_sigterm(app: tauri::AppHandle) {
    use std::sync::atomic::{AtomicBool, Ordering};
    static ASKED: AtomicBool = AtomicBool::new(false);
    extern "C" fn on_signal(_: libc::c_int) {
        ASKED.store(true, Ordering::SeqCst);
    }
    unsafe {
        libc::signal(libc::SIGTERM, on_signal as *const () as libc::sighandler_t);
        libc::signal(libc::SIGINT, on_signal as *const () as libc::sighandler_t);
    }
    std::thread::spawn(move || loop {
        if ASKED.load(Ordering::SeqCst) {
            app.exit(0);
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    });
}

#[cfg(not(unix))]
fn quit_on_sigterm(_: tauri::AppHandle) {}

fn main() {
    let server = Arc::new(server::Server::default());
    let srv = server.clone();
    let app = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![read_transcript])
        .setup(move |app| {
            quit_on_sigterm(app.handle().clone());
            own_quit_item(app)?;
            let line = Arc::new(Mutex::new(Line::default()));
            let on_load = line.clone();
            let origin: Arc<Mutex<Option<String>>> = Arc::default(); // the server's http://127.0.0.1:<port>, once known
            let (o1, o2) = (origin.clone(), origin.clone());
            let a = app.handle().clone();
            let saving: Arc<Mutex<HashMap<String, PathBuf>>> = Arc::default(); // download link -> where it goes
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Lumen")
                .inner_size(1280.0, 820.0)
                .min_inner_size(640.0, 480.0)
                .disable_drag_drop_handler() // files dropped from Finder / File Explorer reach the page, as in a browser
                .on_navigation(move |u| {
                    let ours = o1.lock().unwrap().as_deref() == Some(u.origin().ascii_serialization().as_str());
                    if ours && u.path() == QUIT_PATH {
                        quit(&a);
                        return false;
                    }
                    true
                })
                .on_new_window(move |u, _| {
                    // the server's own pages (a file 在新視窗打開) in a window of Lumen's, which has the access key;
                    // anything else in the default browser
                    if o2.lock().unwrap().as_deref() == Some(u.origin().ascii_serialization().as_str()) {
                        return NewWindowResponse::Allow;
                    }
                    open_in_browser(&u);
                    NewWindowResponse::Deny
                })
                .on_download(move |w, e| {
                    match e {
                        // the system's Downloads folder, under a name not taken yet (as a browser does)
                        DownloadEvent::Requested { url, destination } => {
                            saving.lock().unwrap().insert(url.to_string(), destination.clone());
                        }
                        DownloadEvent::Finished { url, path, success } => {
                            let to = path.or_else(|| saving.lock().unwrap().remove(url.as_str())); // none on macOS
                            let name = to.as_ref().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().into_owned());
                            let _ = w.eval(format!("window.lumenSaved && lumenSaved({:?}, {})", name.unwrap_or_default(), success));
                        }
                        _ => {}
                    }
                    true
                })
                .on_page_load(move |w, p| {
                    // the loading page, not the server's (on Windows the bundled page is http://tauri.localhost too)
                    if p.event() == PageLoadEvent::Finished && p.url().host_str() != Some("127.0.0.1") {
                        on_load.lock().unwrap().page_loaded(&w);
                    }
                })
                .build()?;
            let res = app.path().resource_dir()?.join("server");
            let data = server::app_dir(&app.path().data_dir()?);
            let srv = srv.clone();
            std::thread::spawn(move || {
                let show = |what: server::Show| {
                    server::log(&data, &format!("shell: shows {}", what.name()));
                    line.lock().unwrap().show(&win, what);
                };
                match srv.start(&res, &data, show) {
                    Ok(url) => match url.parse::<Url>() {
                        Ok(u) => {
                            let o = u.origin().ascii_serialization();
                            // the server's page, and only it, may ask for a transcript (read_transcript)
                            let page = CapabilityBuilder::new("page").remote(format!("{o}/*")).local(false)
                                .window("main").permission("allow-read-transcript");
                            if let Err(e) = win.app_handle().add_capability(page) {
                                server::log(&data, &format!("shell: no transcripts for the page: {e}"));
                            }
                            *origin.lock().unwrap() = Some(o);
                            let _ = win.navigate(u);
                        }
                        Err(e) => server::log(&data, &format!("shell: bad server link {url}: {e}")),
                    },
                    Err(server::StartError::Stopped) => {} // the app is quitting
                    Err(server::StartError::Failed(e)) => {
                        server::log(&data, &format!("shell: {e}"));
                        show(server::Show::Failed);
                    }
                    Err(server::StartError::Says(what, e)) => {
                        server::log(&data, &format!("shell: {e}"));
                        show(what);
                    }
                }
            });
            Ok(())
        })
        .on_menu_event(|app, e| {
            if e.id() == "quit" {
                before_quit(app);
            }
        })
        .on_window_event(|w, e| {
            if w.label() != "main" {
                return;
            }
            match e {
                WindowEvent::CloseRequested { api, .. } if !QUITTING.load(Ordering::SeqCst) => {
                    api.prevent_close(); // closing the window quits Lumen, once the page agrees
                    before_quit(w.app_handle());
                }
                WindowEvent::Destroyed => w.app_handle().exit(0),
                _ => {}
            }
        })
        .build(tauri::generate_context!())
        .expect("Lumen could not start its window");
    app.run(move |_, e| {
        if let RunEvent::Exit = e {
            server.note("shell: quitting");
            server.stop();
        }
    });
}
