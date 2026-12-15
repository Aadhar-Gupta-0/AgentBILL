# Third implementation check: the repository's Python reference (eval/check.py) against
# the answers the stress suite was labelled with.   python qa/stress/third.py
import json, sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "eval"))
from check import evaluate  # noqa: E402

gold = json.loads((root / "qa/stress/expected.json").read_text(encoding="utf-8"))
bad = 0
for name, want in gold.items():
    try:
        got = evaluate(root / "qa/stress/cases" / name)
    except Exception as e:  # a crash is a disagreement
        got = {"error": str(e)}
    if json.dumps(got, sort_keys=True) != json.dumps(want, sort_keys=True):
        bad += 1
        print("DIFF", name, json.dumps(got)[:200], "wanted", json.dumps(want)[:200])
print(f"Python reference vs stress answers: {len(gold) - bad} / {len(gold)}")
sys.exit(1 if bad else 0)
