//! Updates: a little after the server's page shows, Lumen looks for a newer version on GitHub's releases
//! (tauri.conf.json plugins.updater: the address and the key the update file must be signed with). When there is one, a
//! system dialog asks whether to update now. "Update" downloads it, then asks the page the way ⌘Q does (main.rs
//! ask_page). When nothing would be lost, the server stops, the new version is installed and Lumen opens again. When the
//! page asks the user first (AI work running, a note not saved), Lumen waits: if the user quits, the update is
//! installed and Lumen opens again; any other quit request in between (the user cancelled and went on) drops the
//! update, which is asked about again at the next start. "Later" asks again at the next start too. No network, or any
//! failure: silent (a line in desktop.log).
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The update that was agreed to and downloaded, waiting for the server to stop (install_pending).
static PENDING: Mutex<Option<(Update, Vec<u8>)>> = Mutex::new(None);
/// The user said yes to quitting for the update (the page said "quit", or the user confirmed the page's question):
/// only then is the update installed.
static CONFIRMED: AtomicBool = AtomicBool::new(false);
/// The next ask_page call is the update's own (any other one means the user is doing something else).
static OWN_ASK: AtomicBool = AtomicBool::new(false);

/// What the dialog says, in the page's language (document.documentElement.lang): the question, "update", "later".
fn words(lang: &str) -> (&'static str, &'static str, &'static str) {
    match lang {
        "zh-Hant" => ("有新版本了。要現在更新嗎？", "更新", "稍後"),
        "zh-Hans" => ("有新版本了。要现在更新吗？", "更新", "稍后"),
        "ja" => ("新しいバージョンがあります。今すぐ更新しますか？", "更新", "あとで"),
        "ko" => ("새 버전이 있습니다. 지금 업데이트할까요?", "업데이트", "나중에"),
        _ => ("A new version is available. Update now?", "Update", "Later"),
    }
}

/// The page's language, "" when it doesn't answer.
fn page_language(app: &AppHandle) -> String {
    let Some(win) = app.get_webview_window("main") else { return String::new() };
    let (tx, rx) = mpsc::channel();
    if win.eval_with_callback("document.documentElement.lang", move |r| { let _ = tx.send(r); }).is_err() {
        return String::new();
    }
    rx.recv_timeout(Duration::from_secs(2)).map(|r| r.trim().trim_matches('"').to_string()).unwrap_or_default()
}

/// Asks the question; true for "update". (An update test answers for itself: LUMEN_UPDATE_ANSWER=yes|no.)
fn agreed(app: &AppHandle) -> bool {
    #[cfg(feature = "update-test")]
    if let Ok(a) = std::env::var("LUMEN_UPDATE_ANSWER") {
        return a == "yes";
    }
    let (q, yes, later) = words(&page_language(app));
    app.dialog().message(q).title("Lumen").kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(yes.into(), later.into())).blocking_show()
}

/// Looks, asks, downloads; `ask_and_quit` then runs Lumen's usual way out (main.rs ask_page, marked with `own_ask`)
/// with the update waiting.
pub fn start(app: AppHandle, note: fn(&str), ask_and_quit: fn(&AppHandle)) {
    tauri::async_runtime::spawn(async move {
        pause(if cfg!(feature = "update-test") { 1 } else { 5 }).await;
        let found = async {
            let update = app.updater_builder().timeout(Duration::from_secs(30)).build()?.check().await?;
            Ok::<_, tauri_plugin_updater::Error>(update)
        }.await;
        let update = match found {
            Ok(Some(u)) => u,
            Ok(None) => return note("update: Lumen is up to date"),
            Err(e) => return note(&format!("update: no answer ({e})")),
        };
        note(&format!("update: {} is available (this is {})", update.version, update.current_version));
        let a = app.clone();
        if !tauri::async_runtime::spawn_blocking(move || agreed(&a)).await.unwrap_or(false) {
            return note("update: not now");
        }
        let bytes = match update.download(|_, _| {}, || {}).await {
            Ok(b) => b,
            Err(e) => return note(&format!("update: the download failed ({e})")),
        };
        note("update: downloaded; asking before quitting");
        CONFIRMED.store(false, Ordering::SeqCst);
        *PENDING.lock().unwrap() = Some((update, bytes));
        ask_and_quit(&app);
    });
}

async fn pause(secs: u64) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(Duration::from_secs(secs))).await;
}

/// Called just before the update's own ask_page.
pub fn own_ask() {
    OWN_ASK.store(true, Ordering::SeqCst);
}

/// Called at the start of every ask_page: true when it is the update's own. Any other one (⌘Q, the Dock's Quit, the
/// close button before the page loaded) means the user cancelled the update's question and goes on, so the update is
/// dropped and asked about again at the next start.
pub fn take_own_ask(note: fn(&str)) -> bool {
    if OWN_ASK.swap(false, Ordering::SeqCst) {
        return true;
    }
    if PENDING.lock().unwrap().take().is_some() {
        CONFIRMED.store(false, Ordering::SeqCst);
        note("update: dropped (the user went on); asks again at the next start");
    }
    false
}

/// The user said yes to quitting: the page said "quit", or the user confirmed its question (QUIT_PATH).
pub fn confirmed() {
    if PENDING.lock().unwrap().is_some() {
        CONFIRMED.store(true, Ordering::SeqCst);
    }
}

/// The page asks the user first: Lumen waits for the answer. (An update test can have the answer given for it:
/// LUMEN_UPDATE_PAGE=ask-confirm, the user confirms at once, or ask, nobody answers; then no window is brought forward.)
/// True when the window should come forward for the question.
pub fn waiting(app: &AppHandle) -> bool {
    #[cfg(feature = "update-test")]
    if let Ok(mode) = std::env::var("LUMEN_UPDATE_PAGE") {
        if mode == "ask-confirm" {
            if let Some(w) = app.get_webview_window("main") {
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(1));
                    let _ = w.eval("window.location.href = '/__lumen/quit'");
                });
            }
        }
        return false;
    }
    let _ = app; // used only by the update-test branch above; this keeps release builds free of an unused warning
    true
}

/// An update test only: what the page answers to the update's own ask_page, in place of lumenBeforeQuit().
#[cfg(feature = "update-test")]
pub fn page_answer() -> Option<&'static str> {
    match std::env::var("LUMEN_UPDATE_PAGE").as_deref() {
        Ok("ask") | Ok("ask-confirm") => Some(r#""ask""#),
        _ => None,
    }
}

/// Lumen is ending and the server has stopped: installs the update the user said yes to, and opens Lumen again. On Windows the installer takes over from here (the app ends and the installer opens it again).
pub fn install_pending(app: &AppHandle, note: fn(&str)) {
    let Some((update, bytes)) = PENDING.lock().unwrap().take() else { return };
    if !CONFIRMED.load(Ordering::SeqCst) {
        return note("update: Lumen quit without the user's yes; not installed");
    }
    match update.install(&bytes) {
        Ok(()) => {
            note(&format!("update: installed {}", update.version));
            note("update: opening Lumen again");
            relaunch(app);
        }
        Err(e) => note(&format!("update: the install failed ({e})")),
    }
}

/// Opens the new Lumen: on a Mac through LaunchServices and in front (the person pressed "Update"). A test (feature
/// `update-test`) opens it in the background, with the window state ignored and its own app data folder and answer given
/// again, since `open` drops the environment: without them the new Lumen would open the real ones.
#[cfg(target_os = "macos")]
fn relaunch(app: &AppHandle) {
    let Ok(exe) = std::env::current_exe() else { return };
    let Some(bundle) = exe.ancestors().nth(3) else { return };
    let mut cmd = std::process::Command::new("/usr/bin/open");
    cmd.arg("-n");
    #[cfg(feature = "update-test")]
    {
        cmd.arg("-g");
    }
    cmd.arg(bundle);
    #[cfg(feature = "update-test")]
    {
        for k in ["LUMEN_APP_DIR", "LUMEN_UPDATE_ANSWER"] {
            if let Ok(v) = std::env::var(k) {
                cmd.arg("--env").arg(format!("{k}={v}"));
            }
        }
        cmd.args(["--args", "-ApplePersistenceIgnoreState", "YES"]);
    }
    if cmd.status().map(|s| s.success()).unwrap_or(false) {
        std::process::exit(0);
    }
    tauri::process::restart(&app.env());
}

#[cfg(not(target_os = "macos"))]
fn relaunch(app: &AppHandle) {
    tauri::process::restart(&app.env());
}
