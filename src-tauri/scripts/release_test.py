#!/usr/bin/env python3
"""The release pipeline's pieces, checked without building anything (ticket #12). Stdlib only.

  python3 src-tauri/scripts/release_test.py

  1. the app's config: the update address and key are in it, the key is updater.pub, and update files are NOT turned on
     (a build without the key, locally or for a pull request, would fail);
  2. release.conf.json turns update files on, and is the only thing that does;
  3. .github/workflows/release.yml: only a v* tag starts it, never pull_request_target, three targets, the update key
     comes from the repo's secrets, only the last job may write, and ci.yml's two required jobs are untouched by it;
  4. release_manifest.py: from fake builds it writes latest.json with the three systems and their signatures, names
     the files so none clash, and refuses a tag that is not the version or a build with no signature.
"""
import json
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.dirname(HERE)
REPO = os.path.dirname(SRC)
FAILS = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        FAILS.append(what)


def load(path):
    return json.load(open(os.path.join(SRC, path), encoding="utf-8"))


conf = load("tauri.conf.json")
up = conf.get("plugins", {}).get("updater", {})
check(up.get("endpoints") == ["https://github.com/ooo07q/lumen-app/releases/latest/download/latest.json"],
      "the update address is the latest release's latest.json")
check(up.get("pubkey") == open(os.path.join(SRC, "updater.pub")).read().strip(), "the key in the config is updater.pub")
check(not up.get("dangerousInsecureTransportProtocol"), "updates only over https")
check("createUpdaterArtifacts" not in conf.get("bundle", {}), "the config alone makes no update files")
for f in ("tauri.windows.conf.json",):
    check("createUpdaterArtifacts" not in json.dumps(load(f)), f + " makes no update files")
check(conf["version"] == re.search(r'^version = "([^"]+)"', open(os.path.join(SRC, "Cargo.toml")).read(), re.M).group(1),
      "Cargo.toml and tauri.conf.json have the same version")

rel = load("release.conf.json")
check(rel.get("bundle", {}).get("createUpdaterArtifacts") is True, "release.conf.json makes update files")
check(set(rel) <= {"$schema", "bundle"} and set(rel["bundle"]) == {"createUpdaterArtifacts"},
      "release.conf.json changes nothing else")

wf = open(os.path.join(REPO, ".github", "workflows", "release.yml"), encoding="utf-8").read()
on = re.search(r"^on:\n((?:[ \t]+.*\n|\n)+)", wf, re.M).group(1)
check(re.findall(r"^  (\w+):", on, re.M) == ["push", "workflow_dispatch"], "it starts on a pushed tag, or by hand as a trial run")
check("inputs" not in on, "a trial run takes no inputs")
# a trial run (workflow_dispatch) builds, signs and tests the installers and keeps them on the run; only a tag publishes
rel_job = wf[wf.index("  release:"):]
check(re.search(r"^  release:\n    if: github.event_name == 'push'\n", wf, re.M) is not None, "only a pushed tag publishes a release")
check(re.search(r"- name: The tag is the app's version\n        if: github.event_name == 'push'\n", wf) is not None,
      "the tag check runs for a tag only (a trial run has no tag)")
check(re.search(r'tags: \["v\*"\]', on) is not None and "branches" not in on, "only a v* tag starts it")
check("pull_request" not in wf, "no pull_request or pull_request_target")
for t in ("aarch64-apple-darwin", "x86_64-apple-darwin", "x86_64-pc-windows-msvc"):
    check(("target: " + t) in wf, "builds " + t)
check("universal" not in wf, "no universal Mac build")
check("--config release.conf.json" in wf, "the build turns update files on with release.conf.json")
check("secrets.TAURI_SIGNING_PRIVATE_KEY }}" in wf and "secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }}" in wf,
      "the update key and its password come from secrets")
check("updater.key" not in wf and "BEGIN" not in wf, "no key in the file")
check(wf.count("contents: write") == 1 and re.search(r"^permissions:\n  contents: read", wf, re.M) is not None,
      "read-only by default, one job writes")
check(re.search(r"^  release:\n(?:.*\n)*?    permissions:\n      contents: write", wf, re.M) is not None,
      "the writing job is the release job")
check("needs: build" in wf and "--check-tag" in wf, "the release waits for all builds; the tag is checked first")
check("mac_keychain.sh setup" in wf and "mac_keychain.sh teardown" in wf and "secrets.MAC_SIGNING_CERT_P12" in wf
      and "Lumen Release Signing" in wf, "the Mac builds import the certificate from secrets and remove it after")
check(re.search(r"^    env:", wf, re.M) is None, "no job-level env: secrets only reach the steps that use them")
check(wf.count("secrets.TAURI_SIGNING_PRIVATE_KEY }}") == 2 and "--clobber" in wf and "python:" not in wf,
      "the update key is checked first and reaches the build; a re-run uploads over the release; no unused matrix column")
# every installer passes the launcher test before it is uploaded; the release needs all builds
build_job = wf[wf.index("  build:"):wf.index("  release:")]
check("target: x86_64-apple-darwin, os: macos-15-intel" in wf and "August 2027" in wf, "the Intel app is built on an Intel runner, with its end date noted")
check("--target ${{ matrix.target }}" in build_job and re.search(r"\bcross\b", wf.lower()) is None, "no cross build")
steps = build_job.index("name: Launcher test, Mac") < build_job.index("name: Launcher test, Windows") < build_job.index("actions/upload-artifact")
check(build_job.index("Build, with the signed update file") < build_job.index("name: Launcher test, Mac") and steps and
      build_job.count("launcher_test.py") == 2, "each build passes the launcher test before the upload")
check("continue-on-error" not in wf and "fail-fast: true" in wf and "needs: build" in wf,
      "a failed launcher test (or build) stops the release")
cert_step = build_job[build_job.index("name: Mac, certificate (the same"):build_job.index("name: The update key is there")]
key_step = build_job[build_job.index("name: The update key is there"):build_job.index("name: Build, with the signed update file")]
check("::error::" in cert_step and "exit 1" in cert_step and "::warning::" not in wf and "exit 0" not in cert_step
      and "MAC_SIGNING_CERT_PASSWORD" in cert_step.split("run:")[1], "a missing certificate or password fails the release, it doesn't just warn")
check("::error::" in key_step and "exit 1" in key_step, "a missing update key fails the release")
# a signed .dmg is blocked by Gatekeeper on its own (a second 強制打開 before the app's; tried on macOS 26, 2026-12-16):
# the release ships it without a signature, the app inside keeps its own
check("name: Mac, the .dmg without a signature" in build_job, "the Mac builds rewrite the .dmg without a signature")
if "name: Mac, the .dmg without a signature" in build_job:
    dmg_step = build_job[build_job.index("name: Mac, the .dmg without a signature"):build_job.index("name: Keep what the release needs")]
    check(build_job.index("name: Launcher test, Mac") < build_job.index("name: Mac, the .dmg without a signature")
          and "if: runner.os == 'macOS'" in dmg_step and "hdiutil convert" in dmg_step
          and "not signed at all" in dmg_step and "exit 1" in dmg_step and "Lumen Release Signing" in dmg_step,
          "after the launcher test the .dmg is rewritten, it fails unless the .dmg is unsigned and its app still signed")
check("APPLE_CERTIFICATE" not in wf and "APPLE_ID" not in wf, "no Apple developer certificate or notarization settings")
check(wf.count("MAC_SIGNING_CERT_P12 }}") == 1 and "if: runner.os == 'macOS'" in wf, "the certificate only reaches one Mac step")
check("MAC_SIGNING" not in open(os.path.join(REPO, ".github", "workflows", "ci.yml")).read(), "ci.yml never sees the certificate")
for sh in ("mac_cert_wizard.sh", "mac_keychain.sh"):
    r = subprocess.run(["bash", "-n", os.path.join(HERE, sh)], capture_output=True, text=True)
    check(r.returncode == 0, sh + " parses" + r.stderr)
ci = open(os.path.join(REPO, ".github", "workflows", "ci.yml"), encoding="utf-8").read()
check("tags" not in ci and "createUpdaterArtifacts" not in ci and "release.conf" not in ci, "ci.yml is not touched by the release")

# release_manifest.py with fake builds
with tempfile.TemporaryDirectory() as tmp:
    arts, out = os.path.join(tmp, "arts"), os.path.join(tmp, "out")
    v = conf["version"]

    def put(triple, name, text="x"):
        d = os.path.join(arts, triple, "bundle")
        os.makedirs(d, exist_ok=True)
        open(os.path.join(d, name), "w").write(text)

    for triple, part in (("aarch64-apple-darwin", "aarch64"), ("x86_64-apple-darwin", "x64")):
        put(triple, "Lumen_%s_%s.dmg" % (v, part))
        put(triple, "Lumen.app.tar.gz", "tar-" + part)
        put(triple, "Lumen.app.tar.gz.sig", "SIG-" + part + "\n")
    put("x86_64-pc-windows-msvc", "Lumen_%s_x64-setup.exe" % v)
    put("x86_64-pc-windows-msvc", "Lumen_%s_x64-setup.exe.sig" % v, "SIG-win")

    def run(tag, outdir):
        return subprocess.run([sys.executable, os.path.join(HERE, "release_manifest.py"), "--tag", tag, "--artifacts", arts,
                               "--out", outdir], capture_output=True, text=True)

    r = run("v" + v, out)
    check(r.returncode == 0, "a release is put together" + ("" if r.returncode == 0 else ": " + r.stderr))
    if r.returncode == 0:
        m = json.load(open(os.path.join(out, "latest.json")))
        check(m["version"] == v, "latest.json has the version")
        check(set(m["platforms"]) == {"darwin-aarch64", "darwin-x86_64", "windows-x86_64"}, "latest.json has the three systems")
        check([m["platforms"][k]["signature"] for k in ("darwin-aarch64", "darwin-x86_64", "windows-x86_64")]
              == ["SIG-aarch64", "SIG-x64", "SIG-win"], "each system has its own signature")
        names = sorted(os.listdir(out))
        check(len(names) == len(set(names)) and len(names) == 6, "six files, no name twice: %s" % names)
        base = "https://github.com/ooo07q/lumen-app/releases/download/v%s/" % v
        check(all(p["url"].startswith(base) and os.path.basename(p["url"]) in names for p in m["platforms"].values()),
              "every address names a file that is in the release")
        check(open(os.path.join(out, "Lumen_%s_aarch64.app.tar.gz" % v)).read() == "tar-aarch64", "the Mac update files keep their own content")
    r = run("v9.9.9", os.path.join(tmp, "out2"))
    check(r.returncode != 0 and "not v" in r.stderr, "a tag that is not the version is refused")
    os.remove(os.path.join(arts, "x86_64-pc-windows-msvc", "bundle", "Lumen_%s_x64-setup.exe.sig" % v))
    r = run("v" + v, os.path.join(tmp, "out3"))
    check(r.returncode != 0 and "not signed" in r.stderr, "a build with no signature is refused")

print("FAIL: %d" % len(FAILS) if FAILS else "PASS")
sys.exit(1 if FAILS else 0)
