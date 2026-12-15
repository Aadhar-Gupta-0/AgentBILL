"""Tiny helpers for driving the desk API in red-team scripts."""
import json, time, http.client, os
PORT = int(os.environ.get("DESK_PORT", "4391"))
def req(method, path, body=None, headers=None, port=None, timeout=30):
    c = http.client.HTTPConnection("127.0.0.1", port or PORT, timeout=timeout)
    try:
        c.request(method, path, body=body, headers=headers or {})
        r = c.getresponse(); d = r.read()
        return r.status, dict(r.getheaders()), d
    finally: c.close()
def upload(path_or_bytes):
    b = open(path_or_bytes, "rb").read() if isinstance(path_or_bytes, str) else path_or_bytes
    s, h, d = req("POST", "/api/runs", b, {"Content-Type": "application/json"})
    return s, json.loads(d or b"null")
def snap(rid):
    s, h, d = req("GET", "/api/runs/" + rid)
    return json.loads(d) if s == 200 else {"state": "HTTP%d" % s}
def wait(rid, until=lambda j: j["state"] != "RUNNING", secs=60):
    t = time.time()
    while time.time() - t < secs:
        j = snap(rid)
        if until(j): return j
        time.sleep(0.2)
    return dict(snap(rid), TIMEOUT=True)
def brief(j):
    p = j.get("projection") or {}
    return {k: j.get(k) for k in ("invoice", "state", "ceiling", "receipt", "error")} | {"due": p.get("due"), "stop": p.get("stop"), "action": p.get("action"), "tools": len(j.get("tools", []))}
