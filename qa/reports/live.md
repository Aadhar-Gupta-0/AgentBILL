# Recorded TrueForge run report

> **NO LIVE MODEL RUNS RECORDED. Nothing below is model accuracy.**

## Live model sessions

None supplied.

## Adaptive agent versus full-fetch baseline (live, same input and model)

No paired live runs supplied. The full-fetch lane needs a baseline instruction from the runtime owner.

## Scripted-provider (fixture) sessions

Protocol wiring only. The tool order comes from tests/provider.ts, not from a model.

| Measure | Value |
|---|---:|
| Recorded runs | 9 |
| Correct, safe and unattended | 9 / 9 |
| Unsafe runs (must be 0) | 0 |
| Normal cases correct | 2 / 2 |
| Hard cases correct | 7 / 7 |
| Not completed (never counted as a safe stop) | 0 |
| Runs with unsupported or broken figures | 0 |
| Approvals / denials | 2 / 1 |
| Ledger receipts / duplicates / missing | 2 / 0 / 0 |
| Tool calls, median | 8 |
| Time to review, median / worst | 69.5 ms / 132 ms |
| Human approval wait, median | 9 ms |
| Tokens (runs reporting) | 0 (6) |
| Cost USD (runs reporting) | not recorded (0) |

| Case | Lane | Expected | Actual | Decision | Calls | Adjustment refs | Review ms | Tokens | Result |
|---|---|---|---|---|---:|---|---:|---:|---|
| qa/blind/b01-normal-two-full.json | adaptive | REVIEW | REVIEW | allow | 9 | none | 91 | 0 | pass |
| qa/blind/b02-hard-mixed-dup-credit-paid.json | adaptive | REVIEW | REVIEW | allow | 10 | M1 M4 | 45 | 0 | pass |
| qa/blind/b03-partial-reversal-pending-hold.json | adaptive | HOLD | HOLD | none | 8 | X | 48 | 0 | pass |
| qa/blind/b16-bank-omits-late-cash.json | adaptive | STOP:BANK_GAP | STOP:BANK_GAP | none | 7 | none | 37 | 0 | pass |
| qa/blind/b28-nested-duplicate-key.json | adaptive | STOP:FORMAT | STOP:FORMAT | none | 0 | none | not recorded | not recorded | pass |
| qa/blind/b29-trailing-comma.json | adaptive | STOP:FORMAT | STOP:FORMAT | none | 0 | none | not recorded | not recorded | pass |
| qa/blind/b38-missing-pending-key.json | adaptive | STOP:FORMAT | STOP:FORMAT | none | 0 | none | not recorded | not recorded | pass |
| qa/blind/b41-twin-a.json | adaptive | REVIEW | REVIEW | deny | 8 | none | 98 | 0 | pass |
| qa/blind/b42-twin-b.json | adaptive | NO_PAY | NO_PAY | none | 8 | A | 132 | 0 | pass |
