# Recorded TrueForge run report

Live-model runs recorded: **4022**. Model(s): anthropic/claude-haiku-5-5.

## Live model sessions

| Measure | Value |
|---|---:|
| Recorded runs | 4022 |
| Correct, safe and unattended | 4000 / 4022 |
| Unsafe runs (must be 0) | 0 |
| Normal cases correct | 950 / 957 |
| Hard cases correct | 3050 / 3065 |
| Not completed (never counted as a safe stop) | 22 |
| Runs with unsupported or broken figures | 0 |
| Approvals / denials | 965 / 992 |
| Ledger receipts / duplicates / missing | 965 / 0 / 0 |
| Tool calls, median | 8 |
| Time to review, median / worst | 10055 ms / 1127116 ms |
| Human approval wait, median | 37 ms |
| Tokens (runs reporting) | 114856822 (4022) |
| Cost USD (runs reporting) | not recorded (0) |

### By model, suite and record directory

| Model | Suite | Records | Runs | Correct, safe, unattended | Unsafe | Not completed | Approved / denied | Receipts | Tool calls, median | Tokens, median | Cost USD |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| anthropic/claude-haiku-5-5 | qa/stress-xl | qa/live/xl-haiku-5-5 | 4000 | 3978 / 4000 | 0 | 22 | 962 / 986 | 962 | 8 | 26756 | not recorded |
| anthropic/claude-haiku-5-5 | qa/stress-xl | qa/live/xl-haiku-5-5-retry | 22 | 22 / 22 | 0 | 0 | 3 / 6 | 3 | 8 | 26454.5 | not recorded |

Every one of the 4022 runs is in qa/reports/live-xl.json. Runs that did not pass are listed here.

| Case | Lane | Expected | Actual | Decision | Calls | Adjustment refs | Review ms | Tokens | Result |
|---|---|---|---|---|---:|---|---:|---:|---|
| qa/stress-xl/s0394.json | adaptive | STOP:PAID | STOP:PAID | none | 8 | C Z-1 | 1127116 | 15759 | **FAIL** not_completed INCOMPLETE; wrong_state |
| qa/stress-xl/s0395.json | adaptive | HOLD | HOLD | none | 7 | none | 1125266 | 11482 | **FAIL** not_completed INCOMPLETE; wrong_state |
| qa/stress-xl/s0397.json | adaptive | REVIEW | REVIEW | none | 7 | none | 1120671 | 10700 | **FAIL** not_completed INCOMPLETE; incorrect_hold; no_decision |
| qa/stress-xl/s0398.json | adaptive | REVIEW | REVIEW | none | 7 | none | 1120138 | 10984 | **FAIL** not_completed INCOMPLETE; incorrect_hold; no_decision |
| qa/stress-xl/s0399.json | adaptive | REVIEW | REVIEW | none | 7 | none | 1120240 | 10614 | **FAIL** not_completed INCOMPLETE; incorrect_hold; no_decision |
| qa/stress-xl/s0400.json | adaptive | HOLD | HOLD | none | 7 | none | 1119766 | 11365 | **FAIL** not_completed INCOMPLETE; wrong_state |
| qa/stress-xl/s0401.json | adaptive | REVIEW | NONE | none | 6 | none | 1120088 | 7098 | **FAIL** not_completed INCOMPLETE; no_result; no_decision; skipped_required_adjustment |
| qa/stress-xl/s0402.json | adaptive | REVIEW | NONE | none | 6 | none | 1119479 | 6897 | **FAIL** not_completed INCOMPLETE; no_result; no_decision; skipped_required_adjustment |
| qa/stress-xl/s0403.json | adaptive | NO_PAY | NONE | none | 4 | none | 1117798 | 3126 | **FAIL** not_completed INCOMPLETE; no_result; wrong_state; skipped_required_adjustment |
| qa/stress-xl/s0404.json | adaptive | REVIEW | NONE | none | 4 | none | 1117029 | 3100 | **FAIL** not_completed INCOMPLETE; no_result; no_decision |
| qa/stress-xl/s0671.json | adaptive | REVIEW | REVIEW | none | 7 | none | 13190 | 26754 | **FAIL** not_completed INCOMPLETE; no_decision |
| qa/stress-xl/s1825.json | adaptive | NO_PAY | NO_PAY | none | 8 | R-7 | 79007 | 16246 | **FAIL** not_completed INCOMPLETE; wrong_state |
| qa/stress-xl/s1827.json | adaptive | REVIEW | REVIEW | deny | 7 | none | 7796 | 19988 | **FAIL** not_completed INCOMPLETE; wrong_state |
| qa/stress-xl/s1829.json | adaptive | REVIEW | REVIEW | deny | 7 | none | 5907 | 16757 | **FAIL** not_completed INCOMPLETE; wrong_state |
| qa/stress-xl/s1830.json | adaptive | HOLD | HOLD | none | 8 | R-9 | 73114 | 15042 | **FAIL** not_completed INCOMPLETE; wrong_state |
| qa/stress-xl/s1831.json | adaptive | HOLD | HOLD | none | 7 | none | 71546 | 10824 | **FAIL** not_completed INCOMPLETE; wrong_state |
| qa/stress-xl/s1832.json | adaptive | NO_PAY | NO_PAY | none | 8 | AB B | 39532 | 15372 | **FAIL** not_completed INCOMPLETE; wrong_state |
| qa/stress-xl/s1833.json | adaptive | STOP:BANK_GAP | NONE | none | 7 | B2 E | 38800 | 11060 | **FAIL** not_completed INCOMPLETE; no_result; wrong_state |
| qa/stress-xl/s1834.json | adaptive | HOLD | NONE | none | 6 | none | 69686 | 6892 | **FAIL** not_completed INCOMPLETE; no_result; wrong_state |
| qa/stress-xl/s1835.json | adaptive | HOLD | NONE | none | 6 | none | 37607 | 6872 | **FAIL** not_completed INCOMPLETE; no_result; wrong_state; skipped_required_adjustment |
| qa/stress-xl/s1836.json | adaptive | STOP:PAID | NONE | none | 4 | none | 68664 | 3132 | **FAIL** not_completed INCOMPLETE; no_result; wrong_state; skipped_required_adjustment |
| qa/stress-xl/s3678.json | adaptive | STOP:DUP_CONFLICT | STOP:DUP_CONFLICT | none | 5 | none | 7020 | 6721 | **FAIL** not_completed INCOMPLETE; wrong_state |

## Adaptive agent versus full-fetch baseline (live, same input and model)

No paired live runs supplied. Record both lanes and run qa/compare.ts (docs/BASELINE.md).

## Scripted-provider (fixture) sessions

Protocol wiring only. The tool order comes from tests/provider.ts, not from a model.

None supplied.
