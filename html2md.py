"""A saved web page (.html) → a raw note in Web Clipper's shape: frontmatter (title, source, author,
published, created, description, html) and the page's main text as Markdown. Stdlib only.

The main text is the page's <article>, else <main>, else <body>, without scripts, styles, menus,
sidebars, footers and forms. Links and web images keep their URLs (made absolute when the page says
where it came from); images saved next to the page are left out (they are not in the vault).

Lumen calls convert_apart(): the same steps in a process of its own (`python3 html2md.py`), so a big or deeply nested
page takes as long as it takes while Lumen answers everything else, and stop() ends it when the person cancels.
"""
import datetime
import json
import os
import re
import subprocess
import sys
import threading
from html.parser import HTMLParser
from urllib.parse import urljoin

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source",
        "track", "wbr"}
DROP = {"script", "style", "noscript", "template", "svg", "canvas", "iframe", "form", "button", "nav",
        "footer", "aside", "select", "textarea", "head", "dialog", "object"}
BLOCK = {"p", "div", "section", "article", "main", "header", "figure", "figcaption", "address", "details",
         "summary", "dl", "dd", "dt", "center", "body", "html"}


class Node:
    def __init__(self, tag, attrs=None, parent=None):
        self.tag, self.attrs, self.parent, self.kids = tag, dict(attrs or {}), parent, []


# A page can nest its tags any number of levels deep (wrapper on wrapper, or old pages that never close their <p>, <li>
# or <font>). Every level is kept, and nothing below walks the tree by calling itself: each step keeps its own list of
# what is left to visit, so depth costs memory, never a crash.

class Tree(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#root")
        self.cur = self.root
        self.meta = {}
        self.comments = []
        self.open = {}                    # tag → how many are open around self.cur: an end tag nothing opened is skipped at once

    def handle_starttag(self, tag, attrs):
        n = Node(tag, attrs, self.cur)
        self.cur.kids.append(n)
        if tag == "meta":
            a = n.attrs
            k = (a.get("property") or a.get("name") or a.get("itemprop") or "").lower()
            if k and a.get("content"):
                self.meta.setdefault(k, a["content"].strip())
        if tag == "link" and "canonical" in (n.attrs.get("rel") or "").lower() and n.attrs.get("href"):
            self.meta.setdefault("canonical", n.attrs["href"])
        if tag not in VOID:
            self.cur = n
            self.open[tag] = self.open.get(tag, 0) + 1

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID and self.cur.tag == tag:
            self.cur = self.cur.parent
            self.open[tag] -= 1

    def handle_endtag(self, tag):
        if not self.open.get(tag):
            return
        n = self.cur                      # close it (and anything left open inside it)
        while n.tag != tag:
            self.open[n.tag] -= 1
            n = n.parent
        self.open[tag] -= 1
        self.cur = n.parent

    def handle_data(self, data):
        self.cur.kids.append(data)

    def handle_comment(self, data):
        self.comments.append(data)


def find(node, tag):
    """The first <tag> under node, in page order."""
    stack = list(reversed(node.kids))
    while stack:
        k = stack.pop()
        if isinstance(k, Node):
            if k.tag == tag:
                return k
            stack.extend(reversed(k.kids))
    return None


def text_of(node):
    if isinstance(node, str):
        return node
    out, stack = [], [node]
    while stack:
        k = stack.pop()
        if isinstance(k, str):
            out.append(k)
        elif k.tag not in DROP:
            stack.extend(reversed(k.kids))
    return "".join(out)


CHROME = re.compile(r"(^|[-_])(nav|navbar|navigation|menu|menubar|breadcrumbs?|sidebar|toc|skip|share|sharing|social|"
                    r"lang|langs|language|languages|interlanguage|cookie|consent|newsletter)([-_]|$)")
KEEP = {"html", "body", "main", "article"}


def _nonspace(s):
    return len(re.sub(r"\s+", "", s))


def _count(root):
    """For every node, counted once from the bottom up before anything is taken out: its readable characters (`chars`),
    those inside links (`linked`), and whether a link to the page in another language is somewhere under it (`hreflang`)."""
    order, stack = [], [root]
    while stack:
        n = stack.pop()
        order.append(n)
        stack.extend(k for k in n.kids if isinstance(k, Node))
    for n in reversed(order):             # every node after all of its children
        chars = linked = 0
        hl, drop = False, n.tag in DROP
        for k in n.kids:
            if isinstance(k, str):
                if not drop:                  # a script's or a style's own text is never read
                    chars += _nonspace(k)
            else:
                chars += k.chars
                linked += k.linked
                hl = hl or k.hreflang or (k.tag == "a" and "hreflang" in k.attrs)
        if drop:
            chars = linked = 0
        elif n.tag == "a":
            linked = chars
        n.chars, n.linked, n.hreflang = chars, linked, hl


def chrome(n):
    """The page's own furniture rather than its text: a language list, a menu, a share bar, a table of contents. Told by
    what the page calls it (role, class, id) and by being mostly links, so a wrapper that only shares such a name stays.
    Reads the counts _count() made."""
    if n.tag in KEEP:
        return False
    a = n.attrs
    if "hidden" in a or a.get("aria-hidden") == "true":
        return True
    items = [k for k in n.kids if isinstance(k, Node) and k.tag == "li"]
    if items and sum(1 for li in items if li.hreflang) * 2 > len(items):
        return True                                   # a list of the same page in other languages
    named = a.get("role") in ("navigation", "banner", "contentinfo", "search", "complementary", "menu", "menubar") or \
        any(CHROME.search(t) for t in (str(a.get("class") or "") + " " + str(a.get("id") or "")).lower().split())
    if not named:
        return False
    total = n.chars
    return total == 0 or n.linked * 2 >= total


def prune(root):
    _count(root)
    stack = [root]
    while stack:
        n = stack.pop()
        n.kids = [k for k in n.kids if isinstance(k, str) or not chrome(k)]
        stack.extend(k for k in n.kids if isinstance(k, Node))


def _run(gen):
    """Runs a step that hands back (yields) the steps it needs first, each on a list instead of the call stack."""
    stack, val = [gen], None
    while True:
        try:
            sub = stack[-1].send(val)
        except StopIteration as e:
            stack.pop()
            if not stack:
                return e.value
            val = e.value
            continue
        stack.append(sub)
        val = None


HEAD = re.compile(r"h[1-6]")
WRAP = {"strong": "**", "b": "**", "em": "*", "i": "*", "cite": "*", "code": "`", "kbd": "`", "samp": "`",
        "del": "~~", "s": "~~", "strike": "~~", "mark": "=="}


def _strip(out, i):
    """Strips the text out[i:] makes, in place (pieces gone blank stay as ""). False, and nothing changed, when that text
    is only white space."""
    j = i
    while j < len(out) and not out[j].strip():
        j += 1
    if j == len(out):
        return False
    for x in range(i, j):
        out[x] = ""
    out[j] = out[j].lstrip()
    k = len(out) - 1
    while not out[k].strip():
        k -= 1
    del out[k + 1:]
    out[k] = out[k].rstrip()
    return True


# A list or a quote is put together lazily, as a small tree of ("cat", parts), ("join", sep, parts), ("ind", ind, x): x
# with each line break followed by ind's spaces, and ("quote", x): each line of x behind "> " (">" when it is empty). Each
# level then costs the same however much is nested inside it, and render() writes the text out once at the end.

def render(x, big=None):
    """The text of a block (a str, or a lazy tree as above). big: (size, ask): once the text passes `size` characters,
    ask(size) is called once, and the text goes on only if it says yes (else Stopped)."""
    if isinstance(x, str):
        return x
    size, (limit, ask) = 0, big or (None, None)
    out, nz = [], 0                       # nz: pieces with something in them so far (a quote line with none is ">")
    scopes, cum, pending = [], [], []     # open "ind"/"quote" levels; what each line under them starts with; quote
    end = object()                        # lines whose mark waits for the rest of the line: [index in out, nz after it]
    stack = [x]
    while stack:
        it = stack.pop()
        if it is end:
            sc = scopes.pop()
            del cum[len(scopes):]
            if pending and pending[-1][2] is sc:
                ph, after, _ = pending.pop()
                out[ph] = "> " if nz > after else ">"
            continue
        if isinstance(it, str):
            if limit is not None:         # each line break also writes what the open levels put first (about: the
                n = it.count("\n")           # levels opened since the last line break are left out)
                size += len(it) + n * (len(cum[-1]) + 4 if cum else 0)
                if size > limit:
                    limit = None
                    if not ask(size):
                        raise Stopped()
            first = True
            for seg in it.split("\n"):
                if not first:             # a line break inside every open level: each adds its mark to the next line
                    for ph, after, _ in pending:
                        out[ph] = "> " if nz > after else ">"
                    pending.clear()
                    while len(cum) < len(scopes) - 1:     # what the levels but the innermost put first, joined once per depth
                        sc = scopes[len(cum)]
                        cum.append((cum[-1] if cum else "") + ("> " if sc[0] == "quote" else sc[1]))
                    out.append("\n" + (cum[len(scopes) - 2] if len(scopes) > 1 else ""))
                    nz += 1
                    if scopes:
                        sc = scopes[-1]
                        if sc[0] == "quote":
                            out.append(None)
                            nz += 1
                            pending.append([len(out) - 1, nz, sc])
                        else:
                            out.append(sc[1])
                            nz += 1
                first = False
                if seg:
                    out.append(seg)
                    nz += 1
            continue
        kind = it[0]
        if kind == "cat":
            stack.extend(reversed(it[1]))
        elif kind == "join":
            parts, sep = it[2], it[1]
            for i in range(len(parts) - 1, -1, -1):
                stack.append(parts[i])
                if i:
                    stack.append(sep)
        elif kind == "ind":
            scopes.append(["ind", it[1][1:]])
            stack.append(end)
            stack.append(it[2])
        else:                             # quote: its first line's mark
            sc = ["quote"]                # a list: each one its own object
            scopes.append(sc)
            out.append(None)
            nz += 1
            pending.append([len(out) - 1, nz, sc])
            stack.append(end)
            stack.append(it[1])
    return "".join(out)


def _chunks(x):
    """The start of a block's text, piece by piece; stops at a quote's ">" (nothing after it changes what it starts with)."""
    stack = [(x, ())]
    while stack:
        it, inds = stack.pop()
        if isinstance(it, str):
            for ind in reversed(inds):
                it = it.replace("\n", ind)
            yield it
        elif it[0] == "cat":
            stack.extend((p, inds) for p in reversed(it[1]))
        elif it[0] == "join":
            for i in range(len(it[2]) - 1, -1, -1):
                stack.append((it[2][i], inds))
                if i:
                    stack.append((it[1], inds))
        elif it[0] == "ind":
            stack.append((it[2], inds + (it[1],)))
        else:
            yield ">"
            return


def _is_item(r):
    """Does this block already start like a list item (then it keeps its own indent)?"""
    if isinstance(r, str):
        g = r
    else:
        g = ""
        for c in _chunks(r):
            g += c
            if not re.fullmatch(r"\s*(?:\d+\.?|-)?", g):   # enough of it to tell
                break
    return bool(g.lstrip().startswith(("- ", "1. ")) or re.match(r"\s*\d+\. ", g))


class Md:
    def __init__(self, base):
        self.base = base

    def url(self, u):
        u = (u or "").strip()
        if not u or u.startswith(("javascript:", "data:", "#", "mailto:")):
            return u if u.startswith("mailto:") else ""
        if re.match(r"https?://", u):
            return u
        return urljoin(self.base, u) if self.base else ""

    def inline(self, node):
        out = []
        self.inline_into(node, out)
        return "".join(out)

    def inline_into(self, node, out):
        """A node as inline Markdown, added to `out` in pieces (joined once by the caller, however deep the node is)."""
        stack = [(node, None, 0)]                     # (node, kids left to do, where its text starts in out)
        while stack:
            n, kids, at = stack.pop()
            if kids is None:                          # arriving at n
                if isinstance(n, str):
                    out.append(re.sub(r"\s+", " ", n))
                    continue
                t = n.tag
                if t in DROP:
                    continue
                if t == "br":
                    out.append("\n")
                    continue
                if t == "img":
                    src = self.url(n.attrs.get("src") or n.attrs.get("data-src"))
                    if src:
                        out.append("![%s](%s)" % ((n.attrs.get("alt") or "").replace("]", ""), src))
                    continue
                out.append("")                        # the opening mark goes here once the inside is known
                stack.append((n, iter(n.kids), len(out)))
                continue
            k = next(kids, None)
            if k is not None:
                stack.append((n, kids, at))
                stack.append((k, None, 0))
                continue
            self._close(n, out, at)                   # all of n's inside is in out[at:]

    def _close(self, n, out, at):
        t = n.tag
        if t == "a":
            href = self.url(n.attrs.get("href"))
            if href and _strip(out, at):
                out[at - 1] = "["
                out.append("](%s)" % href)
            return
        mark = WRAP.get(t)
        if mark:
            if _strip(out, at):
                out[at - 1] = mark
                out.append(mark)
            else:
                self._flat(out, at)
            return
        if t in ("sup", "sub"):
            if not _strip(out, at):
                del out[at:]
            out[at - 1] = "<%s>" % t
            out.append("</%s>" % t)
            return
        if t in BLOCK or t in ("li", "ul", "ol", "table", "blockquote", "pre") or HEAD.fullmatch(t):
            out[at - 1] = " "                         # a block inside inline content: keep its text
            out.append(" ")

    @staticmethod
    def _flat(out, at):
        """White space only: one piece, so the levels around it don't look through it piece by piece again."""
        if len(out) - at > 1:
            out[at:] = ["".join(out[at:])]

    def blocks(self, node, depth=0):
        """Markdown blocks (a list of strings) for a node's children."""
        return _run(self._blocks(node, depth))

    def _blocks(self, node, depth):
        out = []
        # a plain container (div, section, p…) adds its blocks straight to out: frames of (kids left, inline run)
        frames = [(iter(node.kids), [])]
        while frames:
            kids, run = frames[-1]
            k = next(kids, None)
            if k is None:
                self._flush(run, out)
                frames.pop()
                continue
            if isinstance(k, str) or not self.is_block(k):
                self.inline_into(k, run)
                continue
            self._flush(run, out)
            if self.plain(k):
                frames.append((iter(k.kids), []))
            else:
                out.extend((yield self._block(k, depth)))
        return out

    @staticmethod
    def _flush(run, out):
        s = "".join(run)
        s = "\n".join(l.strip() for l in s.split("\n"))
        s = re.sub(r"[ \t]+", " ", s).strip()
        if s:
            out.append(s)
        run.clear()

    def is_block(self, n):
        return (n.tag in BLOCK or n.tag in DROP or n.tag in ("ul", "ol", "li", "table", "blockquote", "pre", "hr")
                or HEAD.fullmatch(n.tag) is not None)

    def plain(self, n):
        """A block whose Markdown is just its children's blocks."""
        t = n.tag
        return not (t in DROP or HEAD.fullmatch(t) or t in ("hr", "pre", "blockquote", "ul", "ol", "li", "table"))

    def _cells(self, kids):
        run = []
        for k in kids:
            self.inline_into(k, run)
        return re.sub(r"\s+", " ", "".join(run)).strip()

    def block(self, n, depth):
        return _run(self._block(n, depth))

    def _block(self, n, depth):
        t = n.tag
        if t in DROP:
            return []
        if HEAD.fullmatch(t):
            s = self._cells(n.kids)
            return ["#" * int(t[1]) + " " + s] if s else []
        if t == "hr":
            return ["---"]
        if t == "pre":
            code = text_of(n).strip("\n")
            return ["```\n" + code + "\n```"] if code.strip() else []
        if t == "blockquote":
            inner = yield self._blocks(n, depth)             # never an empty block in it: no blocks, no quote
            return [("quote", ("join", "\n\n", inner))] if inner else []
        if t in ("ul", "ol"):
            lines, i = [], 0
            for li in n.kids:
                if not isinstance(li, Node) or li.tag != "li":
                    continue
                i += 1
                mark = "%d. " % i if t == "ol" else "- "
                parts = yield self._blocks(li, depth + 1)
                if not parts:
                    continue
                pad = "    " * depth
                first, rest = parts[0], parts[1:]
                ind = "\n" + pad + " " * len(mark)            # every line of the item stands under its text
                lines.append(pad + mark + first.replace("\n", ind) if isinstance(first, str)
                             else ("cat", [pad + mark, ("ind", ind, first)]))
                for r in rest:
                    lines.append(r if _is_item(r) else (ind + r.replace("\n", ind))[1:] if isinstance(r, str)
                                 else ("cat", [ind[1:], ("ind", ind, r)]))
            return [("join", "\n", lines)] if lines else []
        if t == "li":
            return [("cat", ["- ", ("join", " ", (yield self._blocks(n, depth)))])]
        if t == "table":
            rows = []
            for tr in self.rows(n):
                cells = [self._cells(c.kids).replace("|", "\\|")
                         for c in tr.kids if isinstance(c, Node) and c.tag in ("td", "th")]
                if cells:
                    rows.append(cells)
            if not rows:
                return []
            w = max(len(r) for r in rows)
            rows = [r + [""] * (w - len(r)) for r in rows]
            md = ["| " + " | ".join(rows[0]) + " |", "|" + "---|" * w]
            md += ["| " + " | ".join(r) + " |" for r in rows[1:]]
            return ["\n".join(md)]
        return (yield self._blocks(n, depth))

    def rows(self, n):
        stack = [iter(n.kids)]
        while stack:
            k = next(stack[-1], None)
            if k is None:
                stack.pop()
            elif isinstance(k, Node):
                if k.tag == "tr":
                    yield k
                elif k.tag in ("thead", "tbody", "tfoot"):
                    stack.append(iter(k.kids))


def yaml_str(s):
    return '"' + str(s).replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ").strip() + '"'


def decode(data):
    """Bytes of a saved page → text, by its BOM or <meta charset>, else UTF-8 (Big5 and GBK pages exist)."""
    if data.startswith(b"\xef\xbb\xbf"):
        return data[3:].decode("utf-8", "replace")
    m = re.search(rb'charset=["\']?([\w-]+)', data[:4096], re.I)
    enc = m.group(1).decode() if m else "utf-8"
    try:
        return data.decode(enc, "replace")
    except LookupError:
        return data.decode("utf-8", "replace")


def convert(html, attachment_name, source=None, big=None):
    """(title, note text) for a saved page; the note's `html:` links back to the attachment. With no attachment (a page
    fetched from its address, clip.py) there is no `html:` line, and `source` is the address it was fetched from.
    big: (size, ask), see render()."""
    tr = Tree()
    tr.feed(html)
    tr.close()
    m = tr.meta
    title_node = find(tr.root, "title")
    title = m.get("og:title") or (text_of(title_node).strip() if title_node else "")
    url = m.get("og:url") or m.get("canonical") or ""
    if not url:                                   # "Save Page As" leaves <!-- saved from url=(0040)https://… -->
        for c in tr.comments:
            mm = re.search(r"saved from url=\(\d+\)(\S+)", c)
            if mm:
                url = mm.group(1)
                break
    if not re.match(r"https?://", url):
        url = ""
    if source:
        url = source
    prune(tr.root)
    main = find(tr.root, "article") or find(tr.root, "main") or find(tr.root, "body") or tr.root
    body = render(("join", "\n\n", Md(url).blocks(main)), big).strip()
    body = re.sub(r"\n{3,}", "\n\n", body)
    h1 = re.search(r"^# (.+)$", body, re.M)
    if h1 and title and title.startswith(h1.group(1).strip()) and title != h1.group(1).strip():
        title = h1.group(1).strip()               # "Why We Specialize | Example Blog" → the page's own heading
    if not title:
        title = h1.group(1) if h1 else re.sub(r"\.html?$", "", attachment_name or "", flags=re.I)
    author = m.get("author") or m.get("article:author") or ""
    published = (m.get("article:published_time") or m.get("datepublished") or m.get("date") or "")[:10]
    desc = m.get("description") or m.get("og:description") or ""
    fm = ["---", "title: " + yaml_str(title)]
    if url:
        fm.append("source: " + yaml_str(url))
    if author and not re.match(r"https?://", author):
        fm += ["author:", '  - "[[%s]]"' % author.replace('"', "").strip()]
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", published):
        fm.append("published: " + published)
    fm.append("created: " + datetime.date.today().isoformat())
    if desc:
        fm.append("description: " + yaml_str(desc[:300]))
    if attachment_name:
        fm.append('html: "[[%s]]"' % attachment_name)
    fm.append("---")
    return title, "\n".join(fm) + "\n" + body + "\n"


# ---- convert() in a process of its own, one per page. A job id (from the page that asked) lets stop() end it.
# A page can make a note far too big to open (lists nested thousands deep, each level repeating the indent before it: 50
# MB to GBs). There is no limit: once the note passes BIG characters the child waits, asking(job) says so, and the person
# decides (the user's choice, 2026-12-09): answer(job, True) goes on, answer(job, False) or stop(job) ends it.
# BIG: a note of plain text opened in the editor in 0.5 s (Chrome) / 1.5 s (WebKit) at 5 MB, 1.4 / 3 s at 10 MB, 2.8 / 6 s
# at 20 MB and 8 / 15 s at 50 MB (measured 2026-12-10); from 20 MB it is slow in both.
BIG = int(os.environ.get("LUMEN_CLIP_BIG") or 20_000_000)
_JOBS, _STOPPED, _LOCK = {}, set(), threading.Lock()   # job → its process (None while there is none); jobs stopped
_ASKS = {}                                              # job → [size, Event, answer] while the person is being asked


class Stopped(Exception):
    """The person cancelled: nothing is to be saved."""


class job:
    """`with job(id):` around everything a request does for one page, so stop(id) reaches it at any point."""
    def __init__(self, jid):
        self.jid = str(jid or "") or None

    def __enter__(self):
        if self.jid:
            with _LOCK:
                _JOBS[self.jid] = None
        return self.jid

    def __exit__(self, *a):
        if self.jid:
            with _LOCK:
                _JOBS.pop(self.jid, None)
                _STOPPED.discard(self.jid)
                _ASKS.pop(self.jid, None)


def running():
    """How many pages are being converted now (the desktop app asks before quitting)."""
    with _LOCK:
        return len(_JOBS)


def stop(jid):
    with _LOCK:
        if jid not in _JOBS:
            return False
        _STOPPED.add(jid)
        p = _JOBS[jid]
        a = _ASKS.get(jid)
    if a:
        a[1].set()
    if p:
        p.kill()
    return True


def stopped(jid):
    return bool(jid) and jid in _STOPPED


def asking(jid):
    """The size the note passed while the person is asked whether to go on, else None."""
    a = _ASKS.get(jid)
    return a[0] if a and a[2] is None else None


def answer(jid, go):
    """The person's answer to asking(jid): go on (True) or not (False: stopped, nothing is saved)."""
    if not go:
        return stop(jid)
    with _LOCK:
        a = _ASKS.get(jid)
        if not a:
            return False
        a[2] = True
    a[1].set()
    return True


def convert_apart(html, attachment_name, source=None, jid=None):
    """convert() in a child process. Raises Stopped when stop(jid) came first or ends it. With a job, a note bigger than
    BIG waits for answer(jid) first; with none (no one to ask) it goes on."""
    if stopped(jid):
        raise Stopped()
    page = html.encode("utf-8", "surrogatepass")
    head = json.dumps({"name": attachment_name, "source": source, "len": len(page), "big": BIG if jid else None}) + "\n"
    p = subprocess.Popen([sys.executable, "-I", os.path.abspath(__file__)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                         stderr=subprocess.PIPE)
    with _LOCK:
        if jid in _JOBS:
            _JOBS[jid] = p
    if stopped(jid):                              # stopped while it was starting
        p.kill()
    err = []
    errs = threading.Thread(target=lambda: err.append(p.stderr.read()), daemon=True)
    errs.start()

    def feed():
        try:
            p.stdin.write(head.encode() + page)
            p.stdin.flush()
        except OSError:                           # it ended early (stopped)
            pass
    threading.Thread(target=feed, daemon=True).start()
    out = b""
    try:
        while True:
            line = p.stdout.readline()
            if not line.startswith(b'{"ask"'):
                out = line + p.stdout.read()
                break
            a = [json.loads(line)["ask"], threading.Event(), None]
            with _LOCK:
                _ASKS[jid] = a
            a[1].wait()
            if a[2] and not stopped(jid):
                try:
                    p.stdin.write(b"go\n")
                    p.stdin.flush()
                except OSError:
                    pass
            else:
                p.kill()
        p.wait()
    finally:
        with _LOCK:
            if jid in _JOBS:
                _JOBS[jid] = None
            _ASKS.pop(jid, None)
        for f in (p.stdin, p.stdout):
            try:
                f.close()
            except OSError:
                pass
    if stopped(jid):
        raise Stopped()
    if p.returncode:
        errs.join(5)
        raise RuntimeError("html2md: " + b"".join(err).decode("utf-8", "replace").strip()[-300:])
    r = json.loads(out)
    return r["title"], r["text"]


def _ask(size):
    """In the child: tell Lumen the note passed `size`, wait for its go-ahead."""
    sys.stdout.write(json.dumps({"ask": size}) + "\n")
    sys.stdout.flush()
    return sys.stdin.buffer.readline().strip() == b"go"


if __name__ == "__main__":                        # the child: one header line (JSON), the page, then answers to _ask()
    a = json.loads(sys.stdin.buffer.readline())
    data = sys.stdin.buffer.read(a["len"])
    title, text = convert(data.decode("utf-8", "surrogatepass"), a["name"], source=a["source"],
                          big=(a["big"], _ask) if a.get("big") else None)
    sys.stdout.write(json.dumps({"title": title, "text": text}))
