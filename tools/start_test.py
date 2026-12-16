"""The server says `Lumen on <url>` before it reads the last vault. A folder the system asks about (Documents, Desktop,
Downloads) can hold a read until the person answers; the app waits only 60 s for that line and then kills the server.
Run: python3 tools/start_test.py  (prints 0 when all pass). Scratch vault and app data folder; no network, no AI.
Each case runs server.py (runpy) in its own process, with the reads of the vault held or failing."""
import os, sys, tempfile, subprocess, threading, time, json, re

HERE = os.path.dirname(os.path.abspath(__file__))
SERVER = os.path.join(os.path.dirname(HERE), "server.py")


def child(mode, vault):
    import runpy, _thread, http.client, io, faulthandler
    real_out = sys.stdout
    faulthandler.dump_traceback_later(8, file=sys.__stderr__)   # if `Lumen on` is late, where every thread is (seen in CI)
    sys.argv = [SERVER, "--port", "0"]
    seen, up, lock = [], threading.Event(), threading.Lock()
    release = threading.Event()
    held = threading.Event()
    inside = lambda p: os.path.realpath(os.fspath(p)).startswith(os.path.realpath(vault))
    scandir, isdir, walk = os.scandir, os.path.isdir, os.walk

    def gate(p):
        if mode == "off" or not isinstance(p, (str, os.PathLike)) or not inside(p):
            return
        if mode == "hold":
            held.set()
            release.wait(30)

    def my_scandir(p="."):
        gate(p)
        return scandir(p)

    def my_walk(top, *a, **k):                       # os.walk skips a folder it can't read; a read that raises is the case here
        if mode == "fail" and inside(top):
            raise PermissionError(1, "Operation not permitted", os.fspath(top))
        return walk(top, *a, **k)

    def my_isdir(p):
        if mode == "hold" and isinstance(p, (str, os.PathLike)) and inside(p):
            held.set()
            release.wait(30)
        return isdir(p)
    os.scandir, os.path.isdir, os.walk = my_scandir, my_isdir, my_walk

    class Tee(io.TextIOBase):
        def write(self, s):
            with lock:
                seen.append(s)
            if "Lumen on " in s:
                up.set()
            return len(s)

        def flush(self):
            pass
    out = []

    def say(ok, label):
        out.append(("ok   " if ok else "FAIL ") + label)

    def drive():
        try:
            t0 = time.time()
            # the app waits 60 s for this line; a cold CI runner may take a few seconds to start server.py at all
            ok = up.wait(30)
            faulthandler.cancel_dump_traceback_later()
            say(ok, "%s: `Lumen on` printed while the read is %s" % (mode, "held" if mode == "hold" else "failing"))
            say(time.time() - t0 < 30, "%s: and printed well within the app's 60 s" % mode)
            text = "".join(seen)
            if not ok:
                out.append("server output so far:\n" + text)
            m = re.search(r"http://127\.0\.0\.1:(\d+)/\?k=(\S+)", text)
            port, key = int(m.group(1)), m.group(2)

            def get(path):
                c = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
                c.request("GET", path, headers={"Host": "127.0.0.1:%d" % port, "Cookie": "lumen_key=" + key})
                r = c.getresponse()
                return r.status, r.read()
            if mode == "hold":
                held.wait(5)
                res = {}
                th = threading.Thread(target=lambda: res.update(r=get("/api/tree")))
                th.start()
                th.join(1.5)
                say(th.is_alive(), "hold: /api/tree waits while the vault is being read (no start screen, no half state)")
                release.set()
                th.join(20)
                code, body = res.get("r", (0, b""))
                say(code == 200 and b"note-a" in body, "hold: after the read, /api/tree answers for the vault (%s)" % code)
            else:
                code, body = get("/api/tree")
                say(code == 409 and b"novault" in body, "%s: /api/tree says no vault (start screen), server up (%s)" % (mode, code))
            time.sleep(0.3)
            text = "".join(seen)
            say("  app data: " in text, "%s: app data line printed" % mode)
            if mode == "hold":
                say("  vault: " + os.path.realpath(vault) in text, "hold: vault line printed once it is open")
            elif mode == "fail":
                say("start screen" in text, "fail: one line says the start screen is shown")
        except BaseException as e:
            say(False, "%s: driver error %r" % (mode, e))
        finally:
            release.set()
            _thread.interrupt_main()
    threading.Thread(target=drive, daemon=True).start()
    sys.stdout = Tee()
    try:
        runpy.run_path(SERVER, run_name="__main__")
    except KeyboardInterrupt:
        pass
    finally:
        sys.stdout = real_out
    print("\n".join(out))
    sys.exit(1 if any(x.startswith("FAIL") for x in out) or not out else 0)


if len(sys.argv) > 1 and sys.argv[1] == "child":
    child(sys.argv[2], sys.argv[3])

fails = []
for mode in ("hold", "fail"):
    scr = tempfile.mkdtemp(prefix="lumen-start-")
    vault = os.path.join(scr, "vault")
    os.makedirs(os.path.join(vault, "raw"))
    open(os.path.join(vault, "raw", "note-a.md"), "w").write("# note-a\n")
    app = os.path.join(scr, "app")
    os.makedirs(app)
    json.dump({"vaults": [{"path": os.path.realpath(vault), "opened": "2026-12-16 10:00"}]},
              open(os.path.join(app, "settings.json"), "w"))           # the last vault, as the app saves it
    env = dict(os.environ, LUMEN_APP_DIR=app, LUMEN_NO_RECENT="1", PYTHONUNBUFFERED="1")
    env.pop("LUMEN_VAULT", None)
    sys.stdout.flush()
    p = subprocess.run([sys.executable, os.path.abspath(__file__), "child", mode, vault], env=env,
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=90, cwd=scr)
    print(p.stdout.strip())
    if p.returncode:
        fails.append(mode)
print(len(fails))
sys.exit(1 if fails else 0)
