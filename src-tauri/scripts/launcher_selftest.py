#!/usr/bin/env python3
"""Checks that launcher_test.py tells a good app from a broken one (ticket #5). Stdlib only, macOS, no network.

  python3 src-tauri/scripts/launcher_selftest.py

It builds three fake Lumen.app bundles whose Contents/MacOS/Lumen is a small Python script standing in for the
Tauri shell, runs the launcher test on each, and expects:
  good        saves a port, starts the real server.py on it, stops it on SIGTERM -> PASS
  no-server   saves a port but never serves on it                      -> FAIL, the server never answered
  stays       starts server.py, but quits on SIGTERM without stopping it -> FAIL, the server is still running
server.py runs with the Python that runs this script (CI pins 3.12, the app's).
"""
import os
import re
import signal
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SERVER = os.path.join(os.path.dirname(os.path.dirname(HERE)), "server.py")
LAUNCHER = os.path.join(HERE, "launcher_test.py")

FAKE = r'''#!%(python)s
import os, random, signal, socket, subprocess, sys, time
MODE = %(mode)r
data = os.environ["LUMEN_APP_DIR"]
log = open(os.path.join(data, "server.log"), "a", buffering=1)
def say(what):                      # the fake's steps, printed by the self-test when a case goes wrong
    log.write("%%.1f fake %%d: %%s\n" %% (time.time(), os.getpid(), what))
say("started (%%s)" %% sys.version.split()[0])
os.makedirs(os.path.join(data, "python"), exist_ok=True)
path = os.path.join(data, "port")
try:
    port = int(open(path).read())
except OSError:                     # like the app: a free port below the ephemeral range, where the
    while True:                     # launcher test's own connections can't take it first
        port = random.randrange(30000, 40000)
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)) != 0:
                break
    open(path, "w").write(str(port))
say("port %%d" %% port)
with socket.socket() as s:          # like the app: a taken saved port is said on the loading page, not replaced
    try:
        s.bind(("127.0.0.1", port))
    except OSError:
        open(os.path.join(data, "desktop.log"), "a").write("shell: shows busy\n")
        say("port %%d is busy" %% port)
        signal.signal(signal.SIGTERM, lambda *_: os._exit(0))
        while True:
            time.sleep(1)
if MODE == "no-server":
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(600)"], stderr=log)
else:
    child = subprocess.Popen([sys.executable, "-u", %(server)r, "--port", str(port)],
                             cwd=os.path.dirname(%(server)r), stdin=subprocess.DEVNULL, stdout=log, stderr=log)
open(os.path.join(data, "child.pid"), "a").write("%%d\n" %% child.pid)
say("child %%d started" %% child.pid)

def stop(*_):
    if MODE == "stays":
        os._exit(0)                 # quits, the child keeps running
    child.terminate()               # the main thread's wait() below returns once the child is gone

signal.signal(signal.SIGTERM, stop)
say("child exited with %%s" %% child.wait())
'''


def fake_app(root, mode):
    app = os.path.join(root, mode, "Lumen.app")
    exe = os.path.join(app, "Contents", "MacOS", "Lumen")
    os.makedirs(os.path.dirname(exe))
    with open(exe, "w") as f:
        f.write(FAKE % {"python": sys.executable, "mode": mode, "server": SERVER})
    os.chmod(exe, 0o755)
    return app


def run(app):
    env = dict(os.environ, LAUNCHER_FIRST_START="20", LAUNCHER_START="20")
    r = subprocess.run([sys.executable, LAUNCHER, app, "--keep"], env=env, capture_output=True, text=True, timeout=300)
    m = re.search(r"^app data: (.+)$", r.stdout, re.M)       # printed by launcher_test.py
    r.data = m.group(1) if m else None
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


def tree_cases():
    """launcher_test's tree(), on made-up process lists (it runs at import, so only that function is taken)."""
    import ast
    src = open(LAUNCHER, encoding="utf-8").read()
    fn = next(n for n in ast.parse(src).body if isinstance(n, ast.FunctionDef) and n.name == "tree")
    env = {}
    exec(compile(ast.Module(body=[fn], type_ignores=[]), LAUNCHER, "exec"), env)
    tree = env["tree"]
    # main's CI, 2026-12-17: launcher 7756 -> server 9040; VCTIP 4492 was left by the build, its parent (link.exe)
    # ended and the server got that pid. A real child 6000 started after the server.
    born = {7756: 500, 9040: 510, 4492: 100, 6000: 520}.get
    kids = {7756: [9040], 9040: [4492, 6000]}
    cases = (("an older process under a reused parent pid is skipped", tree(kids, 7756, born), [9040, 6000]),
             ("no start times (macOS): every child counts", tree(kids, 7756, lambda p: None), [9040, 4492, 6000]),
             ("a start time missing on one side: the child counts", tree(kids, 7756, {7756: 500, 9040: 510, 6000: 520}.get), [9040, 4492, 6000]),
             ("pids pointing at each other end", tree({1: [2], 2: [1, 3]}, 1, lambda p: None), [2, 3]))
    bad = 0
    for name, got, want in cases:
        ok = sorted(got) == sorted(want)
        bad += not ok
        print("%s tree: %s%s" % ("ok  " if ok else "BAD ", name, "" if ok else " (got %s, want %s)" % (got, want)))
    return bad


def main():
    root = tempfile.mkdtemp(prefix="lumen-selftest-")
    bad = tree_cases()
    for mode, want, why in (("good", 0, "PASS"),
                            ("no-server", 1, "FAIL: timed out waiting for the server on port"),
                            ("stays", 1, "FAIL: still running 10 s after the app quit: ")):
        r = run(fake_app(root, mode))
        last = (r.stdout.strip().splitlines() or ["(no output)"])[-1]
        ok = r.returncode == want and last.startswith(why)     # a FAIL for another reason is not the one asked for
        bad += not ok
        print("%s %-10s exit %d, want %d: %s" % ("ok  " if ok else "BAD ", mode, r.returncode, want, last))
        if not ok:
            print(r.stdout + r.stderr)
            try:
                print("fake server's log:\n" + open(os.path.join(r.data, "server.log")).read())
            except (OSError, TypeError):
                pass
    print("selftest: %s" % ("PASS" if not bad else "%d wrong" % bad))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
