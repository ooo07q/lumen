#!/usr/bin/env python3
"""The web view's own right-click menu is in the system's language (macOS; ticket after #48, 2026-12-18).

    python3 src-tauri/scripts/menu_lang_test.py path/to/Lumen.app

The menu (Look Up, Copy, Share…) is written by WebKit in the language macOS runs the app in, which comes from the app's
Info.plist (CFBundleLocalizations, from src-tauri/Info.plist). The test compiles menu_lang/menu.swift (a WKWebView in an
off-screen window: it selects a word, right-clicks it and prints the items of the menu WebKit is about to show, then
quits without showing it) into two app bundles: one with the Info.plist of the Lumen.app given, one with that
Info.plist without the language list (Lumen 0.4.1 and before). Each runs with the system language set to Traditional
Chinese, Japanese and English (-AppleLanguages). Lumen's must show the menu in each of them; the one without the list
must show English, which shows the test would catch the list going missing. Needs swiftc (Xcode's command line tools);
no window appears on screen and nothing is focused.
"""
import os, plistlib, shutil, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
WANT = {"zh-Hant": "拷貝", "ja": "コピー", "en": "Copy"}     # the Copy item in each language


def fail(msg):
    print("FAIL: " + msg)
    sys.exit(1)


def bundle(tmp, name, plist, exe):
    app = os.path.join(tmp, name + ".app")
    os.makedirs(os.path.join(app, "Contents", "MacOS"))
    shutil.copy(exe, os.path.join(app, "Contents", "MacOS", "menucheck"))
    plist = dict(plist, CFBundleExecutable="menucheck", CFBundleIdentifier="test.lumen.menucheck." + name)
    with open(os.path.join(app, "Contents", "Info.plist"), "wb") as f:
        plistlib.dump(plist, f)
    return os.path.join(app, "Contents", "MacOS", "menucheck")


def menu(exe, lang):
    try:
        r = subprocess.run([exe, "-AppleLanguages", "(%s)" % lang], capture_output=True, text=True, timeout=60)
    except subprocess.TimeoutExpired as e:
        out = (e.stdout or b"") + (e.stderr or b"")
        fail("the web view didn't answer in 60 s (%s): %s" % (lang, out.decode("utf-8", "replace")[-400:] or "no output"))
    line = [l for l in r.stdout.splitlines() if l.startswith("MENU: ")]
    if not line:
        fail("no menu from WebKit in %s (exit %d): %s" % (lang, r.returncode, (r.stdout + r.stderr)[-400:]))
    return line[-1][6:].split(" | ")


def main():
    if sys.platform != "darwin" or len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    with open(os.path.join(sys.argv[1], "Contents", "Info.plist"), "rb") as f:
        lumen = plistlib.load(f)
    tmp = tempfile.mkdtemp(prefix="lumen-menulang-")
    try:
        exe = os.path.join(tmp, "menucheck")
        r = subprocess.run(["swiftc", "-O", os.path.join(HERE, "menu_lang", "menu.swift"), "-o", exe], capture_output=True, text=True)
        if r.returncode:
            fail("swiftc: " + r.stderr[-600:])
        old = {k: v for k, v in lumen.items() if k != "CFBundleLocalizations"}
        old["CFBundleDevelopmentRegion"] = "English"
        ours, before = bundle(tmp, "lumen", lumen, exe), bundle(tmp, "before", old, exe)
        for lang, copy in WANT.items():
            items = menu(ours, lang)
            if copy not in items:
                fail("with Lumen's Info.plist and the system in %s, the right-click menu is: %s" % (lang, " | ".join(items)))
            print("ok     system in %s: the right-click menu says %s" % (lang, " | ".join(items[:4])))
        items = menu(before, "zh-Hant")
        if "Copy" not in items:
            fail("without the language list the menu was not English, so this test proves nothing: " + " | ".join(items))
        print("ok     without the language list (0.4.1) it is English: " + " | ".join(items[:4]))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("PASS")


main()
