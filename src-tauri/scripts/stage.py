#!/usr/bin/env python3
"""Get the app's files ready before `cargo tauri build` (its beforeBuildCommand). Stdlib only.

1. Copies the Python app (the files git knows, plus new ones it doesn't ignore) into src-tauri/staged/lumen/,
   which the bundle ships as resources. When that folder holds a file the app no longer has, the whole old
   folder is moved to the Trash first (nothing is deleted); without a Trash folder (CI starts clean) it stops.
2. Downloads the pinned uv for the target into src-tauri/binaries/uv-<target triple>[.exe], checked against its hash.

The target is $TAURI_ENV_TARGET_TRIPLE (set by the Tauri CLI), else the Rust host.
"""
import hashlib
import io
import os
import shutil
import subprocess
import sys
import tarfile
import time
import zipfile

SRC_TAURI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.dirname(SRC_TAURI)
STAGED = os.path.join(SRC_TAURI, "staged", "lumen")
BINARIES = os.path.join(SRC_TAURI, "binaries")

# What server.py needs at run time (it reads static/, scaffold/, tools/ and prompts/ next to itself).
SHIP_DIRS = ("static/", "tools/", "prompts/", "scaffold/")
SHIP_TOP = (".py", "LICENSE", "CREDITS.md")

UV_VERSION = "0.13.7"
UV_SHA256 = {
    "aarch64-apple-darwin": "81b811b57e4624df7ed3aac148e0359100d9962f3d9dce00aec533dc2e086731",
    "x86_64-apple-darwin": "20c47e4c1f630b8abaff8c291fa9b9aa300fef92c4fbff95adf198b55287cda7",
    "x86_64-pc-windows-msvc": "0cdc5b38fe5a8168ed6a25814f5ba43c21d313dd3187314fccb37b7cec46e021",
}


def target():
    t = os.environ.get("TAURI_ENV_TARGET_TRIPLE")
    if t:
        return t
    out = subprocess.run(["rustc", "-vV"], capture_output=True, text=True, check=True).stdout
    return next(l.split(": ", 1)[1] for l in out.splitlines() if l.startswith("host: "))


def shipped(rel):
    if "__pycache__" in rel or rel.endswith(".pyc") or rel.startswith("static/prototypes/"):
        return False
    if "/" not in rel:
        return rel.endswith(SHIP_TOP)
    return rel.startswith(SHIP_DIRS)


def set_aside_stale(ship):
    """Moves an old staged folder that holds files the app no longer has to the Trash, so they don't ship."""
    have = set()
    for d, _, names in os.walk(STAGED):
        have.update(os.path.relpath(os.path.join(d, n), STAGED).replace(os.sep, "/") for n in names)
    stale = sorted(have - set(ship))
    if not stale:
        return
    trash = os.path.expanduser("~/.Trash")
    if not os.path.isdir(trash):
        sys.exit("stage: %s holds files the app no longer has (%s); clear it and build again"
                 % (os.path.relpath(STAGED, REPO), ", ".join(stale[:5])))
    dst = os.path.join(trash, "lumen-staged-%d" % time.time())
    shutil.move(STAGED, dst)
    print("stage: an old staged folder with %d stale files went to %s" % (len(stale), dst))


def stage_app():
    files = subprocess.run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                           cwd=REPO, capture_output=True, check=True).stdout.decode("utf-8").split("\0")
    ship = [f for f in sorted(files) if f and shipped(f) and os.path.isfile(os.path.join(REPO, f))]
    set_aside_stale(ship)                             # (a file deleted in the working tree, not yet in git, isn't shipped)
    n = 0
    for rel in ship:
        src = os.path.join(REPO, rel)
        dst = os.path.join(STAGED, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(src, dst)
        n += 1
    if not os.path.isfile(os.path.join(STAGED, "server.py")):
        sys.exit("stage: server.py was not staged")
    print("stage: %d files in %s" % (n, os.path.relpath(STAGED, REPO)))


def fetch_uv(triple):
    windows = "windows" in triple
    dst = os.path.join(BINARIES, "uv-" + triple + (".exe" if windows else ""))
    if os.path.isfile(dst):
        out = subprocess.run([dst, "--version"], capture_output=True, text=True).stdout
        if out.split()[1:2] == [UV_VERSION]:
            print("stage: uv %s already in %s" % (UV_VERSION, os.path.relpath(dst, REPO)))
            return
    if triple not in UV_SHA256:
        sys.exit("stage: no pinned uv for %s" % triple)
    url = "https://github.com/astral-sh/uv/releases/download/%s/uv-%s.%s" % (UV_VERSION, triple,
                                                                         "zip" if windows else "tar.gz")
    data = subprocess.run(["curl", "-fsSL", "--retry", "3", url], capture_output=True, check=True).stdout
    if hashlib.sha256(data).hexdigest() != UV_SHA256[triple]:
        sys.exit("stage: uv download does not match its pinned hash")
    if windows:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            body = z.read(next(n for n in z.namelist() if os.path.basename(n) == "uv.exe"))
    else:
        with tarfile.open(fileobj=io.BytesIO(data)) as tar:
            member = next(m for m in tar.getmembers() if m.isfile() and os.path.basename(m.name) == "uv")
            body = tar.extractfile(member).read()
    os.makedirs(BINARIES, exist_ok=True)
    tmp = dst + ".part"
    with open(tmp, "wb") as f:
        f.write(body)
    os.chmod(tmp, 0o755)
    os.replace(tmp, dst)
    print("stage: uv %s for %s" % (UV_VERSION, triple))


if __name__ == "__main__":
    stage_app()
    fetch_uv(target())
