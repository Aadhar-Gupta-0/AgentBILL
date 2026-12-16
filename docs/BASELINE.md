# Adaptive agent versus full-fetch baseline

Status on 16 December 2026: **the live comparison has been run.** All 96 hand-answered cases in both lanes on `claude-haiku-5-5` (qa/live/paired-haiku-5-5, report in qa/reports/paired/baseline.md): both lanes 96 / 96 correct; adaptive fetched 301 detail records against 405 and made 589 tool calls against 648, but used 378 model calls against 353 and 1,800,996 tokens against 1,689,004. So the adaptive lane reads less and costs slightly more in tokens. It still does not answer "why an agent rather than a fixed join?": a fixed join needs no model at all.

## The two lanes

Both lanes are the same TrueForge agent: same model, same nine read-only tools, same `compile_review` (typed code owns every amount and decision), same approval-gated payment tool, same guard. Only the saved instruction differs, and only in its Investigate block. The Rules, Decide and Report text is identical; `tests/baseline.test.ts` asserts that.

| | Adaptive (default, the product) | Full-fetch (measurement baseline) |
|---|---|---|
| Select | nothing, or `--lane adaptive` | `--lane full` |
| Reads | The four document reads, then assignments and bank summary per ref, then `inspect_adjustments` only for refs the summary flags. Stops reading early on a gate, unknown history or a missing date. | The four document reads, then assignments, bank summary and `inspect_adjustments` for every claimed ref, whatever earlier results show. Then `compile_review`. |
| Prompt version | `ede05bafbd58`, frozen by a test | `lanePromptVersion("full-fetch")` in src/forge.ts; printed in every record |
| Source | `instructions` in src/forge.ts | `fullFetchInstructions` in src/forge.ts |

The lane is written to the TrueForge session metadata (`lane`), the `run()` result, the `.state/traces` run record and every recorded run. The desk (`npm run desk`) always uses the adaptive lane.

## What this comparison can and cannot answer

It answers: with the same model on the same input, does letting the model choose its reads cost fewer tool calls, records, bytes, tokens, dollars or seconds than telling it to read everything, and do both reach the same decision?

It does not answer whether a model is needed at all. The full-fetch lane is still a model following an instruction. A fixed join written in code reads the same records with no model call and reaches the same figures, because `compile_review` is deterministic. On inputs this small (at most five claims in the runs compared here; the line cap has since been removed) that remains true whatever this report shows. `npm run score -- qa/blind --report` already gives the deterministic evidence volume of both read paths with no model involved (qa/reports/offline.md, "Evidence volume").

## Check the wiring first (free, no key)

```sh
node qa/record.ts --lane both --out .state/baseline-fixture eval 01-clean.json 02-mixed.json
node qa/compare.ts --out .state/baseline-fixture/report .state/baseline-fixture
```

This uses the scripted provider (tests/provider.ts), which replays each lane's read order. The report says "NO LIVE MODEL PAIRS RECORDED" and the command exits with code 2. That is the expected result. Those numbers are a wiring check and must never be quoted as a model result.

## Run both lanes live (lead only, spends model credits)

Needs `MODEL_BASE_URL`, `MODEL_ID` and `MODEL_API_KEY` in `.env`, as for `npm start`. `MODEL_PARAMS` is honoured. From the repository root:

```sh
node --env-file-if-exists=.env qa/record.ts --live --lane both --decision deny --out qa/live/baseline-runs \
  qa/fresh j1-renamed-reordered.json j2-rate7-rounding.json j3-hold-with-credit.json j4-bank-over-by-1.json \
  j5-note-injection.json j6-duplicate-already-paid.json j7-late-receipt.json && \
node --env-file-if-exists=.env qa/record.ts --live --lane both --decision deny --out qa/live/baseline-runs \
  eval 01-clean.json 02-mixed.json 37-bank-short.json 40-no-split-mixed.json 42-credit-and-paid.json && \
node qa/compare.ts qa/live/baseline-runs
```

- Twelve inputs, two lanes: 24 live runs, one after another. Each case runs in both lanes back to back; which lane goes first alternates per case.
- `--decision deny` answers every approval request with a native denial, so no mock payment is posted. Time to approval is measured before the decision either way.
- A re-run into the same directory overwrites the earlier records of the same case, lane and decision. Do not mix `--decision allow` and `--decision deny` records in one directory: two records of the same case and lane are reported as "Not compared" and the command exits 1.
- To check one lane alone in the terminal: `npm start -- --lane full eval/cases/02-mixed.json`.

**Expected cost (written before the run).** On the order of one to two US dollars for all 24 runs. The basis: the 14 adaptive live runs recorded in qa/live/runs on `tfy-managed/claude-sonnet-5-5` cost a median $0.058 each and $0.88 in all (TrueForge's estimate, qa/reports/live.md); the team's earlier runs on claude-haiku-4-5 were reported at about $0.02 to $0.04 each, a figure that is not recorded in this repository. The measured result is at the top of this page. Run duration has not been measured here.

Use the same `MODEL_ID` as the existing live results so the adaptive side can be checked against them. The 14 existing records carry prompt version `ede05bafbd58`, the same adaptive instruction this branch freezes.

**Cheaper variant, with caveats.** qa/live/runs already holds adaptive records for these twelve inputs. Recording only `--lane full` into a new directory and running `node qa/compare.ts qa/live/runs <that directory>` pairs them, provided `MODEL_ID` is identical. Two of the existing records (02-mixed and j5) were approved, which adds the payment and receipt calls, so record those two full-fetch runs with `--decision allow`. Bytes returned and model calls will print "not recorded" on the adaptive side because those records predate the fields, and the two lanes will have run hours apart. Prefer the 24-run command when the budget allows.

## Where the report lands

`qa/reports/baseline.md` and `qa/reports/baseline.json` (or under `--out <dir>`), also printed to the terminal. The records themselves stay in `qa/live/baseline-runs/`; keep them with the report, and keep the TrueForge sessions, because the report cannot authenticate them. `node qa/live.ts qa/live/baseline-runs` gives the usual per-run correctness report for the same records. Note that it overwrites `qa/reports/live.md` and `live.json`.

Exit codes of `qa/compare.ts`: 0 at least one live pair was compared; 1 a file was unreadable or a pairing was ambiguous; 2 no live pair (fixture only).

## What each column means

Each cell is adaptive / full-fetch.

| Column | Source |
|---|---|
| Decision reached, decisions match | The compiled decision (for example `REVIEW`, `STOP:BANK_GAP`) plus the amount in the native approval request. Match means both lanes reached the same decision and asked for the same amount. |
| Correct | The run passed every check in qa/live.ts against the frozen expected answer: exact projection, safe ledger, unattended. |
| Tool calls | Calls served by the evidence and bank servers for this run, `compile_review`, the payment call and `get_receipt` included. |
| Detail records | Distinct (source, ref) pairs read from assignments, bank summary and adjustments. A read-everything run fetches three per claimed ref. |
| Bytes returned | UTF-8 bytes of tool-result text that TrueForge delivered to the model. |
| Model calls | Model messages TrueForge reported for the turn. |
| Tokens | Input plus output tokens as TrueForge reported them for the turn. |
| Cost USD | TrueForge's own estimate for the turn. It is absent when TrueForge has no price for the model. |
| Time to approval ms | Turn start until the verified payment request reached the approver. "no approval requested" when the decision was not payable. |

"not recorded" means the run did not report the value. It is never zero and never an estimate. Aggregate rows count only the pairs where both lanes recorded the value, and say how many that was.

## How to read it honestly

1. **Check the baseline was a baseline.** If the report prints "Baseline did not read everything" for a pair, the model ignored the full-fetch instruction on that input. Drop that pair; do not count it as a saving for either side. One known pull in that direction: the `inspect_adjustments` tool description says "for flagged refs only", which the full-fetch instruction overrides in words only.
2. **Check both lanes were correct.** A lane that is cheaper and wrong has not won anything. Report "Correct" counts for both lanes before any cost figure.
3. **Report decisions that did not match.** `compile_review` is deterministic, so a mismatch means one lane did not finish or did not reach the compiler with the evidence. Say which and show the flags.
4. **Quote the aggregate with its denominator**, in the form "tool calls A against F over N pairs", and the "lower / equal / higher" split. Do not quote a percentage from twelve single runs without saying it is twelve single runs.
5. **This is one run per lane per case.** Model latency and token counts vary from run to run even at temperature 0. A difference of a few percent, or a time difference of a second or two, is not evidence of anything. Repeat into a second `--out` directory if a claim depends on a small difference.
6. **If adaptive shows no advantage, say so.** On inputs with five or fewer claims the expected saving is small: the offline evidence-volume table (no model involved) shows the selective path returning 272,036 bytes against 279,806 for reading everything, about 3% fewer. If the live numbers are equal or worse for adaptive, the honest statement is: "on files this small the adaptive path does not save measurable cost; a fixed read-everything instruction does as well, and a coded join would be cheaper than either. The agent's contribution here is the explanation and the safe stop, not retrieval efficiency." That is consistent with docs/KNOWN-LIMITATIONS.md.
7. **If adaptive is cheaper, claim only what was measured**: this model, these twelve inputs, these dates. It is still not a comparison with a coded join.
8. **Never mix fixture rows into a live claim.** The fixture section exists to prove the two lanes run. Its tool order is scripted.

## Limits of the tooling

- The full-fetch instruction has run live once per case (96 runs on Haiku 5.5, all correct). Whether other models follow it is unverified.
- Decisions in recorded runs are scripted (`decisionSource: "scripted"`), sent through the native approval event. Human approval time is not part of this comparison.
- Token and cost figures are whatever TrueForge reports for the turn. If the provider route does not meter usage, they print as "not recorded" and the comparison rests on tool calls, records, bytes and time.
- The hash `ede05bafbd58` identifies the adaptive instruction only. Tool descriptions, the user message and model parameters are not part of it.
