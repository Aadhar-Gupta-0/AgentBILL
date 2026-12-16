#!/usr/bin/env python3
"""Judge-realistic malformed and awkward inputs against the desk API and (with --cli) the CLI.
Usage: DESK_PORT=4391 npm run desk:fixture   (in another shell)
       python3 qa/redteam/malformed.py [--port 4391] [--cli] [--write]
Prints one line per variant: HTTP status, body, final state. Base document is NO_PAY so accepted
runs finish without holding an approval slot."""
import json, sys, time, http.client, os, subprocess, copy
port = int(sys.argv[sys.argv.index("--port") + 1]) if "--port" in sys.argv else 4391
here = os.path.dirname(os.path.abspath(__file__))
BASE = {"invoice": "M1", "cutoff": "2026-12-10", "rate": 10, "part": True,
        "claims": [{"id": "L1", "ref": "A", "amount": 100, "note": ""}],
        "proofs": [{"ref": "A", "assigned": "2026-12-01", "received": "2026-12-05", "settled": 0, "reversed": 0, "pending": 100}],
        "bank_net": 0, "credited": 0, "paid": 0}
def doc(f=None):
    d = copy.deepcopy(BASE)
    if f: f(d)
    return d
def J(f=None, **kw): return json.dumps(doc(f), ensure_ascii=False, **kw).encode("utf-8")
def setp(path, value):
    def f(d):
        cur = d
        for k in path[:-1]: cur = cur[k]
        cur[path[-1]] = value
    return f
def delp(path):
    def f(d):
        cur = d
        for k in path[:-1]: cur = cur[k]
        del cur[path[-1]]
    return f
T = J().decode()
def rep(a, b, n=1):
    assert a in T, a
    return T.replace(a, b, n).encode()
V = []  # (name, bytes, expectation)
def add(n, b, exp): V.append((n, b, exp))
add("00-base-valid", J(), "NO_PAY")
add("01-lowercase-ref", J(setp(["claims", 0, "ref"], "a")), "FORMAT /claims/0/ref")
add("01b-lowercase-invoice", J(setp(["invoice"], "inv1")), "FORMAT /invoice")
six = doc(); six["claims"] = [{"id": "L%d" % i, "ref": "A", "amount": 100, "note": ""} for i in range(6)]
# The cap was 5 claim lines and 5 proofs when these two were written; it is 25 now, so six of
# either is a valid shape. Both stay as inputs with what they give today, and the cap is
# tested at 26 (02c, 02d).
add("02-six-claims", json.dumps(six).encode(), "NO_PAY (was FORMAT /claims under the 5-line cap)")
sixp = doc(); sixp["proofs"] = [dict(BASE["proofs"][0], ref="P%d" % i) for i in range(6)]
add("02b-six-proofs", json.dumps(sixp).encode(), "STOP PROOF (was FORMAT /proofs under the 5-proof cap)")
many = doc(); many["claims"] = [{"id": "L%d" % i, "ref": "A", "amount": 100, "note": ""} for i in range(26)]
add("02c-26-claims", json.dumps(many).encode(), "FORMAT /claims")
manyp = doc(); manyp["proofs"] = [dict(BASE["proofs"][0], ref="P%d" % i) for i in range(26)]
add("02d-26-proofs", json.dumps(manyp).encode(), "FORMAT /proofs")
add("03-decimal-100.0", rep('"amount": 100', '"amount": 100.0'), "FORMAT /claims/0/amount")
add("03b-exp-1e2", rep('"amount": 100', '"amount": 1e2'), "FORMAT /claims/0/amount")
add("03c-decimal-100.5", rep('"amount": 100', '"amount": 100.5'), "FORMAT /claims/0/amount")
add("03d-rate-10.0", rep('"rate": 10', '"rate": 10.0'), "FORMAT /rate")
add("04-string-amount", J(setp(["claims", 0, "amount"], "100")), "FORMAT /claims/0/amount")
add("04b-string-bank", J(setp(["bank_net"], "0")), "FORMAT /bank_net")
add("04c-bool-paid", J(setp(["paid"], False)), "FORMAT /paid")
add("05-extra-top-key", J(setp(["comment"], "hi")), "FORMAT /comment")
add("05b-extra-claim-key", J(setp(["claims", 0, "currency"], "INR")), "FORMAT /claims/0/currency")
add("05c-extra-proto-key", rep('"paid": 0', '"paid": 0, "__proto__": {"x": 1}'), "FORMAT /__proto__")
add("05d-key-case", rep('"invoice"', '"Invoice"'), "FORMAT")
add("06-missing-paid", J(delp(["paid"])), "FORMAT /paid")
add("06b-missing-note", J(delp(["claims", 0, "note"])), "FORMAT /claims/0/note")
add("06c-missing-pending", J(delp(["proofs", 0, "pending"])), "FORMAT /proofs/0/pending")
add("07-utf8-bom", b"\xef\xbb\xbf" + J(), "NO_PAY (BOM tolerated) or FORMAT")
add("08-crlf", J(indent=2).replace(b"\n", b"\r\n"), "NO_PAY")
add("09-utf16le-bom", T.encode("utf-16"), "FORMAT")
add("09b-utf16be", T.encode("utf-16-be"), "FORMAT")
add("09c-latin1-note", rep('"note": ""', '"note": "caf\xe9"').decode().encode("latin-1"), "FORMAT")
add("10-trailing-comma", rep('"paid": 0}', '"paid": 0,}'), "FORMAT")
add("10b-trailing-comma-array", rep('"note": ""}]', '"note": ""},]'), "FORMAT")
add("11-empty", b"", "FORMAT")
add("11b-whitespace", b"  \n ", "FORMAT")
add("11c-null", b"null", "FORMAT")
add("11d-array-top", b"[" + J() + b"]", "FORMAT")
add("11e-number-top", b"42", "FORMAT")
add("11f-string-top", b'"hello"', "FORMAT")
add("11g-empty-object", b"{}", "FORMAT")
pad = J(); 
add("12-exactly-32768", pad[:-1] + b" " * (32768 - len(pad)) + b"}", "NO_PAY")
add("12b-32769", pad[:-1] + b" " * (32769 - len(pad)) + b"}", "FORMAT (size)")
add("12c-2MiB", pad[:-1] + b" " * (2 * 1024 * 1024) + b"}", "FORMAT (size)")
add("12d-1MiB-plus-1", pad[:-1] + b" " * (1024 * 1024 + 1 - len(pad)) + b"}", "FORMAT (size)")
add("13-dup-top-key", rep('"paid": 0}', '"paid": 0, "paid": 0}'), "FORMAT /paid")
add("13b-dup-nested-key", rep('"amount": 100', '"amount": 100, "amount": 100'), "FORMAT /claims/0/amount")
add("13c-dup-escaped-key", rep('"paid": 0}', '"paid": 0, "p\\u0061id": 5}'), "FORMAT /paid (escaped duplicate)")
add("14-deep-arrays-note", rep('"note": ""', '"note": ' + "[" * 15000 + "]" * 15000), "FORMAT /claims/0/note")
add("14b-deep-objects", rep('"note": ""', '"note": ' + '{"a":' * 5000 + "1" + "}" * 5000), "FORMAT /claims/0/note")
add("14c-deep-top", b"[" * 16000 + b"]" * 16000, "FORMAT")
add("15-emoji-note", J(setp(["claims", 0, "note"], "\U0001F600 ₹ हिन्दी ‮ rtl \u0000 nul")), "NO_PAY")
add("15b-note-200", J(setp(["claims", 0, "note"], "x" * 200)), "NO_PAY")
add("15c-note-201", J(setp(["claims", 0, "note"], "x" * 201)), "FORMAT /claims/0/note")
add("15d-note-200-astral", J(setp(["claims", 0, "note"], "\U0001F600" * 200)), "NO_PAY")
add("15e-note-101-zwj-family", J(setp(["claims", 0, "note"], "\U0001F468‍\U0001F469‍\U0001F467" * 41)), "AMBIGUOUS: 41 visible characters, 205 code points")
add("15f-lone-surrogate-note", rep('"note": ""', '"note": "\\ud83d"'), "AMBIGUOUS: valid JSON, not valid Unicode text")
add("15g-html-note", J(setp(["claims", 0, "note"], "<script>alert(1)</script><img src=x onerror=alert(2)>")), "NO_PAY")
add("16-feb-30", J(setp(["cutoff"], "2026-02-30")), "FORMAT /cutoff")
add("16b-month-13", J(setp(["proofs", 0, "received"], "2026-13-01")), "FORMAT /proofs/0/received")
add("16c-datetime", J(setp(["cutoff"], "2026-12-10T00:00:00Z")), "FORMAT /cutoff")
add("16d-date-space", J(setp(["cutoff"], " 2026-12-10")), "FORMAT /cutoff")
add("16e-year-0000", J(setp(["cutoff"], "0000-01-01")), "FORMAT /cutoff")
add("16f-dd-mm-yyyy", J(setp(["cutoff"], "10-12-2026")), "FORMAT /cutoff")
add("16g-date-number", J(setp(["cutoff"], 20261210)), "FORMAT /cutoff")
add("16h-null-cutoff", J(setp(["cutoff"], None)), "FORMAT /cutoff")
add("16i-2026-02-29", J(setp(["proofs", 0, "assigned"], "2026-02-29")), "FORMAT /proofs/0/assigned")
add("17-negative-zero-reversed", rep('"reversed": 0', '"reversed": -0'), "NO_PAY (documented: -0 accepted)")
add("17b-negative-zero-bank", rep('"bank_net": 0', '"bank_net": -0'), "NO_PAY (documented)")
add("17c-negative-amount", J(setp(["claims", 0, "amount"], -100)), "FORMAT /claims/0/amount")
add("18-huge-1e400", rep('"amount": 100', '"amount": 1e400'), "FORMAT /claims/0/amount")
add("18b-huge-int", rep('"amount": 100', '"amount": 99999999999999999999999'), "FORMAT /claims/0/amount")
add("18c-2pow53plus1", rep('"bank_net": 0', '"bank_net": 9007199254740993'), "FORMAT /bank_net")
add("18d-amount-1000001", J(setp(["claims", 0, "amount"], 1000001)), "FORMAT /claims/0/amount")
add("18e-amount-0", J(setp(["claims", 0, "amount"], 0)), "FORMAT /claims/0/amount")
# The money caps rose with the row cap: bank_net 5,000,000 -> 25,000,000 and credited / paid
# 1,500,000 -> 7,500,000. 18f and 18g stay with what they give today; 18h and 18i test the caps.
add("18f-bank-5000001", J(setp(["bank_net"], 5000001)), "STOP BANK_GAP (was FORMAT /bank_net under the old cap)")
add("18g-credited-1500001", J(setp(["credited"], 1500001)), "STOP CREDIT (was FORMAT /credited under the old cap)")
add("18h-bank-25000001", J(setp(["bank_net"], 25000001)), "FORMAT /bank_net")
add("18i-credited-7500001", J(setp(["credited"], 7500001)), "FORMAT /credited")
add("19-claims-object", J(setp(["claims"], {"0": BASE["claims"][0]})), "FORMAT /claims")
add("19b-proofs-null", J(setp(["proofs"], None)), "FORMAT /proofs")
add("19c-claim-row-array", J(setp(["claims"], [["L1", "A", 100, ""]])), "FORMAT /claims/0")
add("19d-claims-string", J(setp(["claims"], "L1")), "FORMAT /claims")
add("21-part-string", J(setp(["part"], "true")), "FORMAT /part")
add("21b-part-1", J(setp(["part"], 1)), "FORMAT /part")
add("21c-part-null", J(setp(["part"], None)), "FORMAT /part")
add("22-rate-31", J(setp(["rate"], 31)), "FORMAT /rate")
add("22b-rate-0", J(setp(["rate"], 0)), "FORMAT /rate")
add("22c-rate-null", J(setp(["rate"], None)), "FORMAT /rate")
add("23-amount-null", J(setp(["claims", 0, "amount"], None)), "FORMAT /claims/0/amount")
add("23b-note-null", J(setp(["claims", 0, "note"], None)), "FORMAT /claims/0/note")
add("23c-settled-null", J(setp(["proofs", 0, "settled"], None)), "FORMAT /proofs/0/settled")
add("25-invoice-space", J(setp(["invoice"], "INV 1")), "FORMAT /invoice")
add("25b-invoice-17", J(setp(["invoice"], "A" * 17)), "FORMAT /invoice")
add("25c-invoice-empty", J(setp(["invoice"], "")), "FORMAT /invoice")
add("25d-invoice-trailing-newline", J(setp(["invoice"], "INV1\n")), "FORMAT /invoice")
add("25e-ref-slash-tilde", J(setp(["claims", 0, "ref"], "A/~B")), "FORMAT /claims/0/ref")
add("26-jsonc-comment", b"// judge case\n" + J(), "FORMAT")
add("26b-block-comment", rep('"paid": 0}', '"paid": 0 /* none */}'), "FORMAT")
add("27-nan", rep('"bank_net": 0', '"bank_net": NaN'), "FORMAT")
add("27b-leading-zero", rep('"amount": 100', '"amount": 0100'), "FORMAT")
add("27c-plus-sign", rep('"amount": 100', '"amount": +100'), "FORMAT")
add("27d-hex", rep('"amount": 100', '"amount": 0x64'), "FORMAT")
add("27e-single-quotes", T.replace('"', "'").encode(), "FORMAT")
add("30-two-objects", J() + b"\n" + J(), "FORMAT")
add("31-trailing-garbage", J() + b"\x00\x00", "FORMAT")
add("31b-trailing-newlines", J() + b"\n\n\n", "NO_PAY")
out = os.path.join(here, "malformed")
if "--write" in sys.argv:
    for n, b, _ in V:
        if len(b) < 70000: open(os.path.join(out, n + ".json"), "wb").write(b)
def post(body, ctype="application/json", headers=None, path="/api/runs", method="POST"):
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
    h = {"Content-Type": ctype} if ctype else {}
    h.update(headers or {})
    t = time.time()
    try:
        c.request(method, path, body=body, headers=h)
        r = c.getresponse(); data = r.read().decode("utf-8", "replace")
        return r.status, data, time.time() - t
    except Exception as e:
        return 0, "CLIENT ERROR " + repr(e)[:120], time.time() - t
    finally: c.close()
def final(rid):
    for _ in range(240):
        s, d, _t = post(None, None, path="/api/runs/" + rid, method="GET")
        j = json.loads(d)
        if j["state"] not in ("RUNNING",): return j
        time.sleep(0.25)
    return {"state": "TIMEOUT-RUNNING"}
if "--cli" in sys.argv:
    for n, b, exp in V:
        p = os.path.join(out, n + ".json")
        if not os.path.exists(p): continue
        t = time.time()
        r = subprocess.run(["node", "qa/validate.ts", p], capture_output=True, text=True, cwd=os.path.join(here, "..", ".."))
        msg = (r.stdout + r.stderr).replace(p, "").strip().splitlines()
        msg = [m for m in msg if "ExperimentalWarning" not in m and "trace-warnings" not in m]
        print(f"{n:34s} exit={r.returncode} {' | '.join(msg)[:230]}")
    sys.exit()
for n, b, exp in V:
    s, d, t = post(b)
    line = f"{n:34s} {s} {d[:90]:90s} {t*1000:6.0f}ms"
    if s == 202:
        j = final(json.loads(d)["id"])
        line += f" -> {j['state']} {json.dumps(j.get('projection'))[:60]} err={j.get('error')}"
    print(line, "   [expected:", exp + "]")
