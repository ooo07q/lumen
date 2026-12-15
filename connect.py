"""Connections: the user's own Claude subscription (through Claude Code), their ChatGPT plan (Sign in with ChatGPT,
OpenAI's flow for open-source, locally run apps) and their own Jev key.

Rules this follows (checked 2026-11-25):
- Claude: the app has no login of its own and never touches Claude credentials, login links or codes. It installs
  Claude Code with Anthropic's own installer, starts the unmodified `claude auth login` in the background (output
  discarded: Claude Code opens Anthropic's sign-in page and receives the result itself; no other app is
  controlled), and reads only `claude auth status`. Usage is billed to the user's own plan.
- ChatGPT: OpenAI's documented open-source flow (developers.openai.com/siwc/token-sharing-open-source): PKCE in the
  system browser, redirect to http://127.0.0.1:<port>/auth/callback, tokens kept only on this Mac in a 0600 file,
  requests only to api.openai.com/v1 with store=false and stream=true. The Codex CLI's own login is never reused.
- Jev: the user's own TypeSafe key, kept in a 0600 file in the app data folder.
"""
import base64
import hashlib
import json
import os
import re
import secrets
import shlex
import shutil
import ssl
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

APP = None          # set by server.py
PORT = None         # the server's port (the ChatGPT redirect URI uses it)
APP_NAME = "Lumen"


def _ssl():
    ctx = ssl.create_default_context()
    if ctx.get_ca_certs() or ssl.get_default_verify_paths().cafile:
        return ctx
    for path in ("/etc/ssl/cert.pem", "/private/etc/ssl/cert.pem"):
        if os.path.exists(path):
            return ssl.create_default_context(cafile=path)
    return ctx


def write_private(path, text):
    """Write a file only this user can read (0600), atomically."""
    tmp = path + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def http(url, data=None, headers=None, form=False, timeout=30):
    """(status, parsed JSON or text)."""
    body = None
    h = dict(headers or {})
    if data is not None:
        if form:
            body = urllib.parse.urlencode(data).encode()
            h["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            body = json.dumps(data).encode()
            h["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=h, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_ssl()) as r:
            raw = r.read().decode("utf-8", "replace")
            status = r.status
    except urllib.error.HTTPError as e:
        raw, status = e.read().decode("utf-8", "replace"), e.code
    try:
        return status, json.loads(raw) if raw.strip() else {}
    except ValueError:
        return status, raw


# ------------------------------------------------------------------ Claude (through Claude Code)

# Text pipes to other programs: UTF-8 on every system (Windows would read them in its own code page).
UTF8 = {"text": True, "encoding": "utf-8"}


# ------------------------------------------------------------------ the system's own ways: open, stop, install
# "mac", "windows" or "other", read at each call (tests set it to check another system's commands)
SYSTEM = "windows" if os.name == "nt" else "mac" if sys.platform == "darwin" else "other"


def own_group():
    """Popen keywords for a process whose whole tree kill_tree stops: its own process group outside Windows (on
    Windows, start_tree puts it in a job object)."""
    return {} if os.name == "nt" else {"start_new_session": True}


def start_tree(cmd, **kw):
    """subprocess.Popen for a process whose whole tree kill_tree stops, even what it started after it ended itself:
    its own process group, or on Windows a job object (every process it starts joins it; taskkill /T can't find those
    once their parent is gone)."""
    p = subprocess.Popen(cmd, **kw, **own_group())
    if os.name == "nt":
        _win_job(p)
    return p


def _win_job(p):
    import ctypes
    import weakref
    from ctypes import wintypes
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.CreateJobObjectW.restype = wintypes.HANDLE
    k.CreateJobObjectW.argtypes = (ctypes.c_void_p, wintypes.LPCWSTR)
    k.AssignProcessToJobObject.argtypes = (wintypes.HANDLE, wintypes.HANDLE)
    k.CloseHandle.argtypes = (wintypes.HANDLE,)
    job = k.CreateJobObjectW(None, None)
    if not job:
        return
    if k.AssignProcessToJobObject(job, int(p._handle)):    # noqa: SLF001 - Popen's own process handle
        p.lumen_job = job
        weakref.finalize(p, k.CloseHandle, job)
    else:                                       # (an old Windows, in a job that allows none inside): taskkill alone
        k.CloseHandle(job)


def kill_tree(p, hard=True):
    """Stop a process and everything it started. Windows: its job object (start_tree), then taskkill /T /F for the
    tree under its id (a console program has no gentler stop). Elsewhere: SIGKILL (hard) or SIGTERM to its process
    group (own_group), or to it alone when it leads none."""
    if os.name == "nt":
        job = getattr(p, "lumen_job", None)
        if job:
            import ctypes
            from ctypes import wintypes
            k = ctypes.WinDLL("kernel32", use_last_error=True)
            k.TerminateJobObject.argtypes = (wintypes.HANDLE, wintypes.UINT)
            k.TerminateJobObject(job, 1)
        if p.poll() is None:
            subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], stdin=subprocess.DEVNULL,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30)
        try:
            p.kill()                                # gone already: nothing happens
        except OSError:
            pass
        return
    import signal
    sig = signal.SIGKILL if hard else signal.SIGTERM
    try:
        os.killpg(p.pid, sig)
    except OSError:
        try:
            p.send_signal(sig)
        except OSError:
            pass


def open_cmd(target, reveal=False):
    """How the system opens a file, folder or web address with its default app, or (reveal) shows a file selected
    in its folder: a command for subprocess, or ("startfile", target) on Windows."""
    if SYSTEM == "mac":
        return ["open", "-R", target] if reveal else ["open", target]
    if SYSTEM == "windows":
        # explorer takes /select,"path" as written (a list would quote the whole argument; a path holds no "), and
        # selects the file only when the path has backslashes alone
        return 'explorer /select,"%s"' % os.path.normpath(target) if reveal else ("startfile", target)
    return ["xdg-open", os.path.dirname(target) if reveal else target]


def open_with_system(target, reveal=False):
    """Open (or reveal) with the system's default app. Returns an error message, or "" when it went."""
    cmd = open_cmd(target, reveal)
    try:
        if isinstance(cmd, tuple):
            os.startfile(cmd[1])                    # noqa: S606 - Windows: the file's default app, or the browser
            return ""
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired) as e:
        return str(e)[:200]
    # explorer /select ends with 1 even when the window opened
    return "" if r.returncode == 0 or SYSTEM == "windows" else (r.stderr or "").strip()[:200] or "exit %s" % r.returncode


def install_cmd(script):
    """The command that runs an official installer: script "claude" (claude.ai/install.sh, install.ps1 on Windows) or
    "uv" (astral.sh/uv/install.sh, install.ps1)."""
    base = {"claude": "https://claude.ai/install", "uv": "https://astral.sh/uv/install"}[script]
    if SYSTEM == "windows":                     # output in UTF-8, as UTF8 reads it (else the console's code page)
        return ["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command",
                "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $OutputEncoding = [Text.Encoding]::UTF8; "
                "irm %s.ps1 | iex" % base]
    return ["/bin/bash", "-c", "curl -fsSL %s.sh | bash" % base] if script == "claude" else \
        ["/bin/sh", "-c", "curl -LsSf %s.sh | sh" % base]


def install_env(**extra):
    """The environment for install_cmd: this one plus extra. On Windows without PSModulePath: Windows PowerShell 5.1
    then builds its own, whereas one inherited from PowerShell 7 (Lumen started from pwsh) points at modules it can't
    load, and the installer fails at Get-ExecutionPolicy (ticket #18, seen on GitHub's Windows runner)."""
    env = dict(os.environ, **extra)
    if SYSTEM == "windows":                     # os.environ's names are upper case there: match any case
        for k in [k for k in env if k.upper() == "PSMODULEPATH"]:
            del env[k]
    return env


def exe_places(places):
    """The places a tool may be at; on Windows each one's .exe name comes first (tools there have it)."""
    out = []
    for p in places:
        if p and os.name == "nt" and not p.lower().endswith(".exe"):
            out.append(p + ".exe")
        out.append(p)
    return out


def claude_bin():
    places = (shutil.which("claude"), os.path.expanduser("~/.local/bin/claude"), "/opt/homebrew/bin/claude",
              "/usr/local/bin/claude", os.path.expanduser("~/.claude/local/claude"))
    if os.environ.get("LUMEN_CLAUDE_PATHS") is not None:      # tests: only these places (a computer without Claude)
        places = [os.path.expanduser(x) for x in os.environ["LUMEN_CLAUDE_PATHS"].split(os.pathsep) if x]
    for c in exe_places(places):
        if c and os.path.isfile(c) and os.access(c, os.X_OK):
            return c
    return None


CLAUDE_JOB = {"kind": None, "status": "idle", "out": "", "proc": None, "error": None, "started": 0}


# ------------------------------------------------------------------ one rule for all three: 連接 / 中斷連接
# 中斷連接 means the app stops using it. What the app owns (its ChatGPT sign-in, its Jev key) is deleted too; what it
# doesn't own (your Claude Code login, a Jev key in your environment or ~/.config/typesafe) is left as it is.

def _off_file():
    return os.path.join(APP, "connect_off.json")


def is_off(name):
    try:
        return name in json.load(open(_off_file(), encoding="utf-8"))
    except (OSError, ValueError):
        return False


def set_off(name, off):
    try:
        cur = set(json.load(open(_off_file(), encoding="utf-8")))
    except (OSError, ValueError):
        cur = set()
    (cur.add if off else cur.discard)(name)
    write_private(_off_file(), json.dumps(sorted(cur)))


# Fable is shown only where Anthropic says the plan can use it: the Help Center article "Claude Fable models on your plan"
# (support.claude.com/en/articles/15424964): not on Free; Pro (on usage credits), Max, Ultra and Team: yes; Enterprise: off until
# an admin turns it on, which nothing here can see, so it stays hidden. The plan is what `claude auth status` reports
# (subscriptionType). Not settled (other plan, unknown plan, an API key) = hidden. A run Claude Code refuses for the model
# hides it from then on, until the login changes.
FABLE_PLANS = ("pro", "max", "ultra", "team")
FABLE_EXTRA = ("pro", "team")     # Fable may cost extra here (Pro and Team standard seats: pay-as-you-go from the first use; the seat can't be seen)
_FABLE = {"refused": set(), "key": None, "at": 0.0, "ok": False}


def fable_allowed(d):
    """Does `claude auth status --json` (the dict d) describe a login whose plan can use Fable?"""
    if not d.get("loggedIn") or d.get("authMethod") != "claude.ai":
        return False
    if str(d.get("subscriptionType") or "").lower() not in FABLE_PLANS:
        return False
    key = hashlib.sha256(("%s|%s|%s" % (d.get("authMethod"), d.get("subscriptionType"), d.get("orgId"))).encode()).hexdigest()
    _FABLE["key"] = key                                 # kept in memory only; nothing of the account is shown or stored
    return key not in _FABLE["refused"]


def fable_now():
    """Fable allowed for the login right now (asks Claude Code's status, no model run; remembered for 30 s)."""
    exe = claude_bin()
    if not exe or is_off("claude"):
        return False
    if time.time() - _FABLE["at"] < 30:
        return _FABLE["ok"]
    try:
        s = subprocess.run([exe, "auth", "status", "--json"], capture_output=True, **UTF8, timeout=30)
        ok = fable_allowed(json.loads(s.stdout or "{}"))
    except Exception:                                   # noqa: BLE001
        ok = False
    _FABLE.update(at=time.time(), ok=ok)
    return ok


def fable_refused():
    """Claude Code refused a run because this account can't use the model: hide Fable until the login changes."""
    if not _FABLE["key"]:
        fable_now()
    if _FABLE["key"]:
        _FABLE["refused"].add(_FABLE["key"])
    _FABLE["at"] = 0.0


def claude_status():
    exe = claude_bin()
    out = {"installed": bool(exe), "logged_in": False, "fable": False, "fable_extra": False}
    if exe:
        try:
            v = subprocess.run([exe, "--version"], capture_output=True, **UTF8, timeout=20)
            out["version"] = v.stdout.strip().split(" ")[0]
            s = subprocess.run([exe, "auth", "status", "--json"], capture_output=True, **UTF8, timeout=30)
            d = json.loads(s.stdout or "{}")
            out.update({"logged_in": bool(d.get("loggedIn")), "method": d.get("authMethod"),
                        "plan": d.get("subscriptionType") or d.get("planTier"), "expires": d.get("loginExpiresAt")})
            out["fable"] = fable_allowed(d)
            out["fable_extra"] = str(d.get("subscriptionType") or "").lower() in FABLE_EXTRA
        except Exception as e:                   # noqa: BLE001 - reported to the page
            out["error"] = str(e)[:200]
    out["subscription"] = out.get("method") == "claude.ai"
    out["off"] = is_off("claude")
    out["connected"] = out["logged_in"] and not out["off"]
    out["fable"] = out["fable"] and out["connected"]
    j = CLAUDE_JOB
    if j["kind"] == "login" and j["status"] == "waiting":
        p = j.get("proc")
        if out["logged_in"]:
            j["status"] = "done"
            _stop_login()
        elif time.time() - j["started"] > 900:  # gave up in the browser: offer the button again
            _stop_login()
            j["status"] = "idle"
        elif p is not None and p.poll() is not None:
            j.update({"status": "error", "error": "登入沒有完成，請再按一次。", "proc": None})
    if j["kind"] == "install" and j["status"] == "running":
        out["install"] = install_progress()
    out["job"] = {"kind": j["kind"], "status": j["status"], "error": j["error"], "terminal": bool(j.get("terminal")),
                  "tail": j["out"][-300:] if j["kind"] == "install" and j["status"] == "error" else ""}
    return out


def install_progress():
    """How far the official installer has got, for the page's progress bar. The installer downloads the binary to
    ~/.claude/downloads/claude-<version>-<platform>; its full size is in the same release's manifest, from the same
    Anthropic server the installer uses (read once per install). The speed is over the last ~15 seconds."""
    j = CLAUDE_JOB
    now = time.time()
    p = {"phase": "start", "secs": int(now - j["started"])}
    d = os.path.expanduser("~/.claude/downloads")
    try:
        files = [f for f in os.listdir(d) if re.match(r"claude-\d[\w.]*-[a-z0-9]+-[a-z0-9]+(\.exe)?$", f)]   # .exe: Windows
    except OSError:
        files = []
    if not files:
        return p
    f = max(files, key=lambda x: os.path.getmtime(os.path.join(d, x)))
    try:
        got = os.path.getsize(os.path.join(d, f))
    except OSError:
        return p
    if "total" not in j or j.get("total_for") != f:
        m = re.match(r"claude-(\d[\w.]*)-([a-z0-9]+-[a-z0-9]+)(\.exe)?$", f)
        j["total_for"], j["total"] = f, None
        status, r = http("https://downloads.claude.ai/claude-code-releases/%s/manifest.json" % m.group(1), timeout=10)
        if status == 200 and isinstance(r, dict):
            j["total"] = ((r.get("platforms") or {}).get(m.group(2)) or {}).get("size")
    samples = [x for x in j.setdefault("samples", []) if now - x[0] <= 15] + [(now, got)]
    j["samples"] = samples
    speed = (samples[-1][1] - samples[0][1]) / (samples[-1][0] - samples[0][0]) if len(samples) > 1 and \
        samples[-1][0] > samples[0][0] else 0
    total = j.get("total")
    p.update({"phase": "download", "mb": round(got / 1e6, 1), "total_mb": round(total / 1e6) if total else None,
              "pct": min(100, int(got * 100 / total)) if total else None, "speed": round(speed / 1e6, 2)})
    if total and got >= total:
        p["phase"] = "setup"                  # downloaded: the installer checks and installs it
    elif total and speed > 0:
        p["eta"] = int((total - got) / speed)
    return p


RELEASES = "https://downloads.claude.ai/claude-code-releases"


def _curl_home():
    """Some networks reach Anthropic's download server far more slowly over IPv6, which curl tries first (measured on
    one: 5 MB/s over IPv4, 0.25 MB/s over IPv6, so the 380 MB download took 25 minutes instead of 75 seconds). Before
    installing, download from the release for 3 seconds over each and, if IPv4 is clearly faster, hand the installer a
    curl config that prefers it (`CURL_HOME`, read by curl itself). The installer stays as published: same script,
    same server, same checksum check. Returns the folder for CURL_HOME, or None to leave curl as it is."""
    if SYSTEM != "mac":                         # Windows' installer downloads with PowerShell: CURL_HOME means nothing to it
        return None
    import platform
    plat = "darwin-arm64" if platform.machine() == "arm64" else "darwin-x64"
    try:
        ver = subprocess.run(["curl", "-fsSL", "-m", "10", RELEASES + "/latest"], capture_output=True, **UTF8,
                             timeout=15).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return None
    if not re.match(r"^\d+\.\d+\.\d+", ver):
        return None
    url = "%s/%s/%s/claude" % (RELEASES, ver, plat)

    def speed(flag):        # bytes in 3 seconds, one after the other: the first MB come fast on either route
        try:
            r = subprocess.run(["curl", flag, "-s", "-o", "/dev/null", "-r", "0-99999999", "-m", "3",
                                "-w", "%{size_download}", url], capture_output=True, **UTF8, timeout=8)
            return float(r.stdout or 0) / 3
        except (OSError, subprocess.TimeoutExpired, ValueError):
            return 0.0
    out = {f: speed(f) for f in ("-4", "-6")}
    CLAUDE_JOB["route"] = {"ipv4": round(out["-4"] / 1e6, 2), "ipv6": round(out["-6"] / 1e6, 2)}
    if out["-4"] > 1.5 * out["-6"]:
        d = os.path.join(APP, "curl")
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, ".curlrc"), "w") as f:
            f.write("# written by Lumen: this network downloads Claude Code faster over IPv4\nipv4\n")
        return d
    return None


def _install():
    """Anthropic's recommended native installer, unmodified (code.claude.com/docs/en/setup); then straight on to
    sign-in, so connecting Claude is one click."""
    j = CLAUDE_JOB
    j.update({"kind": "install", "status": "running", "out": "", "error": None, "started": time.time(), "samples": []})
    j.pop("total", None)
    j.pop("route", None)
    try:
        env = install_env()
        ch = _curl_home()
        if j["status"] != "running":              # cancelled while measuring
            return
        if ch:
            env["CURL_HOME"] = ch
        p = start_tree(install_cmd("claude"), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                       stderr=subprocess.STDOUT, **UTF8, errors="replace", env=env)
        j["proc"] = p
        for line in p.stdout:
            j["out"] += line
        p.wait()
        if j["status"] != "running" or j.get("proc") is not p:    # cancelled (or a newer install took over)
            return
        j["proc"] = None
        if p.returncode == 0 and claude_bin():
            j["status"] = "done"
            claude_login()
        else:
            j.update({"status": "error", "error": "安裝沒有完成，請再試一次（代碼 %s）。" % p.returncode})
    except Exception as e:                       # noqa: BLE001
        j.update({"status": "error", "error": str(e)[:300], "proc": None})


def claude_connect():
    """The one button: install Claude Code if it isn't there, then sign in."""
    p = CLAUDE_JOB.get("proc")
    if CLAUDE_JOB["status"] == "running" or (CLAUDE_JOB["kind"] == "install" and p and p.poll() is None):
        return 409, {"error": "正在安裝 Claude Code，請稍等"}
    set_off("claude", False)
    if claude_bin() and claude_status()["logged_in"]:    # already signed in to Claude Code: just use it again
        return 200, {"ok": True, "step": "done"}
    if not claude_bin():
        threading.Thread(target=_install, daemon=True).start()
        return 200, {"ok": True, "step": "install"}
    return claude_login()


def _stop_login():
    if CLAUDE_JOB["kind"] != "login":          # an install's process is the installer's: claude_cancel stops that
        return
    p = CLAUDE_JOB.get("proc")
    if p and p.poll() is None:
        kill_tree(p, hard=False)
    CLAUDE_JOB["proc"] = None


def claude_login():
    """Sign-in happens entirely in Anthropic's own flow. The app starts the official, unmodified
    `claude auth login` in the background with no input and its output thrown away: Claude Code itself opens
    Anthropic's sign-in page in the browser and itself receives the result on its own local port. The app never
    sees a login link, code or token, and controls no other app (so macOS asks nothing). It only polls
    `claude auth status`."""
    exe = claude_bin()
    if not exe:
        return 400, {"error": "還沒安裝 Claude Code"}
    _stop_login()
    p = start_tree([exe, "auth", "login", "--claudeai"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL)
    CLAUDE_JOB.update({"kind": "login", "status": "waiting", "error": None, "started": time.time(), "proc": p})
    return 200, {"ok": True, "step": "login"}


def claude_terminal():
    """The fallback when the browser didn't show the sign-in page: the same official command in a Terminal window
    the user works in. The app writes a one-line .command file (a .cmd file on Windows) and opens it (an ordinary
    file open, so macOS asks no permission to control Terminal); it never reads that window."""
    exe = claude_bin()
    if not exe:
        return 400, {"error": "還沒安裝 Claude Code"}
    _stop_login()
    say = ("登入 Claude Code：瀏覽器會打開 Anthropic 的登入頁面。",
           "在那裡登入並按 Authorize；如果瀏覽器沒有打開，照下面的說明複製網址。")
    if SYSTEM == "windows":                       # a .cmd file opens in a console window; chcp: its lines are UTF-8
        path = os.path.join(APP, "Claude login.cmd")
        with open(path, "w", encoding="utf-8", newline="\r\n") as f:
            # %% : a % in the path stays a %; pause: the window stays open, as Terminal's does
            f.write('@echo off\nchcp 65001 >nul\necho %s\necho %s\necho.\n"%s" auth login --claudeai\npause\n'
                    % (say + (exe.replace("%", "%%"),)))
    else:
        path = os.path.join(APP, "Claude login.command")
        with open(path, "w", encoding="utf-8") as f:
            f.write("#!/bin/sh\necho '%s'\necho '%s'\necho\n%s auth login --claudeai\n" % (say + (shlex.quote(exe),)))
        os.chmod(path, 0o700)
    err = open_with_system(path)
    if err:
        return 500, {"error": "打不開終端機：%s" % err}
    CLAUDE_JOB.update({"kind": "login", "status": "waiting", "error": None, "started": time.time(), "proc": None,
                       "terminal": True})
    return 200, {"ok": True}


def claude_disconnect():
    """The app stops using Claude. Your Claude Code login stays: you may use Claude Code elsewhere."""
    claude_cancel()
    set_off("claude", True)
    return 200, {"ok": True}


def claude_cancel():
    """取消: stops the sign-in, or the installer with everything it started (curl, the downloaded binary's setup:
    they share its process group)."""
    _stop_login()
    p = CLAUDE_JOB.get("proc")
    CLAUDE_JOB.update({"status": "idle", "proc": None})       # first, so the install thread doesn't report an error
    if p and p.poll() is None:
        kill_tree(p, hard=False)
        try:
            p.wait(timeout=5)
        except subprocess.TimeoutExpired:
            kill_tree(p)
    return 200, {"ok": True}


# ------------------------------------------------------------------ ChatGPT (Sign in with ChatGPT, open-source flow)

AUTH = "https://auth.openai.com/api/accounts/authorize"
TOKEN = "https://auth.openai.com/api/accounts/oauth/token"
DISCOVERY = "https://auth.openai.com/.well-known/openid-configuration"
RESOURCE = "https://api.openai.com/v1"
SCOPES = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct"
PENDING = {}        # state -> {verifier, nonce, client_id, redirect, started}
REFRESH_LOCK = threading.Lock()
REFRESH_FAIL = {"invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired",
                "refresh_token_invalidated", "refresh_token_reused"}


def b64u(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def unb64u(s):
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def gpt_file():
    return os.path.join(APP, "chatgpt.json")


def gpt_load():
    try:
        return json.load(open(gpt_file(), encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def gpt_save(d):
    write_private(gpt_file(), json.dumps(d, indent=1))


def host_id():
    """One id per Mac, reused for every sign-in (ext_agent_host_id)."""
    d = gpt_load()
    if not d.get("host_id"):
        import uuid
        d["host_id"] = "urn:uuid:" + str(uuid.uuid4())
        gpt_save(d)
    return d["host_id"]


def auth_url(retry=False):
    """The authorization URL for a fresh attempt (and its PKCE verifier, state and nonce, kept until the
    browser comes back)."""
    d = gpt_load()
    hid = host_id()
    verifier = b64u(secrets.token_bytes(48))
    state, nonce = b64u(secrets.token_bytes(24)), b64u(secrets.token_bytes(24))
    client_id = d.get("client_id") or "dynamic_agent_client"
    redirect = "http://127.0.0.1:%d/auth/callback" % PORT          # "Do not substitute with localhost."
    q = {"response_type": "code", "client_id": client_id, "redirect_uri": redirect, "scope": SCOPES,
         "resource": RESOURCE, "state": state, "nonce": nonce, "code_challenge_method": "S256",
         "code_challenge": b64u(hashlib.sha256(verifier.encode()).digest()), "ext_agent_host_id": hid}
    if client_id == "dynamic_agent_client":
        q["agent_name_hint"] = APP_NAME
    else:
        if d.get("id_token"):
            q["id_token_hint"] = d["id_token"]
    for k in [k for k, v in PENDING.items() if time.time() - v["started"] > 900]:
        PENDING.pop(k, None)
    PENDING[state] = {"verifier": verifier, "nonce": nonce, "client_id": client_id, "redirect": redirect,
                      "started": time.time(), "retry": retry}
    return AUTH + "?" + urllib.parse.urlencode(q, quote_via=urllib.parse.quote)


def gpt_start():
    url = auth_url()
    open_with_system(url)                       # the system browser, where the user is signed in to ChatGPT
    return 200, {"ok": True}


def verify_id_token(tok, client_id, nonce):
    """Claims of an ID token after checking its RS256 signature against OpenAI's published keys."""
    h, p, s = tok.split(".")
    header, claims = json.loads(unb64u(h)), json.loads(unb64u(p))
    if header.get("alg") != "RS256":
        raise ValueError("unexpected token algorithm")
    _, disc = http(DISCOVERY)
    _, jwks = http(disc["jwks_uri"])
    key = next((k for k in jwks.get("keys", []) if k.get("kid") == header.get("kid")), None)
    if not key:
        raise ValueError("unknown signing key")
    n, e = int.from_bytes(unb64u(key["n"]), "big"), int.from_bytes(unb64u(key["e"]), "big")
    size = (n.bit_length() + 7) // 8
    em = pow(int.from_bytes(unb64u(s), "big"), e, n).to_bytes(size, "big")
    prefix = bytes.fromhex("3031300d060960864801650304020105000420")       # DigestInfo for SHA-256
    digest = hashlib.sha256((h + "." + p).encode()).digest()
    if em != b"\x00\x01" + b"\xff" * (size - 3 - len(prefix) - 32) + b"\x00" + prefix + digest:
        raise ValueError("bad token signature")
    aud = claims.get("aud")
    if claims.get("iss") != "https://auth.openai.com" or client_id not in (aud if isinstance(aud, list) else [aud]):
        raise ValueError("token not for this app")
    if claims.get("exp", 0) < time.time() or claims.get("nonce") != nonce:
        raise ValueError("token expired or replayed")
    return claims


def gpt_callback(q):
    """The browser comes back here from OpenAI. No cookie (it's a cross-site navigation): the one-time `state`
    is what ties it to the sign-in this app started. Returns (status, html), or (302, url) to send the browser
    straight on to a fresh authorization."""
    state = (q.get("state") or [""])[0]
    pend = PENDING.pop(state, None)
    if not pend:
        return 400, page("連接沒有完成", "這個登入連結已經用過或過期了。回到 Lumen 再按一次「Continue with ChatGPT」。")
    if q.get("error"):
        return 200, page("沒有連接 ChatGPT", "你在 ChatGPT 的頁面沒有同意。回到 Lumen 隨時可以再試。")
    issued = (q.get("client_id") or [""])[0] or pend["client_id"]
    if pend["client_id"] != "dynamic_agent_client" and issued != pend["client_id"]:
        return 400, page("連接沒有完成", "OpenAI 回傳的 App 編號和之前的不一樣，為了安全沒有接受。")
    if issued == "dynamic_agent_client":
        return 400, page("連接沒有完成", "OpenAI 沒有回傳這個 App 的編號。")
    d = gpt_load()
    if d.get("client_id") != issued:              # "retain the issued client_id" (never dynamic_agent_client)
        d["client_id"] = issued
        gpt_save(d)
    status, tok = http(TOKEN, {"grant_type": "authorization_code", "client_id": issued, "code": q["code"][0],
                               "code_verifier": pend["verifier"], "redirect_uri": pend["redirect"],
                               "resource": RESOURCE}, form=True)
    if isinstance(tok, dict) and tok.get("error") == "invalid_grant" and not pend.get("retry"):
        # OpenAI's docs: "discard that code and start a fresh authorization with the issued client ID retained
        # for this attempt". The user is already signed in, so the browser goes straight on.
        return 302, auth_url(retry=True)
    if status != 200 or not isinstance(tok, dict) or "access_token" not in tok:
        return 400, page("連接沒有完成", "換取登入憑證失敗（%s）：%s" % (status, str(tok)[:200]))
    try:
        claims = verify_id_token(tok["id_token"], issued, pend["nonce"]) if tok.get("id_token") else {}
    except Exception as e:                       # noqa: BLE001
        return 400, page("連接沒有完成", "登入憑證檢查失敗：%s" % e)
    d = gpt_load()
    d.update({"client_id": issued, "access_token": tok["access_token"], "refresh_token": tok.get("refresh_token"),
              "id_token": tok.get("id_token"), "scope": tok.get("scope", ""),
              "expires_at": time.time() + int(tok.get("expires_in") or 3600),
              "email": claims.get("email"), "connected_at": time.time(), "welcomed": False})
    gpt_save(d)
    if "chatgpt.tokens.use.direct" not in d["scope"].split():
        return 200, page("已登入，但沒有方案使用權", "你登入了 ChatGPT，但沒有同意讓這個 App 使用你的 ChatGPT 方案。回到 Lumen 可以再連接一次。")
    return 200, page("已連接 ChatGPT", "可以關掉這個分頁，回到 Lumen。")


def page(title, text):
    return ("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>%s</title>"
            "<body style='font:16px -apple-system,sans-serif;max-width:520px;margin:80px auto;padding:0 16px;"
            "color:#222;background:#fafafa'><h2>%s</h2><p>%s</p>" % (title, title, text))


def gpt_token():
    """A valid access token, refreshed when near expiry; None when not connected."""
    with REFRESH_LOCK, open(gpt_file() + ".lock", "a") as lk:
        try:                                     # another app process may be refreshing: a refresh token is used once
            import fcntl
            fcntl.flock(lk, fcntl.LOCK_EX)
        except ImportError:                      # Windows: one process at a time is the norm there
            pass
        d = gpt_load()
        if not d.get("access_token"):
            return None
        if time.time() < d.get("expires_at", 0) - 120:
            return d["access_token"]
        if not d.get("refresh_token"):
            return None
        status, tok = http(TOKEN, {"grant_type": "refresh_token", "client_id": d["client_id"],
                                   "refresh_token": d["refresh_token"], "resource": RESOURCE}, form=True)
        if status == 200 and isinstance(tok, dict) and tok.get("access_token"):
            d.update({"access_token": tok["access_token"], "refresh_token": tok.get("refresh_token") or d["refresh_token"],
                      "id_token": tok.get("id_token") or d.get("id_token"), "scope": tok.get("scope") or d.get("scope"),
                      "expires_at": time.time() + int(tok.get("expires_in") or 3600)})
            gpt_save(d)
            return d["access_token"]
        code = tok.get("error") if isinstance(tok, dict) else ""
        if code in REFRESH_FAIL:                 # sign in again with the saved client id
            for k in ("access_token", "refresh_token"):
                d.pop(k, None)
            gpt_save(d)
        return None


def gpt_status():
    d = gpt_load()
    out = {"connected": bool(d.get("access_token") or d.get("refresh_token")), "email": d.get("email"),
           "plan_use": "chatgpt.tokens.use.direct" in (d.get("scope") or "").split(),
           "welcome": bool(d.get("access_token")) and not d.get("welcomed")}
    return out


MODEL_CACHE = {"at": 0, "rows": None}


def model_tier(desc):
    """fast | balanced | strong, from OpenAI's own description of the model in the account's catalogue."""
    d = (desc or "").lower()
    if any(w in d for w in ("fast", "affordable", "simple", "easier", "mini", "lightweight")):
        return "fast"
    if any(w in d for w in ("balanced", "general", "everyday")):
        return "balanced"
    if any(w in d for w in ("frontier", "most capable", "flagship", "strongest", "complex", "deep", "advanced",
                            "powerful", "best")):
        return "strong"
    return "balanced"


def gpt_models():
    """The models the user's plan offers (its catalogue costs no plan usage), each with a tier."""
    if MODEL_CACHE["rows"] is not None and time.time() - MODEL_CACHE["at"] < 600:
        return 200, {"models": [m["slug"] for m in MODEL_CACHE["rows"]], "list": MODEL_CACHE["rows"]}
    t = gpt_token()
    if not t:
        return 400, {"error": "還沒連接 ChatGPT，或登入過期了"}
    status, r = http(RESOURCE + "/models", headers={"Authorization": "Bearer " + t})
    if status != 200 or not isinstance(r, dict):
        return 502, {"error": "OpenAI 回應 %s：%s" % (status, str(r)[:200])}
    rows = r.get("models") or r.get("data") or []          # the catalogue comes as {"models": [...]}
    out = []
    for m in sorted(rows, key=lambda m: m.get("priority") or 99):
        slug = m.get("slug") or m.get("id")
        if not slug or m.get("visibility", "list") != "list":
            continue
        desc = m.get("description") or ""
        out.append({"slug": slug, "name": m.get("display_name") or slug, "tier": model_tier(desc),
                    "legacy": "legacy" in desc.lower(), "description": desc})
    MODEL_CACHE.update(at=time.time(), rows=out)
    return 200, {"models": [m["slug"] for m in out], "list": out}


def gpt_pick(level):
    """A model for a question of this level (0 easy … 2 hard): the plan's own default for most, its fastest for
    easy ones, its strongest for hard ones; newer before legacy."""
    code, r = gpt_models()
    rows = r.get("list") or [] if code == 200 else []
    if not rows:
        return None
    rank = {"fast": 0, "balanced": 1, "strong": 2}
    if level <= 0:
        cands = sorted(rows, key=lambda m: (rank[m["tier"]], m["legacy"]))
    elif level >= 2:
        cands = sorted(rows, key=lambda m: (-rank[m["tier"]], m["legacy"]))
    else:
        cands = [m for m in rows if not m["legacy"]] or rows               # the catalogue's first: OpenAI's default
    return cands[0]["slug"]


def gpt_welcomed():
    d = gpt_load()
    d["welcomed"] = True
    gpt_save(d)
    return 200, {"ok": True}


def gpt_signout():
    d = gpt_load()
    if d.get("refresh_token") and d.get("client_id"):
        try:
            _, disc = http(DISCOVERY)
            if isinstance(disc, dict) and disc.get("revocation_endpoint"):
                http(disc["revocation_endpoint"], {"token": d["refresh_token"], "token_type_hint": "refresh_token",
                                                   "client_id": d["client_id"]}, form=True)
        except Exception:                        # noqa: BLE001 - cleared locally anyway
            pass
    for k in ("access_token", "refresh_token", "id_token", "scope", "expires_at", "email"):
        d.pop(k, None)
    gpt_save(d)                                  # client_id and host_id stay: the next sign-in reuses them
    return 200, {"ok": True}


# ------------------------------------------------------------------ Jev (the user's own TypeSafe key)

JEV_FILE_NAME = "jev_key"
JEV_SHARED = os.path.expanduser("~/.config/typesafe/api_key")


def jev_file():
    return os.path.join(APP, JEV_FILE_NAME)


def jev_load_into_env():
    """At start-up: the app's saved key becomes TYPESAFE_API_KEY for the app and the tools it runs."""
    try:
        k = open(jev_file(), encoding="utf-8").read().strip()
    except OSError:
        return
    if k:
        os.environ["TYPESAFE_API_KEY"] = k


def jev_status():
    if os.path.exists(jev_file()):
        src = "app"
    elif os.environ.get("TYPESAFE_API_KEY"):
        src = "env"
    elif os.path.exists(JEV_SHARED):
        src = "shared"
    else:
        src = None
    off = is_off("jev")
    return {"has_key": bool(src), "source": src, "off": off, "connected": bool(src) and not off}


def jev_test(key):
    status, r = http("https://api.typesafe.ai/v1/systemone",
                     {"model": "jev-latest", "state": "The sky is blue.",
                      "questions": {"t": {"type": "noul", "instructions": "Is the sky blue in the state?",
                                          "criteria": {"true": "Yes.", "false": "No."}}}},
                     headers={"Authorization": "Bearer " + key}, timeout=30)
    return status == 200 and isinstance(r, dict) and "answers" in r, status, r


def jev_why(status):
    """Why a test of the key failed: only an answer about the key itself blames the key."""
    if status in (401, 403):
        return "Jev 不接受這把金鑰，請再檢查一次（代碼 %s）。" % status
    if not status:
        return "連接不上 Jev，請檢查網路，再試一次。"
    if status in (402, 429):
        return "Jev 的額度用完，或請求太多，請稍後再試（代碼 %s）。" % status
    if 400 <= status < 500:
        return "Jev 沒有接受這次測試，請檢查金鑰（代碼 %s）。" % status
    return "Jev 暫時沒有回應，請稍後再試（代碼 %s）。" % status


def jev_save(body):
    key = str(body.get("key") or "").strip()
    if not key or len(key) > 500 or any(c.isspace() for c in key):
        return 400, {"error": "這不像一把金鑰"}
    try:
        ok, status, r = jev_test(key)
    except OSError:                              # no network, no answer in time
        ok, status = False, 0
    if not ok:
        return 400, {"error": jev_why(status)}
    write_private(jev_file(), key)
    os.environ["TYPESAFE_API_KEY"] = key
    set_off("jev", False)
    return 200, {"ok": True}


def jev_connect():
    """連接 with a key already on this computer (environment or ~/.config/typesafe): use it again."""
    st = jev_status()
    if st["source"] in ("env", "shared"):
        set_off("jev", False)
        return 200, {"ok": True}
    return 200, {"ok": True, "need_key": True}


def jev_remove():
    """中斷連接: the app's own key is deleted; a key of yours elsewhere is left, and the app stops using it."""
    try:
        k = open(jev_file(), encoding="utf-8").read().strip()
        os.remove(jev_file())
        if os.environ.get("TYPESAFE_API_KEY") == k:
            del os.environ["TYPESAFE_API_KEY"]
    except OSError:
        pass
    set_off("jev", True)
    return 200, {"ok": True, "status": jev_status()}
