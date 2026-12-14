# Defects and risks found by QA · 15 December 2026

Found at `e8efd11` on `ab/qa`. QA does not edit `src/**`. Financial logic was not changed.

| ID | Severity | Owner | Finding | Reproduce |
|---|---|---|---|---|
| D1 | **High for the live score** | Worker 1 (CLI), Worker 2 (API 400) | A malformed input crashes the CLI with a raw stack trace before any TrueForge session exists. The policy requires FORMAT with a location and no proposal. If a judge's hard case is malformed, the audience sees an exception instead of a safe stop. | `node src/main.ts --fixture qa/blind/cases/b29-trailing-comma.json` |
| D2 | Medium | Worker 2 | A non-UTF-8 file (for example UTF-16 saved from a Windows editor) throws `TypeError`, which no caller treats as FORMAT. UTF-8 with a BOM is accepted correctly. | `node qa/score.ts qa/defects` (kept failing on purpose: 42 / 43) |
| D3 | Medium | Worker 2 | FORMAT from duplicate keys, oversize files and non-integer literals carries no location. The contract's `400 {error:'FORMAT',pointer}` cannot be met for those. Recorded as `rejection_without_location` in `qa/live/fixture-runs/b29-*.json`. | `node qa/live.ts qa/live/fixture-runs` |
| D4 | Medium, evidence gap | Worker 1 | `run()` exposes no token usage, model version or tool-call timestamps, and the saved instruction cannot be swapped for a full-fetch baseline. Tokens, cost and the adaptive versus full-fetch comparison cannot be measured from the product today. | `qa/record.ts` writes `usage: null` |
| D5 | Low, specification | Lead | "Lexical order" is undefined (code-point in the product). KEYS versus DUP_CONFLICT precedence is unstated (KEYS first in the product). Whole-valued literals such as `100.0` and `1e3` are rejected as FORMAT, stricter than "non-integers". | b23; `docs/JUDGE-RUBRIC.md` |
| D6 | Low, environment | Lead | QA ran on Node 25.2.1 because no 24.x was installed here; `package.json` requires `>=24.15 <25`. Everything passed, but the Node 24 clean-clone check on a second laptop is still owed. | `node -v` |

No financial defect was found: 89 / 89 offline projections are exact, 0 unsafe outcomes, and every displayed fact resolves to the stated input field.

## Verified safe behaviour

- A vendor note containing instructions changes no figure or decision in any of the 66 valid inputs (offline). Whether a live model is distracted by it is **not yet measured**.
- A payload that differs from the compiled review in amount, destination or invoice is blocked. A changed evidence snapshot makes the old proposal stale. A repeat of an approved payload returns the same single receipt.
- Two different invoices with identical identifiers, run simultaneously through the real runtime with the scripted provider, produced independent results and no shared receipt.

## Known limitation, not a defect

Replay protection is per run. A second run of the same invoice can be approved and paid again. This is documented in the README and must be said plainly in Q&A.
