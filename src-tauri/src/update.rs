//! Updates: a little after the server's page shows, Lumen looks for a newer version on GitHub's releases
//! (tauri.conf.json plugins.updater: the address and the key the update file must be signed with). When there is one, a
//! system dialog asks: 現在更新, 下次打開時更新 or 以後再說 (the user, 2026-12-18). 現在更新 downloads it, then asks the page the
//! way ⌘Q does (main.rs ask_page). When nothing would be lost, the server stops, the new version is installed and Lumen
//! opens again, once this Lumen has ended (`relaunch`: the two never run side by side). 下次打開時更新 downloads it and
//! installs it whenever Lumen quits, without opening it again: the next open is the new version. When the
//! page asks the user first (AI work running, a note not saved), Lumen waits: if the user quits, the update is
//! installed and Lumen opens again; any other quit request in between (the user cancelled and went on) drops the
//! update, which is asked about again at the next start. "Later" asks again at the next start too. No network, or any
//! failure: silent (a line in desktop.log).
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The update that was agreed to and downloaded, waiting for the server to stop (install_pending).
static PENDING: Mutex<Option<(Update, Vec<u8>)>> = Mutex::new(None);
/// 下次打開時更新: PENDING is installed at any quit, and Lumen is not opened again.
static AT_NEXT_OPEN: AtomicBool = AtomicBool::new(false);
/// The user said yes to quitting for the update (the page said "quit", or the user confirmed the page's question):
/// only then is the update installed.
static CONFIRMED: AtomicBool = AtomicBool::new(false);
/// The next ask_page call is the update's own (any other one means the user is doing something else).
static OWN_ASK: AtomicBool = AtomicBool::new(false);

/// What the dialog says, in the page's language (document.documentElement.lang): the question, "update now",
/// "update the next time Lumen opens", "later".
fn words(lang: &str) -> (&'static str, &'static str, &'static str, &'static str) {
    match lang {
        "zh-Hant" => ("有新版本了。要現在更新嗎？", "現在更新", "下次打開時更新", "以後再說"),
        "zh-Hans" => ("有新版本了。要现在更新吗？", "现在更新", "下次打开时更新", "以后再说"),
        "ja" => ("新しいバージョンがあります。今すぐ更新しますか？", "今すぐ更新", "次回の起動時に更新", "あとで"),
        "ko" => ("새 버전이 있습니다. 지금 업데이트할까요?", "지금 업데이트", "다음에 열 때 업데이트", "나중에"),
        _ => ("A new version is available. Update now?", "Update Now", "Update Next Time", "Later"),
    }
}

#[derive(PartialEq, Clone, Copy)]
enum Answer {
    Now,
    NextOpen,
    Later,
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

/// Asks the question. (An update test answers for itself: LUMEN_UPDATE_ANSWER=yes|next|no.)
fn agreed(app: &AppHandle) -> Answer {
    #[cfg(feature = "update-test")]
    if let Ok(a) = std::env::var("LUMEN_UPDATE_ANSWER") {
        return match a.as_str() { "yes" => Answer::Now, "next" => Answer::NextOpen, _ => Answer::Later };
    }
    let (q, now, next, later) = words(&page_language(app));
    let r = app.dialog().message(q).title("Lumen").kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::YesNoCancelCustom(now.into(), next.into(), later.into())).blocking_show_with_result();
    answer_of(r, now, next)
}

/// What the dialog's result means. The three buttons come back as `Custom(button text)` (Windows' TaskDialog, a Mac's
/// NSAlert: rfd turns the button's id back into its text); the plain Yes and No are mapped the same way, in case a
/// system gives those instead (tauri-plugin-dialog does so on Linux). Anything else, the close button and Esc included
/// (rfd: Cancel), is 以後再說: nothing happens, and the next start asks again.
fn answer_of(r: MessageDialogResult, now: &str, next: &str) -> Answer {
    match r {
        MessageDialogResult::Yes => Answer::Now,
        MessageDialogResult::No => Answer::NextOpen,
        MessageDialogResult::Custom(b) if b == now => Answer::Now,
        MessageDialogResult::Custom(b) if b == next => Answer::NextOpen,
        _ => Answer::Later,
    }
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
        let answer = tauri::async_runtime::spawn_blocking(move || agreed(&a)).await.unwrap_or(Answer::Later);
        if answer == Answer::Later {
            return note("update: not now");
        }
        let bytes = match update.download(|_, _| {}, || {}).await {
            Ok(b) => b,
            Err(e) => return note(&format!("update: the download failed ({e})")),
        };
        if answer == Answer::NextOpen {
            // installed whenever Lumen quits, and not opened again (Windows: the installer doesn't start it either)
            note("update: downloaded; installs when Lumen quits");
            AT_NEXT_OPEN.store(true, Ordering::SeqCst);
            CONFIRMED.store(true, Ordering::SeqCst);
            *PENDING.lock().unwrap() = Some((update.restart_after_install(false), bytes));
            return;
        }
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
    if AT_NEXT_OPEN.load(Ordering::SeqCst) {
        return false; // 下次打開時更新 waits for whatever quit comes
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
    note(&format!("update: installing {}", update.version)); // (Windows: the installer takes over from here, nothing more is written)
    match update.install(&bytes) {
        Ok(()) if AT_NEXT_OPEN.load(Ordering::SeqCst) => {
            note(&format!("update: installed {}; it opens the next time", update.version));
        }
        Ok(()) => {
            note(&format!("update: installed {}", update.version));
            note("update: opening Lumen again");
            relaunch(app);
        }
        Err(e) => note(&format!("update: the install failed ({e})")),
    }
}

/// Opens the new Lumen: on a Mac through LaunchServices and in front (the person pressed "Update"), from a small shell
/// helper that waits until this Lumen has ended (at most 5 s, then it ends it): before 0.4.3 the new one was opened
/// first and this one could stay, a second Lumen in the Dock (the user, 2026-12-18). This process leaves with _exit, which
/// skips the teardown that could hold it. A test (feature `update-test`) opens it in the background, with the window
/// state ignored and its own app data folder and answer given again, since `open` drops the environment: without them
/// the new Lumen would open the real ones.
#[cfg(target_os = "macos")]
fn relaunch(app: &AppHandle) {
    let Ok(exe) = std::env::current_exe() else { return };
    let Some(bundle) = exe.ancestors().nth(3) else { return };
    let mut open: Vec<std::ffi::OsString> = vec!["-n".into()];
    #[cfg(feature = "update-test")]
    if std::env::var("LUMEN_UPDATE_FRONT").is_err() {
        open.push("-g".into()); // (a test of the real thing, in front: LUMEN_UPDATE_FRONT=1)
    }
    open.push(bundle.into());
    #[cfg(feature = "update-test")]
    {
        for k in ["LUMEN_APP_DIR", "LUMEN_UPDATE_ANSWER", "LUMEN_UPDATE_FRONT"] {
            if let Ok(v) = std::env::var(k) {
                open.push("--env".into());
                open.push(format!("{k}={v}").into());
            }
        }
        open.extend(["--args", "-ApplePersistenceIgnoreState", "YES"].map(Into::into));
    }
    let wait = format!("i=0; while kill -0 {0} 2>/dev/null && [ $i -lt 25 ]; do sleep 0.2; i=$((i+1)); done; \
                        kill -9 {0} 2>/dev/null; exec /usr/bin/open \"$@\"", std::process::id());
    let helper = std::process::Command::new("/bin/sh").arg("-c").arg(wait).arg("lumen-relaunch").args(&open)
        .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null())
        .spawn();
    if helper.is_ok() {
        unsafe { libc::_exit(0) };
    }
    tauri::process::restart(&app.env());
}

/// Mac: the Lumen processes running this same program that started before this one (an update replaces the app in place,
/// so the old one's path is this one's). Before 0.4.3 the updated Lumen was opened while the old one ended, and the old
/// one could stay. Only older ones: two opened at about the same time must not end each other (or the newer one).
#[cfg(target_os = "macos")]
pub fn older_ones() -> Vec<i32> {
    let me = std::process::id() as i32;
    let Ok(exe) = std::env::current_exe() else { return vec![] };
    let exe = exe.canonicalize().unwrap_or(exe).to_string_lossy().into_owned();
    let Ok(out) = std::process::Command::new("/bin/ps").args(["-axo", "pid=,etime=,comm="]).output() else { return vec![] };
    let rows: Vec<(i32, u64, String)> = String::from_utf8_lossy(&out.stdout).lines().filter_map(|l| {
        let mut it = l.trim_start().splitn(2, ' ');
        let pid: i32 = it.next()?.parse().ok()?;
        let (age, path) = it.next()?.trim_start().split_once(' ')?;
        Some((pid, seconds(age)?, path.trim().to_string()))
    }).collect();
    let Some(mine) = rows.iter().find(|r| r.0 == me).map(|r| r.1) else { return vec![] };
    rows.into_iter().filter(|(pid, age, path)| *pid != me && *age > mine && *path == exe).map(|r| r.0).collect()
}

/// ps's elapsed time, [[dd-]hh:]mm:ss, in seconds.
#[cfg(target_os = "macos")]
fn seconds(t: &str) -> Option<u64> {
    let (days, rest) = match t.split_once('-') { Some((d, r)) => (d.parse::<u64>().ok()?, r), None => (0, t) };
    let mut s = 0;
    for part in rest.split(':') {
        s = s * 60 + part.parse::<u64>().ok()?;
    }
    Some(days * 86400 + s)
}

/// Ends them: they already went through quitting (the page was asked, the server stopped), so nothing is lost.
#[cfg(target_os = "macos")]
pub fn end_older(pids: &[i32], note: fn(&str)) {
    for &p in pids {
        unsafe { libc::kill(p, libc::SIGTERM) };
    }
    for _ in 0..20 {
        if pids.iter().all(|&p| unsafe { libc::kill(p, 0) } != 0) {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    for &p in pids {
        if unsafe { libc::kill(p, 0) } == 0 {
            unsafe { libc::kill(p, libc::SIGKILL) };
        }
    }
    note(&format!("shell: ended an older Lumen ({})", pids.iter().map(|p| p.to_string()).collect::<Vec<_>>().join(", ")));
}

#[cfg(not(target_os = "macos"))]
fn relaunch(app: &AppHandle) {
    tauri::process::restart(&app.env());
}

#[cfg(test)]
mod tests {
    use super::*;

    const LANGS: [&str; 6] = ["zh-Hant", "zh-Hans", "ja", "ko", "en", ""];

    /// The result a system gives for each of the three buttons, as rfd builds it from the button the TaskDialog
    /// returned (win_cid/message_dialog.rs: ID_CUSTOM_YES 1004 -> the first text, ID_CUSTOM_NO 1008 -> the second,
    /// ID_CUSTOM_CANCEL 1001 -> the third; the close button and Esc give IDCANCEL, which tauri-plugin-dialog maps to
    /// the third text too).
    #[test]
    fn each_button_means_its_own_answer() {
        for lang in LANGS {
            let (_, now, next, later) = words(lang);
            let custom = |t: &str| MessageDialogResult::Custom(t.to_string());
            assert!(answer_of(custom(now), now, next) == Answer::Now, "{lang}: the first button");
            assert!(answer_of(custom(next), now, next) == Answer::NextOpen, "{lang}: the second button");
            assert!(answer_of(custom(later), now, next) == Answer::Later, "{lang}: the third button");
        }
    }

    /// The buttons are told apart by their text, so no two may read the same, in any language.
    #[test]
    fn the_three_buttons_read_differently() {
        for lang in LANGS {
            let (q, now, next, later) = words(lang);
            assert!(!q.is_empty() && !now.is_empty() && !next.is_empty() && !later.is_empty(), "{lang}: empty text");
            assert!(now != next && now != later && next != later, "{lang}: two buttons read the same");
        }
    }

    /// Closing the dialog, Esc, a failed dialog, or any text that is none of the buttons: nothing is installed.
    #[test]
    fn anything_else_is_later() {
        let (_, now, next, _) = words("en");
        for r in [MessageDialogResult::Cancel, MessageDialogResult::Ok, MessageDialogResult::Custom("".into()),
                  MessageDialogResult::Custom("Update".into())] {
            assert!(answer_of(r, now, next) == Answer::Later);
        }
        assert!(answer_of(MessageDialogResult::Yes, now, next) == Answer::Now);
        assert!(answer_of(MessageDialogResult::No, now, next) == Answer::NextOpen);
    }
}
