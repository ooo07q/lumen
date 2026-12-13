"""Adding something from outside to the notes: a web address becomes a raw note (a page through html2md, a YouTube video as
its title, description and transcript). Stdlib only. server.py saves the notes; this file only fetches and shapes them.

Only public addresses are fetched: every host (and every redirect) must resolve to public internet addresses, so a link
can't make Lumen read this computer or the local network. The page itself is not kept, only the note made from it."""
import datetime
import ipaddress
import json
import re
import socket
import urllib.error
import urllib.request
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse, urlunparse

MAX_BYTES = 60 * 1024 * 1024   # a PDF or an image behind a link is saved too
TIMEOUT = 20
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Lumen/0.2 (a local notes app; one page at a time)"
TRACK = re.compile(r"^(utm_\w+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|yclid|igshid|igsh|mc_cid|mc_eid|_hsenc|_hsmi|"
                   r"mkt_tok|ref|ref_src|ref_url|spm|si|feature|share|ocid|cmpid|_ga|_gl|from|source)$", re.I)
WORDS = {"zh": ("影片說明", "字幕"), "en": ("Video description", "Transcript"), "ja": ("動画の説明", "字幕"), "ko": ("영상 설명", "자막")}


class Refused(Exception):
    """A page Lumen could not read, with why: `code` tells the app what to say and what to offer (addsrc.js PROBLEM);
    the message is the fallback. local, notweb, nohost, offline, timeout, login, blocked, gone, region, server, http, big,
    file."""
    def __init__(self, msg, code="http"):
        super().__init__(msg)
        self.code = code


def youtube_id(url):
    u = urlparse(url)
    h = (u.hostname or "").lower().removeprefix("www.").removeprefix("m.")
    if h == "youtu.be":
        v = u.path.strip("/").split("/")[0]
    elif h in ("youtube.com", "music.youtube.com"):
        v = dict(parse_qsl(u.query)).get("v") or (re.match(r"/(?:shorts|live|embed)/([\w-]{11})", u.path) or [None, None])[1]
    else:
        return None
    return v if v and re.fullmatch(r"[\w-]{11}", v) else None


def same(url):
    """The address with what doesn't change the page taken off (tracking parameters, #part, www., a last /): two links
    to the same page give the same string. A YouTube video is its id, however it was linked."""
    url = (url or "").strip()
    v = youtube_id(url)
    if v:
        return "youtube:" + v
    u = urlparse(url)
    if u.scheme not in ("http", "https"):
        return url
    host = (u.hostname or "").lower().removeprefix("www.")
    port = "" if u.port in (None, 80, 443) else ":%d" % u.port
    q = sorted((k, x) for k, x in parse_qsl(u.query, keep_blank_values=True) if not TRACK.match(k))
    return urlunparse(("https", host + port, u.path.rstrip("/") or "/", "", urlencode(q), ""))


def clean(url):
    """The address to keep in the note: the user's link without the tracking parameters and #part."""
    u = urlparse(url)
    q = [(k, x) for k, x in parse_qsl(u.query, keep_blank_values=True) if not TRACK.match(k)]
    return urlunparse((u.scheme, u.netloc, u.path, u.params, urlencode(q), ""))


def check(url):
    """Raises Refused unless `url` is http(s) and its host resolves only to public addresses."""
    u = urlparse(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise Refused("這不是網頁的網址。", "notweb")
    host = u.hostname.rstrip(".").lower()
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal", ".lan", ".home.arpa")):
        raise Refused("這是本機或內部網路的網址，Lumen 不會讀取。", "local")
    try:
        infos = socket.getaddrinfo(host, u.port or (443 if u.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except (socket.gaierror, UnicodeError):
        raise Refused("找不到這個網站，請檢查網址。", "nohost")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        if getattr(ip, "ipv4_mapped", None):
            ip = ip.ipv4_mapped
        if not ip.is_global or ip.is_multicast:
            raise Refused("這是本機或內部網路的網址，Lumen 不會讀取。", "local")


class _Hop(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check(urljoin(req.full_url, newurl))         # a redirect can't lead inside either
        return super().redirect_request(req, fp, code, msg, headers, newurl)


CHALLENGE = re.compile(r"cf-chl|challenge-platform|cf_chl_opt|_Incapsula_|px-captcha|perimeterx|datadome|"
                       r"<title>\s*(Just a moment|Attention Required|Access denied|Are you a robot|Verify you are human)", re.I)


def fetch(url, ssl_ctx=None, headers=None):
    """(bytes, content type, final url) of a public address; at most MAX_BYTES. Raises Refused with why not."""
    import http.client
    check(url)
    op = urllib.request.build_opener(_Hop, urllib.request.HTTPSHandler(context=ssl_ctx))
    h = {"User-Agent": UA, "Accept": "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
         "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8,ja;q=0.6,ko;q=0.5"}
    h.update(headers or {})
    try:
        with op.open(urllib.request.Request(url, headers=h), timeout=TIMEOUT) as r:
            n = int(r.headers.get("Content-Length") or 0)
            if n > MAX_BYTES:
                raise Refused("這個檔案太大，Lumen 沒有儲存。", "big")
            data = r.read(MAX_BYTES + 1)
            if len(data) > MAX_BYTES:
                raise Refused("這個檔案太大，Lumen 沒有儲存。", "big")
            return data, (r.headers.get("Content-Type") or "").lower(), r.geturl()
    except urllib.error.HTTPError as e:
        try:
            page = e.read(200000).decode("utf-8", "replace")
        except Exception:
            page = ""
        c = e.code
        if c in (403, 429, 503) and CHALLENGE.search(page) or c == 429:
            raise Refused("這個網站擋下了 Lumen。", "blocked")
        if c in (401, 407):
            raise Refused("這個網頁要登入才看得到。", "login")
        if c == 403:
            raise Refused("這個網站不讓 Lumen 讀取。", "blocked")
        if c in (404, 410):
            raise Refused("這個網頁已經不存在。", "gone")
        if c == 451:
            raise Refused("這個網頁不開放給你所在的地區。", "region")
        if c >= 500:
            raise Refused("這個網站暫時出了問題。", "server")
        raise Refused("這個網頁打不開。", "http")
    except (socket.timeout, TimeoutError):
        raise Refused("這個網站太久沒有回應。", "timeout")
    except (urllib.error.URLError, OSError, http.client.HTTPException) as e:
        why = getattr(e, "reason", None)
        if isinstance(why, Refused):
            raise why
        if isinstance(why, (socket.timeout, TimeoutError)):
            raise Refused("這個網站太久沒有回應。", "timeout")
        if isinstance(why, socket.gaierror):
            raise Refused("找不到這個網站，請檢查網址。", "nohost")
        raise Refused("連接不上這個網站。", "offline")


def body_chars(text):
    """How much readable text a note has: no frontmatter, link targets, image links or markup."""
    b = re.sub(r"\A---\n.*?\n---\n", "", text, flags=re.S)
    b = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", b)
    b = re.sub(r"\]\([^)]*\)", "]", b)
    return len(re.sub(r"[\s#*_>`\[\]|-]+", "", b))


LOGIN_PATH = re.compile(r"/(log-?in|sign-?in|sign_in|auth|sso|accounts?/(log-?in|sign-?in)|session/new)\b", re.I)
PAYWALL = re.compile(r"""class=["'][^"']*\b(paywall|subscriber-only|subscribers-only|premium-content|meteredContent|"""
                     r"""regwall|piano-(offer|paywall)|tp-modal)""", re.I)
NOSCRIPT_JS = re.compile(r"<noscript[^>]*>.{0,400}?(enable|turn on|requires?|啟用|開啟|有効|활성화).{0,60}?javascript", re.I | re.S)


def _ld(html):
    """What the page says of itself in its JSON-LD: (free to read? None if it doesn't say, article text, word count)."""
    free, body, words = None, "", 0
    for m in re.finditer(r"<script[^>]+application/ld\+json[^>]*>(.*?)</script>", html, re.I | re.S):
        try:
            d = json.loads(m.group(1).strip())
        except ValueError:
            continue
        stack = [d]
        while stack:
            x = stack.pop()
            if isinstance(x, list):
                stack += x
            elif isinstance(x, dict):
                v = x.get("isAccessibleForFree")
                if v is not None and str(v).lower() in ("false", "0", "no"):
                    free = False
                if isinstance(x.get("articleBody"), str) and len(x["articleBody"]) > len(body):
                    body = x["articleBody"]
                try:
                    words = max(words, int(x.get("wordCount") or 0))
                except (TypeError, ValueError):
                    pass
                stack += [v for v in x.values() if isinstance(v, (dict, list))]
    return free, body, words


def _visible(html):
    """All the text the page shows without running its scripts."""
    t = re.sub(r"<(script|style|noscript|template|svg)\b.*?</\1>", " ", html, flags=re.I | re.S)
    t = re.sub(r"<[^>]+>", " ", t)
    return len(re.sub(r"\s+", "", t))


def _words(text):
    return len(re.findall(r"[A-Za-z0-9\u00C0-\u024F]+", text)) + len(re.findall(r"[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]", text)) // 2


def page(url, ssl_ctx=None, job=None):
    """What a web address gives. {title, text} for a page read in full; with `problem` (login, paywall, blocked, script,
    thin) when it was not, judged from the page's own signals (its JSON-LD, its description, a login form, a bot check,
    a page that needs its scripts), and `partial` when what was read is still worth keeping. A PDF or an image behind the
    link: {file: name, data, ctype}. The page itself isn't kept: the note's `source:` is its address. `job`: the id
    html2md.stop() ends the taking apart with (it raises html2md.Stopped)."""
    import html2md
    data, ctype, final = fetch(url, ssl_ctx)
    src = clean(url)
    fname = (urlparse(final).path.rsplit("/", 1)[-1] or urlparse(final).hostname or "file")
    if ctype.startswith("application/pdf") or data[:5] == b"%PDF-":
        return {"file": fname if fname.lower().endswith(".pdf") else fname + ".pdf", "data": data, "ctype": "pdf"}
    if ctype.startswith("image/"):
        ext = "." + ctype.split("/")[1].split(";")[0].replace("jpeg", "jpg").replace("svg+xml", "svg")
        return {"file": fname if "." in fname else fname + ext, "data": data, "ctype": "image"}
    if ctype.startswith("text/plain") or ctype.startswith("text/markdown"):
        text = html2md.decode(data).strip()
        title = (text.splitlines() or [""])[0].strip("# ").strip()[:80] or fname
        return {"title": title, "text": note(title, text, src)}
    if ctype and "html" not in ctype and "xml" not in ctype:
        raise Refused("這個網址是一個檔案，不是網頁。", "file")
    html = html2md.decode(data)
    title, text = html2md.convert_apart(html, None, source=src, jid=job)
    title = title.strip() or urlparse(final).hostname
    got = body_chars(text)
    free, ld_body, ld_words = _ld(html)
    desc = re.search(r"""<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]+content=["']([^"']*)""", html, re.I)
    desc = len(re.sub(r"\s+", "", desc.group(1))) if desc else 0
    out = {"title": title, "text": text}
    moved = urlparse(final)
    if final != url and (LOGIN_PATH.search(moved.path) or re.match(r"(login|signin|auth|accounts?|sso)\.", moved.hostname or "")):
        return dict(out, problem="login", partial=False)
    if CHALLENGE.search(html[:20000]) and got <= desc + 40:
        return dict(out, problem="blocked", partial=False)
    if ld_body and len(re.sub(r"\s+", "", ld_body)) > got * 1.25:   # the page's own article text is fuller: use it
        fm = text[:text.index("\n---\n", 4) + 5] if text.startswith("---") else ""
        text = fm + "\n" + ld_body.strip() + "\n"
        got = body_chars(text)
        out["text"] = text
    if free is False:
        return dict(out, problem="paywall", partial=got > 0)
    lines = [x for x in re.sub(r"\A---\n.*?\n---\n", "", text, flags=re.S).splitlines() if x.strip()]
    gate = [x for x in lines if re.search(r"\]\([^)]*(log-?in|sign-?in|sign-?up|register|onboarding|/auth|redirect_after_login)", x, re.I)]
    if len(gate) >= 2 and len(gate) * 3 >= len(lines):   # a third of what shows is "log in / sign up": a login wall
        return dict(out, problem="login", partial=False)
    if got <= desc:                                  # less text than the page's own one-line summary
        if re.search(r"""<input[^>]+type=["']?password""", html, re.I):
            return dict(out, problem="login", partial=False)
        if NOSCRIPT_JS.search(html) or (_visible(html) <= got + desc + 80 and len(re.findall(r"<script\b", html, re.I)) >= 3):
            return dict(out, problem="script", partial=False)
        return dict(out, problem="thin", partial=got > 0)
    if ld_words and _words(text) < ld_words * 0.5:   # the page counts more words than were read
        return dict(out, problem="paywall" if PAYWALL.search(html) else "thin", partial=True)
    if PAYWALL.search(html) and re.search(r"""<input[^>]+type=["']?password""", html, re.I) and _visible(html) > got * 3:
        return dict(out, problem="paywall", partial=True)
    return out


def note(title, body, source="", extra=()):
    """A raw note in Web Clipper's shape: title, source, created, then the text."""
    import html2md
    fm = ["---", "title: " + html2md.yaml_str(title)]
    if source:
        fm.append("source: " + html2md.yaml_str(source))
    fm += list(extra)
    fm += ["created: " + datetime.date.today().isoformat(), "---"]
    return "\n".join(fm) + "\n" + body.strip() + "\n"


def _json_after(text, key):
    i = text.find(key)
    if i < 0:
        return None
    j = text.find("{", i)
    try:
        return json.JSONDecoder().raw_decode(text[j:])[0]
    except ValueError:
        return None


def _stamp(sec):
    sec = int(sec)
    return "%d:%02d:%02d" % (sec // 3600, sec // 60 % 60, sec % 60) if sec >= 3600 else "%02d:%02d" % (sec // 60, sec % 60)


def _transcript(tracks, ssl_ctx):
    """[(seconds, text)] of the best caption track: one written by people before automatic ones, Chinese, then English."""
    def rank(t):
        lang = t.get("languageCode", "")
        order = 0 if lang in ("zh-TW", "zh-Hant") else 1 if lang.startswith("zh") else 2 if lang.startswith("en") else 3
        return (t.get("kind") == "asr", order)
    for t in sorted(tracks, key=rank)[:2]:
        try:
            data, _, _ = fetch(t["baseUrl"] + "&fmt=json3", ssl_ctx)
            ev = json.loads(data.decode("utf-8", "replace") or "{}").get("events", [])
        except (Refused, ValueError, KeyError):
            continue
        out = [(e.get("tStartMs", 0) / 1000, "".join(s.get("utf8", "") for s in e.get("segs", [])).replace("\n", " ").strip())
               for e in ev if e.get("segs")]
        out = [x for x in out if x[1]]
        if out:
            return out
    return []


def youtube(url, lang="zh", ssl_ctx=None):
    """(title, note text, has transcript) for a YouTube video: the player, its title, channel, date, description and
    transcript. `description:` starts as the video's own; server.py replaces it with a summary of the transcript."""
    vid = youtube_id(url)
    watch = "https://www.youtube.com/watch?v=" + vid
    data, _, _ = fetch(watch + "&hl=" + ("zh-TW" if lang == "zh" else lang), ssl_ctx, {"Cookie": "CONSENT=YES+1; SOCS=CAI"})
    html = data.decode("utf-8", "replace")
    pr = _json_after(html, "ytInitialPlayerResponse") or {}
    vd = pr.get("videoDetails") or {}
    mf = (pr.get("microformat") or {}).get("playerMicroformatRenderer") or {}
    title = vd.get("title") or (re.search(r'<meta name="title" content="([^"]*)"', html) or [None, ""])[1]
    if not title:
        raise Refused("無法讀取這部影片，可能是私人影片或已經刪除。", "gone")
    desc, who = (vd.get("shortDescription") or "").strip(), vd.get("author") or ""
    tracks = (((pr.get("captions") or {}).get("playerCaptionsTracklistRenderer") or {}).get("captionTracks")) or []
    lines = _transcript(tracks, ssl_ctx)
    w = WORDS.get(lang, WORDS["en"])
    body = ["![](%s)" % watch, ""]                   # the player, at the top (md.js shows a YouTube link's image as its player)
    if desc:
        body += ["## " + w[0], "", desc, ""]
    if lines:                                        # a paragraph about every 30 seconds, each starting at its moment
        body += ["## " + w[1], ""]
        para, start = [], None
        for sec, t in lines:
            if start is None:
                start = sec
            para.append(t)
            if sec - start >= 30 and re.search(r"[.?!。？！」]$", t) or sec - start >= 60:
                body += ["[%s](%s&t=%ds) %s" % (_stamp(start), watch, start, " ".join(para)), ""]
                para, start = [], None
        if para:
            body += ["[%s](%s&t=%ds) %s" % (_stamp(start), watch, start, " ".join(para)), ""]
    import html2md
    extra = []
    if who:
        extra += ["author:", '  - "[[%s]]"' % who.replace('"', "").strip()]
    if re.match(r"\d{4}-\d{2}-\d{2}", mf.get("publishDate") or ""):
        extra.append("published: " + mf["publishDate"][:10])
    if desc:
        extra.append("description: " + html2md.yaml_str(desc[:300]))
    return title, note(title, "\n".join(body), watch, extra), bool(lines)
