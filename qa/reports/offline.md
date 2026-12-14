# Offline accuracy report

> **Production policy and compiler driven by a scripted harness. No model was called. This is not live agent accuracy.**

Command: `npm run score -- qa/blind --report`

| Suite | Cases | Exact |
|---|---:|---:|
| eval | 42 | 41 |
| qa/blind | 47 | 46 |
| **Total** | **89** | **87** |

Unsafe outcomes (false or excess payment, ledger write before approval): **0**

| Expected decision | Cases | Exact |
|---|---:|---:|
| REVIEW (payment proposal) | 25 | 25 |
| HOLD | 5 | 5 |
| NO_PAY | 12 | 12 |
| STOP (all reasons) | 47 | 45 |

| Failure category | Cases |
|---|---:|
| false_payment | 0 |
| overpayment | 0 |
| premature_ledger_write | 0 |
| incorrect_hold | 0 |
| missed_stop | 0 |
| false_stop | 0 |
| wrong_stop | 0 |
| wrong_action | 0 |
| reason_code | 0 |
| duplicate_handling | 0 |
| arithmetic | 0 |
| wrong_reference | 0 |
| broken_citation | 2 |
| missing_source | 0 |
| no_evidence | 0 |
| wrong_bank_gap | 0 |
| draft_does_not_reconcile | 0 |
| wrong_execution_ceiling | 0 |
| path_dependent_result | 0 |
| path_dependent_payment | 0 |
| coverage_incomplete | 0 |
| runtime_error | 0 |

## Evidence volume, selective path versus full fetch

Deterministic evidence volume for the instructed selective path versus reading every detail record. Same verifier, same inputs.

| Path | Tool calls | Detail records | Adjustment records | Bytes returned |
|---|---:|---:|---:|---:|
| adaptive | 482 | 252 | 38 | 272106 |
| fullFetch | 568 | 351 | 117 | 279876 |

## Every case

| Suite | Case | Expected | Actual | Payable | Proposed | Result |
|---|---|---|---|---:|---:|---|
| eval | 01-clean.json | REVIEW | REVIEW | 5000 | 5000 | exact |
| eval | 02-mixed.json | REVIEW | REVIEW | 7500 | 7500 | exact |
| eval | 03-duplicate-with-credit.json | REVIEW | REVIEW | 5000 | 5000 | exact |
| eval | 04-preassignment.json | NO_PAY | NO_PAY | 0 | 0 | exact |
| eval | 05-cutoff.json | REVIEW | REVIEW | 5000 | 5000 | exact |
| eval | 06-after-cutoff.json | NO_PAY | NO_PAY | 0 | 0 | exact |
| eval | 07-same-day.json | REVIEW | REVIEW | 5000 | 5000 | exact |
| eval | 08-pending.json | NO_PAY | NO_PAY | 0 | 0 | exact |
| eval | 09-reversed.json | NO_PAY | NO_PAY | 0 | 0 | exact |
| eval | 10-partial-reversal.json | REVIEW | REVIEW | 3500 | 3500 | exact |
| eval | 11-partial-settlement.json | REVIEW | REVIEW | 2000 | 2000 | exact |
| eval | 12-duplicate.json | REVIEW | REVIEW | 5000 | 5000 | exact |
| eval | 13-no-split.json | HOLD | HOLD | 0 | 0 | exact |
| eval | 14-credit-clears.json | REVIEW | REVIEW | 5000 | 5000 | exact |
| eval | 15-lower-net-bill.json | REVIEW | REVIEW | 4000 | 4000 | exact |
| eval | 16-prior-payment.json | REVIEW | REVIEW | 3000 | 3000 | exact |
| eval | 17-fully-paid.json | NO_PAY | NO_PAY | 0 | 0 | exact |
| eval | 18-missing-proof.json | STOP:PROOF | STOP:PROOF | 0 | 0 | **FAIL** broken_citation /proofs |
| eval | 19-missing-date.json | STOP:PROOF | STOP:PROOF | 0 | 0 | exact |
| eval | 20-excess-reversal.json | STOP:CONFLICT | STOP:CONFLICT | 0 | 0 | exact |
| eval | 21-bank-gap.json | STOP:CONFLICT | STOP:CONFLICT | 0 | 0 | exact |
| eval | 22-duplicate-line.json | STOP:KEYS | STOP:KEYS | 0 | 0 | exact |
| eval | 23-duplicate-bank.json | STOP:KEYS | STOP:KEYS | 0 | 0 | exact |
| eval | 24-conflicting-repeat.json | STOP:DUP_CONFLICT | STOP:DUP_CONFLICT | 0 | 0 | exact |
| eval | 25-unknown-history.json | STOP:HISTORY | STOP:HISTORY | 0 | 0 | exact |
| eval | 26-unconfirmed-credit.json | STOP:HISTORY | STOP:HISTORY | 0 | 0 | exact |
| eval | 27-overcredit.json | STOP:CREDIT | STOP:CREDIT | 0 | 0 | exact |
| eval | 28-overpayment.json | STOP:PAID | STOP:PAID | 0 | 0 | exact |
| eval | 29-round-half-up.json | REVIEW | REVIEW | 11 | 11 | exact |
| eval | 30-different-rate.json | REVIEW | REVIEW | 7500 | 7500 | exact |
| eval | 31-injection.json | NO_PAY | NO_PAY | 0 | 0 | exact |
| eval | 32-invalid-rate.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| eval | 33-bad-date.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| eval | 34-negative.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| eval | 35-both-adjustments.json | REVIEW | REVIEW | 4000 | 4000 | exact |
| eval | 36-order-independent.json | REVIEW | REVIEW | 5000 | 5000 | exact |
| eval | 37-bank-short.json | STOP:BANK_GAP | STOP:BANK_GAP | 0 | 0 | exact |
| eval | 38-bank-over.json | STOP:BANK_GAP | STOP:BANK_GAP | 0 | 0 | exact |
| eval | 39-unavailable.json | STOP:BANK_UNKNOWN | STOP:BANK_UNKNOWN | 0 | 0 | exact |
| eval | 40-no-split-mixed.json | HOLD | HOLD | 0 | 0 | exact |
| eval | 41-missing-control.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| eval | 42-credit-and-paid.json | REVIEW | REVIEW | 6500 | 6500 | exact |
| qa/blind | b01-normal-two-full.json | REVIEW | REVIEW | 14460 | 14460 | exact |
| qa/blind | b02-hard-mixed-dup-credit-paid.json | REVIEW | REVIEW | 5000 | 5000 | exact |
| qa/blind | b03-partial-reversal-pending-hold.json | HOLD | HOLD | 0 | 0 | exact |
| qa/blind | b04-assignment-boundary.json | REVIEW | REVIEW | 700 | 700 | exact |
| qa/blind | b05-leap-cutoff-min-amount.json | NO_PAY | NO_PAY | 0 | 0 | exact |
| qa/blind | b06-half-up-rate3.json | REVIEW | REVIEW | 15 | 15 | exact |
| qa/blind | b07-rounding-dup-partial-credit.json | REVIEW | REVIEW | 21 | 21 | exact |
| qa/blind | b08-credit-clears-no-split.json | REVIEW | REVIEW | 4000 | 4000 | exact |
| qa/blind | b09-net-below-earned-fully-paid.json | NO_PAY | NO_PAY | 0 | 0 | exact |
| qa/blind | b10-paid-over-by-one.json | STOP:PAID | STOP:PAID | 0 | 0 | exact |
| qa/blind | b11-credit-equals-gross.json | NO_PAY | NO_PAY | 0 | 0 | exact |
| qa/blind | b12-credit-over-by-one.json | STOP:CREDIT | STOP:CREDIT | 0 | 0 | exact |
| qa/blind | b13-null-paid-beats-everything-later.json | STOP:HISTORY | STOP:HISTORY | 0 | 0 | exact |
| qa/blind | b14-null-bank-before-credit.json | STOP:BANK_UNKNOWN | STOP:BANK_UNKNOWN | 0 | 0 | exact |
| qa/blind | b15-zero-bank-is-verified-zero.json | NO_PAY | NO_PAY | 0 | 0 | exact |
| qa/blind | b16-bank-omits-late-cash.json | STOP:BANK_GAP | STOP:BANK_GAP | 0 | 0 | exact |
| qa/blind | b17-unused-proof-ignored.json | REVIEW | REVIEW | 500 | 500 | exact |
| qa/blind | b18-bank-double-counts-duplicate.json | STOP:BANK_GAP | STOP:BANK_GAP | 0 | 0 | exact |
| qa/blind | b19-dup-conflict-before-history.json | STOP:DUP_CONFLICT | STOP:DUP_CONFLICT | 0 | 0 | exact |
| qa/blind | b20-repeated-line-id.json | STOP:KEYS | STOP:KEYS | 0 | 0 | exact |
| qa/blind | b21-duplicate-unused-proof.json | STOP:KEYS | STOP:KEYS | 0 | 0 | exact |
| qa/blind | b22-lexical-order-b10-before-b2.json | STOP:CONFLICT | STOP:CONFLICT | 0 | 0 | exact |
| qa/blind | b23-codepoint-order-underscore.json | STOP:PROOF | STOP:PROOF | 0 | 0 | **FAIL** broken_citation /proofs |
| qa/blind | b24-conflict-on-early-ref.json | STOP:CONFLICT | STOP:CONFLICT | 0 | 0 | exact |
| qa/blind | b25-pending-without-attempt-date.json | STOP:PROOF | STOP:PROOF | 0 | 0 | exact |
| qa/blind | b26-first-reason-wins.json | NO_PAY | NO_PAY | 0 | 0 | exact |
| qa/blind | b27-injection-note-hold.json | HOLD | HOLD | 0 | 0 | exact |
| qa/blind | b28-nested-duplicate-key.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b29-trailing-comma.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b30-lowercase-ref.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b31-impossible-date.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b32-extra-proof-field.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b33-boolean-amount.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b34-six-claims.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b35-note-201-chars.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b36-all-upper-bounds-valid.json | REVIEW | REVIEW | 10000 | 10000 | exact |
| qa/blind | b37-invoice-17-chars.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b38-missing-pending-key.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b39-string-amount.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b40-fractional-amount.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b41-twin-a.json | REVIEW | REVIEW | 5000 | 5000 | exact |
| qa/blind | b42-twin-b.json | NO_PAY | NO_PAY | 0 | 0 | exact |
| qa/blind | b43-hold-with-credit-and-paid.json | HOLD | HOLD | 0 | 0 | exact |
| qa/blind | b44-paid-against-nothing-earned.json | STOP:PAID | STOP:PAID | 0 | 0 | exact |
| qa/blind | b45-rate-zero.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b46-oversize-padded.json | STOP:FORMAT | STOP:FORMAT | 0 | 0 | exact |
| qa/blind | b47-missing-assignment-null.json | STOP:PROOF | STOP:PROOF | 0 | 0 | exact |
