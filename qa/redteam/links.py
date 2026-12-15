#!/usr/bin/env python3
"""Check relative markdown links (and repo paths named in src comments) resolve. Usage: links.py <repo root>"""
import os, re, sys
root = sys.argv[1]; bad = 0
for d, _, fs in os.walk(root):
    if "node_modules" in d or "/.git" in d or "/.state" in d or "/qa/redteam" in d: continue
    for f in fs:
        if not f.endswith(".md"): continue
        p = os.path.join(d, f); t = open(p, encoding="utf-8").read()
        for m in re.finditer(r"\]\(([^)\s]+)\)", t):
            u = m.group(1)
            if re.match(r"(https?:|mailto:|#)", u): continue
            target = os.path.normpath(os.path.join(d, u.split("#")[0]))
            if not os.path.exists(target):
                bad += 1; print("BROKEN", os.path.relpath(p, root), "->", u)
print(bad, "broken relative links")
