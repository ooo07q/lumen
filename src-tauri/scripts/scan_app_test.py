#!/usr/bin/env python3
"""Scanned PDFs through the packaged app (ticket #18). Stdlib only; needs the network.

  python3 src-tauri/scripts/scan_app_test.py path/to/Lumen.app [--shots DIR] [--keep]                      (macOS)
  python  src-tauri/scripts/scan_app_test.py path/to/Lumen_<version>_x64-setup.exe [--shots DIR] [--add-chinese] [--require-shot]   (Windows)

The closest thing to a person's computer that CI can do: it installs the app as launcher_test.py does (Windows: the real
NSIS installer, silent, into a temporary folder), opens it on a fresh app data folder and a vault whose Attachments/
folder holds two generated scans (english.pdf, chinese.pdf; made with the helpers of tools/pdf_ocr_test.py), and then
does what the page does: GET /api/queue, POST /api/pdf/setup (the 「轉成筆記」 button), GET /api/queue until nothing waits.
The app installs its own uv (the runner's is taken off PATH), its own Python, and downloads the winrt packages on first
use. No AI is involved: Jev is off, no Claude or ChatGPT is found, `background_tidy` runs `wiki.py status -n 0`, which
only converts; the test checks that no triage or wiki file appears and that no jev.py or claude process was seen.

  Windows with English OCR only: english.pdf becomes a note with `ocr: "windows-ocr en-US"` in its frontmatter;
    chinese.pdf does not, and /api/queue says pdfs.ocr_missing == ["zh-Hant"] (page: the hint 「無法讀取的掃描 PDF 如果是中文…」).
  --add-chinese (Windows): then installs Language.OCR~~~zh-TW (about 10 minutes), does nothing else, and waits for the
    retry (tools/wiki.py waiting_pdfs): chinese.pdf becomes a note with `ocr: "windows-ocr zh-Hant+en-US"`, ocr_missing == [].
  macOS: both are read by Apple Vision (`ocr: "apple-vision ..."`), ocr_missing == [].
--shots DIR: screenshots of the page (the 「AI 整理」 to-do list, through the web view's debugging port; needs Node 22+)
and of the whole screen, plus desktop.log. A failed screenshot is only a warning.
"""
import atexit
import glob
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path[:0] = [HERE, os.path.join(REPO, "tools")]
import launcher_test as lt          # (reads the app's path from argv[1]; the app opening/closing helpers)
import pdf_ocr_test as ocr          # the generated scans' lines, and how text is compared

WIN = os.name == "nt"
ARGS = sys.argv[1:]
SHOTS = os.path.abspath(ARGS[ARGS.index("--shots") + 1]) if "--shots" in ARGS else None
DEBUG_PORT = 9222
HINT = "無法讀取的掃描 PDF 如果是中文"
REQUIRE_SHOT = "--require-shot" in ARGS     # CI: the app was built with --features shot-test; no page screenshot or hint is a failure
PYTHON = ">=3.11,<3.15"             # as tools/wiki.py PDF2RAW_PYTHON
CAPABILITY = 'Add-WindowsCapability -Online -Name "Language.OCR~~~zh-TW~0.0.1.0"'
SEEN = set()                        # command lines of the app's child processes, seen while it worked
PORT = []
DATA = []
EN_TEXT = " ".join(ocr.EN)
ZH_TEXT = "".join(ocr.ZH)


def say(msg):
    print(msg, flush=True)


def fail(msg):
    lt.fail(msg)                    # shows desktop.log, ends the app, exits 1


def key():
    return open(os.path.join(DATA[0], "access_key"), encoding="utf-8").read().strip()


def api(path, body=None):
    req = urllib.request.Request("http://127.0.0.1:%d%s" % (PORT[0], path), headers={
        "Cookie": "lumen_key=" + key(), "Content-Type": "application/json"},
        data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        fail("%s answered %s: %s" % (path, e.code, e.read().decode(errors="replace")[:300]))


def installed_ocr():
    """Windows: the OCR language tags Windows has now (as tools/wiki.py asks), else None."""
    if not WIN:
        return None
    cmd = ("[void][Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime];"
           "[Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag }")
    r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", cmd], capture_output=True, text=True)
    return set(r.stdout.split())


def without_uv(path):
    """PATH without the folders that hold a uv: the app must fetch its own, as on a person's computer."""
    keep = [d for d in path.split(os.pathsep) if d and not any(os.path.exists(os.path.join(d, n)) for n in ("uv", "uv.exe"))]
    return os.pathsep.join(keep)


def make_scans(vault, uv):
    """english.pdf and chinese.pdf in vault/Attachments, made by tools/pdf_ocr_test.py's own --inner mode (it makes
    five; the others are left in a scratch folder), run by the app's bundled uv."""
    scratch = tempfile.mkdtemp(prefix="lumen-scans-")
    r = subprocess.run([uv, "run", "--quiet", "--no-project", "--python", PYTHON, "--with", "pymupdf4llm>=2.1,<3",
                        "--with", "numpy", "--with", "pillow", "python", os.path.join(REPO, "tools", "pdf_ocr_test.py"),
                        "--inner", scratch, scratch], capture_output=True, text=True, encoding="utf-8", timeout=900)
    if r.returncode:
        fail("could not make the test scans:\n%s\n%s" % (r.stdout, r.stderr[-1500:]))
    att = os.path.join(vault, "Attachments")
    os.makedirs(att)
    for n in ("english.pdf", "chinese.pdf"):
        shutil.copy(os.path.join(scratch, n), att)


def notes(vault):
    """{'english': text, 'chinese': text} of the notes made from the scans (frontmatter `pdf:` names the PDF)."""
    out = {}
    for root, dirs, files in os.walk(vault):
        dirs[:] = [d for d in dirs if d != "Attachments" and not d.startswith(".")]
        for f in files:
            if f.endswith(".md"):
                t = open(os.path.join(root, f), encoding="utf-8").read()
                head = t.split("\n---", 1)[0]
                for name in ("english", "chinese"):
                    if "pdf:" in head and name + ".pdf" in head:
                        out[name] = t
    return out


def sample(p):
    """Notes down what the app's child processes are, to show later what ran (and that no AI did)."""
    try:
        for pid in lt.descendants(p.pid):
            SEEN.add(lt.described([pid]).split(" ", 1)[-1][:160])
    except Exception:                              # noqa: BLE001 - only a record
        pass



def vault_data():
    """The app data folder of the vault open now (server.py: <app data>/vaults/<id>), where wiki.py keeps its skip list and
    pdf2raw its cache."""
    found = sorted(glob.glob(os.path.join(DATA[0], "vaults", "*")), key=os.path.getmtime)
    return found[-1] if found else None


def diagnose(vault, why, run_tidy):
    """Prints what explains a conversion that doesn't finish: the skip list, the converter's cache, the OCR languages
    Windows reports now, and (run_tidy) the output of `wiki.py status -n 0` run as the server's background tidy runs it
    (server.py keeps that output in memory only, so it is run again here with the same environment)."""
    say("---- diagnostics (%s) ----" % why)
    vd = vault_data()
    say("vault data folder: %s" % vd)
    if vd:
        sk = os.path.join(vd, ".pdf2raw_skipped.json")
        say(".pdf2raw_skipped.json: " + (open(sk, encoding="utf-8").read()[:1500] if os.path.exists(sk) else "(none)"))
        for root, _, files in os.walk(os.path.join(vd, "pdf-cache")):
            for f in sorted(files):
                p = os.path.join(root, f)
                say("  pdf-cache/%s  %d bytes  %s" % (os.path.relpath(p, os.path.join(vd, "pdf-cache")), os.path.getsize(p),
                                                       time.strftime("%H:%M:%S", time.localtime(os.path.getmtime(p)))))
                if f.endswith(".json") and os.path.getsize(p) < 4000:
                    say("    " + open(p, encoding="utf-8", errors="replace").read()[:600].replace("\n", " "))
    if WIN:
        say("AvailableRecognizerLanguages now: %s" % sorted(installed_ocr() or []))
    for p in sorted(glob.glob(os.path.join(vault, "*.md")))[:10]:
        say("  note at the vault's top: " + os.path.basename(p))
    if not (run_tidy and vd):
        return
    exe = "python.exe" if WIN else "python3"
    pys = glob.glob(os.path.join(DATA[0], "python", "*", "python.exe" if WIN else os.path.join("bin", "python3")))
    wikis = glob.glob(os.path.join(os.path.dirname(lt.EXE), "**", "tools", "wiki.py"), recursive=True) or \
        glob.glob(os.path.join(os.path.dirname(os.path.dirname(lt.EXE)), "Resources", "**", "tools", "wiki.py"), recursive=True)
    if not pys or not wikis:
        say("no python (%s) or wiki.py (%s) found to run the tidy again" % (pys, wikis))
        return
    env = dict(os.environ, LUMEN_VAULT=vault, LUMEN_DATA=vd, PYTHONIOENCODING="utf-8", LUMEN_UV=os.path.join(
        DATA[0], "bin", "uv" + (".exe" if WIN else "")), LUMEN_APP_DIR=DATA[0])
    say("running `%s %s status -n 0` ..." % (exe, wikis[0]))
    r = subprocess.run([pys[0], wikis[0], "status", "-n", "0"], capture_output=True, text=True, encoding="utf-8",
                       errors="replace", env=env, timeout=600)
    say("exit %s\n--- stdout\n%s\n--- stderr\n%s\n---- end diagnostics ----" % (r.returncode, r.stdout[-3000:], r.stderr[-3000:]))


def wait_converted(p, vault, what, secs, until):
    end = time.time() + secs
    last, was_converting, shown = None, False, False
    while time.time() < end:
        q = api("/api/queue")["pdfs"]
        view = (q["waiting"], q["converting"], q["tool"], q["setup"], tuple(q["ocr_missing"]), len(q["failed"]))
        if view != last:
            say("       queue: waiting %d, converting %s, tool %s, setup %s, ocr_missing %s, failed %s" % (
                q["waiting"], q["converting"], q["tool"], q["setup"], q["ocr_missing"], q["failed"]))
            last = view
        if q["setup"] == "error":
            fail("the converter's setup failed: " + q["error"])
        sample(p)
        if until(q, notes(vault)):
            return q
        if was_converting and not q["converting"] and not shown and q["tool"]:
            shown = True                       # the first pass is over and it is not done: look (nothing is run again)
            diagnose(vault, "after the first pass: " + what, False)
        was_converting = was_converting or q["converting"]
        time.sleep(2)
    diagnose(vault, "timed out: " + what, True)
    fail("timed out (%ds) waiting for " % secs + what)


def check_note(notes_, name, want, line, backend):
    t = notes_.get(name)
    if t is None:
        fail("%s.pdf: no note was made" % name)
    got = [l for l in t.splitlines() if l.startswith("ocr:")]
    if line is not None and got != ['ocr: "%s"' % line]:
        fail("%s: frontmatter says %r, wanted ocr: \"%s\"" % (name, got, line))
    if not got or not got[0].startswith('ocr: "%s' % backend):
        fail("%s: no `ocr: %s ...` line (%r)" % (name, backend, got))
    body = t.split("\n---", 1)[1]
    score = ocr.similar(want, body)
    if score < 0.7:
        fail("%s: only %.0f%% of the text was read: %r" % (name, score * 100, body[:300]))
    say("ok     %s.pdf is a note, %.0f%% of its text, %s" % (name, score * 100, got[0]))


def debug_port_report():
    """Why the debugging port isn't there: who listens, and the web view processes' command lines."""
    if not WIN:
        return
    ps = ("netstat -ano | Select-String ':%d '; Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | "
          "Select-Object -First 3 | ForEach-Object { \"webview2 $($_.ProcessId): $($_.CommandLine)\" }" % DEBUG_PORT)
    r = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True)
    say("       port report:\n         " + (r.stdout.strip()[:1800].replace("\n", "\n         ") or "(nothing listens, no web view process)"))


def shoot(name, expect=None):
    """Page screenshot through the debugging port, and the screen. Only warns when it can't."""
    if not SHOTS:
        return
    os.makedirs(SHOTS, exist_ok=True)
    node = shutil.which("node")
    text = ""
    if node:
        r = subprocess.run([node, os.path.join(HERE, "scan_app_shot.mjs"), str(DEBUG_PORT),
                            os.path.join(SHOTS, name + "-page.png"), "zh-Hant", HINT], capture_output=True, text=True,
                           encoding="utf-8", timeout=120)
        if r.returncode:
            say("%s no page screenshot (%s): %s" % ("FAIL:" if REQUIRE_SHOT else "WARN  ", name, (r.stderr or r.stdout).strip()[-600:]))
            debug_port_report()
            if REQUIRE_SHOT:
                fail("the page could not be driven through the debugging port (is the app built with --features shot-test?)")
        else:
            seen = json.loads(r.stdout.strip().splitlines()[-1])
            text = seen["panelText"]
            open(os.path.join(SHOTS, name + "-list.txt"), "w", encoding="utf-8").write(text)
            say("ok     page screenshot %s-page.png" % name)
    else:
        say("WARN   no node: no page screenshot")
    if WIN:
        ps = ("Add-Type -AssemblyName System.Windows.Forms,System.Drawing;"
              "$b=[System.Windows.Forms.SystemInformation]::VirtualScreen;$m=New-Object System.Drawing.Bitmap $b.Width,$b.Height;"
              "$g=[System.Drawing.Graphics]::FromImage($m);$g.CopyFromScreen($b.Left,$b.Top,0,0,$m.Size);"
              "$m.Save('%s',[System.Drawing.Imaging.ImageFormat]::Png)" % os.path.join(SHOTS, name + "-screen.png"))
        r = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True)
        say("ok     screen screenshot %s-screen.png" % name if not r.returncode else "WARN   no screen screenshot: " + r.stderr[-200:])
    if expect is None or not text:
        if expect is not None and REQUIRE_SHOT:
            fail("the 資料夾 panel's 還沒整理 page could not be read")
        return
    if "打開一篇筆記" not in text:
        msg = "the 還沒整理 page did not open (the panel shows: %r)" % text[:200]
        if REQUIRE_SHOT:
            fail(msg)
        say("WARN   " + msg)
        return
    # what a person sees: the panel is on screen, and the hint is (or isn't, when it should be gone)
    if seen["panel"]:
        fail("the 還沒整理 page is not on screen (%s)" % seen["panel"])
    for s_, want in expect:
        shown = seen["hintFound"] and not seen["hintWhy"]
        if shown != want:
            msg = "the hint %r is %s (%s)" % (s_, "visible" if shown else "not visible", seen["hintWhy"] or "in the page")
            if REQUIRE_SHOT:
                fail(msg + "\npanel text:\n" + text[:600])
            say("WARN   " + msg)
            return
    say("ok     on screen in the app's window: 資料夾 > 筆記 > 還沒整理%s" % (", with the hint " + HINT if expect[0][1] else ", without the hint"))


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    tmp = tempfile.mkdtemp(prefix="lumen-scanapp-")
    uninstall = lt.install(tmp) if WIN else None
    data, vault = os.path.join(tmp, "data"), os.path.join(tmp, "vault")
    for d in (data, vault):
        os.makedirs(d)
    DATA[:] = [data]
    lt.LOGDIR[:] = [data]
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        atexit.register(lambda: shutil.copy(os.path.join(data, "desktop.log"), SHOTS) if os.path.exists(os.path.join(data, "desktop.log")) else None)
    uvs = glob.glob(os.path.join(os.path.dirname(lt.EXE), "uv" + (".exe" if WIN else "")))
    if not uvs:
        fail("no bundled uv next to " + lt.EXE)
    make_scans(vault, uvs[0])
    say("ok     made english.pdf and chinese.pdf in Attachments/ of " + vault)
    langs = installed_ocr() or set()
    zh_there = any(t.lower().startswith(("zh-tw", "zh-hant")) for t in langs)
    say("       Windows OCR languages: %s" % sorted(langs))
    with open(os.path.join(data, "settings.json"), "w") as f:
        json.dump({"vaults": [{"path": vault, "opened": time.time()}]}, f)
    with open(os.path.join(data, "connect_off.json"), "w") as f:
        json.dump(["jev"], f)                                   # Jev off, as a person who hasn't connected it
    env = dict(os.environ, LUMEN_APP_DIR=data, LUMEN_CLAUDE_PATHS="", PYTHONIOENCODING="utf-8",
               PATH=without_uv(os.environ.get("PATH", "")),
               LUMEN_TEST_DEBUG_PORT=str(DEBUG_PORT))     # (an app built with --features shot-test opens that port)
    for k in ("TYPESAFE_API_KEY", "LUMEN_UV", "LUMEN_NO_BACKGROUND", "ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "OPENAI_API_KEY"):
        env.pop(k, None)
    if os.path.exists(os.path.expanduser("~/.config/typesafe/api_key")):
        say("WARN   this computer has a Jev key; connect_off.json turns Jev off for this run")

    p, port = lt.open_app(env, lt.FIRST_START)
    PORT[:] = [port]
    say("ok  1. the app answers on port %d" % port)
    q = api("/api/queue")["pdfs"]
    unpicked = sorted(os.path.basename(f["path"]) for f in q.get("unpicked", []))
    if q["waiting"] != 0 or unpicked != ["chinese.pdf", "english.pdf"]:
        fail("before a pick the 2 scans should show in unpicked and nothing wait, got %r" % (q,))
    say("ok  2. /api/queue: the 2 PDFs are unpicked, nothing waits, converter tool %s" % ("already found (uv outside PATH too)" if q["tool"] else "not there yet"))
    time.sleep(12)                                                # the first tidy runs about 3 s after the vault opens: it must convert nothing
    q = api("/api/queue")["pdfs"]
    if notes(vault) or q["converting"] or q["waiting"] != 0 or len(q.get("unpicked", [])) != 2:
        fail("nothing was picked, yet something converted or changed: notes %s, %r" % (sorted(notes(vault)), q))
    say("ok     unpicked PDFs are left alone")
    picks = ["Attachments/english.pdf", "Attachments/chinese.pdf"]
    r = api("/api/pdf/setup", {"files": picks})                   # ticking both and pressing 「轉成筆記」
    if not r.get("ok") or sorted(r.get("picked", [])) != sorted(picks) or r.get("ignored"):
        fail("/api/pdf/setup should take both picks, answered %r" % (r,))
    say("ok     picked both: /api/pdf/setup -> %r" % (r,))
    q = wait_converted(p, vault, "the scans to be converted", 1500,
                       lambda q, n: q["waiting"] == 0 and not q["converting"] and q["setup"] == "idle" and q["tool"])
    uv = os.path.join(data, "bin", "uv" + (".exe" if WIN else ""))
    say("ok  3. converted by the app itself; its own uv %s" % ("at " + uv if os.path.exists(uv) else "not used (another uv was found)"))
    zh_missing = WIN and not zh_there
    n = notes(vault)
    if WIN:
        check_note(n, "english", EN_TEXT, "windows-ocr en-US" if zh_missing else None, "windows-ocr")
    else:
        check_note(n, "english", EN_TEXT, None, "apple-vision")
    if zh_missing:
        if "chinese" in n:
            fail("chinese.pdf was read although zh-Hant is missing")
        if q["ocr_missing"] != ["zh-Hant"] or q["no_ocr"]:
            fail("/api/queue pdfs: wanted ocr_missing == ['zh-Hant'], no_ocr false: %r" % (q,))
        if [os.path.basename(f) for f in q["failed"]] != ["chinese.pdf"]:
            fail("failed should be chinese.pdf only: %r" % (q["failed"],))
        say("ok  4. chinese.pdf not converted; /api/queue: ocr_missing == ['zh-Hant']")
        shoot("1-english-only", [(HINT, True)])
        if "--add-chinese" in ARGS:
            say("       installing Windows' Traditional Chinese text recognition ...")
            t0 = time.time()
            r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", CAPABILITY], capture_output=True,
                               text=True, timeout=2400)
            say("       Add-WindowsCapability: exit %s after %.0f s %s" % (r.returncode, time.time() - t0, (r.stdout + r.stderr).strip()[-300:]))
            if r.returncode:
                fail("could not add the Traditional Chinese recognizer")
            say("       OCR languages now: %s; nothing else is done, the retry is the app's own" % sorted(installed_ocr() or []))
            q = wait_converted(p, vault, "chinese.pdf to be tried again and converted", 300,
                               lambda q, n: "chinese" in n and q["waiting"] == 0 and not q["converting"])
            n = notes(vault)
            check_note(n, "english", EN_TEXT, "windows-ocr en-US", "windows-ocr")
            check_note(n, "chinese", ZH_TEXT, "windows-ocr zh-Hant+en-US", "windows-ocr")
            if q["ocr_missing"] or q["failed"] or q["no_ocr"]:
                fail("after the retry /api/queue pdfs should be clean: %r" % (q,))
            say("ok  5. retried by itself: chinese.pdf is a note, ocr_missing == []")
            shoot("2-chinese-added", [(HINT, False)])
    else:
        check_note(n, "chinese", ZH_TEXT, None, "windows-ocr" if WIN else "apple-vision")
        if q["ocr_missing"] or q["failed"]:
            fail("/api/queue pdfs should be clean: %r" % (q,))
        say("ok  4. both scans read; ocr_missing == []")
        shoot("1-both-read", [(HINT, False)])

    # no AI: nothing of Jev's or the wiki agent's work is on disk, no such process was seen
    for f in ("triage.json", "wiki", "jobs", "agent"):
        if os.path.exists(os.path.join(data, f)) or os.path.exists(os.path.join(vault, f)):
            fail("%s exists: something besides the conversion ran" % f)
    seen = "\n".join(sorted(SEEN))
    say("       child processes seen (%d kinds):\n         %s" % (len(SEEN), "\n         ".join(s[:150] for s in sorted(SEEN))))
    for bad in ("jev.py", "claude", "codex", "chatgpt"):
        if bad in seen.lower():
            fail("a %s process was seen: AI was called" % bad)
    if "wiki.py" not in seen or "status" not in seen:
        say("WARN   did not see wiki.py status (it may have ended between two samples)")
    say("ok     no AI: no jev.py or claude process, no triage.json or wiki/")

    kids = lt.descendants(p.pid)
    lt.close_window(p)
    lt.wait(lambda: p.poll() is not None, 30, "the app to quit")
    left = lt.still_running(kids, 15)
    if left:
        fail("still running after the app quit: " + lt.described(left))
    if "--keep" not in ARGS:
        if WIN:
            if os.path.isfile(uninstall):
                subprocess.run([uninstall, "/S"], timeout=300)
        else:
            subprocess.run(["mv", tmp, os.path.expanduser("~/.Trash/")], check=False)
    say("PASS")


if __name__ == "__main__":
    main()
