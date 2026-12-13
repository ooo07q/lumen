//! Lumen's desktop shell: one window that shows the page server.py serves. The shell only starts and stops
//! the server; everything else is the same page as in a browser.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod server;

use std::sync::{Arc, Mutex};
use tauri::webview::PageLoadEvent;
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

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
        .setup(move |app| {
            quit_on_sigterm(app.handle().clone());
            let line = Arc::new(Mutex::new(Line::default()));
            let on_load = line.clone();
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Lumen")
                .inner_size(1280.0, 820.0)
                .min_inner_size(640.0, 480.0)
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
                    Ok(url) => match url.parse() {
                        Ok(u) => {
                            let _ = win.navigate(u);
                        }
                        Err(e) => server::log(&data, &format!("shell: bad server link {url}: {e}")),
                    },
                    Err(server::StartError::Stopped) => {} // the app is quitting
                    Err(server::StartError::Failed(e)) => {
                        server::log(&data, &format!("shell: {e}"));
                        show(server::Show::Failed);
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|w, e| {
            if w.label() == "main" && matches!(e, WindowEvent::Destroyed) {
                w.app_handle().exit(0); // closing the window quits Lumen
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
