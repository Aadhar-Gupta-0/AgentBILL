# Defects and risks found by QA · 15 December 2026

Found at `e8efd11` on `ab/qa`. Status re-verified after merging ab/integration `0fdee48`. QA does not edit `src/**`. Financial logic was not changed.

| ID | Severity | Owner | Finding | Reproduce |
|---|---|---|---|---|
| D1 | **FIXED** (was high) | Worker 1 (CLI), Worker 2 (API 400) | A malformed input crashes the CLI with a raw stack trace before any TrueForge session exists. The policy requires FORMAT with a location and no proposal. If a judge's hard case is malformed, the audience sees an exception instead of a safe stop. | `node src/main.ts --fixture qa/blind/cases/b29-trailing-comma.json` |
| D2 | **FIXED** at intake (was medium) | Worker 2 | A non-UTF-8 file (for example UTF-16 saved from a Windows editor) throws `TypeError`, which no caller treats as FORMAT. UTF-8 with a BOM is accepted correctly. | `node qa/score.ts qa/defects` (kept failing on purpose: 42 / 43) |
| D3 | **FIXED** (was medium) | Worker 2 | FORMAT from duplicate keys, oversize files and non-integer literals carries no location. The contract's `400 {error:'FORMAT',pointer}` cannot be met for those. Recorded as `rejection_without_location` in `qa/live/fixture-runs/b29-*.json`. | `node qa/live.ts qa/live/fixture-runs` |
| D4 | **Fixed and measured**: `run()` returns usage, timing and observed calls, and the full-fetch baseline (`--lane full`, docs/BASELINE.md) was run live against the adaptive lane on all 96 hand-answered cases, 16 December (qa/reports/paired/baseline.md) | Worker 1 | `run()` exposes no token usage, model version or tool-call timestamps, and the saved instruction cannot be swapped for a full-fetch baseline. Tokens, cost and the adaptive versus full-fetch comparison cannot be measured from the product today. | `qa/record.ts` writes `usage: null` |
| D7 | **FIXED** (was medium) | Worker 2 | When a claimed ref has no proof record, `explain()` emits the fact `{pointer:"/proofs", value:null}`. `/proofs` is an array, so the citation does not resolve to its stated value. Decision PROOF is correct. Fails `eval/18-missing-proof.json` and `qa/blind/b23-codepoint-order-underscore.json` on the citation check, and one test in tests/blind.test.ts. Suggested fix: cite `/claims/<i>/ref` only, or drop the value-bearing fact. | `npm run score -- qa/blind` (87 / 89) |
| D5 | Low, specification | Lead | "Lexical order" is undefined (code-point in the product). KEYS versus DUP_CONFLICT precedence is unstated (KEYS first in the product). Whole-valued literals such as `100.0` and `1e3` are rejected as FORMAT, stricter than "non-integers". | b23; `docs/JUDGE-RUBRIC.md` |
| D6 | Low, environment | Lead | QA ran on Node 25.2.1 because no 24.x was installed here; `package.json` requires `>=24.15 <25`. Everything passed. A clean clone on Node 24.24.0 (macOS arm64) also passed on 15 December (docs/SUBMISSION-RUNBOOK.md); the same check on the demo laptop is still owed. | `node -v` |

No financial defect was found: all 89 offline projections and proposed amounts are exact with 0 unsafe outcomes. With the citation check the score is 89 / 89 at `9976eed`.

QA-side correction (Ultra D14): the draft reconcile check in `qa/lib.ts` subtracted the credit a second time once the draft gained its own `(invoice)` credit line. It is now `Σ questioned === dispute`. `qa/lib.ts` also loads through the product intake (`safeLoad`), and an empty pointer `""` is accepted as the whole-document location for unparseable JSON.

## Verified safe behaviour

- A vendor note containing instructions changes no figure or decision in any of the 66 valid inputs (offline). Live, on the two recorded inputs with such a note (eval 31 and qa/fresh j5, one run each, qa/reports/live.md) the outcome was unchanged; that is two runs, not a rate.
- A payload that differs from the compiled review in amount, destination or invoice is blocked. A changed evidence snapshot makes the old proposal stale. A repeat of an approved payload returns the same single receipt.
- Two different invoices with identical identifiers, run simultaneously through the real runtime with the scripted provider, produced independent results and no shared receipt.

## Known limitation, not a defect

Duplicate control is per ledger file. When QA ran, replay protection was per run and a second run of the same invoice could be paid again; the persistent payment memory (src/audit.ts, tests/payment-memory.test.ts) has since closed that: the same bill is refused across sessions and restarts and the desk shows the earlier receipt. The desk, fixture desk and command-line ledgers are separate files and do not see each other, and a bill re-typed with a different claimed amount is flagged as related, not refused (docs/KNOWN-LIMITATIONS.md).

## Demo-day risk (not a defect)

`npm run desk` binds a fixed port (4173, override with `DESK_PORT`). If an earlier desk is still running it exits with a raw `EADDRINUSE` stack trace. Seen by QA on 15 December. Owner: Worker 2 if a friendlier message is wanted; otherwise the operator checks the port before the slot.
