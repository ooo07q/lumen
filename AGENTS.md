# Lumen

Lumen is a local notes app. `server.py` serves the page in `static/` and works on one folder of notes, the *vault*. Its
AI reads the notes and compiles them into a wiki under the vault's `wiki/`; the user's own notes stay unchanged.

This file is for agents working on Lumen's code. Lumen's own wiki agent runs on `prompts/wiki-agent.md`, a product
file: change it only when the task is about that agent.

If `NOTES.local.md` exists, read it first. It is this machine's handoff (test vaults, running servers, progress) and
stays out of git.

## Safety

- Run Lumen on a test copy of a vault (`python3 server.py --port 8765 --vault <test copy>`). Someone's real vault is
  read-only, whatever the task.
- Tests use real Jev by default (the user's choice, 2026-12-09). Claude and ChatGPT calls stay blocked: ask the user
  before any test that spends them.
- To delete, move to the Trash.
- Commit when the user says commit; push when they say push (the repo is public). Every commit leaves out
  `.obsidian/` and `*.base`. `static/prototypes/` holds throwaway demos: never committed, never imported.

## Checks

Before every commit both print 0 (run them directly, not through a pipe):

```
python3 tools/ui_check.py
python3 tools/i18n_check.py
```

UI changes also pass the shared acceptance list at the top of `docs/ai-ui-skills/workflows.md`.

## Desktop app

`src-tauri/` is a Tauri shell around the same `server.py`: it starts the server with Python from its bundled uv
(downloaded into the app data folder on first launch), on a port saved there, and stops the whole process tree when
Lumen quits. The close button (and ⌘W / Ctrl+W with no tab open) only puts Lumen away, which goes on running: on a
Mac it hides the window (the Dock icon shows it again), on Windows it minimizes it to its taskbar button. ⌘Q / Ctrl+Q,
Quit in the app menu or the Dock, and 結束 Lumen in the taskbar button's menu (`Lumen.exe --quit`, passed to the Lumen
already open by the single-instance plugin) quit, each asking first when AI work runs or a note is unsaved (on a Mac
the Dock's Quit, logging out and shutting down too: main.rs mac_quit); while only the loading page shows, closing quits. Before quitting it calls the page's `lumenBeforeQuit()` (`static/app.js`), which asks the user when AI
work is running (`/api/busy`) or a note can't be saved; links to other sites open in the default browser and downloads
go to the Downloads folder. For a saved YouTube video, the page asks the shell (`read_transcript`, the one command its
page may call) to read the transcript panel in a hidden window with `src-tauri/youtube.js`; in a
browser, or when that fails, the person pastes the transcript.
`python3 src-tauri/scripts/youtube_test.py <app>` reads real videos in the packaged app's hidden window (needs the
network): run it before a release, and when every video asks for a pasted transcript (nobutton or norows means YouTube
changed its page). Exit 2 means YouTube refused the machine, which proves nothing either way. `python3 server.py` stays the developer path. Build and
test on a Mac (Rust from rustup, `cargo install tauri-cli --version "^2"`):

```
cd src-tauri && cargo tauri build
python3 src-tauri/scripts/launcher_test.py src-tauri/target/release/bundle/macos/Lumen.app
```

On Windows the same `cargo tauri build` makes a per-user NSIS installer (`src-tauri/tauri.windows.conf.json`), and
the launcher test takes it, installs it silently into a temporary folder and uninstalls it at the end:
`python src-tauri/scripts/launcher_test.py src-tauri/target/release/bundle/nsis/<name>-setup.exe`.

The launcher test downloads Python into a fresh temporary data folder, so it needs the network.
`python3 src-tauri/scripts/launcher_selftest.py` checks the launcher test itself against fake apps (no build, no
network; macOS). `python3 src-tauri/scripts/procs_test.py` checks Lumen's child processes on this system: the tools
process as 「AI 整理」 drives it (a hang prints where it waits), stopping a job's whole tree, and each system's open,
show-in-folder and installer commands (no network, no AI). `python3 src-tauri/scripts/pdf_utf8_test.py <uv>` checks
that Chinese text comes through the tool pipes intact (Lumen converts a PDF named in Chinese; needs the network).
`python3 tools/pdf_queue_test.py` checks what the page is told about PDFs: whether `/api/clip` and
`/api/queue` say the converter is there, and that the queue only says converting when it can (no network, no AI).
`python3 tools/start_test.py` holds the last vault's read and checks the server says `Lumen on` anyway, requests wait for the
vault, and a failed read leaves the start screen (no network, no AI).
`python3 tools/pdf_ocr_test.py [uv]` reads small scanned PDFs (English, Traditional Chinese, vertical Chinese, a
two-page spread) with the system's text recognition: Apple Vision on a Mac, `Windows.Media.Ocr` on Windows, where a
missing Traditional Chinese recognizer is reported instead (needs the network for uv's packages).
`python3 src-tauri/scripts/scan_app_test.py <app or installer> [--add-chinese]` has the packaged app convert an English
and a Chinese scan itself (its own uv and Python, no AI): on an English-only Windows the Chinese one waits with the
missing-language hint, and with `--add-chinese` it is read once Windows adds Traditional Chinese recognition. CI
(`.github/workflows/ci.yml`) runs the two checks, the child-process test, `pdf_queue_test.py`, `start_test.py` and `transcript_test.py` (a video's transcript
into its note, over HTTP) on both, the self-test, the Mac and Windows
builds, the launcher test on both, the Chinese-text test on Windows, and the scanned-PDF test on the Mac and twice on
Windows (before and after adding Traditional Chinese text recognition), and `scan_app_test.py` on both packaged apps, on
pull requests and on `main`.

The updater signing key is the maintainer's: `bash src-tauri/scripts/updater_key_wizard.sh` (interactive, run by a
person) makes it at `~/.tauri/lumen-updater.key`, copies the public key to `src-tauri/updater.pub`, sets the GitHub
secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, and asks for a backup of the key and
its password off this machine. It reuses a key already in `~/.tauri` and asks before replacing a different
`updater.pub` or existing secrets: a new key strands every installed Lumen.

Releases (`.github/workflows/release.yml`): pushing a `v*` tag builds the Mac Apple Silicon and Intel apps (`.dmg`) and
the Windows NSIS installer (per user) with signed update files (`src-tauri/release.conf.json`, laid over the config
with `--config`: plain builds make no update files, as they have no key), then one job puts them and `latest.json` on
the GitHub Release (`scripts/release_manifest.py`: checks the tag is the version, names the files, `--clobber` on a
re-run), named "Lumen <version>" with `docs/releases/<version>.md` as its notes. The Mac apps are signed with one self-signed certificate so macOS keeps the folder permissions the person
allowed across updates (its designated requirement binds to the certificate, not to a cdhash): `bash
src-tauri/scripts/mac_cert_wizard.sh` (run by a person) makes it and sets the secrets `MAC_SIGNING_CERT_P12` and
`MAC_SIGNING_CERT_PASSWORD`; `scripts/mac_keychain.sh` imports it into a keychain of its own during the build. Run both wizards
before the first `v*` tag: the release fails when the certificate or the update key is missing (local and pull request
builds don't need them). Every installer passes `launcher_test.py` in the release workflow before it is uploaded (the
Intel app on `macos-15-intel`, a native Intel runner GitHub offers until August 2027). No Apple developer certificate,
no notarization. The `.dmg` itself ships without a signature (`hdiutil convert` after the launcher test): macOS blocks
a signed one on its own, which would mean 強制打開 twice; the app inside keeps its signature, and the step checks both.
`python3 src-tauri/scripts/release_test.py` checks the pieces (config, workflow shape, manifest; no build).
`python3 src-tauri/scripts/update_test.py` (macOS; needs the network, builds twice) builds two versions with a
throwaway key and certificate, a local web server standing in for GitHub, and checks the update end to end: later,
a wrong signature, update, update after the page asked first, cancel, the signatures, that no process is left, that the
old Lumen ends within 5 s and exactly one Lumen runs after an update, 下次打開時更新, and that a new Lumen ends an older one
left running. It runs the app in the background (the second update case in front, LUMEN_UPDATE_FRONT) with its own app data and an empty vault, and leaves the keychain search list as it was.

Updates (`src-tauri/src/update.rs`): a few seconds after the page shows, Lumen looks at the latest release; a newer
version asks in a system dialog with three buttons: 現在更新 downloads, asks the page like ⌘Q does, stops the server,
installs and opens Lumen again (a Mac: a small shell helper opens the new one only after this process has ended, so two
Lumens never run side by side; Windows: the installer, passive and per user, ends the old one and starts the new one);
下次打開時更新 downloads and installs at whatever quit comes next, without opening Lumen again (Windows: no restart
arguments for the installer); 以後再說 does nothing. When the page asks the user first, the update waits for that answer;
any other quit request drops it, and the next start asks again. On a Mac a Lumen that finds an older one of the same
app still running (an update from 0.4.2 or before could leave it) shows 「舊的 Lumen 視窗會關閉。」 with 好 (app.js
`lumenOlderClosing`, `/__lumen/older-ok`) and ends it; Windows needs none of this (the installer and the single-instance
plugin already allow one Lumen). `src-tauri/scripts/update_test_windows.py` (CI, a Windows runner: `.github/workflows/update-windows.yml`, on pull requests that change update.rs, main.rs, the updater's config or the test, and by hand: run it before a `v*` tag) checks the same on Windows with the real NSIS installer: later, a wrong signature, update now (also after the page asked), cancelled, 下次打開時更新 (the installer gets no /R). The installer's /R opens the new Lumen through Explorer, which does not carry `LUMEN_APP_DIR`: the new Lumen uses the default app data folder. The dialog's words are
in `update.rs`, not in `static/i18n-*.js`: the shell can't read the page's tables, so `i18n_check` doesn't see them.
The test-only feature `update-test` (`cargo tauri build --features update-test`, only `update_test.py` and `update_test_windows.py` use it) adds
`LUMEN_UPDATE_ANSWER` (yes, next, no), `LUMEN_UPDATE_PAGE` and `LUMEN_UPDATE_FRONT`, and a background restart; the address and key are never overridden in
code, the test lays its own `plugins.updater` over the config. Release builds have none of it.

Languages: Lumen's page follows the system's language (`static/i18n.js`), and the shell must too. `src-tauri/Info.plist`
(laid over the one Tauri writes) lists Lumen's five languages in `CFBundleLocalizations`; without the list macOS runs
the app as English-only and the web view's own right-click menu, the file dialogs and Services are English on any Mac.
`mac_menu` in `main.rs` writes the menu bar in Lumen's language (the page sends it with `set_labels`; the system's until
then, logged in `desktop.log` as "system language"). On Windows the web view takes the display language by itself, and
the installer carries the same five languages (`tauri.windows.conf.json`). `launcher_test.py` checks the list and the
log line on a Mac, and `python3 src-tauri/scripts/menu_lang_test.py <Lumen.app>` (CI, Mac) right-clicks a word in a web
view run under the app's Info.plist and reads WebKit's menu in Traditional Chinese, Japanese and English (and English
without the list). A language chosen inside Lumen changes the page and the menu bar, not what the system writes.

Title bar: the window's title bar writes no 「Lumen」 (the user, 2026-12-18: the toolbar already says it); the window keeps
the name for the Dock, the Window menu, the taskbar and Alt+Tab. A Mac hides the title (`hidden_title`); Windows leaves
the caption out of its title bar and keeps the icon (`hide_caption` in `main.rs`, WTNCA_NODRAWCAPTION). Both log
"shell: title bar without its caption" in `desktop.log`, which `launcher_test.py` checks; Windows sets it again when
the system switches between light and dark. `python src-tauri/scripts/titlebar_test.py <setup.exe>` (CI, Windows) looks
at the title bar's pixels before and after that switch, and first shows on a plain window titled Lumen that it sees a
caption. Only the main window: a file opened with 在新視窗打開 keeps its title.

Frame rate (Mac): WKWebView holds the page near 60 fps even on a 120 Hz display; `mac_fps` in `main.rs` turns that
off with WebKit's private `_setEnabled:forFeature:` (logged in `desktop.log` as "frame rate"). `python3
src-tauri/scripts/fps_test.py <Lumen.app> [--both]` checks it on a build with the test-only feature `fps-test`
(`cargo tauri build --bundles app --features fps-test`): it reads the page's rAF rate and fails below 90% of a display
faster than 70 Hz. Run it with the display on and the window visible. WebView2 on Windows follows the display itself.

## Interface text

- Every visible string has its en, ja and ko translations in `static/i18n-*.js`; `i18n_check` lists the missing ones.
- Chinese is Taiwan wording. One short, plain sentence per feature. The product is called "Lumen". The folder's three places are named apart (the user, 2026-12-12): 筆記 (their notes), 日記 (journal) and
  知識庫 (the pages the AI organizes; never "Lumen" for the place, "Lumen" is only the app).
- Jev's scores are cut at 0.8 (yes) and 0.2 (no), and shown in three steps (the user, 2026-12-13; `jevTier` in
  `static/kl.js`): 0.8 or more as it is, 0.6–0.8 faint, 0.2–0.6 fainter, 0.2 or below not shown; no words about doubt.
  Filling a short list from lower scores happens in one place, `jevPick` in `static/kl.js`: up to 3 rows down to 0.5,
  or, for the @ list with nothing typed, every row from 0.8 and then the next down to 0.5 until there are 8 (never
  below 0.5).

## UI design

- UI work follows `docs/ai-ui-skills/workflows.md` step by step. When you leave a step out, say which one, why, and
  what you do instead.
- Before building or changing UI, or writing interface text, read `docs/design-rules.md` (the user's rules, with their words).
- One symbol means one thing. Lumen has no mascot or character, and no ✦ or ◆.
- Motion: menus open in 150ms (opacity plus scale .97, `--ease-out`); `.pressed` lasts at least 120ms; keyboard
  actions animate the same way as mouse ones; gestures take effect on release.
- The first-run tour (`static/tour.js`, 設定 › 介面導覽 plays it again) names controls by their selectors: a control that
  moves or is renamed needs its step updated, and a new main control may need a step. `qa/cdp/nav_tour.mjs` walks it
  (`QA_TOUR=1`; the other tests keep it out with `localStorage["lumen.tour"]`). Each step has its own example
  question: pressing it types the question into the real search box, whose manual rows (guide.js, no AI) answer it;
  the tour's frame takes in the answer meanwhile: the map's card, or with no map on screen (a page or note on the
  whole screen) the same passage card standing on its own in the middle (`.tr-pass`, #58), else the box's list.
  The tour card never covers that card: the card gives up size (`.fit1`–`.fit5`), then leaves the middle, and drops its
  caption and passage (`.fit6`) last (`NX.kmAvoid` in km.js, `layoutSolo` in tour.js); `qa/cdp/nav_tour_fit.mjs` checks it.
- Note body text uses `var(--serif)`. Framed surfaces use `static/surface.css`; cards standing on the map are solid.
  Dropdowns use the frosted material there (#59). A dropdown blurs the page only when no ancestor has a backdrop-filter,
  filter, opacity, mask or will-change: glass on a container (the top capsule, `.ai-composer`) goes on its `::before`.

## Agent skills

- UI: `docs/ai-ui-skills/workflows.md` names the skill for each kind of UI work, `prompt-library.md` the prompts, and
  `skills-catalog.md` where each skill comes from.
- Chinese interface text: Taiwan wording with the de-AI rules of the `style` skill, when it is installed.

### Issue tracker

GitHub Issues on ooo07q/lumen-app (public), through `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the root, created when first needed. See `docs/agents/domain.md`.

## Working with the user

- A question about something the user will see comes with a demo they can try; a question about how well a method works
  comes with a small real test, graded by real Jev. A list of options in prose is not enough (the user, 2026-12-09:
  「demo我看」, 「實際測試然後用jev對答案」).
- A redesign never drops a decided feature silently: list what the old version showed (from 使用流程 J7av, 互動畫面 XNM6
  and the code) as kept, moved or removed, and ask before removing (2026-12-10: 「之前前面還有哪些部分原本有的功能改了之後沒有了？」).
- A fix changes only what was asked. Before reporting, re-check the features that share its code or its spot on screen
  (2026-12-12: 「為什麼你改一個功能另一個功能就壞掉？注意一下」).
- Interface strings sent to the user for review each say where they appear (screen › area, with the names used in J7av
  and XNM6) and what they do; a file:line alone is not enough (2026-12-08: 「所有中文介面語言要有出處」).
