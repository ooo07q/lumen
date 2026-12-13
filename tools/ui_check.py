#!/usr/bin/env python3
"""Interface checks that code can make: run before every commit, must report 0.

1. Jev's scores are only cut at 0.8 (yes) and 0.2 (no). The 0.7, 0.6 and 0.5 that fill up a short list are in one place
   only: jevPick in static/kl.js.
2. Interface text uses Lumen's words, and no technical ones: in static/*.js and in the messages of server.py, connect.py
   and clip.py (their strings, not comments, docstrings or raw-string patterns).
3. The interface never says 我 (Lumen has no character; static/*.js).
4. No word of doubt beside Jev's middle band: a line that tests a score between 0.2 and 0.8 (unsure, may, < YES, > NO …)
   carries no 可能, 待確認, 不確定 (static/*.js).
5. No meta lines under an answer or a job: 花了 N 秒, 閱讀了 N …, N 步, · 模型, token counts (static/*.js).
6. The user's words (docs/design-rules.md › Words): no 這次有用 Jev, 分屏, 開關, 相連, 走過, ⌘↵, 寫在下面 …, no
   「這 N 件事」, no percentages or 六成; no ◆ or ✦ (static/*.js, server.py, connect.py, clip.py).
7. Colours from theme tokens: no fixed #hex in static/*.css outside a --token: declaration, a var(…, #fallback) or a
   line marked /* fixed: why */; no prefers-reduced-motion (Lumen never honours it, the user 2026-12-09).
8. The whole folder is 資料夾 / folder / フォルダ / 폴더: no vault, 保管庫, ノート庫, 보관함, 筆記庫 in static/i18n-*.js.
9. Shortcut labels come from static/keys.js (⌘ on a Mac, Ctrl elsewhere; ticket #9): no ⌘ ⌥ ⇧ ⌃ in the code of static/*.js
   (comments aside), static/index.html or the i18n tables, and tools/keys_test.js passes (needs node).
(Four languages: tools/i18n_check.py.)  With --self-test: plants a violation of each kind and must catch it.
"""
import io, os, re, sys, tokenize
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP = re.compile(r"^(i18n|colors)")                                    # translations; drafts
PAGES = re.findall(r'src="([\w-]+\.js)"', open(os.path.join(ROOT, "static", "index.html"), encoding="utf-8").read())
PY = ("server.py", "connect.py", "clip.py")                             # their messages reach the interface
SCORE = re.compile(r"(?:\.(?:p|score|rel|relevance|prob\w*)|\.each\[\w+\]|noul\([^()]*\)|float\(m\.group\(1\)\))\s*[<>]=?\s*(0?\.\d+)")
BAN = ["猜", "認得", "依意思找到", "用你的額度", "筆記庫"]               # 猜, 認得: Lumen does not guess or "know" you
TECH = re.compile(r"raw/|Markdown|\blint\b|\bingest\b|\bAPI\b|\bJSON\b")
TECH_OK = ("Jev 依語意搜尋和判斷，用量透過 API 另外計費，費用付給 TypeSafe。強烈建議同時連接 AI 和 Jev，發揮 Lumen 的全部功能。沒有 Jev 也能照常使用 Lumen，但搜尋、地圖、旁註等功能只會比對關鍵字，效果會明顯變差。",)   # the Jev line may say API: the user's choice 2026-12-12
STR = re.compile(r'"(?:[^"\\\n]|\\.)*"|\'(?:[^\'\\\n]|\\.)*\'|`(?:[^`\\]|\\.)*`')
BAND = re.compile(r"\bunsure\b|\.may\b|\bmay\(|<\s*(?:YES|0?\.8)\b|>\s*(?:NO|0?\.2)\b")   # a test of Jev's middle band
DOUBT = re.compile(r"可能|待確認|不確定|也許|或許")
META = re.compile(r"^花了 ?$|花了 ?\{0\}|閱讀了 ?(?:\{0\}|N\b|\d)|閱讀、搜尋了|\{0\} ?步</summary>|^做了 ?$|· ?模型|\btoken\b")
CJK = re.compile(r"[一-鿿]")
BAN += ["這次有用 Jev", "這次沒有用 Jev", "分屏", "開關", "當成日記", "⌘↵", "相連", "走過", "岔路", "爭議", "挑重點", "另存", "人或概念",
        "寫在下面", "貼在下面", "◆", "✦"]                                 # docs/design-rules.md › Words (the user, 2026-12-08 … 12-12)
BANRE = re.compile(r"並排(?!比較)|(?<!儲)存成|這 ?(?:\{\d\}|\d+) ?件事|\d+ ?%|[一二三四五六七八九]成(?:的|其實|左右)")
HEX = re.compile(r"#[0-9a-fA-F]{3,8}\b")
VAULT = re.compile(r"\bvaults?\b|保管庫|ノート庫|보관함|筆記庫", re.I)
NOT_SHOWN = {"GUIDE_SAME"}                                              # server.py: words people may type, matched to the guide's


def scores(name, text):
    return ["%s:%d  Jev 的分數用了 %s（只能用 0.8 和 0.2；0.6 那一段用 kl.js 的 jevTier）" % (name, i, m.group(1)) for i, ln in enumerate(text.split("\n"), 1)
            for m in SCORE.finditer(ln) if float(m.group(1)) not in (0.8, 0.2)]


def js_strings(text):
    """(line, words) of each string in a script, with markup and ${…} taken out; comments are not strings."""
    for m in STR.finditer(re.sub(r"(?m)(^|\s)//.*$", lambda x: " " * len(x.group(0)), text)):
        s = re.sub(r"^[^<>]*=\\?[\"'][^<>]*>|<[^>]*>|<[^>]*$|\$\{[^}]*\}", " ", m.group(0))
        if CJK.search(s):
            yield text.count("\n", 0, m.start()) + 1, s


def py_strings(text):
    """(line, words) of each string in Python code that can be a message: not a docstring, not a raw-string pattern, not a
    triple-quoted text (an AI prompt) and not in a table of words people type (NOT_SHOWN)."""
    prev, stmt = None, None
    for tok in tokenize.generate_tokens(io.StringIO(text).readline):
        if tok.type == tokenize.NAME and tok.start[1] == 0 and prev in (None, tokenize.NEWLINE, tokenize.DEDENT):
            stmt = tok.string                                            # a statement of the module itself: its name
        elif tok.type == tokenize.NEWLINE and tok.start[1] >= 0 and stmt and not tok.line[:1].isspace():
            stmt = None
        if tok.type == tokenize.STRING:
            pre = re.match(r"[a-zA-Z]*", tok.string).group(0).lower()
            doc = prev in (None, tokenize.NEWLINE, tokenize.INDENT, tokenize.DEDENT, tokenize.NL)
            long = tok.string[len(pre):len(pre) + 3] in ('"""', "\'\'\'")
            if not doc and not long and "r" not in pre and stmt not in NOT_SHOWN and CJK.search(tok.string):
                yield tok.start[0], tok.string
        if tok.type not in (tokenize.COMMENT, tokenize.NL):
            prev = tok.type


def words(name, strings):
    out = []
    for ln, s in strings:
        for w in [b for b in BAN if b in s] + BANRE.findall(s) + ([] if any(k in s for k in TECH_OK) else TECH.findall(s)):
            out.append("%s:%d  「%s」 %s" % (name, ln, w, s[:60].replace("\n", " ")))
    return out


def js_more(name, text):
    out = []
    lines = text.split("\n")
    for ln, s in js_strings(text):
        if "我" in s:
            out.append("%s:%d  介面不說「我」 %s" % (name, ln, s[:60].replace("\n", " ")))
        if META.search(s.strip("\"'` ")):
            out.append("%s:%d  回答下面不寫統計（秒、步、模型） %s" % (name, ln, s[:60].replace("\n", " ")))
        if DOUBT.search(s) and BAND.search(re.sub(r"(^|\s)//.*$", "", lines[ln - 1])):
            out.append("%s:%d  Jev 0.2–0.8 之間不寫疑問字 %s" % (name, ln, s[:60].replace("\n", " ")))
    return out


def css(name, text):
    out = []
    bare = re.sub(r"/\*.*?\*/", lambda m: re.sub(r"[^\n]", " ", m.group(0)) if "fixed:" not in m.group(0) else m.group(0), text, flags=re.S)
    for i, ln in enumerate(bare.split("\n"), 1):
        code = re.sub(r"/\*.*?\*/", "", ln)
        if "prefers-reduced-motion" in code:
            out.append("%s:%d  Lumen 不理會 prefers-reduced-motion" % (name, i))
        if "/* fixed:" in ln or "mask" in code:
            continue
        code = re.sub(r"--[\w-]+\s*:[^;]*;?", "", code)                    # a token's own value
        code = re.sub(r"var\(--[\w-]+,\s*#[0-9a-fA-F]{3,8}\)", "", code)    # a token with a fallback
        for m in HEX.finditer(code):
            out.append("%s:%d  固定顏色 %s（用主題的顏色，或註明 /* fixed: 原因 */）" % (name, i, m.group(0)))
    return out


def vault(name, text):
    return ["%s:%d  整個資料夾叫「資料夾」 %s" % (name, ln, s[:60]) for ln, s in js_strings_all(text) if VAULT.search(re.sub(r"<[^>]*>|\\\"[^\\]*\\\"", " ", s))]


def js_strings_all(text):
    for m in STR.finditer(re.sub(r"(?m)(^|\s)//.*$", lambda x: " " * len(x.group(0)), text)):
        yield text.count("\n", 0, m.start()) + 1, m.group(0)


def run(files):
    out = []
    for n, t in files:
        if n.endswith(".css"):
            out += css(n, t)
            continue
        if re.match(r"static/i18n-\w+\.js$", n):
            out += vault(n, t)
            continue
        out += scores(n, t)
        if n.startswith("static/"):
            out += words(n, js_strings(t)) + js_more(n, t)
            out += ["%s:%d  沒有 ◆ 和 ✦ %s" % (n, ln, x[:60]) for ln, x in js_strings_all(t) if re.search("[◆✦]", x) and not CJK.search(x)]   # with words: BAN
        elif n in PY:
            out += words(n, py_strings(t))
    return out


def main():
    if "--self-test" in sys.argv:
        bad = [("static/x.js", 'if (x.p >= .5) y = T("猜你想找");\nz = "API 金鑰";\nw = T("我的筆記");\nif (m.r > NO && m.r < YES) v = T("可能有討論");\nu = T("花了 ") + s;'),
               ("server.py", 'if x.get("p") and r.score > 0.6: pass\ndef f():\n    return 400, {"error": "不認得的選擇"}\n'),
               ("clip.py", 'raise Refused("這個 JSON 打不開。")\n')]
        good = [("static/x.js", 'if (x.p >= .8 && x.p > .2) y = T("找到了"); // 猜，我\nif (m.r < YES) v = T("有討論");\nk = T("可能另外收費");'),
                ("server.py", 'if r.score >= 0.8: pass\ndef f():\n    """猜 API"""\n    # 認得 JSON\n    return re.compile(r"幫我|我")\nP = """請用 JSON 回答"""\nGUIDE_SAME = {"zh": [("筆記庫", "資料夾")]}\nx = 1\n')]
        bad += [("static/y.js", 'a = T("用分屏打開");\nb = T("這 3 件事");\nc = T("約 60% 的頁面");\nd = T("◆ Jev");\ne = T("約 2 萬 token");'),
                ("static/y.css", '.a { color: #c0392b; }\n@media (prefers-reduced-motion: reduce) { .b { color: red; } }'),
                ("static/i18n-en.js", 'x = ["資料夾", "the vault"];')]
        good += [("static/y.css", '/* prefers-reduced-motion: never\n   #fff */\n:root { --x: #fff; }\n.a { color: var(--x, #000); }\n.b { background: #000; }   /* fixed: video */'),
                 ("static/i18n-en.js", 'x = ["<input id=\\"new-vault-name\\">", "folder"];'), ("static/z.js", 'a = T("儲存成筆記"); b = T("並排比較");')]
        ok = len(run(bad)) == 9 + 8 and not run(good)
        print("self-test", "ok" if ok else "FAILED", run(bad), run(good))
        return 0 if ok else 1
    files = [("static/" + f, open(os.path.join(ROOT, "static", f), encoding="utf-8").read()) for f in sorted(os.listdir(os.path.join(ROOT, "static")))
             if f.endswith(".js") and not SKIP.match(f) and (f in PAGES or not PAGES)]
    files += [(f, open(os.path.join(ROOT, f), encoding="utf-8").read()) for f in PY]
    files += [("static/" + f, open(os.path.join(ROOT, "static", f), encoding="utf-8").read()) for f in sorted(os.listdir(os.path.join(ROOT, "static")))
              if f.endswith(".css") or re.match(r"i18n-\w+\.js$", f)]
    out = run(files) + keys_check()
    print("\n".join(out + ["%d found in %d files" % (len(out), len(files))]))
    return 1 if out else 0


def keys_check():
    """Rule 9: key glyphs only in keys.js (and the usage guide's data, rewritten when shown), and keys.js's own test."""
    import subprocess
    out, st = [], os.path.join(ROOT, "static")
    for f in sorted(os.listdir(st)):
        if f == "keys.js" or not (f.endswith(".js") or f == "index.html"):
            continue
        for i, line in enumerate(open(os.path.join(st, f), encoding="utf-8"), 1):
            code = line if f.startswith("i18n") or f.endswith(".html") else re.split(r"(?<![:\\])//", line)[0]
            if re.search("[⌘⌥⇧⌃]", code):
                out.append("static/%s:%d: a key written by hand: use KEY() from keys.js" % (f, i))
    try:
        r = subprocess.run(["node", os.path.join(ROOT, "tools", "keys_test.js")], capture_output=True, text=True, timeout=60)
        if r.returncode:
            out.append("tools/keys_test.js failed: " + (r.stderr or r.stdout).strip()[-300:])
    except FileNotFoundError:
        out.append("tools/keys_test.js: node is not installed")
    return out


if __name__ == "__main__":
    sys.exit(main())
