//! Lumen's desktop shell: one window that shows the page server.py serves. The shell starts and stops the server
//! and does what a browser would around the page: asks it before quitting, lets drops through, opens links to other
//! sites in the default browser and saves downloads. For a YouTube video saved as a note, it reads the video's
//! transcript in a hidden window (read_transcript).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod server;
mod update;
#[cfg(windows)]
mod jumplist;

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
const OLDER_PATH: &str = "/__lumen/older-ok"; // the page's 好 under 「舊的 Lumen 視窗會關閉。」 (update::older_ones)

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
static SERVING: AtomicBool = AtomicBool::new(false); // the window shows the server's page (not the loading page)
static ASKED: AtomicU64 = AtomicU64::new(0); // the latest request to quit
static ANSWERED: AtomicU64 = AtomicU64::new(0); // the latest one the page answered
static LOG: std::sync::OnceLock<Arc<server::Server>> = std::sync::OnceLock::new(); // desktop.log, for note()

/// A line in desktop.log (what the shell did, for a test or a bug report).
fn note(line: &str) {
    if let Some(s) = LOG.get() {
        s.note(line);
    }
}

fn quit(app: &AppHandle) {
    note("shell: quit");
    QUITTING.store(true, Ordering::SeqCst);
    app.exit(0);
}

/// ⌘Q and Quit Lumen (and on Windows 結束 Lumen in the taskbar menu, Ctrl+Q): asks the page first (ask_page), then
/// quits, or shows the window when the page asks the user itself.
fn before_quit(app: &AppHandle) {
    ask_page(app, quit, show_main);
}

/// The page's lumenBeforeQuit() says "quit" when nothing would be lost, or "ask" when it asks the user itself (it then
/// opens QUIT_PATH to go on). The loading page, or a page that doesn't answer within 5 seconds, counts as "quit": a page
/// that hangs can't save anything anyway. `go` runs on "quit", `wait` on "ask"; either may run on another thread.
fn ask_page(app: &AppHandle, go: fn(&AppHandle), wait: fn(&AppHandle)) {
    let Some(win) = app.get_webview_window("main") else { return go(app) };
    let own = update::take_own_ask(note); // any other quit request drops an update that waits for the user's answer
    let n = ASKED.fetch_add(1, Ordering::SeqCst) + 1;
    note(&format!("shell: asks the page before quitting ({n})"));
    let js = r#"(function () { try { return typeof lumenBeforeQuit === "function" ? lumenBeforeQuit() : "quit"; } catch (e) { return "quit"; } })()"#;
    #[cfg(feature = "update-test")]
    let js = if own { update::page_answer().unwrap_or(js) } else { js };
    #[cfg(not(feature = "update-test"))]
    let _ = own;
    let a = app.clone();
    if win.eval_with_callback(js, move |r| {
        if ANSWERED.fetch_max(n, Ordering::SeqCst) >= n {
            return; // (already given up on)
        }
        note(&format!("shell: the page answers {} ({n})", r.trim()));
        if r.trim() != "\"ask\"" {
            go(&a);
        } else {
            wait(&a);
        }
    }).is_err() {
        note("shell: the page can't be asked; quitting");
        return go(app);
    }
    let a = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(5));
        if ANSWERED.fetch_max(n, Ordering::SeqCst) < n {
            note(&format!("shell: no answer from the page in 5 s; quitting ({n})"));
            go(&a);
        }
    });
}

/// WKWebView holds requestAnimationFrame and CSS animations near 60 fps when WebKit's feature "Prefer Page Rendering
/// Updates near 60fps" is on (Safari lists it under Feature Flags), also on a 120 Hz ProMotion display. Lumen turns it
/// off for its own web view so animations follow the display. The switch is WebKit's private WKPreferences
/// _setEnabled:forFeature:, found by the feature's key; if WebKit lacks it (an older or newer system) the call does
/// nothing and the page keeps whatever rate the system gives it. Nothing else changes: rAF still stops when the page
/// has nothing to animate, so an idle window costs no more than before.
#[cfg(target_os = "macos")]
mod mac_fps {
    use super::*;
    use objc2::runtime::{AnyObject, Bool};
    use objc2::{msg_send, sel};
    use std::ffi::{c_char, CString};

    const KEY: &str = "PreferPageRenderingUpdatesNear60FPSEnabled";

    unsafe fn ns(s: &str) -> *mut AnyObject {
        let c = CString::new(s).unwrap();
        msg_send![objc2::class!(NSString), stringWithUTF8String: c.as_ptr() as *const c_char]
    }

    /// Returns what it did, for the log.
    unsafe fn set(web_view: *mut AnyObject) -> String {
        let cls = objc2::class!(WKPreferences);
        let has: Bool = msg_send![cls, respondsToSelector: sel!(_features)];
        if !has.as_bool() { return "no _features".into(); }
        let list: *mut AnyObject = msg_send![cls, _features];
        let n: usize = msg_send![list, count];
        let key = ns(KEY);
        let conf: *mut AnyObject = msg_send![web_view, configuration];
        let prefs: *mut AnyObject = msg_send![conf, preferences];
        for i in 0..n {
            let f: *mut AnyObject = msg_send![list, objectAtIndex: i];
            let k: *mut AnyObject = msg_send![f, key];
            let same: Bool = msg_send![k, isEqualToString: key];
            if !same.as_bool() { continue; }
            let before: Bool = msg_send![prefs, _isEnabledForFeature: f];
            let keep = cfg!(feature = "fps-test") && std::env::var("LUMEN_FPS_KEEP_CAP").is_ok(); // (test: measure the capped rate)
            if !keep {
                let _: () = msg_send![prefs, _setEnabled: Bool::NO, forFeature: f];
            }
            let after: Bool = msg_send![prefs, _isEnabledForFeature: f];
            return format!("near-60 cap was {}, now {}", before.as_bool(), after.as_bool());
        }
        "feature not found".into()
    }

    pub fn uncap(win: &WebviewWindow, data: &std::path::Path) {
        let data = data.to_path_buf();
        let _ = win.with_webview(move |wv| {
            let r = unsafe { set(wv.inner() as *mut AnyObject) };
            server::log(&data, &format!("shell: frame rate: {r}"));
        });
    }
}

#[cfg(feature = "fps-test")]
mod fps_test {
    use super::*;
    /// LUMEN_FPS_REPORT=<http address>: the probe's numbers go there (scripts/fps_test.py).
    pub fn probe(w: &WebviewWindow) {
        if let Ok(to) = std::env::var("LUMEN_FPS_REPORT") {
            let _ = w.eval(include_str!("../scripts/fps_probe.js").replace("__REPORT__", &to));
        }
    }
}

/// On a Mac, Quit in the Dock's menu, logging out and shutting down end an app through the system, not through
/// Lumen's menu: tao (Tauri's window layer) has no hook for it, so Lumen adds applicationShouldTerminate: to tao's app
/// delegate. It answers "later", asks the page (ask_page) and then tells the system: go on when nothing would be lost,
/// stop when the page asks the user (logging out stops too, as with any Mac app holding unsaved work).
#[cfg(target_os = "macos")]
mod mac_quit {
    use super::*;
    use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
    use objc2::{msg_send, sel};
    use std::sync::OnceLock;

    static APP: OnceLock<AppHandle> = OnceLock::new();
    static WAITING: AtomicBool = AtomicBool::new(false); // the system waits for Lumen's answer

    const NOW: usize = 1; // NSTerminateNow
    const LATER: usize = 2; // NSTerminateLater

    extern "C-unwind" fn should_terminate(_: *mut AnyObject, _: Sel, _: *mut AnyObject) -> usize {
        let Some(app) = APP.get() else { return NOW };
        if QUITTING.load(Ordering::SeqCst) || !SERVING.load(Ordering::SeqCst) {
            return NOW; // quitting already, or only the loading page shows: nothing to lose
        }
        if WAITING.swap(true, Ordering::SeqCst) {
            return LATER; // (asked twice: the first answer counts)
        }
        ask_page(app, |a| reply(a, true), |a| {
            reply(a, false);
            show_main(a);
        });
        LATER
    }

    fn reply(app: &AppHandle, go_on: bool) {
        let _ = app.run_on_main_thread(move || {
            if !WAITING.swap(false, Ordering::SeqCst) {
                return;
            }
            if go_on {
                QUITTING.store(true, Ordering::SeqCst);
            }
            unsafe {
                let ns_app: *mut AnyObject = msg_send![objc2::class!(NSApplication), sharedApplication];
                let _: () = msg_send![ns_app, replyToApplicationShouldTerminate: Bool::new(go_on)];
            }
        });
    }

    pub fn install(app: &AppHandle) {
        let _ = APP.set(app.clone());
        let Some(cls) = AnyClass::get(c"TaoAppDelegateParent") else {
            return eprintln!("Lumen: no app delegate, the Dock's Quit won't ask first");
        };
        unsafe {
            let imp: Imp = std::mem::transmute(should_terminate as extern "C-unwind" fn(_, _, _) -> usize);
            // returns NSApplicationTerminateReply (an unsigned long) and takes the application
            let ok = objc2::ffi::class_addMethod(cls as *const AnyClass as *mut AnyClass,
                                                 sel!(applicationShouldTerminate:), imp, c"Q@:@".as_ptr());
            if !ok.as_bool() {
                eprintln!("Lumen: the app delegate already answers applicationShouldTerminate:");
            }
        }
    }
}

/// The main window, shown and in front (the Dock icon, or a question before quitting while it was hidden).
fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// The page (static/app.js) gives the shell's own words in Lumen's language: `quit` names Quit Lumen in the app menu
/// on a Mac, and 結束 Lumen in the taskbar button's menu on Windows; `lang` is Lumen's language (i18n.js LANG), which
/// the Mac's menu bar is then written in (mac_menu).
#[tauri::command]
fn set_labels(app: AppHandle, quit: String, lang: Option<String>) {
    let quit: String = quit.chars().filter(|c| !c.is_control()).take(40).collect();
    #[cfg(target_os = "macos")]
    {
        let said = match mac_menu::set(&app, lang.as_deref().unwrap_or(""), Some(&quit)) {
            Ok(l) => format!("shell: menu bar language: {l}"),
            Err(e) => format!("shell: the menu bar keeps its words: {e}"),
        };
        if let Ok(d) = app.path().data_dir() {
            server::log(&server::app_dir(&d), &said);
        }
    }
    #[cfg(windows)]
    std::thread::spawn(move || {
        let _ = (&app, lang);
        if let Err(e) = jumplist::set(&quit) {
            eprintln!("Lumen: no 結束 Lumen in the taskbar menu: {e}");
        }
    });
    #[cfg(not(any(target_os = "macos", windows)))]
    let _ = (app, quit, lang);
}

/// What the window's close button does: on a Mac it hides Lumen (the Dock icon shows it again), on Windows it
/// minimizes Lumen to its taskbar button; Lumen goes on running (the server, AI work) until it quits (the user,
/// 2026-12-15). The page asks for it on Ctrl+W with no tab open on Windows (a Mac's menu does it for ⌘W).
#[tauri::command]
fn close_window(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if cfg!(target_os = "macos") {
            let _ = w.hide();
        } else {
            let _ = w.minimize();
        }
    }
}

/// A Mac's menu bar, in Lumen's language. Tauri's default menu has the same items with English words only (About,
/// Hide, Edit › Undo…, Window › Minimize…), whatever the system's language is. Quit Lumen is Lumen's own item: ⌘Q asks
/// the page first (before_quit); the default Quit item would end Lumen at once.
/// The language is the system's until the page says its own (set_labels): the one macOS picked for the app from
/// CFBundleLocalizations in src-tauri/Info.plist, which is also what the web view's own right-click menu (Look Up,
/// Copy, Paste…), the file dialogs and the Services menu are written in. Without that list macOS takes the app for
/// English-only and shows all of them in English (the user, 2026-12-17: a Mac in 繁體中文, Lumen's page too, the
/// right-click menu in English).
#[cfg(target_os = "macos")]
mod mac_menu {
    use super::*;
    use objc2::msg_send;
    use objc2::runtime::AnyObject;
    use std::ffi::{c_char, CStr};
    use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID, WINDOW_SUBMENU_ID};

    /// One of Lumen's five languages (static/i18n.js LANGS) for a language name of the page or of macOS; "" for others.
    pub fn key(l: &str) -> &'static str {
        let l = l.to_ascii_lowercase().replace('_', "-");
        if l.starts_with("zh-hant") || l.starts_with("zh-tw") || l.starts_with("zh-hk") || l.starts_with("zh-mo") {
            "zh-Hant"
        } else if l.starts_with("zh") {
            "zh-Hans"
        } else if l.starts_with("ja") {
            "ja"
        } else if l.starts_with("ko") {
            "ko"
        } else if l.starts_with("en") {
            "en"
        } else {
            ""
        }
    }

    /// The language macOS runs Lumen in: the first of the bundle's localizations the user prefers.
    pub fn system() -> String {
        unsafe {
            let bundle: *mut AnyObject = msg_send![objc2::class!(NSBundle), mainBundle];
            let list: *mut AnyObject = msg_send![bundle, preferredLocalizations];
            let n: usize = if list.is_null() { 0 } else { msg_send![list, count] };
            if n == 0 {
                return String::new();
            }
            let first: *mut AnyObject = msg_send![list, objectAtIndex: 0usize];
            let c: *const c_char = msg_send![first, UTF8String];
            if c.is_null() { String::new() } else { CStr::from_ptr(c).to_string_lossy().into_owned() }
        }
    }

    // macOS's own words for these items in each language.
    // [file, edit, view, window, help, about, services, hide, hide others, quit, close window, undo, redo, cut, copy,
    //  paste, select all, full screen, minimize, zoom]
    fn words(lang: &str) -> [&'static str; 20] {
        match lang {
            "zh-Hant" => ["檔案", "編輯", "顯示方式", "視窗", "輔助說明", "關於 Lumen", "服務", "隱藏 Lumen", "隱藏其他", "結束 Lumen",
                "關閉視窗", "還原", "重做", "剪下", "拷貝", "貼上", "全選", "進入全螢幕", "縮到最小", "縮放"],
            "zh-Hans" => ["文件", "编辑", "显示", "窗口", "帮助", "关于 Lumen", "服务", "隐藏 Lumen", "隐藏其他", "退出 Lumen",
                "关闭窗口", "撤销", "重做", "剪切", "拷贝", "粘贴", "全选", "进入全屏幕", "最小化", "缩放"],
            "ja" => ["ファイル", "編集", "表示", "ウインドウ", "ヘルプ", "Lumenについて", "サービス", "Lumenを非表示", "ほかを非表示",
                "Lumenを終了", "ウインドウを閉じる", "取り消す", "やり直す", "カット", "コピー", "ペースト", "すべてを選択",
                "フルスクリーンにする", "しまう", "拡大／縮小"],
            "ko" => ["파일", "편집", "보기", "윈도우", "도움말", "Lumen에 관하여", "서비스", "Lumen 가리기", "기타 가리기", "Lumen 종료",
                "윈도우 닫기", "실행 취소", "실행 복귀", "오려두기", "복사하기", "붙여넣기", "전체 선택", "전체 화면 시작", "최소화",
                "확대/축소"],
            _ => ["File", "Edit", "View", "Window", "Help", "About Lumen", "Services", "Hide Lumen", "Hide Others", "Quit Lumen",
                "Close Window", "Undo", "Redo", "Cut", "Copy", "Paste", "Select All", "Enter Full Screen", "Minimize", "Zoom"],
        }
    }

    /// Writes the menu bar in `lang` (Lumen's language as the page names it; "" or unknown: the system's). `quit` is the
    /// page's own wording of Quit Lumen, when it gave one. Returns the language it wrote.
    pub fn set(app: &AppHandle, lang: &str, quit: Option<&str>) -> tauri::Result<&'static str> {
        let lang = match key(lang) {
            "" => key(&system()),
            k => k,
        };
        let w = words(lang);
        let s = |i: usize| Some(w[i]);
        let about = AboutMetadata {
            name: Some(app.package_info().name.clone()),
            version: Some(app.package_info().version.to_string()),
            copyright: app.config().bundle.copyright.clone(),
            ..Default::default()
        };
        let quit = quit.filter(|q| !q.is_empty()).unwrap_or(w[9]);
        let menu = Menu::with_items(app, &[
            &Submenu::with_items(app, "Lumen", true, &[
                &PredefinedMenuItem::about(app, s(5), Some(about))?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::services(app, s(6))?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::hide(app, s(7))?,
                &PredefinedMenuItem::hide_others(app, s(8))?,
                &PredefinedMenuItem::separator(app)?,
                &MenuItem::with_id(app, "quit", quit, true, Some("CmdOrCtrl+Q"))?,
            ])?,
            &Submenu::with_items(app, w[0], true, &[&PredefinedMenuItem::close_window(app, s(10))?])?,
            &Submenu::with_items(app, w[1], true, &[
                &PredefinedMenuItem::undo(app, s(11))?,
                &PredefinedMenuItem::redo(app, s(12))?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::cut(app, s(13))?,
                &PredefinedMenuItem::copy(app, s(14))?,
                &PredefinedMenuItem::paste(app, s(15))?,
                &PredefinedMenuItem::select_all(app, s(16))?,
            ])?,
            &Submenu::with_items(app, w[2], true, &[&PredefinedMenuItem::fullscreen(app, s(17))?])?,
            &Submenu::with_id_and_items(app, WINDOW_SUBMENU_ID, w[3], true, &[
                &PredefinedMenuItem::minimize(app, s(18))?,
                &PredefinedMenuItem::maximize(app, s(19))?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::close_window(app, s(10))?,
            ])?,
            &Submenu::with_id_and_items(app, HELP_SUBMENU_ID, w[4], true, &[])?,
        ])?;
        app.set_menu(menu)?;
        Ok(lang)
    }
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

/// The page (static/addsrc.js video) asks for a YouTube video's transcript: a hidden window opens the video,
/// youtube.js presses 「顯示轉錄稿」 there and reads the panel, and the window is closed. `length` is the video's seconds
/// (from YouTube's data, clip.py youtube): youtube.js keeps reading until the lines reach it. Answers youtube.js's
/// JSON, {"lines": [[seconds, text], ...]} or {"error": why}.
#[tauri::command]
async fn read_transcript(app: AppHandle, vid: String, hl: String, length: u32) -> Result<String, String> {
    if vid.len() != 11 || !vid.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("not a video".into());
    }
    let hl: String = hl.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(10).collect();
    let url: Url = format!("https://www.youtube.com/watch?v={vid}&hl={hl}").parse().map_err(|e| format!("{e}"))?;
    let label = format!("youtube-{}", READERS.fetch_add(1, Ordering::SeqCst));
    let win = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(url))
        .title("Lumen")
        .inner_size(560.0, 400.0)
        .visible(false) // the person only sees the transcript arrive in the note (the user, 2026-12-15)
        .focused(false)
        .skip_taskbar(true)
        .initialization_script(format!("window.__lumenLength = {length};\n{}", include_str!("../youtube.js")))
        // YouTube and Google's sign-in and consent pages only; links and pop-ups go nowhere
        .on_navigation(|u| {
            let h = u.host_str().unwrap_or("");
            u.scheme() == "https" && [".youtube.com", ".google.com"].iter().any(|d| h.ends_with(d) || h == &d[1..])
        })
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()
        .map_err(|e| format!("{e}"))?;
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

/// LUMEN_READ_TRANSCRIPT="<video id>:<seconds>,...": the app only reads those transcripts the way the page asks for
/// them (no server, no main window), writes the answers to transcript_test.json in the app data folder and quits
/// (src-tauri/scripts/youtube_test.py).
static TESTING: AtomicBool = AtomicBool::new(false);

fn read_for_test(app: AppHandle, list: String, data: PathBuf) {
    TESTING.store(true, Ordering::SeqCst); // no window between two videos must not end the app
    tauri::async_runtime::spawn(async move {
        let mut out = Vec::new();
        for item in list.split(',').filter(|i| !i.is_empty()) {
            let (vid, length) = item.split_once(':').unwrap_or((item, "0"));
            let answer = match read_transcript(app.clone(), vid.to_string(), "en".into(), length.parse().unwrap_or(0)).await {
                Ok(json) => json,
                Err(e) => format!("{{\"error\":\"app\",\"why\":{e:?}}}"),
            };
            out.push(format!("{{\"vid\":{vid:?},\"answer\":{answer}}}"));
        }
        let _ = std::fs::write(data.join("transcript_test.json"), format!("[{}]", out.join(",\n")));
        TESTING.store(false, Ordering::SeqCst);
        app.exit(0);
    });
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

/// The app could not start (say, no folder for its data): a line in desktop.log (or the temp folder's, when even that
/// folder is unknown) and stderr, then a normal exit with code 1, not a panic.
fn setup_failed(app: &AppHandle, why: &str) {
    let line = format!("shell: Lumen could not start: {why}");
    eprintln!("{line}");
    let dir = app.path().data_dir().ok().map(|d| server::app_dir(&d)).filter(|d| d.is_dir()).unwrap_or_else(std::env::temp_dir);
    server::log(&dir, &line);
    app.exit(1);
}

/// What the window's setup does (called from the builder's setup hook, which logs a failure instead of panicking).
fn start_app(app: &mut tauri::App, srv: Arc<server::Server>) -> Result<(), Box<dyn std::error::Error>> {
        quit_on_sigterm(app.handle().clone());
        if let Ok(list) = std::env::var("LUMEN_READ_TRANSCRIPT") {
            read_for_test(app.handle().clone(), list, server::app_dir(&app.path().data_dir()?));
            return Ok(());
        }
        #[cfg(target_os = "macos")]
        {
            // the language macOS runs Lumen in (Info.plist CFBundleLocalizations): its menus and the web view's right-click menu
            let sys = mac_menu::system();
            if let Ok(d) = app.path().data_dir() {
                server::log(&server::app_dir(&d), &format!("shell: system language: {sys}"));
            }
            mac_menu::set(app.handle(), "", None)?;
        }
        #[cfg(target_os = "macos")]
        mac_quit::install(app.handle());
        let line = Arc::new(Mutex::new(Line::default()));
        let on_load = line.clone();
        let origin: Arc<Mutex<Option<String>>> = Arc::default(); // the server's http://127.0.0.1:<port>, once known
        let (o1, o2) = (origin.clone(), origin.clone());
        let a = app.handle().clone();
        let saving: Arc<Mutex<HashMap<String, PathBuf>>> = Arc::default(); // download link -> where it goes
        let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
            .title("Lumen") // the window's name (Dock, Window menu, taskbar, Alt+Tab); not written in its title bar (below)
            .inner_size(1280.0, 820.0)
            .min_inner_size(640.0, 480.0)
            .disable_drag_drop_handler() // files dropped from Finder / File Explorer reach the page, as in a browser
            .on_navigation(move |u| {
                let ours = o1.lock().unwrap().as_deref() == Some(u.origin().ascii_serialization().as_str());
                if ours && u.path() == QUIT_PATH {
                    update::confirmed(); // (an update that waited for this answer goes on)
                    quit(&a);
                    return false;
                }
                if ours && u.path() == OLDER_PATH {
                    #[cfg(target_os = "macos")]
                    std::thread::spawn(|| update::end_older(&update::older_ones(), note));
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
                #[cfg(feature = "fps-test")]
                if p.event() == PageLoadEvent::Finished && p.url().host_str() == Some("127.0.0.1") {
                    fps_test::probe(&w);
                }
                // the loading page, not the server's (on Windows the bundled page is http://tauri.localhost too)
                if p.event() == PageLoadEvent::Finished && p.url().host_str() != Some("127.0.0.1") {
                    on_load.lock().unwrap().page_loaded(&w);
                }
            });
        // Only for src-tauri/scripts/scan_app_test.py (`--features shot-test`; release builds never have it): the web view
        // answers on the debugging port in $LUMEN_TEST_DEBUG_PORT, so the test can open a panel in the app's own window and
        // read what it shows. WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS did not reach it: these replace wry's own default flags.
        #[cfg(all(feature = "shot-test", windows))]
        let builder = match std::env::var("LUMEN_TEST_DEBUG_PORT") {
            Ok(p) if p.chars().all(|c| c.is_ascii_digit()) && !p.is_empty() => builder.additional_browser_args(&format!(
                "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={p} --remote-allow-origins=*")),
            _ => builder,
        };
        // The title bar shows no 「Lumen」 (the user, 2026-12-18): the page's own toolbar already says it. On a Mac the
        // title is hidden; on Windows the title bar leaves its caption out and keeps the icon (hide_caption).
        #[cfg(target_os = "macos")]
        let builder = builder.hidden_title(true);
        let win = builder.build()?;
        let res = app.path().resource_dir()?.join("server");
        let data = server::app_dir(&app.path().data_dir()?);
        #[cfg(windows)]
        let bar = hide_caption(&win);
        #[cfg(not(windows))]
        let bar: Result<(), String> = Ok(());
        server::log(&data, &format!("shell: title bar {}", title_state(&win, bar))); // (launcher_test.py reads it)
        #[cfg(target_os = "macos")]
        mac_fps::uncap(&win, &data);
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
                        // the server's page, and only it, may use the shell's commands
                        let page = CapabilityBuilder::new("page").remote(format!("{o}/*")).local(false)
                            .window("main").permission("allow-read-transcript")
                            .permission("allow-set-labels").permission("allow-close-window");
                        if let Err(e) = win.app_handle().add_capability(page) {
                            server::log(&data, &format!("shell: no transcripts for the page: {e}"));
                        }
                        *origin.lock().unwrap() = Some(o);
                        SERVING.store(true, Ordering::SeqCst);
                        let _ = win.navigate(u);
                        #[cfg(target_os = "macos")]
                        older_lumen(&win);
                        update::start(win.app_handle().clone(), note, |a| {
                            update::own_ask();
                            ask_page(a, |a| { update::confirmed(); quit(a) }, |a| {
                                if update::waiting(a) {
                                    show_main(a);
                                }
                            })
                        });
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
}

/// Mac: a Lumen updated from 0.4.2 or before may still have the old one running beside it (update.rs relaunch). Once the
/// page is up, it says 「舊的 Lumen 視窗會關閉。」 with 好 (app.js lumenOlderClosing), and 好 ends the old one (OLDER_PATH).
/// An update test has no one to press 好: it is ended at once.
#[cfg(target_os = "macos")]
fn older_lumen(win: &WebviewWindow) {
    let win = win.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(3)); // an old one that is only slow to end has ended by now
        let old = update::older_ones();
        if old.is_empty() {
            return;
        }
        note(&format!("shell: an older Lumen still runs ({})", old.iter().map(|p| p.to_string()).collect::<Vec<_>>().join(", ")));
        #[cfg(feature = "update-test")]
        if std::env::var("LUMEN_UPDATE_ANSWER").is_ok() {
            return update::end_older(&old, note);
        }
        show_main(win.app_handle());
        for _ in 0..20 {   // the page may still be loading
            let (tx, rx) = std::sync::mpsc::channel();
            let js = "typeof lumenOlderClosing === 'function' ? (lumenOlderClosing(), 'shown') : 'later'";
            if win.eval_with_callback(js, move |r| { let _ = tx.send(r); }).is_err() {
                return;
            }
            if rx.recv_timeout(std::time::Duration::from_secs(2)).map(|r| r.contains("shown")).unwrap_or(false) {
                return note("shell: says the older Lumen closes");
            }
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
        update::end_older(&old, note); // no page to ask: it is ended all the same
    });
}

fn main() {
    let server = Arc::new(server::Server::default());
    let srv = server.clone();
    let _ = LOG.set(server.clone());
    let builder = tauri::Builder::default();
    // Windows: opening Lumen again shows the window already open, and `Lumen.exe --quit` (the taskbar menu's
    // 結束 Lumen) quits it; on a Mac the system does both (one Lumen, the Dock's Quit)
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _| {
        note(&format!("shell: opened again with {:?}", argv.iter().skip(1).collect::<Vec<_>>()));
        if argv.iter().any(|a| a == "--quit") {
            before_quit(app);
        } else {
            show_main(app);
        }
    }));
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![read_transcript, set_labels, close_window])
        .setup(move |app| {
            // a failure is logged and Lumen ends normally: returning the error would make Tauri panic inside the
            // system's Apple Event handler, which macOS reports as a crash
            if let Err(e) = start_app(app, srv.clone()) {
                setup_failed(app.handle(), &e.to_string());
            }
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
                    api.prevent_close();
                    // the close button (and ⌘W) only put Lumen away: ⌘Q / Ctrl+Q, Quit Lumen in the app menu, the
                    // Dock's Quit or the taskbar menu's 結束 Lumen quit it. While the loading page shows (Python
                    // still coming, a busy port, a server that didn't start) closing quits: nothing runs to keep.
                    if SERVING.load(Ordering::SeqCst) {
                        close_window(w.app_handle().clone());
                    } else {
                        before_quit(w.app_handle());
                    }
                }
                WindowEvent::Destroyed => w.app_handle().exit(0),
                // switching between light and dark redraws the title bar's theme, which can bring the caption back
                #[cfg(windows)]
                WindowEvent::ThemeChanged(_) => {
                    if let Some(win) = w.app_handle().get_webview_window("main") {
                        let _ = hide_caption(&win);
                    }
                }
                _ => {}
            }
        })
        .build(tauri::generate_context!())
        .expect("Lumen could not start its window");
    app.run(move |app, e| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { .. } = &e {
            show_main(app); // the Dock icon pressed while the window is hidden
        }
        #[cfg(not(target_os = "macos"))]
        let _ = app;
        if let RunEvent::ExitRequested { code: None, api, .. } = &e {
            if TESTING.load(Ordering::SeqCst) {
                api.prevent_exit();
            }
        }
        if let RunEvent::Exit = e {
            server.note("shell: quitting");
            server.stop();
            update::install_pending(app, note); // after the server has stopped: no child is left when the update starts
        }
    });
}

/// Windows: the title bar draws no caption (the window keeps its name for the taskbar and Alt+Tab), as a Mac's
/// hidden title. WTNCA_NODRAWCAPTION on the window's non-client theme; a failure only leaves the caption shown.
#[cfg(windows)]
fn hide_caption(win: &WebviewWindow) -> Result<(), String> {
    use windows::Win32::UI::Controls::{SetWindowThemeAttribute, WTA_NONCLIENT, WTA_OPTIONS, WTNCA_NODRAWCAPTION};
    let hwnd = win.hwnd().map_err(|e| format!("{e}"))?;
    let o = WTA_OPTIONS { dwFlags: WTNCA_NODRAWCAPTION, dwMask: WTNCA_NODRAWCAPTION };
    unsafe { SetWindowThemeAttribute(hwnd, WTA_NONCLIENT, &o as *const _ as *const _, std::mem::size_of::<WTA_OPTIONS>() as u32) }
        .map_err(|e| format!("{e}"))
}

/// What the title bar does with the window's name, for desktop.log: "without its caption", or why it keeps it. On
/// Windows that is hide_caption's result (`set`); on a Mac the window's own titleVisibility.
fn title_state(win: &WebviewWindow, set: Result<(), String>) -> String {
    #[cfg(windows)]
    let r = {
        let _ = win;
        set
    };
    #[cfg(target_os = "macos")]
    let r = set.and_then(|_| match win.ns_window() {
        // NSWindowTitleHidden is 1 (set by hidden_title above)
        Ok(w) => match unsafe { objc2::msg_send![w as *mut objc2::runtime::AnyObject, titleVisibility] } {
            1isize => Ok(()),
            v => Err(format!("titleVisibility {v}")),
        },
        Err(e) => Err(format!("{e}")),
    });
    #[cfg(not(any(windows, target_os = "macos")))]
    let r: Result<(), String> = {
        let _ = (win, set);
        Err("not hidden on this system".into())
    };
    match r {
        Ok(()) => "without its caption".into(),
        Err(e) => format!("keeps its caption ({e})"),
    }
}
