//! Updates: a little after the server's page shows, Lumen looks for a newer version on GitHub's releases
//! (tauri.conf.json plugins.updater: the address and the key the update file must be signed with). When there is one, a
//! system dialog asks whether to update now. "Update" downloads it, then asks the page the way ⌘Q does (main.rs
//! ask_page): when nothing would be lost the server stops, the new version is installed and Lumen opens again; when
//! the page asks the user first (AI work running, a note not saved), Lumen waits for that answer and, if the user
//! quits, installs the update as Lumen ends. "Later" asks again at the next start. No network, or any failure: silent
//! (a line in desktop.log).
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The update that was agreed to and downloaded, waiting for the server to stop (install_pending).
static PENDING: Mutex<Option<(Update, Vec<u8>)>> = Mutex::new(None);
/// Open Lumen again after installing: only when the update itself ended it, not when the user quit after being asked.
static RESTART: AtomicBool = AtomicBool::new(false);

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

/// Looks, asks, downloads; `quit` then runs Lumen's usual way out (main.rs before_quit) with the update waiting.
pub fn start(app: AppHandle, note: fn(&str), before_quit: fn(&AppHandle)) {
    tauri::async_runtime::spawn(async move {
        let wait = if cfg!(feature = "update-test") { 1 } else { 5 };
        tokio_sleep(wait).await;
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
        *PENDING.lock().unwrap() = Some((update, bytes));
        before_quit(&app);
    });
}

async fn tokio_sleep(secs: u64) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(Duration::from_secs(secs))).await;
}

/// The page said "quit": the way out that also restarts (see RESTART).
pub fn restart_after_install() {
    if PENDING.lock().unwrap().is_some() {
        RESTART.store(true, Ordering::SeqCst);
    }
}

/// Lumen is ending and the server has stopped: installs the update that was agreed to, and opens Lumen again when the
/// update ended it. On Windows the installer takes over from here (the app ends and the installer opens it again).
pub fn install_pending(app: &AppHandle, note: fn(&str)) {
    let Some((update, bytes)) = PENDING.lock().unwrap().take() else { return };
    match update.install(&bytes) {
        Ok(()) => {
            note(&format!("update: installed {}", update.version));
            if RESTART.load(Ordering::SeqCst) {
                note("update: opening Lumen again");
                relaunch(app);
            }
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
        let _ = app;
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
