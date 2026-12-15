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


def read_version(conf):
    """The app's version, which tauri.conf.json and Cargo.toml must agree on."""
    with open(conf, encoding="utf-8") as f:
        version = json.load(f)["version"]
    cargo = os.path.join(os.path.dirname(conf), "Cargo.toml")
    if os.path.isfile(cargo):
        with open(cargo, encoding="utf-8") as f:
            m = re.search(r'^version = "([^"]+)"', f.read(), re.M)
        if m and m.group(1) != version:
            sys.exit("Cargo.toml says %s, tauri.conf.json says %s" % (m.group(1), version))
    return version


def check_tag(tag, conf):
    """Exits unless the tag is v<version>. Returns the version."""
    version = read_version(conf)
    if tag != "v" + version:
        sys.exit("the tag %s is not v%s, the version in tauri.conf.json" % (tag, version))
    return version


def read_text(path):
    with open(path, encoding="utf-8") as f:
        return f.read().strip()


def make_release(tag, artifacts, out, conf, repo):
    """Copies the installers and update files under names that differ per system into `out`, and writes latest.json."""
    version = check_tag(tag, conf)
    if os.path.exists(out) and os.listdir(out):
        sys.exit("%s is not empty" % out)
    os.makedirs(out, exist_ok=True)
    base = "https://github.com/%s/releases/download/%s/" % (repo, tag)
    platforms = {}
    for triple, (platform, installer_pat, update_pat, part) in TARGETS.items():
        root = os.path.join(artifacts, triple)
        if not os.path.isdir(root):
            sys.exit("no build for " + triple)
        installer, update = find_one(root, installer_pat), find_one(root, update_pat)
        if not os.path.isfile(update + ".sig"):
            sys.exit("%s is not signed (no .sig next to it)" % update)
        sig = read_text(update + ".sig")
        if not sig:
            sys.exit(update + ".sig is empty")
        iname = os.path.basename(installer)
        shutil.copy(installer, os.path.join(out, iname))
        if update.endswith(".app.tar.gz"):
            uname = "Lumen_%s_%s.app.tar.gz" % (version, part)
            shutil.copy(update, os.path.join(out, uname))
        else:
            uname = iname                       # Windows: the installer is the update file
        platforms[platform] = {"signature": sig, "url": base + uname}
    manifest = {
        "version": version,
        "notes": "",
        "pub_date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "platforms": platforms,
    }
    with open(os.path.join(out, "latest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print("%d files in %s" % (len(os.listdir(out)), out))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag")
    ap.add_argument("--check-tag", metavar="TAG", help="only check that TAG is the app's version")
    ap.add_argument("--artifacts")
    ap.add_argument("--out")
    ap.add_argument("--conf", default=os.path.join(SRC_TAURI, "tauri.conf.json"))
    ap.add_argument("--repo", default="ooo07q/lumen-app")
    a = ap.parse_args()
    if a.check_tag:
        print("the tag is " + a.check_tag if check_tag(a.check_tag, a.conf) else "")
    elif a.tag and a.artifacts and a.out:
        make_release(a.tag, a.artifacts, a.out, a.conf, a.repo)
    else:
        sys.exit("--check-tag TAG, or --tag, --artifacts and --out")


if __name__ == "__main__":
    main()
