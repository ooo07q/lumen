#!/usr/bin/env python3
"""An installed older Lumen updates to a newer one (ticket #12). Mac only (Windows: the installer takes over; not run). Stdlib only.

  python3 src-tauri/scripts/update_test.py [--keep]

Builds two Lumens, signed with a self-signed certificate made just now, that differ in version (this one, and the next patch version) with `cargo tauri build`, signed with a
key made just now (never the real update key), the update address set to a local web server and the dialog answered
for them (the `update-test` feature, which release builds never have). Then it checks from outside:
  1. the older one answers "later" (LUMEN_UPDATE_ANSWER=no): nothing changes, the server goes on;
  2. the older one answers "update": the downloaded file is checked against the test key, the server of the old Lumen
     stops first (no process of it is left), Lumen.app is replaced, Lumen opens again as the new version (it says
     "up to date" in desktop.log) and its server answers on the same port;
  3. a bad signature (latest.json holds another key's signature) leaves the old Lumen as it was;
  3b. both versions have the same designated requirement, tied to the certificate and not to a cdhash (so the system's
     folder permissions stay with the app across updates), and `codesign --verify --deep --strict` passes for both and
     for the app after the update;
  5. when the page asks the user first (answered for it: LUMEN_UPDATE_PAGE) and the user confirms, the same happens;
  6. when the user cancels and goes on, nothing is installed, now or later, and the update is offered again at the
     next start;
  4. when the new Lumen quits, no server or child process is left and the port is free;
  2 and 5 also check that the old Lumen has ended within 5 s of the install and that exactly one Lumen runs afterwards
     (before 0.4.3 the old one could stay beside the new one: two Lumens in the Dock); 5 runs in front, as a person's
     Lumen does (LUMEN_UPDATE_FRONT: no -g), the others in the background;
  7. 「下次打開時更新」 (LUMEN_UPDATE_ANSWER=next): nothing changes while Lumen runs; quitting installs the new version
     without opening it, and the next open is the new version;
  8. an older Lumen left running beside a new one (its server already stopped, as 0.4.2's update could leave it) is
     ended by the new one, and not the other way round: the newer one is the one left.
The first run downloads Python into a fresh app data folder, so it needs the network. It leaves the release build of
src-tauri/target as the last build here (the next `cargo tauri build` replaces it).
"""
import atexit
import glob
import http.server
import json
import os
import platform
import plistlib
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.dirname(HERE)
if sys.platform != "darwin":
    sys.exit("update_test.py runs on a Mac only")
KEEP = "--keep" in sys.argv


def fail(msg, data=None):
    if data:
        try:
            print("desktop.log (last lines):\n  " + "\n  ".join(open(os.path.join(data, "desktop.log"), encoding="utf-8").read().splitlines()[-20:]))
        except OSError:
            pass
    print("FAIL: " + msg)
    sys.exit(1)


def wait(cond, secs, what, data=None):
    end = time.time() + secs
    while time.time() < end:
        v = cond()
        if v:
            return v
        time.sleep(0.5)
    fail("timed out waiting for " + what, data)


def processes():
    rows = subprocess.run(["ps", "-A", "-o", "pid=", "-o", "ppid=", "-o", "command="], capture_output=True, text=True).stdout
    out = {}
    for r in rows.splitlines():
        m = re.match(r"\s*(\d+)\s+(\d+)\s+(.*)", r)
        if m:
            out[int(m.group(1))] = (int(m.group(2)), m.group(3))
    return out


def below(pid):
    ps, found, todo = processes(), [], [pid]
    while todo:
        p = todo.pop()
        for k, (pp, _) in ps.items():
            if pp == p:
                found.append(k)
                todo.append(k)
    return found


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def version_of(app):
    return plistlib.load(open(os.path.join(app, "Contents", "Info.plist"), "rb"))["CFBundleShortVersionString"]


def listening(port):
    with socket.socket() as s:
        s.settimeout(1)
        return s.connect_ex(("127.0.0.1", port)) == 0


def log_of(data):
    try:
        return open(os.path.join(data, "desktop.log"), encoding="utf-8", errors="replace").read()
    except OSError:
        return ""


def lumen_pids(app):
    exe = os.path.join(os.path.realpath(app), "Contents", "MacOS", "Lumen")
    return [p for p, (_, cmd) in processes().items() if cmd.split(" ")[0] == exe or cmd.startswith(exe)]


def main():
    tmp = tempfile.mkdtemp(prefix="lumen-update-")
    print("working in " + tmp)
    conf = json.load(open(os.path.join(SRC, "tauri.conf.json"), encoding="utf-8"))
    old_v = conf["version"]
    major, minor, patch = map(int, old_v.split("."))
    new_v = "%d.%d.%d" % (major, minor, patch + 1)

    # a key made just now, and the server's address
    key = os.path.join(tmp, "test.key")
    subprocess.run(["cargo", "tauri", "signer", "generate", "--ci", "-w", key, "-p", "test"], check=True, capture_output=True, cwd=SRC)
    other = os.path.join(tmp, "other.key")
    subprocess.run(["cargo", "tauri", "signer", "generate", "--ci", "-w", other, "-p", "test"], check=True, capture_output=True, cwd=SRC)
    pub = open(key + ".pub").read().strip()
    serve = os.path.join(tmp, "serve")
    os.makedirs(serve)

    # a self-signed code signing certificate made just now, in a keychain of its own (the person's keychains are not
    # touched; the search list is put back at the end), the way the release workflow signs with the real one
    name = "Lumen Test Signing"
    cnf = os.path.join(tmp, "cert.cnf")
    open(cnf, "w").write("[req]\ndistinguished_name=dn\nx509_extensions=v3\nprompt=no\n[dn]\nCN=%s\n[v3]\n"
                         "basicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature\n"
                         "extendedKeyUsage=critical,codeSigning\n" % name)
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", os.path.join(tmp, "c.key"),
                    "-out", os.path.join(tmp, "c.pem"), "-days", "30", "-config", cnf], check=True, capture_output=True)
    subprocess.run(["openssl", "pkcs12", "-export", "-inkey", os.path.join(tmp, "c.key"), "-in", os.path.join(tmp, "c.pem"),
                    "-out", os.path.join(tmp, "c.p12"), "-passout", "env:P12_PW"], check=True, capture_output=True,
                   env=dict(os.environ, P12_PW="test"))
    keychain = os.path.join(tmp, "signing.keychain-db")
    kc_sh = os.path.join(HERE, "mac_keychain.sh")
    subprocess.run(["bash", kc_sh, "setup", os.path.join(tmp, "c.p12"), keychain], check=True, capture_output=True,
                   env=dict(os.environ, CERT_PASSWORD="test"))
    atexit.register(lambda: subprocess.run(["bash", kc_sh, "teardown", keychain], capture_output=True))

    def requirement(app):
        out = subprocess.run(["codesign", "-d", "-r-", app], capture_output=True, text=True)
        return [l for l in (out.stdout + out.stderr).splitlines() if l.startswith("designated =>")]

    def verify(app, what):
        r = subprocess.run(["codesign", "--verify", "--deep", "--strict", app], capture_output=True, text=True)
        if r.returncode:
            fail("%s: the signature is not valid: %s" % (what, r.stderr.strip()))

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=serve, **k)

        def log_message(self, fmt, *args):
            asked.append(self.path)

    asked = []
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
    base = "http://127.0.0.1:%d" % httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    def build(version, where):
        overlay = os.path.join(tmp, "overlay-%s.json" % version)
        json.dump({"version": version, "bundle": {"createUpdaterArtifacts": True},
                   "plugins": {"updater": {"pubkey": pub, "endpoints": [base + "/latest.json"],
                                           "dangerousInsecureTransportProtocol": True}}}, open(overlay, "w"))
        env = dict(os.environ, TAURI_SIGNING_PRIVATE_KEY=key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD="test",
                   APPLE_SIGNING_IDENTITY=name)
        print("building %s ..." % version, flush=True)
        r = subprocess.run(["cargo", "tauri", "build", "--bundles", "app", "--features", "update-test", "--config", overlay],
                           cwd=SRC, env=env, capture_output=True, text=True)
        if r.returncode:
            fail("the build of %s failed:\n%s" % (version, (r.stdout + r.stderr)[-3000:]))
        bundle = os.path.join(SRC, "target", "release", "bundle", "macos")
        shutil.copytree(os.path.join(bundle, "Lumen.app"), os.path.join(where, "Lumen.app"), symlinks=True)
        for f in ("Lumen.app.tar.gz", "Lumen.app.tar.gz.sig"):
            shutil.copy(os.path.join(bundle, f), os.path.join(where, f))

    olddir, newdir = os.path.join(tmp, "old"), os.path.join(tmp, "new")
    os.makedirs(olddir)
    os.makedirs(newdir)
    build(old_v, olddir)
    build(new_v, newdir)
    ra, rb = requirement(os.path.join(olddir, "Lumen.app")), requirement(os.path.join(newdir, "Lumen.app"))
    if not ra or ra != rb or "cdhash" in ra[0].lower() or "certificate leaf" not in ra[0]:
        fail("the two versions must have the same requirement, tied to the certificate and not to a cdhash: %s / %s" % (ra, rb))
    verify(os.path.join(olddir, "Lumen.app"), old_v)
    verify(os.path.join(newdir, "Lumen.app"), new_v)
    print("ok     both versions: %s, and the signature is valid" % ra[0])
    shutil.copy(os.path.join(newdir, "Lumen.app.tar.gz"), os.path.join(serve, "Lumen.app.tar.gz"))
    sig_new = open(os.path.join(newdir, "Lumen.app.tar.gz.sig")).read().strip()
    # a signature made with another key, over the same file
    env = {k: v for k, v in os.environ.items() if not k.startswith("TAURI_SIGNING")}
    r = subprocess.run(["cargo", "tauri", "signer", "sign", "-f", other, "-p", "test", os.path.join(serve, "Lumen.app.tar.gz")],
                       cwd=SRC, env=env, capture_output=True, text=True)
    if r.returncode:
        fail("signing with the other key failed: " + r.stderr)
    sig_other = open(os.path.join(serve, "Lumen.app.tar.gz.sig")).read().strip()
    os.remove(os.path.join(serve, "Lumen.app.tar.gz.sig"))
    if sig_other == sig_new:
        fail("the two keys made the same signature?")
    arch = "aarch64" if platform.machine() == "arm64" else "x86_64"

    def publish(sig, version=new_v):
        json.dump({"version": version, "notes": "", "pub_date": "2026-01-01T00:00:00Z",
                   "platforms": {"darwin-" + arch: {"signature": sig, "url": base + "/Lumen.app.tar.gz"}}},
                  open(os.path.join(serve, "latest.json"), "w"))

    installed = os.path.join(tmp, "installed")
    os.makedirs(installed)
    app = os.path.join(installed, "Lumen.app")
    shutil.copytree(os.path.join(olddir, "Lumen.app"), app, symlinks=True)
    exe = os.path.join(app, "Contents", "MacOS", "Lumen")
    data, vault = os.path.join(tmp, "data"), os.path.join(tmp, "vault")
    os.makedirs(data)
    os.makedirs(vault)
    json.dump({"vaults": [{"path": vault, "opened": time.time()}]}, open(os.path.join(data, "settings.json"), "w"))
    if version_of(app) != old_v:
        fail("the installed app is not %s" % old_v)

    def open_app(answer, page=None, front=False):
        """Opens the installed Lumen through LaunchServices, in the background (-g; front: in front, as a person opens it),
        with no window state to restore, and with this test's own app data folder and vault: nothing of the person's is
        read or written."""
        before = set(lumen_pids(app))
        subprocess.run(["open", "-n"] + ([] if front else ["-g"]) + [app, "--env", "LUMEN_APP_DIR=" + data, "--env", "LUMEN_UPDATE_ANSWER=" + answer]
                       + (["--env", "LUMEN_UPDATE_PAGE=" + page] if page else []) + (["--env", "LUMEN_UPDATE_FRONT=1"] if front else [])
                       + ["--args", "-ApplePersistenceIgnoreState", "YES"], check=True)
        pid = wait(lambda: [q for q in lumen_pids(app) if q not in before], 30, "the app to start", data)[0]
        port = wait(lambda: int(open(os.path.join(data, "port")).read().strip()) if os.path.exists(os.path.join(data, "port")) else None,
                    900, "the saved port", data)
        wait(lambda: urllib.request.urlopen("http://127.0.0.1:%d/" % port, timeout=2).status == 200 if listening(port) else False,
             900, "the server", data)
        return pid, port

    def quit_app(pid, port):
        os.kill(pid, signal.SIGTERM)
        wait(lambda: not alive(pid), 30, "the app to quit", data)
        wait(lambda: not listening(port), 10, "the port to be free", data)

    def crashes():
        return set(glob.glob(os.path.expanduser("~/Library/Logs/DiagnosticReports/Lumen-*.ips")))

    reports = crashes()

    try:
        # 1. "later"
        publish(sig_new)
        pid, port = open_app("no")
        wait(lambda: "update: not now" in log_of(data), 60, "the old Lumen to say 'not now'", data)
        if version_of(app) != old_v or not alive(pid):
            fail("answering 'later' changed something", data)
        print("ok  1. 'later': %s still runs, nothing was installed" % old_v)
        quit_app(pid, port)

        # 3 (before the real one). a signature that is not from the key
        publish(sig_other)
        pid, port = open_app("yes")
        wait(lambda: "update: no answer" in log_of(data) or "update: the download failed" in log_of(data), 60, "the refusal", data)
        time.sleep(3)
        if version_of(app) != old_v or not alive(pid) or not listening(port):
            fail("a wrongly signed update changed something", data)
        print("ok  3. a signature from another key is refused: %s still runs" % old_v)
        quit_app(pid, port)

        installs = [0]

        def fresh_install():
            """The older Lumen again, in a folder of its own (nothing is deleted)."""
            nonlocal app
            installs[0] += 1
            d = os.path.join(tmp, "installed-%d" % installs[0])
            os.makedirs(d)
            app = os.path.join(d, "Lumen.app")
            shutil.copytree(os.path.join(olddir, "Lumen.app"), app, symlinks=True)

        def updates(label, page, front=False):
            """The update goes through: `page` is what the page answers to the quit question (None: nothing to ask)."""
            fresh_install()
            mark = len(log_of(data))
            old_pid, port = open_app("yes", page, front)
            kids = below(old_pid)
            if not kids:
                fail("no server process under the old Lumen", data)
            wait(lambda: "update: installed %s" % new_v in log_of(data)[mark:], 120, "the install", data)
            wait(lambda: version_of(app) == new_v, 30, "Lumen.app to be the new version", data)
            print("ok  %s. Lumen.app is %s now (was %s)" % (label, new_v, old_v))
            verify(app, "the updated Lumen.app")
            if requirement(app) != ra:
                fail("the updated app's requirement changed: %s" % requirement(app))
            print("ok     the signature of the updated app is valid and its requirement is the same")
            wait(lambda: not alive(old_pid), 5, "the old Lumen to end (within 5 s of the install)", data)
            left = [k for k in kids if alive(k)]
            if left:
                fail("the old Lumen left processes behind: %s" % left, data)
            print("ok     the old Lumen and its server are gone")
            newp = wait(lambda: [q for q in lumen_pids(app) if q != old_pid], 60, "Lumen to open again", data)
            wait(lambda: "update: Lumen is up to date" in log_of(data)[mark:], 90, "the new Lumen to say 'up to date'", data)
            port2 = int(open(os.path.join(data, "port")).read().strip())
            wait(lambda: urllib.request.urlopen("http://127.0.0.1:%d/" % port2, timeout=2).status == 200 if listening(port2) else False,
                 600, "the new server", data)
            print("ok     Lumen opened again as %s (desktop.log: up to date), its server answers on port %d" % (new_v, port2))
            pid = newp[0]
            time.sleep(3)
            if lumen_pids(app) != [pid]:
                fail("not exactly one Lumen after the update: %s" % lumen_pids(app), data)
            print("ok     exactly one Lumen runs after the update" + (" (in front)" if front else ""))
            kids2 = below(pid)
            os.kill(pid, signal.SIGTERM)
            wait(lambda: not alive(pid), 30, "the new Lumen to quit", data)
            wait(lambda: not listening(port2), 10, "the port to be free", data)
            time.sleep(1)
            if [k for k in kids2 if alive(k)]:
                fail("the new Lumen left processes behind", data)
            print("ok     after quitting, no server or child process is left and the port is free")

        # 2. "update", the page has nothing to ask
        publish(sig_new)
        updates("2", None)
        # 5. "update", the page asks first and the user confirms: the same, installed and opened again; in front
        updates("5", "ask-confirm", front=True)

        # 7. 「下次打開時更新」: installed when Lumen quits, not opened again; the next open is the new version
        fresh_install()
        mark = len(log_of(data))
        pid, port = open_app("next")
        wait(lambda: "update: downloaded; installs when Lumen quits" in log_of(data)[mark:], 60, "the update to wait for a quit", data)
        time.sleep(3)
        if version_of(app) != old_v or not alive(pid):
            fail("下次打開時更新 changed something while Lumen ran", data)
        quit_app(pid, port)
        wait(lambda: "update: installed %s; it opens the next time" % new_v in log_of(data)[mark:], 60, "the install at quitting", data)
        wait(lambda: version_of(app) == new_v, 30, "Lumen.app to be the new version", data)
        time.sleep(5)
        if lumen_pids(app):
            fail("下次打開時更新 opened Lumen again: %s" % lumen_pids(app), data)
        pid, port = open_app("no")
        wait(lambda: "update: Lumen is up to date" in log_of(data)[mark:], 90, "the new Lumen to say 'up to date'", data)
        print("ok  7. 下次打開時更新: installed when Lumen quit, not opened again; the next open is %s" % new_v)

        # 8. an older Lumen still running beside a new one (its server stopped, as 0.4.2's update could leave it)
        for k in below(pid):
            os.kill(k, signal.SIGTERM)
        wait(lambda: not listening(port), 10, "the first Lumen's server to stop", data)
        pid2, port2 = open_app("no")
        wait(lambda: not alive(pid), 30, "the new Lumen to end the older one", data)
        if "shell: ended an older Lumen (%d)" % pid not in log_of(data):
            fail("the older Lumen ended, but not by the new one (desktop.log)", data)
        if lumen_pids(app) != [pid2]:
            fail("not exactly one Lumen after ending the older one: %s" % lumen_pids(app), data)
        print("ok  8. an older Lumen left running is ended by the new one: one Lumen runs")
        quit_app(pid2, port2)

        # 6. "update", the page asks first and the user cancels and goes on: nothing is installed later
        fresh_install()
        mark = len(log_of(data))
        pid, port = open_app("yes", "ask")
        wait(lambda: "update: downloaded; asking before quitting" in log_of(data)[mark:], 60, "the update to wait for the answer", data)
        time.sleep(3)
        if version_of(app) != old_v or not alive(pid):
            fail("an update that waits for the answer changed something", data)
        # the user "cancels": goes on, and later quits (a quit request of another kind: the system's own, as ⌘Q is)
        subprocess.run(["osascript", "-e", 'tell application "%s" to quit' % os.path.realpath(app)], capture_output=True, timeout=30)
        wait(lambda: not alive(pid), 30, "the app to quit", data)
        time.sleep(3)
        text = log_of(data)[mark:]
        if "update: dropped" not in text or "update: installed" in text or version_of(app) != old_v or \
           [q for q in lumen_pids(app)]:
            fail("a cancelled update was installed or Lumen opened again", data)
        print("ok  6. cancelled: the update was dropped, %s stays, Lumen did not open again" % old_v)
        wait(lambda: not listening(port), 10, "the port to be free", data)
        # (asked again at the next start: the same update is found again)
        pid, port = open_app("no")
        wait(lambda: "update: not now" in log_of(data)[mark:], 60, "the update to be found again", data)
        quit_app(pid, port)
        print("ok     asked again at the next start")
        if crashes() - reports:
            fail("macOS wrote a crash report: %s" % sorted(crashes() - reports))
        print("ok     no crash report")
        print("PASS")
    finally:
        root = os.path.realpath(tmp)
        for q, (_, cmd) in list(processes().items()):      # whatever of this test is left: only what runs from its own folder
            if cmd.startswith(root):
                for k in below(q) + [q]:
                    try:
                        os.kill(k, signal.SIGKILL)
                    except OSError:
                        pass
        time.sleep(1)
        print("Lumen from the test still running: %s" % ([q for q, (_, c) in processes().items() if c.startswith(root)] or "none"))
        httpd.shutdown()
        print("kept " + tmp if KEEP else "left in " + tmp)


main()
