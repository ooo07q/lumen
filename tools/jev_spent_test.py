"""Jev's credits used up (#54). TypeSafe answers HTTP 402 when the credits run out: jev.ask marks it in the data folder
(the server reads the mark for the 「連接 AI」 card, also when a tool run by 「AI 整理」 got the 402), and any answer clears
it. 429 and 5xx are retried and never mark it.
Run: python3 tools/jev_spent_test.py  (prints 0 when all pass). Scratch data folder; no network, no AI."""
import io, json, os, sys, tempfile, urllib.error

tmp = tempfile.mkdtemp(prefix="jev-spent-")
os.environ.update(LUMEN_VAULT=tmp, LUMEN_DATA=tmp, TYPESAFE_API_KEY="test-key")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import jev  # noqa: E402

jev.time.sleep = lambda s: None          # the retries' backoff
ANSWERS = []                              # what the fake API says next: an HTTP code, or 200


class Reply(io.BytesIO):
    def __enter__(self): return self
    def __exit__(self, *a): return False


def urlopen(req, timeout=None, context=None):
    code = ANSWERS.pop(0)
    if code == 200:
        return Reply(json.dumps({"answers": {"t": {"true": 0.9}}}).encode())
    body = {402: '{"type":"error","error":{"type":"billing_error"}}'}.get(code, "{}")
    raise urllib.error.HTTPError(req.full_url, code, "x", {}, io.BytesIO(body.encode()))


jev.urllib.request.urlopen = urlopen
bad = 0


def ask(*codes):
    ANSWERS[:] = list(codes)
    try:
        jev.ask({"text": "x"}, {"t": {"type": "noul", "instructions": "x", "criteria": {"true": "a", "false": "b"}}})
        return "answer"
    except RuntimeError as e:
        return str(e)


def check(name, ok):
    global bad
    print(("ok   " if ok else "FAIL ") + name)
    bad += not ok


check("nothing marked at the start", not jev.spent())
r = ask(402)
check("a 402 fails the call, once (no retry)", "HTTP 402" in r and not ANSWERS)
check("a 402 marks the credits used up", jev.spent() > 0)
check("the mark is a file in the data folder (the server and the tools share it)", os.path.getsize(os.path.join(tmp, "jev_spent")) > 0)
check("an answer clears it", ask(200) == "answer" and not jev.spent())
check("429 then an answer: no mark", ask(429, 200) == "answer" and not jev.spent())
check("5xx every time: fails, no mark", "HTTP 503" in ask(503, 503, 503, 503) and not jev.spent())
ask(402)
check("429 after a 402 keeps the mark", "HTTP 429" in ask(429, 429, 429, 429) and jev.spent() > 0)
check("an answer after that clears it", ask(200) == "answer" and not jev.spent())
print(bad)
sys.exit(1 if bad else 0)
