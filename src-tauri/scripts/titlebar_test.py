#!/usr/bin/env python3
"""Windows: the title bar of Lumen's window draws no 「Lumen」, in light and in dark mode (ticket #50).

    python src-tauri/scripts/titlebar_test.py path\\to\\Lumen_x.y.z_x64-setup.exe [--shots DIR]

The window keeps its name (GetWindowText says Lumen: the taskbar and Alt+Tab use it), so the test looks at what is
drawn. It puts the window on top at a fixed place, copies the screen where its title bar is and counts the pixels that
stand out from the bar's colour in the band between the icon and the three buttons: none may (no caption), while the
icon's spot must have some (the copy shows the title bar at all). Then it switches Windows between light and dark for
apps (AppsUseLightTheme, announced with WM_SETTINGCHANGE "ImmersiveColorSet", as Settings does), checks that the bar
changed colour and still has no caption, and switches back. To show it would catch a caption, it first runs the same
check on a plain window titled 「Lumen」 (tkinter), where it must find the text. Installs the app as launcher_test.py
does; --shots writes the copied title bars as .bmp files.
"""
import atexit
import ctypes
import json
import os
import subprocess
import sys
import tempfile
import time
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import launcher_test as lt          # (reads the installer's path from argv[1]; installing, opening and closing the app)

ARGS = sys.argv[1:]
SHOTS = ARGS[ARGS.index("--shots") + 1] if "--shots" in ARGS else ""
STAND_OUT = 48                      # a pixel this far from the bar's colour (any channel, 0-255) is drawn on it
NONE, SOME = 3, 15                  # at most NONE such pixels: nothing written; at least SOME: something is


def fail(msg):
    lt.fail(msg)


if os.name != "nt":
    print(__doc__)
    sys.exit(2)

from ctypes import wintypes
import winreg

u, g, dwm = ctypes.windll.user32, ctypes.windll.gdi32, ctypes.windll.dwmapi
try:
    u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))      # per monitor v2: every size below is in screen pixels
except (AttributeError, OSError):
    u.SetProcessDPIAware()
H = ctypes.c_void_p
for f, res, args in [(u.GetDC, H, [H]), (u.ReleaseDC, ctypes.c_int, [H, H]), (g.CreateCompatibleDC, H, [H]),
                     (g.CreateCompatibleBitmap, H, [H, ctypes.c_int, ctypes.c_int]), (g.SelectObject, H, [H, H]),
                     (g.DeleteObject, wintypes.BOOL, [H]), (g.DeleteDC, wintypes.BOOL, [H]),
                     (g.BitBlt, wintypes.BOOL, [H, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, H, ctypes.c_int, ctypes.c_int, wintypes.DWORD]),
                     (g.GetDIBits, ctypes.c_int, [H, H, wintypes.UINT, wintypes.UINT, ctypes.c_void_p, ctypes.c_void_p, wintypes.UINT]),
                     (u.SetWindowPos, wintypes.BOOL, [H, H, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]),
                     (u.ShowWindow, wintypes.BOOL, [H, ctypes.c_int]), (u.GetDpiForWindow, wintypes.UINT, [H]),
                     (u.WindowFromPoint, H, [wintypes.POINT]), (u.GetAncestor, H, [H, wintypes.UINT]),
                     (u.GetWindowTextW, ctypes.c_int, [H, wintypes.LPWSTR, ctypes.c_int]),
                     (u.GetWindowThreadProcessId, wintypes.DWORD, [H, ctypes.POINTER(wintypes.DWORD)]),
                     (u.IsWindowVisible, wintypes.BOOL, [H]), (u.GetWindowLongW, ctypes.c_long, [H, ctypes.c_int]),
                     (dwm.DwmGetWindowAttribute, ctypes.c_long, [H, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]),
                     (u.SendMessageTimeoutW, ctypes.c_void_p, [H, wintypes.UINT, ctypes.c_void_p, ctypes.c_void_p, wintypes.UINT, wintypes.UINT, ctypes.POINTER(ctypes.c_size_t)])]:
    f.restype, f.argtypes = res, args


class BITMAPINFO(ctypes.Structure):
    _fields_ = [("biSize", wintypes.DWORD), ("biWidth", ctypes.c_long), ("biHeight", ctypes.c_long),
                ("biPlanes", wintypes.WORD), ("biBitCount", wintypes.WORD), ("biCompression", wintypes.DWORD),
                ("biSizeImage", wintypes.DWORD), ("biXPelsPerMeter", ctypes.c_long), ("biYPelsPerMeter", ctypes.c_long),
                ("biClrUsed", wintypes.DWORD), ("biClrImportant", wintypes.DWORD), ("colors", wintypes.DWORD * 4)]


def window_of(pid):
    """The window a person sees of process pid, and its title."""
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, H, H)
    def each(hwnd, _):
        owner = wintypes.DWORD()
        u.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value == pid and lt.main_window(u, hwnd):
            found.append(hwnd)
        return True
    u.EnumWindows(each, None)
    if not found:
        return None, ""
    buf = ctypes.create_unicode_buffer(200)
    u.GetWindowTextW(found[0], buf, 200)
    return found[0], buf.value


def grab(x, y, w, h):
    """The screen's pixels in that rectangle, top row first, 4 bytes each (blue, green, red, unused)."""
    sdc = u.GetDC(None)
    mdc = g.CreateCompatibleDC(sdc)
    bmp = g.CreateCompatibleBitmap(sdc, w, h)
    old = g.SelectObject(mdc, bmp)
    g.BitBlt(mdc, 0, 0, w, h, sdc, x, y, 0x00CC0020 | 0x40000000)     # SRCCOPY | CAPTUREBLT
    bi = BITMAPINFO(biSize=40, biWidth=w, biHeight=-h, biPlanes=1, biBitCount=32)
    buf = ctypes.create_string_buffer(w * h * 4)
    rows = g.GetDIBits(mdc, bmp, 0, h, buf, ctypes.byref(bi), 0)
    g.SelectObject(mdc, old)
    g.DeleteObject(bmp)
    g.DeleteDC(mdc)
    u.ReleaseDC(None, sdc)
    if rows != h:
        fail("could not copy the screen (GetDIBits gave %d of %d rows)" % (rows, h))
    return buf.raw


def save_bmp(path, px, w, h):
    head = 14 + 40
    with open(path, "wb") as f:
        f.write(b"BM" + (head + len(px)).to_bytes(4, "little") + b"\0\0\0\0" + head.to_bytes(4, "little"))
        f.write((40).to_bytes(4, "little") + w.to_bytes(4, "little", signed=True) + (-h).to_bytes(4, "little", signed=True)
                + (1).to_bytes(2, "little") + (32).to_bytes(2, "little") + bytes(24))
        f.write(px)


def drawn(px, w, x0, x1, y0, y1):
    """How many pixels in the box stand out from its most common colour, and that colour."""
    cols = Counter(px[(y * w + x) * 4:(y * w + x) * 4 + 3] for y in range(y0, y1) for x in range(x0, x1))
    bg = cols.most_common(1)[0][0]
    return sum(n for c, n in cols.items() if max(abs(a - b) for a, b in zip(c, bg)) > STAND_OUT), bg


def title_bar(hwnd, name):
    """Puts the window on top at 40,40 (900x600), copies its title bar and counts what is drawn in the caption's band
    and at the icon. Returns (caption pixels, icon pixels, bar colour)."""
    u.ShowWindow(hwnd, 9)                                                   # SW_RESTORE
    u.SetWindowPos(hwnd, H(-1), 40, 40, 900, 600, 0x0040)                   # HWND_TOPMOST, SWP_SHOWWINDOW
    time.sleep(1.5)
    r = wintypes.RECT()
    if dwm.DwmGetWindowAttribute(hwnd, 9, ctypes.byref(r), ctypes.sizeof(r)):   # DWMWA_EXTENDED_FRAME_BOUNDS
        u.GetWindowRect(hwnd, ctypes.byref(r))
    s = (u.GetDpiForWindow(hwnd) or 96) / 96
    w, h = r.right - r.left, int(30 * s)
    top = u.GetAncestor(u.WindowFromPoint(wintypes.POINT(r.left + w // 2, r.top + h // 2)), 2)     # GA_ROOT
    px = grab(r.left, r.top, w, h)
    u.SetWindowPos(hwnd, H(-2), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010)        # HWND_NOTOPMOST, no move, size, activate
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        save_bmp(os.path.join(SHOTS, "titlebar-%s.bmp" % name), px, w, h)
    if top != hwnd:
        fail("%s: another window covers the title bar (%r at its middle)" % (name, top))
    y0, y1 = int(5 * s), h - int(4 * s)
    caption, bg = drawn(px, w, int(40 * s), w - int(150 * s), y0, y1)
    icon, _ = drawn(px, w, int(4 * s), int(34 * s), y0, y1)
    print("       %s: %d pixels written in the caption's band, %d at the icon, bar colour %s"
          % (name, caption, icon, "#%02x%02x%02x" % (bg[2], bg[1], bg[0])))
    return caption, icon, bg


def set_apps_light(value):
    """Sets 「app mode」 light (1) or dark (0) as Settings does, and returns the value before (None: not set)."""
    k = winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
                           0, winreg.KEY_READ | winreg.KEY_SET_VALUE)
    try:
        before = winreg.QueryValueEx(k, "AppsUseLightTheme")[0]
    except FileNotFoundError:
        before = None
    if value is None:
        if before is not None:
            winreg.DeleteValue(k, "AppsUseLightTheme")
    else:
        winreg.SetValueEx(k, "AppsUseLightTheme", 0, winreg.REG_DWORD, value)
    winreg.CloseKey(k)
    msg = ctypes.create_unicode_buffer("ImmersiveColorSet")
    done = ctypes.c_size_t()
    u.SendMessageTimeoutW(H(0xFFFF), 0x001A, None, ctypes.cast(msg, ctypes.c_void_p), 0x0002, 5000, ctypes.byref(done))
    return before


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    # 1. the check finds a caption where one is written
    tk = subprocess.Popen([sys.executable, "-c", "import tkinter as t; r = t.Tk(); r.title('Lumen'); r.mainloop()"])
    atexit.register(tk.kill)
    hwnd = None
    for _ in range(40):
        hwnd, title = window_of(tk.pid)
        if hwnd:
            break
        time.sleep(0.5)
    if not hwnd or title != "Lumen":
        fail("the plain window titled Lumen did not open (%r)" % (title if hwnd else None))
    caption, icon, _ = title_bar(hwnd, "plain-window")
    if caption < SOME or icon < SOME:
        fail("on a plain window titled Lumen the check does not see the caption (%d) or the icon (%d): it can't tell" % (caption, icon))
    print("ok     on a plain window titled Lumen the check sees the caption")
    tk.kill()

    # 2. Lumen's own window, in the theme the machine has and in the other one
    tmp = tempfile.mkdtemp(prefix="lumen-titlebar-")
    uninstall = lt.install(tmp)
    data, vault = os.path.join(tmp, "data"), os.path.join(tmp, "vault")
    os.makedirs(data)
    os.makedirs(vault)
    with open(os.path.join(data, "settings.json"), "w") as f:
        json.dump({"vaults": [{"path": vault, "opened": time.time()}]}, f)
    lt.LOGDIR[:] = [data]
    p, _ = lt.open_app(dict(os.environ, LUMEN_APP_DIR=data), lt.FIRST_START)
    hwnd, title = window_of(p.pid)
    if not hwnd:
        fail("Lumen's window was not found")
    if title != "Lumen":
        fail("the window's name is %r, not Lumen (the taskbar and Alt+Tab show it)" % title)
    print("ok     the window is still named Lumen (taskbar, Alt+Tab)")
    caption, icon, bar = title_bar(hwnd, "lumen")
    if caption > NONE or icon < SOME:
        fail("Lumen's title bar: %d pixels written where the caption goes (want at most %d), %d at the icon" % (caption, NONE, icon))
    print("ok     Lumen's title bar has its icon and no caption")

    light = None
    k = winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")
    try:
        light = winreg.QueryValueEx(k, "AppsUseLightTheme")[0]
    except FileNotFoundError:
        pass
    winreg.CloseKey(k)
    before = set_apps_light(0 if light in (None, 1) else 1)
    atexit.register(set_apps_light, before)              # back as it was, whatever happens
    time.sleep(3)
    caption, icon, bar2 = title_bar(hwnd, "lumen-other-theme")
    if bar2 == bar:
        fail("the title bar kept its colour %r after Windows switched between light and dark: the switch proves nothing" % (bar,))
    if caption > NONE or icon < SOME:
        fail("after switching between light and dark, Lumen's title bar has %d pixels written where the caption goes" % caption)
    print("ok     after switching between light and dark, still no caption")
    set_apps_light(before)
    time.sleep(3)
    caption, icon, _ = title_bar(hwnd, "lumen-back")
    if caption > NONE:
        fail("after switching back, Lumen's title bar has %d pixels written where the caption goes" % caption)
    print("ok     and after switching back")

    lt.close_window(p)
    lt.wait(lambda: p.poll() is not None, 30, "the app to quit")
    if "--keep" not in ARGS and os.path.isfile(uninstall):
        subprocess.run([uninstall, "/S"], timeout=300)
    print("PASS")


if __name__ == "__main__":
    main()
