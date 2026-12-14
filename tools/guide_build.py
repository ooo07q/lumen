#!/usr/bin/env python3
"""Build Lumen's 使用說明 (the usage guide) from the two spec pages, so it can be built again whenever they change.

    python3 tools/guide_build.py <使用流程.html> <互動畫面.html>

使用流程 (J7av): each numbered part is a page of the guide, each <h3> a section, each list item, table row or
paragraph one passage (what Jev scores and the AI reads). 互動畫面 (XNM6): each screen's points become a section
「畫面：<name>」 of the page about the same place. Writes static/guide/manual.json.

    python3 tools/guide_build.py --langs

The other languages: tools/guide_tr/<lang>.json holds, for each Traditional Chinese string of the manual (a page's title,
summary, heading or passage), its translation, and the controls' names as the interface shows them in that language.
Each build (and --langs alone) writes static/guide/manual.<lang>.json from manual.json: same pages, same passages, same
marks; a string with no translation yet (the spec changed) stays in Chinese and is counted, so nothing goes missing.
Lumen loads the manual of the interface's language, Traditional Chinese when there is none.

In the text, [c:key] is a control Lumen can light on screen (指給你看; static/guide.js knows how to find each one)
and [p:id] a link to another page of the guide.
"""
import html, json, os, re, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "static", "guide", "manual.json")
TR = os.path.join(ROOT, "tools", "guide_tr")

# the controls the guide can point at: key → its name on screen. static/guide.js has the steps that light each one.
CONTROLS = {
    "gear": "設定", "general": "一般", "connect": "連接 AI…", "sidesw": "旁註顯示", "privsw": "不提供給 AI 的資料夾",
    "bigask": "網頁轉成的筆記太大時先問", "helpsw": "說明文字", "search": "搜尋框", "folders": "資料夾", "home": "回首頁",
    "split": "分割畫面", "ingest": "整理進知識庫", "js": "提供給誰", "ask": "問 AI 這個頁面", "chat": "和 AI 對話",
    "plus": "再打開一篇筆記", "back": "上一頁", "fwd": "下一頁",
}
# how the spec names them, in the order tried; only the first place in a passage becomes a control
NAMED = [
    ("設定的「一般」", "[c:gear] › [c:general]"), ("設定「一般」", "[c:gear] › [c:general]"), ("設定 › 一般", "[c:gear] › [c:general]"), ("設定的連接", "[c:gear] › [c:connect]"),
    ("「設定」", "[c:gear]"), ("「一般」", "[c:general]"), ("「連接 AI…」", "[c:connect]"), ("連接 AI…", "[c:connect]"),
    ("「旁註顯示」", "[c:sidesw]"), ("旁註顯示", "[c:sidesw]"), ("「不提供給 AI 的資料夾」", "[c:privsw]"), ("不提供給 AI 的資料夾", "[c:privsw]"),
    ("「網頁轉成的筆記太大時先問」", "[c:bigask]"), ("「說明文字」", "[c:helpsw]"), ("搜尋框", "[c:search]"),
    ("資料夾面板", "[c:folders]"), ("「回首頁」", "[c:home]"), ("回首頁", "[c:home]"), ("「分割畫面」", "[c:split]"),
    ("分割畫面", "[c:split]"), ("「整理進知識庫」", "[c:ingest]"), ("「提供給誰」", "[c:js]"), ("「問 AI 這個頁面」", "[c:ask]"),
    ("「和 AI 對話」", "[c:chat]"), ("「+」", "[c:plus]"),
]
SCREEN_AT = {"start": "enter", "home": "home", "search": "type", "walk": "trail", "note": "note", "folders": "folders",
             "ask": "ask", "job": "job", "prefs": "prefs", "desktop": "desktop"}       # 互動畫面's screens → the 使用流程 part about the same place
SKIP_PARTS = {"diff"}
WORDS = [("依意思找到", "依語意找到"), ("筆記庫", "資料夾"), ("認得出", "找出")]     # the interface's own words (tools/ui_check.py BAN; 2026-12-12: 筆記庫 was the whole folder, now 資料夾)


def text(h):
    """One passage as plain text: names on screen in 「」, keys as they are, the spec's own marks left out."""
    h = re.sub(r'<span class="tag[^"]*">[\s\S]*?</span>', "", h)          # 實測 / 只從程式碼讀到
    h = re.sub(r'<span class="d">[^<]*</span>\s*[：:]\s*', "", h)          # 判斷：
    h = re.sub(r"（\d{4}-\d{2}-\d{2} 決定）", "", h)                         # the spec's note of when the user decided
    h = re.sub(r'<span class="k">([\s\S]*?)</span>', r"「\1」", h)
    h = re.sub(r"<br\s*/?>", " ", h)
    h = re.sub(r"<[^>]+>", "", h)
    h = html.unescape(h).replace("\xa0", " ")
    h = re.sub(r"「「([^「」]*)」」", r"「\1」", h)
    for a, b in WORDS:
        h = h.replace(a, b)
    return re.sub(r"\s+", " ", h).strip()


def sentences(s):
    """Sentences, never cut inside 「…」 (a quoted card text can end in ？)."""
    out, depth, cur = [], 0, ""
    for c in s:
        cur += c
        depth += (c == "「") - (c == "」")
        if c in "。！？" and depth <= 0:
            out.append(cur)
            cur, depth = "", 0
    return [x for x in out + [cur] if x.strip()]


def mark(s, parts):
    """Controls and links to other pages in one passage."""
    s = re.sub(r"第 (\d+) 段", lambda m: "[p:%s]" % parts[int(m.group(1)) - 1] if 0 < int(m.group(1)) <= len(parts) else m.group(0), s)
    done = set()
    for name, rep in NAMED:
        keys = re.findall(r"\[c:(\w+)\]", rep)
        if done.intersection(keys):
            continue
        i = s.find(name)
        if i < 0 or s.rfind("[", 0, i) > s.rfind("]", 0, i):       # not inside a mark already made
            continue
        s = s[:i] + rep + s[i + len(name):]
        done.update(keys)
    return s


def flow(path):
    """使用流程: [(id, title, how, [(heading, [passage])])]."""
    src = open(path, encoding="utf-8").read()
    src = re.sub(r"<figure>[\s\S]*?</figure>|<pre[\s\S]*?</pre>|<script[\s\S]*?</script>|<style[\s\S]*?</style>", "", src)
    out = []
    for m in re.finditer(r'<section class="part" id="([^"]+)">([\s\S]*?)</section>', src):
        pid, body = m.group(1), m.group(2)
        if pid in SKIP_PARTS:
            continue
        title = re.sub(r"^\d+\s*", "", text(re.search(r"<h2>([\s\S]*?)</h2>", body).group(1)).replace("　", " ")).strip()
        body = re.sub(r'<div class="part-head">[\s\S]*?</div>', "", body, count=1)
        how = " ".join(text(x) for x in re.findall(r'<p class="how">([\s\S]*?)</p>', body))
        body = re.sub(r'<p class="how">[\s\S]*?</p>', "", body)
        secs, cur = [], [title, []]
        for t in re.finditer(r"<h3>([\s\S]*?)</h3>|<li>([\s\S]*?)</li>|<tr>([\s\S]*?)</tr>|<p[^>]*>([\s\S]*?)</p>", body):
            if t.group(1) is not None:
                if cur[1]:
                    secs.append(cur)
                cur = [text(t.group(1)), []]
            elif t.group(3) is not None:
                cells = [text(c) for c in re.findall(r"<td>([\s\S]*?)</td>", t.group(3))]
                cells = [c for c in cells if c and c != "—"]
                if cells:
                    cur[1].append(cells[0] + "：" + "；".join(cells[1:]) if len(cells) > 1 else cells[0])
            else:
                x = text(t.group(2) if t.group(2) is not None else t.group(4))
                if x:
                    cur[1].append(x)
        if cur[1]:
            secs.append(cur)
        out.append((pid, title, how, secs))
    return out


def js_value(s, i):
    """The JavaScript literal (object, array, string, number) starting at s[i], read as JSON: [value, end]."""
    j, d, buf = i, 0, []
    while j < len(s):
        c = s[j]
        if c in "\"'":
            k = j + 1
            while s[k] != c:
                k += 2 if s[k] == "\\" else 1
            lit = s[j + 1:k]
            buf.append(json.dumps(json.loads('"' + lit.replace('\\"', '"').replace("\\'", "'").replace('"', '\\"') + '"')))
            j = k + 1
            if not d:
                break
            continue
        if s.startswith("//", j):
            j = s.index("\n", j)
            continue
        if c in "{[":
            d += 1
        elif c in "}]":
            d -= 1
        buf.append(c)
        j += 1
        if not d and c in "}]":
            break
    raw = "".join(buf)
    raw = re.sub(r'([{,]\s*)([A-Za-z_]\w*)\s*:', r'\1"\2":', raw)
    raw = re.sub(r",(\s*[}\]])", r"\1", raw)
    return json.loads(raw), j


def screens(path):
    """互動畫面: [{id, name, why, pts}]."""
    src = open(path, encoding="utf-8").read()
    i = src.index("screens:", src.index("const DATA"))
    v, _ = js_value(src, src.index("[", i))
    return [{"id": x["id"], "name": text(x["name"]), "why": text(x.get("why", "")), "pts": [text(p) for p in x.get("pts", [])]} for x in v]


def build(flow_html, screen_html):
    parts = flow(flow_html)
    order = [p[0] for p in parts] + [p[0] for p in [("x", "", "", [])]][:0]
    numbered = [p[0] for p in parts]                    # 第 N 段 → the N-th part
    shown = screens(screen_html)
    pages = []
    for pid, title, how, secs in parts:
        hs = sentences(how)
        first = secs[0][1][0] if secs and secs[0][1] else ""
        page = {"id": pid, "t": title, "sum": hs[0] if hs else (sentences(first) or [""])[0], "secs": []}
        if len(hs) > 1:
            page["secs"].append({"h": "怎麼到這裡", "x": hs[1:]})
        page["secs"] += [{"h": h, "x": xs} for h, xs in secs]
        pages.append(page)
    by = {p["id"]: p for p in pages}
    for sc in shown:
        sec = {"h": "畫面：" + sc["name"], "x": ([sc["why"] + "。"] if sc["why"] else []) + sc["pts"]}
        at = by.get(SCREEN_AT.get(sc["id"], ""))
        if at:
            at["secs"].append(sec)
        else:
            pages.append({"id": "x-" + sc["id"], "t": sc["name"], "sum": sc["why"], "secs": [sec]})
    for p in pages:
        p["sum"] = mark(p["sum"], numbered)
        for sec in p["secs"]:
            sec["x"] = [mark(x, numbered) for x in sec["x"]]
        alltext = " ".join(x for sec in p["secs"] for x in sec["x"])
        p["on"] = list(dict.fromkeys(re.findall(r"\[c:(\w+)\]", alltext)))[:6]
        p["rel"] = [r for r in dict.fromkeys(re.findall(r"\[p:([\w-]+)\]", alltext)) if r != p["id"]][:6]
    ids = [p["id"] for p in pages]
    for p in pages:                                     # a page that names no other: the ones beside it in the spec
        if not p["rel"]:
            i = ids.index(p["id"])
            p["rel"] = [ids[j] for j in (i - 1, i + 1) if 0 <= j < len(ids)]
    for p in pages:
        for k in p["on"]:
            assert k in CONTROLS, k
    return {"made": time.strftime("%Y-%m-%d"), "lang": "zh-Hant", "controls": CONTROLS, "pages": pages}


def strings(m):
    """Every string of the manual a reader sees, in order, once each."""
    out = []
    for p in m["pages"]:
        out += [p["t"], p["sum"]]
        for sec in p["secs"]:
            out += [sec["h"]] + sec["x"]
    return [x for x in dict.fromkeys(out) if x]


def translate(m, tr):
    """The manual in another language: every string through tr["strings"], the marks kept; untranslated stays Chinese."""
    words, miss = tr.get("strings", {}), []

    def say(x):
        if not x:
            return x
        if x in words and sorted(re.findall(r"\[[cp]:[\w-]+\]", words[x])) == sorted(re.findall(r"\[[cp]:[\w-]+\]", x)):
            return words[x]
        miss.append(x)
        return x
    pages = [dict(p, t=say(p["t"]), sum=say(p["sum"]), secs=[{"h": say(s["h"]), "x": [say(x) for x in s["x"]]} for s in p["secs"]])
             for p in m["pages"]]
    controls = dict(m["controls"], **{k: v for k, v in tr.get("controls", {}).items() if k in m["controls"]})
    return {"made": m["made"], "lang": tr["lang"], "controls": controls, "pages": pages, "untranslated": len(set(miss))}, sorted(set(miss), key=miss.index)


def build_langs(m):
    """manual.<lang>.json for each tools/guide_tr/<lang>.json."""
    if not os.path.isdir(TR):
        return
    for name in sorted(os.listdir(TR)):
        if not name.endswith(".json"):
            continue
        tr = json.load(open(os.path.join(TR, name), encoding="utf-8"))
        out, miss = translate(m, tr)
        dst = os.path.join(os.path.dirname(OUT), "manual.%s.json" % tr["lang"])
        with open(dst, "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
            f.write("\n")
        unused = len(set(tr.get("strings", {})) - set(strings(m)))
        print("%s: %d of %d strings translated%s → %s" % (tr["lang"], len(strings(m)) - len(miss), len(strings(m)),
              "; %d no longer used" % unused if unused else "", os.path.relpath(dst, ROOT)))
        for x in miss[:5]:
            print("   still Chinese:", x[:70])


def main():
    if sys.argv[1:] == ["--langs"]:
        build_langs(json.load(open(OUT, encoding="utf-8")))
        return 0
    if len(sys.argv) != 3:
        print(__doc__.strip().split("\n\n")[1])
        return 2
    m = build(*sys.argv[1:3])
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(m, f, ensure_ascii=False, indent=1)
        f.write("\n")
    n = sum(len(s["x"]) for p in m["pages"] for s in p["secs"])
    print("%d pages, %d passages → %s" % (len(m["pages"]), n, os.path.relpath(OUT, ROOT)))
    build_langs(m)
    return 0


if __name__ == "__main__":
    sys.exit(main())
