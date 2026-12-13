#!/usr/bin/env python3
"""Checks that launcher_test.py tells a good app from a broken one (ticket #5). Stdlib only, macOS, no network.

  python3 src-tauri/scripts/launcher_selftest.py

It builds three fake Lumen.app bundles whose Contents/MacOS/Lumen is a small Python script, runs the launcher
test on each, and expects:
  good        saves a port, serves on it from a child process, stops the child on SIGTERM   -> PASS
  no-server   saves a port but never serves on it                                            -> FAIL
  stays       serves, but quits on SIGTERM without stopping its child                       -> FAIL
"""
import os
import re
import signal
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
LAUNCHER = os.path.join(HERE, "launcher_test.py")

FAKE = r'''#!%(python)s
import os, signal, socket, subprocess, sys
MODE = %(mode)r
data = os.environ["LUMEN_APP_DIR"]
os.makedirs(os.path.join(data, "python"), exist_ok=True)
path = os.path.join(data, "port")
try:
    port = int(open(path).read())
except OSError:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    open(path, "w").write(str(port))
if MODE == "no-server":
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(600)"])
else:
    child = subprocess.Popen([sys.executable, "-m", "http.server", "--bind", "127.0.0.1", str(port)],
                             cwd=data, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
open(os.path.join(data, "child.pid"), "a").write("%%d\n" %% child.pid)

def stop(*_):
    if MODE == "stays":
        os._exit(0)                 # quits, the child keeps running
    child.terminate()               # the main thread's wait() below returns once the child is gone

signal.signal(signal.SIGTERM, stop)
child.wait()
'''


def fake_app(root, mode):
    app = os.path.join(root, mode, "Lumen.app")
    exe = os.path.join(app, "Contents", "MacOS", "Lumen")
    os.makedirs(os.path.dirname(exe))
    with open(exe, "w") as f:
        f.write(FAKE % {"python": sys.executable, "mode": mode})
    os.chmod(exe, 0o755)
    return app


def run(app):
    env = dict(os.environ, LAUNCHER_FIRST_START="20", LAUNCHER_START="20")
    r = subprocess.run([sys.executable, LAUNCHER, app, "--keep"], env=env, capture_output=True, text=True, timeout=300)
    m = re.search(r"^app data: (.+)$", r.stdout, re.M)       # printed by launcher_test.py
    if m:                                       # a broken fake can leave its child behind; stop it here
        try:
            for pid in open(os.path.join(m.group(1), "child.pid")).read().split():
                try:
                    os.kill(int(pid), signal.SIGTERM)
                except ProcessLookupError:
                    pass
        except OSError:
            pass
    return r


def main():
    root = tempfile.mkdtemp(prefix="lumen-selftest-")
    bad = 0
    for mode, want in (("good", 0), ("no-server", 1), ("stays", 1)):
        r = run(fake_app(root, mode))
        last = (r.stdout.strip().splitlines() or ["(no output)"])[-1]
        ok = r.returncode == want
        bad += not ok
        print("%s %-10s exit %d, want %d: %s" % ("ok  " if ok else "BAD ", mode, r.returncode, want, last))
        if not ok:
            print(r.stdout + r.stderr)
    print("selftest: %s" % ("PASS" if not bad else "%d wrong" % bad))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
