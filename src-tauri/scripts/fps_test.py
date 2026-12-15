#!/usr/bin/env python3
"""Animation frame rate of the packaged app: does the page get one frame per display refresh? Stdlib only.

  cd src-tauri && cargo tauri build --bundles app --features fps-test
  python3 src-tauri/scripts/fps_test.py path/to/Lumen.app [--vault DIR] [--both]      (macOS; Windows: see below)

Run it on a machine with the display on and unlocked, the window on screen (a hidden or covered window is throttled).
The app must be built with --features fps-test (never a release build): that adds a probe the page runs once after it
has loaded. The probe counts requestAnimationFrame callbacks for 3 s and, during a 2 s CSS transition of `left`,
counts the distinct positions the page shows, then posts the numbers to this script (LUMEN_FPS_REPORT).
Fails when the display refreshes faster than 70 Hz and the page's rate is under 90% of it. On a 60 Hz display it only
reports. --both also opens the app with LUMEN_FPS_KEEP_CAP=1 (the near-60 cap left on) to show what the shell changes.
The display's rate comes from NSScreen.maximumFramesPerSecond (Mac, main screen); on Windows pass LUMEN_FPS_DISPLAY_HZ.
Uses a copy of the vault (default: qa/vaults/worst-case next to the repo) and its own app data folder; the first
launch downloads Python into it, so it needs the network.
"""
import http.server
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse

APP = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else sys.exit(__doc__)
EXE = os.path.join(APP, "Contents", "MacOS", "Lumen") if sys.platform == "darwin" else APP
ARG = lambda n, d=None: sys.argv[sys.argv.index(n) + 1] if n in sys.argv else d
HERE = os.path.dirname(os.path.abspath(__file__))
VAULT = ARG("--vault", os.path.join(HERE, "..", "..", "..", "qa", "vaults", "worst-case"))


def display_hz():
    if os.environ.get("LUMEN_FPS_DISPLAY_HZ"):
        return float(os.environ["LUMEN_FPS_DISPLAY_HZ"])
    if sys.platform != "darwin":
        return None
    out = subprocess.run(["osascript", "-l", "JavaScript", "-e",
                          'ObjC.import("AppKit"); $.NSScreen.mainScreen.maximumFramesPerSecond'], capture_output=True, text=True).stdout
    return float(out) if out.strip() else None


def run(label, keep_cap, data, first):
    got = []
    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            q = urllib.parse.urlparse(self.path).query
            if q:
                got.append(json.loads(urllib.parse.unquote(q)))
            self.send_response(204); self.end_headers()
        def log_message(self, *a): pass
    srv = http.server.HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    env = dict(os.environ, LUMEN_APP_DIR=data, LUMEN_FPS_REPORT="http://127.0.0.1:%d/" % srv.server_port)
    if keep_cap:
        env["LUMEN_FPS_KEEP_CAP"] = "1"
    p = subprocess.Popen([EXE], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        end = time.time() + (600 if first else 90)
        while not got and time.time() < end and p.poll() is None:
            time.sleep(0.5)
    finally:
        p.send_signal(signal.SIGTERM)
        try: p.wait(20)
        except subprocess.TimeoutExpired: p.kill()
        srv.shutdown()
    if not got:
        sys.exit("FAIL no report from the page (is the app built with --features fps-test? log: %s/desktop.log)" % data)
    r = got[0]
    print("%-10s rAF %5.1f Hz (median frame %.2f ms, %d frames)   CSS transition: %5.1f distinct positions/s"
          % (label, r["raf"]["hz"], r["raf"]["median_ms"], r["raf"]["n"], r["css"]["distinct_positions_per_s"]))
    if r["hidden"]:
        sys.exit("FAIL the page was hidden: bring the window on screen and run again")
    try: print("           shell:", [l for l in open(os.path.join(data, "desktop.log"), encoding="utf-8") if "frame rate" in l][-1].strip())
    except Exception: pass
    return r


def main():
    tmp = tempfile.mkdtemp(prefix="lumen-fps-")
    data, vault = os.path.join(tmp, "data"), os.path.join(tmp, "vault")
    shutil.copytree(VAULT, vault)
    os.makedirs(data)
    json.dump({"vaults": [{"path": vault, "opened": time.time()}]}, open(os.path.join(data, "settings.json"), "w"))
    hz = display_hz()
    print("display: %s Hz" % (hz or "unknown"))
    first = True
    if "--both" in sys.argv:
        run("capped", True, data, first); first = False
    r = run("shell", False, data, first)
    shutil.rmtree(tmp, ignore_errors=True)
    if hz and hz > 70 and r["raf"]["hz"] < 0.9 * hz:
        sys.exit("FAIL the page runs at %.1f Hz on a %.0f Hz display" % (r["raf"]["hz"], hz))
    print("ok  the page's frame rate follows the display" if hz and hz > 70 else "ok  (reported only: no display above 70 Hz found)")


main()
