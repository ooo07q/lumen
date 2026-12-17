#!/usr/bin/env python3
"""Launcher test for the packaged app (spec #2, seam 2). Stdlib only.

  python3 src-tauri/scripts/launcher_test.py path/to/Lumen.app [--click-close] [--keep]      (macOS)
  python  src-tauri/scripts/launcher_test.py path/to/Lumen_<version>_x64-setup.exe [--keep]   (Windows)

On Windows it first installs the app silently, per user, into a temporary folder (and uninstalls it at the end).
It opens the app with a fresh app data folder and an empty vault, then checks from outside:
  1. the server answers on the port the app saved in its data folder;
  2. after the app is opened again, it uses the same port;
  3. after Lumen quits, no server or child process is left and the port is free (on a Mac, --click-close first
     checks that the close button only hides the window, then quits with Quit Lumen in the menu, as ⌘Q does; on
     Windows, that it only minimizes the window, then quits with `Lumen.exe --quit`, the taskbar menu's 結束 Lumen);
  4. with the saved port taken by another program, the app says so on its loading page (desktop.log: "shows busy"),
     doesn't move to another port, and still quits on close.
The first run downloads Python into the fresh data folder, so it needs the network.
"""
import glob
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

APP = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else sys.exit(__doc__)
WINDOWS = os.name == "nt"
EXE = None if WINDOWS else os.path.join(APP, "Contents", "MacOS", "Lumen")      # (Windows: set by install())
FIRST_START = int(os.environ.get("LAUNCHER_FIRST_START", 600))     # seconds: the first launch downloads Python
START = int(os.environ.get("LAUNCHER_START", 60))                  # (launcher_selftest.py shortens both)


PROCESS_QUERY_LIMITED_INFORMATION, STILL_ACTIVE, WM_CLOSE = 0x1000, 259, 0x0010     # (Windows API)

RUNNING = []                            # the app opened last, quit if a check fails


LOGDIR = []                             # the app data folder, whose desktop.log is shown when a check fails


def fail(msg):
    for d in LOGDIR:
        try:
            tail = open(os.path.join(d, "desktop.log"), encoding="utf-8", errors="replace").read().splitlines()[-15:]
            print("desktop.log (last lines):\n  " + "\n  ".join(tail))
        except OSError:
            pass
    print("FAIL: " + msg)
    for p in RUNNING:
        if p.poll() is None:
            if WINDOWS:                     # no SIGTERM there: end the whole tree
                subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
            p.terminate()                   # the app stops its server on SIGTERM
            try:
                p.wait(20)
            except subprocess.TimeoutExpired:
                p.kill()
    sys.exit(1)


LAST_ERROR = []                         # why the last check that failed failed, for the timeout message


def wait(cond, secs, what):
    end = time.time() + secs
    LAST_ERROR[:] = []
    while time.time() < end:
        v = cond()
        if v:
            return v
        time.sleep(0.5)
    fail("timed out waiting for " + what + (" (last: %s)" % LAST_ERROR[0] if LAST_ERROR else ""))


def saved_port(data):
    try:
        return int(open(os.path.join(data, "port")).read().strip())
    except (OSError, ValueError):
        return None


def answers(port):
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/" % port, timeout=2) as r:
            if r.status != 200:
                LAST_ERROR[:] = ["HTTP %d" % r.status]
            return r.status == 200
    except OSError as e:
        LAST_ERROR[:] = [repr(e)]
        return False


def listening(port):
    with socket.socket() as s:
        s.settimeout(1)
        return s.connect_ex(("127.0.0.1", port)) == 0


def descendants(pid):
    """Every process below pid, read from ps (Windows: the process list) as pid, ppid pairs."""
    if WINDOWS:
        rows = subprocess.run(["powershell", "-NoProfile", "-Command", "Get-CimInstance Win32_Process | ForEach-Object "
                               "{ \"$($_.ProcessId) $($_.ParentProcessId)\" }"], capture_output=True, text=True).stdout
    else:
        rows = subprocess.run(["ps", "-A", "-o", "pid=", "-o", "ppid="], capture_output=True, text=True).stdout
    rows = rows.split("\n")
    kids = {}
    for r in rows:
        if r.strip():
            p, pp = map(int, r.split())
            kids.setdefault(pp, []).append(p)
    out = tree(kids, pid, started)
    for k in out:
        BORN[k] = started(k)
    return out


def tree(kids, root, born):
    """Every pid below root. kids: parent pid -> child pids; born(pid): when it started, or None.
    Windows keeps a child's parent pid after the parent ends, and that pid goes to a new process: a child
    that started before its "parent" belongs to the old one (seen: MSVC's VCTIP.EXE under Lumen's server)."""
    out, seen, todo = [], {root}, [root]
    while todo:
        pp = todo.pop()
        bp = born(pp)
        for k in kids.get(pp, []):
            bk = born(k)
            if k in seen or (bp is not None and bk is not None and bk < bp):
                continue
            seen.add(k)
            out.append(k)
            todo.append(k)
    return out


BORN = {}   # pid -> when that process started: Windows soon gives an ended process's pid to a new one


def started(pid):
    """When the process started (Windows: its creation time; elsewhere None, as pids aren't reused that soon)."""
    if not WINDOWS:
        return None
    import ctypes
    from ctypes import wintypes
    k = ctypes.windll.kernel32
    k.OpenProcess.argtypes, k.OpenProcess.restype = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD), wintypes.HANDLE
    h = k.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not h:
        return None
    t = [wintypes.FILETIME() for _ in range(4)]
    ok = k.GetProcessTimes(h, *[ctypes.byref(x) for x in t])
    k.CloseHandle(h)
    return (t[0].dwHighDateTime, t[0].dwLowDateTime) if ok else None


def described(pids):
    """The pids with their command lines, for a failure message."""
    if WINDOWS:
        ids = " OR ".join("ProcessId=%d" % p for p in pids)
        out = subprocess.run(["powershell", "-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter '%s' | "
                              "ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }" % ids],
                             capture_output=True, text=True).stdout
    else:
        out = subprocess.run(["ps", "-o", "pid=", "-o", "command=", "-p", ",".join(map(str, pids))],
                             capture_output=True, text=True).stdout
    return "; ".join(l.strip()[:200] for l in out.splitlines() if l.strip()) or ", ".join(map(str, pids))


def still_running(kids, secs):
    """The kids still running after up to secs seconds."""
    end = time.time() + secs
    while True:
        left = [k for k in kids if alive(k)]
        if not left or time.time() > end:
            return left
        time.sleep(0.5)


def alive(pid):
    if WINDOWS:                         # (os.kill would end the process there)
        import ctypes
        from ctypes import wintypes
        k = ctypes.windll.kernel32
        k.OpenProcess.argtypes, k.OpenProcess.restype = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD), wintypes.HANDLE
        k.GetExitCodeProcess.argtypes = (wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD))
        k.CloseHandle.argtypes = (wintypes.HANDLE,)
        h = k.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
        if not h:
            return False
        code = wintypes.DWORD()
        k.GetExitCodeProcess(h, ctypes.byref(code))
        k.CloseHandle(h)
        # the same pid started at another time is another program that got the number
        return code.value == STILL_ACTIVE and (pid not in BORN or started(pid) == BORN[pid])
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def front_app():
    """The bundle id of the app in front (lsappinfo needs no permission)."""
    if WINDOWS:
        return None
    asn = subprocess.run(["lsappinfo", "front"], capture_output=True, text=True).stdout.strip()
    out = subprocess.run(["lsappinfo", "info", "-only", "bundleid", asn], capture_output=True, text=True).stdout
    return out.split('="')[-1].strip().strip('"') if '="' in out else None


def give_focus_back(before):
    """Lumen comes to the front when it opens; hand the front back to the app that had it."""
    end = time.time() + 15
    while time.time() < end:
        now = front_app()
        if now == "io.github.ooo07q.lumen" and before and before != now:
            subprocess.run(["open", "-b", before])
            return
        time.sleep(0.1)


def open_app(env, secs):
    before = front_app()
    p = subprocess.Popen([EXE], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    RUNNING[:] = [p]
    if "--click-close" not in sys.argv and not WINDOWS:
        give_focus_back(before)
    port = wait(lambda: saved_port(env["LUMEN_APP_DIR"]), secs, "the saved port")
    wait(lambda: answers(port), secs, "the server on port %d" % port)
    return p, port


def main_window(u, hwnd):
    """Windows: a window the person sees, not the single-instance plugin's message window: that one is marked visible
    but is a transparent tool window, and a WM_CLOSE would destroy it, so `Lumen.exe --quit` could no longer reach
    Lumen (the close button only ever closes the main window)."""
    WS_EX_TOOLWINDOW = 0x80
    return u.IsWindowVisible(hwnd) and not u.GetWindowLongW(hwnd, -20) & WS_EX_TOOLWINDOW   # GWL_EXSTYLE


def close_windows_window(pid):
    """Windows: asks the app's windows to close (WM_CLOSE), as the close button does. True when there was one."""
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    u.PostMessageW.argtypes = (wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(hwnd, _):
        owner = wintypes.DWORD()
        u.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid and main_window(u, hwnd):
            found.append(hwnd)
        return True
    u.EnumWindows(each, 0)
    for hwnd in found:
        u.PostMessageW(hwnd, WM_CLOSE, 0, 0)
    return bool(found)


def minimized(pid):
    """Windows: whether the app's main window is minimized (IsIconic)."""
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(hwnd, _):
        owner = wintypes.DWORD()
        u.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid and main_window(u, hwnd):
            found.append(bool(u.IsIconic(hwnd)))
        return True
    u.EnumWindows(each, 0)
    return any(found)


def close_window(p, put_away=True):
    """With --click-close, click the window's close button, which only hides it, then Quit Lumen in the menu (needs
    Accessibility for the terminal); else send SIGTERM, which the app treats as quitting. On Windows, close the window,
    which only minimizes it, then quit with `Lumen.exe --quit`, as the taskbar menu's 結束 Lumen does. With
    put_away=False (the loading page, where closing quits), only close the window (or SIGTERM). Returns True when
    the window was closed (not signalled)."""
    if WINDOWS and not put_away:                         # the loading page: closing quits
        end = time.time() + 20
        while time.time() < end:
            if close_windows_window(p.pid):
                return True
            time.sleep(0.5)
        fail("the app has no window to close")
    if WINDOWS:
        # the close button only minimizes Lumen to its taskbar button (the user, 2026-12-15): it must go on running,
        # then `Lumen.exe --quit` (the taskbar menu's 結束 Lumen) ends it
        end = time.time() + 20                           # (the window may not be shown yet)
        while time.time() < end:
            if close_windows_window(p.pid):
                time.sleep(2)
                if p.poll() is not None:
                    fail("the close button quit Lumen; it should only minimize it")
                if not minimized(p.pid):
                    fail("the window is not minimized after the close button")
                print("ok     the close button minimized the window; Lumen goes on running")
                r = subprocess.run([EXE, "--quit"], timeout=60, capture_output=True, text=True)
                print("       Lumen.exe --quit: exit %s %s" % (r.returncode, (r.stdout + r.stderr).strip()[-500:]))
                return True
            time.sleep(0.5)
        fail("the app has no window to close")
    if "--click-close" in sys.argv and not put_away:
        r = subprocess.run(["osascript", "-e", 'tell application "System Events" to tell (first process whose unix id '
                            'is %d) to click (first button of window 1 whose subrole is "AXCloseButton")' % p.pid],
                           capture_output=True, text=True)
        if r.returncode == 0:
            return True
    elif "--click-close" in sys.argv:
        # on a Mac the close button only hides Lumen (the user, 2026-12-15): it must go on running, then Quit Lumen
        # in its menu (what ⌘Q does) ends it
        r = subprocess.run(["osascript", "-e", 'tell application "System Events" to tell (first process whose unix id '
                            'is %d) to click (first button of window 1 whose subrole is "AXCloseButton")' % p.pid],
                           capture_output=True, text=True)
        if r.returncode == 0:
            time.sleep(2)
            if p.poll() is not None:
                fail("the close button quit Lumen; on a Mac it should only hide the window")
            shown = subprocess.run(["osascript", "-e", 'tell application "System Events" to count windows of (first '
                                    'process whose unix id is %d)' % p.pid], capture_output=True, text=True).stdout.strip()
            if shown not in ("0", ""):
                fail("the window is still shown after the close button (%s)" % shown)
            print("ok     the close button hid the window; Lumen goes on running")
            r = subprocess.run(["osascript", "-e", 'tell application "System Events" to tell (first process whose unix id '
                                'is %d) to click last menu item of menu 1 of menu bar item 2 of menu bar 1' % p.pid],
                               capture_output=True, text=True)
            if r.returncode == 0:
                return True
        print("  (could not click the close button or Quit Lumen, sending SIGTERM: %s)" % r.stderr.strip())
    p.terminate()
    return False


def install(tmp):
    """Windows: installs the setup .exe silently, per user, into tmp; returns the uninstaller."""
    global EXE
    folder = os.path.join(tmp, "Lumen")
    r = subprocess.run([APP, "/S", "/D=" + folder], timeout=300)     # (/D must come last, unquoted)
    found = [os.path.join(folder, "Lumen.exe"), os.path.join(os.environ.get("LOCALAPPDATA", ""), "Lumen", "Lumen.exe")]
    EXE = next((f for f in found if os.path.isfile(f)), None)
    if r.returncode or not EXE:
        fail("the installer did not install Lumen.exe (exit %s, looked in %s)" % (r.returncode, ", ".join(found)))
    if not glob.glob(os.path.join(os.path.dirname(EXE), "uv*.exe")):
        fail("the installed app has no uv.exe next to Lumen.exe")
    print("installed: " + EXE)
    return os.path.join(os.path.dirname(EXE), "uninstall.exe")


def main():
    sys.stdout.reconfigure(encoding="utf-8")         # 結束 Lumen, desktop.log: a Windows console is cp1252
    tmp = tempfile.mkdtemp(prefix="lumen-launcher-")
    uninstall = install(tmp) if WINDOWS else None
    data, vault = os.path.join(tmp, "data"), os.path.join(tmp, "vault")
    os.makedirs(data)
    os.makedirs(vault)
    with open(os.path.join(data, "settings.json"), "w") as f:
        json.dump({"vaults": [{"path": vault, "opened": time.time()}]}, f)
    env = dict(os.environ, LUMEN_APP_DIR=data)
    print("app data: " + data)                      # launcher_selftest.py reads this line
    LOGDIR[:] = [data]

    p, port = open_app(env, FIRST_START)
    print("ok  1. the server answers on the saved port %d" % port)
    if not os.path.isdir(os.path.join(data, "python")):
        fail("Python was not downloaded into the app data folder")
    print("ok     Python is in the app data folder")
    kids = descendants(p.pid)
    if not kids:
        fail("no server process under the app")
    # a Mac: the app names Lumen's languages (src-tauri/Info.plist), or macOS runs it as English-only and the web view's
    # right-click menu is English on a Mac set to another language; desktop.log says which one macOS picked
    plist = os.path.join(APP, "Contents", "Info.plist") if not WINDOWS else ""
    if plist and os.path.exists(plist):
        import plistlib
        with open(plist, "rb") as f:
            langs = plistlib.load(f).get("CFBundleLocalizations") or []
        if sorted(langs) != ["en", "ja", "ko", "zh-Hans", "zh-Hant"]:
            fail("Info.plist does not list Lumen's five languages (CFBundleLocalizations): %r" % (langs,))
        with open(os.path.join(data, "desktop.log"), encoding="utf-8", errors="replace") as f:
            said = [l.split(": ", 2)[-1].strip() for l in f if "shell: system language:" in l]
        if not said or said[-1] not in langs:
            fail("desktop.log does not say which of its languages macOS runs Lumen in: %r" % (said,))
        print("ok     Lumen's five languages are in Info.plist; macOS runs it in %s" % said[-1])
    # the title bar writes no 「Lumen」 (main.rs: hidden_title on a Mac, hide_caption on Windows); the window keeps its
    # name. Only a real Lumen says so (launcher_selftest.py's fake apps have no Info.plist and no shell)
    if WINDOWS or (plist and os.path.exists(plist)):
        log = os.path.join(data, "desktop.log")
        bar = []
        if os.path.exists(log):
            with open(log, encoding="utf-8", errors="replace") as f:
                bar = [l.strip() for l in f if "shell: title bar" in l]
        if not bar or not bar[-1].endswith("title bar without its caption"):
            fail("the title bar still writes the window's name: %r" % (bar,))
        print("ok     the title bar writes no name")
    close_window(p)
    wait(lambda: p.poll() is not None, 20, "the app to quit after the window closed")
    left = still_running(kids, 10)
    if left:
        fail("still running 10 s after the app quit: " + described(left))
    if listening(port):
        fail("port %d still answers after the app quit" % port)

    p, port2 = open_app(env, START)
    if port2 != port:
        fail("the second launch used port %d, not the saved %d" % (port2, port))
    print("ok  2. the second launch uses the same port %d" % port2)
    kids = descendants(p.pid)
    clicked = close_window(p)
    wait(lambda: p.poll() is not None, 20, "the app to quit after the window closed")
    left = still_running(kids, 10)
    if left:
        fail("still running 10 s after the window closed: " + described(left))
    if listening(port):
        fail("port %d still answers after the window closed" % port)
    print("ok  3. %s: no server or child process left, port free" % (("Quit Lumen after the close button hid it" if not WINDOWS else "結束 Lumen after the close button minimized it")
                                                                    if clicked else "SIGTERM"))

    taken = socket.socket()                         # another program on the saved port (the server's last connections
    if WINDOWS:                                     # may still wait there: on Windows this one owns it alone)
        taken.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    else:
        taken.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    taken.bind(("127.0.0.1", port))
    taken.listen(1)
    log = os.path.join(data, "desktop.log")
    seen = os.path.getsize(log) if os.path.exists(log) else 0
    before = front_app()
    p = subprocess.Popen([EXE], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    RUNNING[:] = [p]
    if not WINDOWS:
        give_focus_back(before)
    def says_busy():
        try:
            with open(log, encoding="utf-8", errors="replace") as f:
                f.seek(seen)
                return "shell: shows busy" in f.read()
        except OSError:
            return False
    wait(says_busy, START, "the busy-port message")
    if p.poll() is not None:
        fail("the app quit instead of showing the busy-port message")
    if saved_port(data) != port:
        fail("the app saved another port (%s) instead of saying %d is busy" % (saved_port(data), port))
    close_window(p, put_away=False)                  # the loading page only: closing it quits
    wait(lambda: p.poll() is not None, 20, "the app to quit after the busy-port message")
    taken.close()
    print("ok  4. saved port taken: the app says so, keeps port %d and quits on close" % port)
    if "--keep" not in sys.argv:
        if WINDOWS:                                      # the temporary folder stays (no Trash to move it to)
            if os.path.isfile(uninstall):
                subprocess.run([uninstall, "/S"], timeout=300)
        else:
            subprocess.run(["mv", tmp, os.path.expanduser("~/.Trash/")], check=False)
    print("PASS")


if __name__ == "__main__":
    main()
