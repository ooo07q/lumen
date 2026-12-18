#!/usr/bin/env python3
"""An installed older Lumen updates to a newer one, on Windows (the counterpart of update_test.py, which is Mac only). Stdlib only.

  python src-tauri/scripts/update_test_windows.py

CI only (.github/workflows/update-windows.yml, a Windows runner): it installs and removes programs, and the relaunch
after an update starts Lumen with the person's own app data folder. It refuses to run when %APPDATA%\\Lumen exists
already, unless CI is set.

Builds two Lumens (this version and the next patch version) with `cargo tauri build --bundles nsis`, signed with a key
made just now (never the real update key), the update address set to a local web server standing in for GitHub and the
dialog answered for them (the `update-test` feature, which release builds never have). For each case the older one is
installed silently, per user, into the same folder with its setup .exe, and runs with an app data folder of its own
(LUMEN_APP_DIR) and an empty vault. Checks from outside, each case after its own install:
  a. "later" (LUMEN_UPDATE_ANSWER=no): nothing changes, Lumen goes on;
  b. a signature from another key is refused: nothing changes, Lumen goes on;
  c. "update now" (yes): the old Lumen and its server end within 20 s, the installer runs with /R, Lumen.exe is the new
     build, Lumen opens again (as the installer starts it: see below) with exactly one Lumen.exe, and the new server answers;
  d. "update now" when the page asks the user first (LUMEN_UPDATE_PAGE=ask-confirm, confirmed): the same;
  e. "update now", the page asks first and the user goes on (Lumen.exe --quit, which is not the update's own question): the
     update is dropped and nothing is installed or opened, and the next start offers it again;
  f. 「下次打開時更新」 (next): nothing changes while Lumen runs; quitting with `Lumen.exe --quit` (the taskbar menu's
     結束 Lumen) installs it, the installer gets no /R, nothing opens Lumen again, and the next open is the new build;
  every case ends with Lumen.exe --quit: no Lumen, server or child process is left and the port is free.
Which build is installed is told by Lumen.exe's SHA-256 (the version resource differs, so the files do), and the
installer's command line is read while it runs. Windows' installer ends the old Lumen itself and opens the new one with
/R: the process the installer starts (nsis_tauri_utils RunAsUser, through Explorer) does not inherit this test's
environment, so the new Lumen uses the default app data folder (%APPDATA%\\Lumen) and no LUMEN_UPDATE_ANSWER; the
test says which of the two folders it used. The first launch there downloads Python, unless the test has put a copy
there (it copies the one the first case downloaded).
"""
import ctypes
import hashlib
import http.server
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.dirname(HERE)
FIRST_START = int(os.environ.get("LAUNCHER_FIRST_START", 600))     # seconds: the first launch downloads Python
INSTALLER = re.compile(r"-installer\.exe$", re.I)                   # what the updater runs: <app>-<version>-installer.exe
START = time.time()

LOGDIRS = []                       # app data folders whose desktop.log is shown when a check fails
SEEN = []                          # installers seen running: {"key": (pid, born), "cmd": command line, "at": time}
SEED = []                          # a downloaded python folder, copied into the next app data folders
TMP = ""
EXE = ""


def say(text):
    print("[%4ds] %s" % (time.time() - START, text), flush=True)


# ---- processes ---------------------------------------------------------------------------------------------------

PS = r'''[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.Name)`t$($_.ExecutablePath)`t$(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() })`t$($_.CommandLine)" }'''


def parse(out):
    rows = []
    for line in out.splitlines():
        f = line.split("\t", 5)
        if len(f) == 6 and f[0].isdigit():
            rows.append({"pid": int(f[0]), "ppid": int(f[1] or 0), "name": f[2], "path": f[3],
                         "born": int(f[4] or 0), "cmd": f[5]})
    return rows


def procs():
    r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", PS], capture_output=True, timeout=180)
    return parse(r.stdout.decode("utf-8", "replace"))


def key(row):
    return (row["pid"], row["born"])


def alive(k):
    """Windows soon gives an ended process's pid to a new one: the same pid born at another time is another program."""
    return any(key(r) == k for r in procs())


def below(rows, root):
    """Every process under root (a row). A child that started before its "parent" belongs to the pid's earlier owner."""
    out, todo = [], [root]
    while todo:
        p = todo.pop()
        for r in rows:
            if r["ppid"] == p["pid"] and r["born"] >= p["born"] and r["pid"] != p["pid"] and key(r) not in map(key, out):
                out.append(r)
                todo.append(r)
    return out


def lumens():
    return [r for r in procs() if r["name"].lower() == "lumen.exe"]


def watch_installers():
    """Reads the command line of every installer the updater starts, while it runs (it lives a few seconds)."""
    while True:
        try:
            for r in procs():
                if INSTALLER.search(r["name"]) and key(r) not in [s["key"] for s in SEEN]:
                    SEEN.append({"key": key(r), "cmd": r["cmd"], "at": time.time()})
                    say("installer seen: " + r["cmd"])
        except Exception:                   # (a process list that failed once is read again)
            pass
        time.sleep(0.3)


def installers_since(mark):
    return SEEN[mark:]


def installer_running():
    return [r for r in procs() if INSTALLER.search(r["name"])]


# ---- helpers -----------------------------------------------------------------------------------------------------

def log_of(data):
    try:
        return open(os.path.join(data, "desktop.log"), encoding="utf-8", errors="replace").read()
    except OSError:
        return ""


def fail(msg, data=None):
    print("FAIL: " + msg, flush=True)
    for d in ([data] if data else []) + [x for x in LOGDIRS if x != data]:
        lines = log_of(d).splitlines()[-25:]
        if lines:
            print("desktop.log of %s (last lines):\n  %s" % (d, "\n  ".join(lines)), flush=True)
    try:
        print("Lumen and installer processes: %s" % [(r["pid"], r["name"], r["cmd"][:160]) for r in procs()
                                                      if r["name"].lower() == "lumen.exe" or INSTALLER.search(r["name"])], flush=True)
    except Exception:
        pass
    cleanup()
    sys.exit(1)


def wait(cond, secs, what, data=None, every=1.0):
    end = time.time() + secs
    while time.time() < end:
        v = cond()
        if v:
            return v
        time.sleep(every)
    fail("timed out waiting for " + what, data)


def saved_port(data):
    try:
        return int(open(os.path.join(data, "port")).read().strip())
    except (OSError, ValueError):
        return None


def listening(port):
    with socket.socket() as s:
        s.settimeout(1)
        return s.connect_ex(("127.0.0.1", port)) == 0


def answers(port):
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/" % port, timeout=2) as r:
            return r.status == 200
    except OSError:
        return False


def sha(path):
    try:
        h = hashlib.sha256()
        with open(path, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                h.update(chunk)
        return h.hexdigest()
    except OSError:
        return None


def long_path(p):
    buf = ctypes.create_unicode_buffer(1024)
    n = ctypes.windll.kernel32.GetLongPathNameW(p, buf, 1024)
    return buf.value if 0 < n < 1024 else p


def cleanup():
    """Whatever of this test is left: only what runs from its own folder (the installed Lumen and what it started)."""
    if not TMP:
        return
    root = long_path(TMP).lower()
    try:
        for r in procs():
            if r["path"].lower().startswith(root):
                subprocess.run(["taskkill", "/T", "/F", "/PID", str(r["pid"])], capture_output=True)
    except Exception:
        pass


# ---- the cases' pieces ---------------------------------------------------------------------------------------------

def seed_python(data):
    """A python folder an earlier case downloaded, so each app data folder doesn't download it again."""
    if SEED and not os.path.isdir(os.path.join(data, "python")):
        try:
            shutil.copytree(SEED[0], os.path.join(data, "python"))
        except OSError as e:
            say("(could not copy python into %s: %s; it is downloaded there)" % (data, e))


def new_data(name):
    d = os.path.join(TMP, "data-" + name)
    vault = os.path.join(TMP, "vault-" + name)
    os.makedirs(d)
    os.makedirs(vault)
    json.dump({"vaults": [{"path": vault, "opened": time.time()}]}, open(os.path.join(d, "settings.json"), "w"))
    seed_python(d)
    LOGDIRS.append(d)
    return d


class Running:
    def __init__(self, data, port, row, kids):
        self.data, self.port, self.key, self.kids = data, port, key(row), kids


def start(data, answer, page=None):
    """Opens the installed Lumen with its own app data folder and the dialog's answer given."""
    env = dict(os.environ, LUMEN_APP_DIR=data, LUMEN_UPDATE_ANSWER=answer)
    if page:
        env["LUMEN_UPDATE_PAGE"] = page
    p = subprocess.Popen([EXE], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    port = wait(lambda: saved_port(data), FIRST_START, "the saved port", data)
    wait(lambda: answers(port), FIRST_START, "the server on port %d" % port, data)
    if not SEED and os.path.isdir(os.path.join(data, "python")):
        SEED.append(os.path.join(data, "python"))
    rows = procs()
    me = next((r for r in rows if r["pid"] == p.pid), None)
    if not me:
        fail("Lumen.exe (pid %d) is not running after it answered" % p.pid, data)
    kids = below(rows, me)
    if not kids:
        fail("no server process under Lumen", data)
    return Running(data, port, me, kids)


def gone(rows_or_keys, secs, what, data=None):
    ks = [k if isinstance(k, tuple) else key(k) for k in rows_or_keys]
    wait(lambda: not any(key(r) in ks for r in procs()), secs, what, data)


def quit_lumen(run, label):
    """Lumen.exe --quit (the taskbar menu's 結束 Lumen, passed to the Lumen already open): it ends, and no server or child
    process is left and the port is free."""
    subprocess.run([EXE, "--quit"], capture_output=True, timeout=60)
    gone([run.key], 30, "Lumen to quit", run.data)
    gone(run.kids, 15, "the server and child processes to end", run.data)
    wait(lambda: not listening(run.port), 15, "port %d to be free" % run.port, run.data)
    say("ok     %s: Lumen quit, no server or child process is left, port %d is free" % (label, run.port))


def no_lumen_for(secs, what, data=None):
    end = time.time() + secs
    while time.time() < end:
        left = lumens()
        if left:
            fail("%s: Lumen.exe runs (%s)" % (what, [r["pid"] for r in left]), data)
        time.sleep(2)


def main():
    global TMP, EXE
    sys.stdout.reconfigure(encoding="utf-8")
    if os.name != "nt":
        sys.exit("update_test_windows.py runs on Windows only (CI)")
    default_data = os.path.join(os.environ["APPDATA"], "Lumen")
    if os.path.exists(default_data) and not os.environ.get("CI"):
        sys.exit("%s exists: a Lumen the installer opens after an update would use it; run this on a CI runner" % default_data)
    TMP = tempfile.mkdtemp(prefix="lumen-update-")
    say("working in " + TMP)
    conf = json.load(open(os.path.join(SRC, "tauri.conf.json"), encoding="utf-8"))
    old_v = conf["version"]
    major, minor, patch = map(int, old_v.split("."))
    new_v = "%d.%d.%d" % (major, minor, patch + 1)

    # a key made just now, another one for the wrong signature, and the server's address
    keyf, other = os.path.join(TMP, "test.key"), os.path.join(TMP, "other.key")
    for k in (keyf, other):
        subprocess.run(["cargo", "tauri", "signer", "generate", "--ci", "-w", k, "-p", "test"], check=True,
                       capture_output=True, cwd=SRC)
    pub = open(keyf + ".pub").read().strip()
    serve = os.path.join(TMP, "serve")
    os.makedirs(serve)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=serve, **k)

        def log_message(self, fmt, *args):
            pass

    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
    base = "http://127.0.0.1:%d" % httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    def build(version, where):
        overlay = os.path.join(TMP, "overlay-%s.json" % version)
        json.dump({"version": version, "bundle": {"createUpdaterArtifacts": True},
                   "plugins": {"updater": {"pubkey": pub, "endpoints": [base + "/latest.json"],
                                           "dangerousInsecureTransportProtocol": True}}}, open(overlay, "w"))
        env = dict(os.environ, TAURI_SIGNING_PRIVATE_KEY=keyf, TAURI_SIGNING_PRIVATE_KEY_PASSWORD="test")
        say("building %s ..." % version)
        r = subprocess.run(["cargo", "tauri", "build", "--bundles", "nsis", "--features", "update-test", "--config", overlay],
                           cwd=SRC, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode:
            fail("the build of %s failed:\n%s" % (version, (r.stdout + r.stderr)[-4000:]))
        rel = os.path.join(SRC, "target", "release")
        setup = os.path.join(rel, "bundle", "nsis", "Lumen_%s_x64-setup.exe" % version)
        for f in (setup, setup + ".sig", os.path.join(rel, "Lumen.exe")):
            if not os.path.isfile(f):
                fail("the build of %s made no %s" % (version, f))
        os.makedirs(where)
        out = {"setup": os.path.join(where, "setup.exe"), "sig": open(setup + ".sig").read().strip(), "sha": None}
        shutil.copy(setup, out["setup"])
        return out

    old = build(old_v, os.path.join(TMP, "old"))
    new = build(new_v, os.path.join(TMP, "new"))
    say("ok     built %s and %s" % (old_v, new_v))
    shutil.copy(new["setup"], os.path.join(serve, "Lumen-setup.exe"))
    # a signature made with another key, over the same file
    env = {k: v for k, v in os.environ.items() if not k.startswith("TAURI_SIGNING")}
    r = subprocess.run(["cargo", "tauri", "signer", "sign", "-f", other, "-p", "test", os.path.join(serve, "Lumen-setup.exe")],
                       cwd=SRC, env=env, capture_output=True, text=True)
    if r.returncode:
        fail("signing with the other key failed: " + r.stderr)
    sig_other = open(os.path.join(serve, "Lumen-setup.exe.sig")).read().strip()
    os.remove(os.path.join(serve, "Lumen-setup.exe.sig"))
    if sig_other == new["sig"]:
        fail("the two keys made the same signature?")

    def publish(sig, version=new_v):
        json.dump({"version": version, "notes": "", "pub_date": "2026-01-01T00:00:00Z",
                   "platforms": {"windows-x86_64": {"signature": sig, "url": base + "/Lumen-setup.exe"}}},
                  open(os.path.join(serve, "latest.json"), "w"))

    folder = os.path.join(TMP, "inst", "Lumen")
    EXE = os.path.join(folder, "Lumen.exe")

    def install(build_, label):
        """The setup .exe, silently, per user, into the same folder every time (over the one before). Which build is
        installed is told by Lumen.exe's SHA-256, as the first install of each setup showed it (the file the bundler
        packs is not byte for byte the one in target/release)."""
        r = subprocess.run([build_["setup"], "/S", "/D=" + folder], timeout=300)      # (/D must come last, unquoted)
        if r.returncode or not os.path.isfile(EXE):
            fail("the installer did not install %s (exit %s)" % (label, r.returncode))
        if build_["sha"] is None:
            build_["sha"] = sha(EXE)
            v = subprocess.run(["powershell", "-NoProfile", "-Command", "(Get-Item '%s').VersionInfo.ProductVersion" % EXE],
                               capture_output=True, text=True).stdout.strip()
            say("       %s installed: Lumen.exe %s, version resource %s" % (label, build_["sha"][:12], v))
        elif sha(EXE) != build_["sha"]:
            fail("the installer did not install %s over the one before (Lumen.exe is %s)" % (label, sha(EXE)[:12]))

    threading.Thread(target=watch_installers, daemon=True).start()
    say("explorer.exe runs: %s" % bool([r for r in procs() if r["name"].lower() == "explorer.exe"]))

    try:
        publish(new["sig"])
        install(new, new_v)
        install(old, old_v)
        if old["sha"] == new["sha"]:
            fail("the two installers put the same Lumen.exe")
        say("ok     %s and %s install, into %s; their Lumen.exe differ" % (old_v, new_v, folder))

        # a. "later"
        mark = len(SEEN)
        data = new_data("later")
        run = start(data, "no")
        wait(lambda: "update: not now" in log_of(data), 90, "the old Lumen to say 'not now'", data)
        time.sleep(5)
        if sha(EXE) != old["sha"] or not alive(run.key) or installers_since(mark):
            fail("answering 'later' changed something", data)
        say("ok  a. 'later': %s still runs, nothing was installed" % old_v)
        quit_lumen(run, "a")

        # b. a signature that is not from the key
        publish(sig_other)
        data = new_data("badsig")
        run = start(data, "yes")
        wait(lambda: "update: the download failed" in log_of(data) or "update: no answer" in log_of(data), 90,
             "the refusal", data)
        time.sleep(5)
        if sha(EXE) != old["sha"] or not alive(run.key) or installers_since(mark):
            fail("a wrongly signed update changed something", data)
        say("ok  b. a signature from another key is refused: %s still runs" % old_v)
        quit_lumen(run, "b")
        publish(new["sig"])

        def updates(label, name, page):
            """Update now: the old Lumen ends, the installer opens the new one."""
            install(old, old_v)
            mark = len(SEEN)
            data = new_data(name)
            before = {d: len(log_of(d)) for d in (data, default_data)}
            os.makedirs(default_data, exist_ok=True)           # (the installer's /R opens Lumen there: see the top)
            seed_python(default_data)
            if default_data not in LOGDIRS:
                LOGDIRS.append(default_data)
            run = start(data, "yes", page)
            wait(lambda: "update: downloaded; asking before quitting" in log_of(data), 120, "the download", data)
            t0 = time.time()
            gone([run.key], 20, "the old Lumen to end (within 20 s of the download)", data)
            say("ok     the old Lumen ended %.0f s after the download" % (time.time() - t0))
            gone(run.kids, 10, "the old server to end", data)
            if "update: installing %s" % new_v not in log_of(data):
                fail("desktop.log has no 'update: installing %s' (the old Lumen did not get to the installer)" % new_v, data)
            wait(lambda: sha(EXE) == new["sha"], 240, "Lumen.exe to be the new build", data)
            say("ok  %s. Lumen.exe is the %s build now (was %s)" % (label, new_v, old_v))
            seen = installers_since(mark)
            args = seen[0]["cmd"].split() if seen else []
            if seen and ("/UPDATE" not in args or "/R" not in args):
                fail("the installer ran without /UPDATE or /R: %s" % seen[0]["cmd"], data)
            say("ok     the installer ran: %s" % (seen[0]["cmd"] if seen else "(not seen running; too quick)"))
            # the installer opens the new Lumen (/R); how it was started tells whose environment it has
            newp = wait(lambda: lumens(), 180, "Lumen to open again (the installer's /R)", data)
            where = wait(lambda: next((d for d in (data, default_data)
                                        if "update: Lumen is up to date" in log_of(d)[before.get(d, 0):]), None),
                         FIRST_START, "the new Lumen to say 'up to date' in desktop.log", data)
            port2 = wait(lambda: saved_port(where), 60, "the new Lumen's port", data)
            wait(lambda: answers(port2), FIRST_START, "the new server on port %d" % port2, data)
            say("ok     Lumen opened again as %s, its server answers on port %d; it used %s (%s)" % (
                new_v, port2, "the test's own app data folder" if where == data else "the default app data folder",
                where))
            if sha(EXE) != new["sha"]:
                fail("Lumen.exe changed again", data)
            time.sleep(5)
            now = lumens()
            if len(now) != 1:
                fail("not exactly one Lumen.exe after the update: %s" % [(r["pid"], r["path"]) for r in now], data)
            rows = procs()
            kids2 = below(rows, next(r for r in rows if key(r) == key(now[0])))
            if not kids2:
                fail("no server process under the new Lumen", where)
            say("ok     exactly one Lumen.exe runs after the update")
            run2 = Running(where, port2, now[0], kids2)
            quit_lumen(run2, label)

        # c. "update now"; d. the page asks first and the user confirms
        updates("c", "now", None)
        updates("d", "askconfirm", "ask-confirm")

        # e. "update now", the page asks first and the user goes on: nothing is installed later
        install(old, old_v)
        mark = len(SEEN)
        data = new_data("cancel")
        run = start(data, "yes", "ask")
        wait(lambda: "update: downloaded; asking before quitting" in log_of(data), 120, "the update to wait for the answer", data)
        time.sleep(3)
        if sha(EXE) != old["sha"] or not alive(run.key):
            fail("an update that waits for the answer changed something", data)
        quit_lumen(run, "e")                  # not the update's own question: the user went on, and later quits
        time.sleep(5)
        text = log_of(data)
        if "update: dropped" not in text or "update: installing" in text or sha(EXE) != old["sha"] or installers_since(mark):
            fail("a cancelled update was installed", data)
        no_lumen_for(10, "after the cancelled update", data)
        say("ok  e. cancelled: the update was dropped, %s stays, Lumen did not open again" % old_v)
        mark_log = len(log_of(data))
        run = start(data, "no")
        wait(lambda: "update: not now" in log_of(data)[mark_log:], 90, "the update to be found again", data)
        quit_lumen(run, "e, the next start")
        say("ok     asked again at the next start")

        # f. 「下次打開時更新」
        install(old, old_v)
        mark = len(SEEN)
        data = new_data("next")
        before = {d: len(log_of(d)) for d in (data, default_data)}
        run = start(data, "next")
        wait(lambda: "update: downloaded; installs when Lumen quits" in log_of(data), 120, "the update to wait for a quit", data)
        time.sleep(5)
        if sha(EXE) != old["sha"] or not alive(run.key) or installers_since(mark):
            fail("下次打開時更新 changed something while Lumen ran", data)
        say("ok     while Lumen runs nothing changes: %s, no installer" % old_v)
        subprocess.run([EXE, "--quit"], capture_output=True, timeout=60)
        gone([run.key], 30, "Lumen to quit", data)
        gone(run.kids, 15, "the server and child processes to end", data)
        wait(lambda: not listening(run.port), 15, "the port to be free", data)
        if "update: installing %s" % new_v not in log_of(data):
            fail("desktop.log has no 'update: installing %s' after the quit" % new_v, data)
        wait(lambda: sha(EXE) == new["sha"], 240, "Lumen.exe to be the new build", data)
        wait(lambda: not installer_running(), 240, "the installer to end", data)
        seen = installers_since(mark)
        if not seen:
            say("       (the installer was not seen running; its command line is not checked)")
        elif "/UPDATE" not in seen[0]["cmd"].split() or "/R" in seen[0]["cmd"].split() or "/ARGS" in seen[0]["cmd"].split():
            fail("the installer of 下次打開時更新 must run with /UPDATE and without /R: %s" % seen[0]["cmd"], data)
        else:
            say("ok     the installer ran: %s" % seen[0]["cmd"])
        no_lumen_for(20, "下次打開時更新 opened Lumen again", data)
        for d in (data, default_data):
            if "update: Lumen is up to date" in log_of(d)[before.get(d, 0):]:
                fail("a new Lumen started after 下次打開時更新 (%s)" % d, data)
        say("ok  f. 下次打開時更新: installed when Lumen quit (%s), not opened again" % new_v)
        mark_log = len(log_of(data))
        run = start(data, "no")
        wait(lambda: "update: Lumen is up to date" in log_of(data)[mark_log:], 90, "the new Lumen to say 'up to date'", data)
        if sha(EXE) != new["sha"]:
            fail("the next open is not the new build", data)
        say("ok     the next open is the %s build (desktop.log: up to date)" % new_v)
        quit_lumen(run, "f")

        say("PASS")
    finally:
        cleanup()
        httpd.shutdown()
        left = [r["pid"] for r in lumens()]
        say("Lumen from the test still running: %s" % (left or "none"))
        uninstall = os.path.join(folder, "uninstall.exe")
        if os.path.isfile(uninstall):
            subprocess.run([uninstall, "/S"], timeout=300)


if __name__ == "__main__":
    main()
