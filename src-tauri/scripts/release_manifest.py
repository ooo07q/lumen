#!/usr/bin/env python3
"""Puts a release together from the three builds (the release workflow's last step). Stdlib only.

  python3 release_manifest.py --tag v0.4.0 --artifacts DIR --out DIR [--conf tauri.conf.json] [--repo owner/name]

DIR/<target triple>/ holds what each build made, anywhere below: the installer and the signed update file
(<installer>.sig next to it). The script checks that the tag is the app's version, copies the installers and the
update files into --out under names that differ per system, and writes latest.json there, which the app reads to
find a newer version (src-tauri/tauri.conf.json plugins.updater.endpoints).
"""
import argparse
import datetime
import glob
import json
import os
import re
import shutil
import sys

SRC_TAURI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# target triple -> (updater platform, installer pattern, update file pattern, name part for that system)
TARGETS = {
    "aarch64-apple-darwin": ("darwin-aarch64", "*.dmg", "*.app.tar.gz", "aarch64"),
    "x86_64-apple-darwin": ("darwin-x86_64", "*.dmg", "*.app.tar.gz", "x64"),
    "x86_64-pc-windows-msvc": ("windows-x86_64", "*-setup.exe", "*-setup.exe", "x64"),
}


def find_one(root, pattern):
    found = sorted(glob.glob(os.path.join(root, "**", pattern), recursive=True))
    if len(found) != 1:
        sys.exit("expected one %s under %s, found %d" % (pattern, root, len(found)))
    return found[0]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag")
    ap.add_argument("--check-tag", metavar="TAG", help="only check that TAG is the app's version")
    ap.add_argument("--artifacts")
    ap.add_argument("--out")
    ap.add_argument("--conf", default=os.path.join(SRC_TAURI, "tauri.conf.json"))
    ap.add_argument("--repo", default="ooo07q/lumen-app")
    a = ap.parse_args()

    version = json.load(open(a.conf, encoding="utf-8"))["version"]
    cargo = os.path.join(os.path.dirname(a.conf), "Cargo.toml")
    if os.path.isfile(cargo):
        m = re.search(r'^version = "([^"]+)"', open(cargo, encoding="utf-8").read(), re.M)
        if m and m.group(1) != version:
            sys.exit("Cargo.toml says %s, tauri.conf.json says %s" % (m.group(1), version))
    tag = a.check_tag or a.tag
    if tag != "v" + version:
        sys.exit("the tag %s is not v%s, the version in tauri.conf.json" % (tag, version))
    if a.check_tag:
        return print("the tag is v" + version)
    if not (a.tag and a.artifacts and a.out):
        sys.exit("--tag, --artifacts and --out are needed")
    if os.path.exists(a.out) and os.listdir(a.out):
        sys.exit("%s is not empty" % a.out)
    os.makedirs(a.out, exist_ok=True)

    base = "https://github.com/%s/releases/download/%s/" % (a.repo, a.tag)
    platforms = {}
    for triple, (platform, installer_pat, update_pat, part) in TARGETS.items():
        root = os.path.join(a.artifacts, triple)
        if not os.path.isdir(root):
            sys.exit("no build for " + triple)
        installer, update = find_one(root, installer_pat), find_one(root, update_pat)
        if not os.path.isfile(update + ".sig"):
            sys.exit("%s is not signed (no .sig next to it)" % update)
        sig = open(update + ".sig", encoding="utf-8").read().strip()
        if not sig:
            sys.exit(update + ".sig is empty")
        iname = os.path.basename(installer)
        shutil.copy(installer, os.path.join(a.out, iname))
        if update.endswith(".app.tar.gz"):
            uname = "Lumen_%s_%s.app.tar.gz" % (version, part)
            shutil.copy(update, os.path.join(a.out, uname))
        else:
            uname = iname                       # Windows: the installer is the update file
        platforms[platform] = {"signature": sig, "url": base + uname}

    manifest = {
        "version": version,
        "notes": "",
        "pub_date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "platforms": platforms,
    }
    with open(os.path.join(a.out, "latest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print("%d files in %s" % (len(os.listdir(a.out)), a.out))


if __name__ == "__main__":
    main()
