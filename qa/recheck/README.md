# Re-check against later evidence · worked fixture set

**These answers were re-derived by hand and signed off by all four team members on 16 December 2026.** They were first drafted with an AI assistant from [docs/JUDGE-RUBRIC.md](../../docs/JUDGE-RUBRIC.md). The figures were worked from the rubric first and the code was run on the fixtures afterwards. `tests/recheck.test.ts` asserts the figures below as literals, not the function's own output. All data is synthetic and all payments are mock.

```
node qa/recheck.ts --runs qa/recheck/runs --evidence qa/recheck/evidence
```

No model is called and no server is needed. Nothing is paid or recovered: every amount is a candidate for a person to review.

## What is in the folder

- `runs/RC-0N.json`: one record per processed invoice: the input that was audited, what the human did (`approved`, `denied`, `none`) and the receipts the mock ledger holds for that run.
- `evidence/RC-0N-later.json`: the later evidence file for that invoice, in the same format as an invoice. A file is matched to an invoice by the `invoice` id inside it.

Every invoice uses cutoff 2026-12-10, assigned 2026-12-01 and received 2026-12-05 unless a row says otherwise. `fee(x) = floor((x × rate + 50) / 100)`.

## The rules the re-check adds

```text
posted    = sum of the ledger receipts filed under the run (0 if none)
proposed  = the original due if the original action was REVIEW, else 0
baseline  = posted if a receipt exists, else proposed
clawback  = max(0, posted − later due)
top-up    = max(0, later due − baseline), only if the later action is REVIEW
```

A later STOP reports its code and no amount. An invoice with no later file is "not re-checked", never assumed unchanged. A later file may change only the bank position (`settled`, `pending`, `reversed`, `received`), a missing `assigned` date, `bank_net`, `credited` and `paid`. Anything else is "evidence does not match the invoice".

## The set, invoice by invoice

### RC-01 · a reversal arrives after payment → clawback ₹5,000

[eval/cases/02-mixed.json](../../eval/cases/02-mixed.json) with the refs renamed. Rate 10%, `part` true. The original answer is the rubric's sample 02: gross 15,000, earned 7,500, due 7,500, `REVIEW`. It was approved and one receipt for ₹7,500 was written.

Later, R1-A (₹50,000) is reversed in full and `bank_net` is restated to 45,000.

| Ref | Claim | Settled | Reversed | Pending | Reason | Base | Fee |
|---|---:|---:|---:|---:|---|---:|---:|
| R1-A | 50,000 | 50,000 | 50,000 | 0 | `REVERSED` (was `FULL`, fee 5,000) | 0 | 0 |
| R1-B | 30,000 | 30,000 | 30,000 | 0 | `REVERSED` | 0 | 0 |
| R1-C | 20,000 | 20,000 | 0 | 0 | `EARLY` (received 5 Dec, assigned 7 Dec) | 0 | 0 |
| R1-D | 40,000 | 25,000 | 0 | 15,000 | `PARTIAL` | 25,000 | 2,500 |
| R1-E | 10,000 | 0 | 0 | 10,000 | `PENDING` | 0 | 0 |

Bank: 0 + 0 + 20,000 + 25,000 + 0 = 45,000 = `bank_net`. gross 15,000, earned 2,500, net bill 15,000, later due = min(15,000, 2,500) − 0 = 2,500, dispute 12,500, `REVIEW`.

clawback = max(0, 7,500 − 2,500) = **₹5,000**, the fee on R1-A. top-up = max(0, 2,500 − 7,500) = 0.

### RC-02 · a pending payment clears → top-up ₹1,500

The rubric's quick-start template. Rate 10%, `part` true. R2-A ₹50,000 `FULL` (fee 5,000). R2-B ₹40,000 with 25,000 settled and 15,000 pending: `PARTIAL`, fee 2,500. gross 5,000 + 4,000 = 9,000, earned 7,500, due 7,500, dispute 1,500, `REVIEW`. Approved, one receipt for ₹7,500.

Later, the 15,000 settles: R2-B is 40,000 settled, 0 pending, and `bank_net` is 50,000 + 40,000 = 90,000. R2-B is `FULL`, fee 4,000. earned 9,000, later due = min(9,000, 9,000) = 9,000, dispute 0, `REVIEW`.

clawback = max(0, 7,500 − 9,000) = 0. top-up = max(0, 9,000 − 7,500) = **₹1,500**, the extra fee on R2-B (4,000 − 2,500).

### RC-03 · unchanged

[eval/cases/01-clean.json](../../eval/cases/01-clean.json). One ref of ₹50,000, `FULL`, fee 5,000, due 5,000, `REVIEW`. Approved, one receipt for ₹5,000. The later file is identical, so the result is the same: **unchanged**, clawback 0, top-up 0.

### RC-04 · evidence for the wrong invoice, and a missing receipt → not re-checked

[eval/cases/03-duplicate-with-credit.json](../../eval/cases/03-duplicate-with-credit.json). Two ₹50,000 lines for R4-A, credited 2,000: gross 10,000, earned 5,000, net bill 8,000, due 5,000, dispute 3,000, `REVIEW`. Approved, **but the ledger holds no receipt**.

`evidence/RC-04-later.json` names invoice `RC-40`, which is not in scope. It is reported as unusable (`UNKNOWN_INVOICE` at `/invoice`) and is compared with nothing. RC-04 therefore has no later evidence: **not re-checked**, no amounts.

### RC-05 · a HOLD that now clears → top-up ₹6,000

Rate 12%, `part` **false**. R5-A ₹30,000 `FULL`: fee = floor((360,000 + 50) / 100) = 3,600. R5-B ₹20,000 with 5,000 settled and 15,000 pending: `PARTIAL`, fee(5,000) = 600. gross = 3,600 + fee(20,000) 2,400 = 6,000, earned 4,200, due 4,200, dispute 1,800. Dispute with `part` false is `HOLD`: nothing was requested and nothing was paid.

Later, R5-B settles in full and `bank_net` is 50,000. R5-B is `FULL`, fee 2,400. earned 6,000, later due 6,000, dispute 0, so the answer is now `REVIEW`.

Nothing was payable before, so baseline = 0. clawback = 0. top-up = max(0, 6,000 − 0) = **₹6,000**.

### RC-06 · denied, then reversed → nothing to claw back

Rate 5%. R6-A ₹80,000 `FULL`: fee = floor((400,000 + 50) / 100) = 4,000. due 4,000, `REVIEW`. The controller **denied** it, so no receipt exists.

Later, R6-A is reversed in full and `bank_net` is 0: `REVERSED`, earned 0, later due 0, dispute 4,000, `NO_PAY`.

posted = 0, so clawback = max(0, 0 − 0) = **0**. top-up = 0. The result changed, the cash did not.

### RC-07 · later file changes the claim → evidence does not match

Rate 10%. `X-77` ₹60,000 `FULL`, fee 6,000, due 6,000. Approved, receipt ₹6,000 posted 12 Dec.

The later file restates the claim as ₹66,000. A claim line cannot change after the fact, so the file is rejected at `/claims/0/amount` and **nothing is compared**: no later result, no amounts.

### RC-08 · no later evidence, a doubled receipt, and a ref billed twice

Rate 10%. `X-77` ₹60,000 (fee 6,000) and R8-B ₹20,000 (fee 2,000), both `FULL`. due 8,000. Approved. The ledger holds **two** receipts of ₹8,000 for this run, posted 19 Dec. No later file: **not re-checked**.

## Totals

| Measure | Value | From |
|---|---:|---|
| Invoices in scope | 8 | RC-01 to RC-08 |
| Re-checked | 5 | RC-01, 02, 03, 05, 06 |
| Unchanged | 1 | RC-03 |
| Changed | 4 | RC-01, 02, 05, 06 |
| Not re-checked | 2 | RC-04, RC-08 |
| Evidence does not match the invoice | 1 | RC-07 |
| Later files received / unusable | 7 / 2 | the `RC-40` file and the RC-07 file |
| Clawback candidates | ₹5,000 | RC-01 5,000 |
| Top-up candidates | ₹7,500 | RC-02 1,500 + RC-05 6,000 |

## Ref billed on two invoices

`X-77` (₹60,000) is line L1 of RC-07 and line L1 of RC-08. RC-07 was paid first (receipt posted 12 Dec, RC-08's on 19 Dec). Each invoice earned ₹6,000 on it. The two refs inside RC-04 are the same invoice, so they are the per-invoice duplicate rule and are not listed here. Refs are compared exactly: the input format only admits `A–Z 0–9 - _`.

## Ledger tie-out: FAIL, two findings

Approvals given: RC-01, 02, 03, 04, 07, 08 = 6. Receipts written: 1 + 1 + 1 + 0 + 1 + 2 = 6. The counts agree only by coincidence, which is why each run is checked on its own:

| Finding | Invoice | Why |
|---|---|---|
| `APPROVED_NO_RECEIPT` | RC-04 | Approved for ₹5,000, no receipt in the ledger. |
| `DUPLICATE_RECEIPT` | RC-08 | Two receipts under one run, ₹16,000 in total against an approved ₹8,000. |

Neither figure is added to the clawback or top-up totals: those are sums of the re-checked lines only. The product's own ledger cannot hold two receipts for one run (the run is its primary key), so the doubled receipt here stands for a ledger export that went wrong.

## The month-end close's book, re-checked

**Also re-derived by hand and signed off by all four team members on 16 December 2026** (first drafted with an AI assistant from the rubric). `tests/recheck-month.test.ts` asserts these figures as literals.

```
node qa/recheck.ts --month eval/month/2026-12 --evidence qa/recheck/later-2026-12 --assume-paid
```

`--month` reads the nine invoices of [eval/month/2026-12](../../eval/month/2026-12) with the month-end close's own `scan()` ([src/month.ts](../../src/month.ts)); the re-check does not have a second reader for that layout. `later-2026-12/` is a later copy of four of those invoices, in the same `<agency>/<invoice>.json` layout. A month book holds no decisions and no receipts, so `--assume-paid` states one: each of the six `REVIEW` invoices was approved and paid once for exactly its due (A-1101 5,000, A-1102 7,500, B-1101 3,500, B-1102 3,000, B-1103 5,000, C-1101 7,500).

| Invoice | Originally | What the later file says | Later result | Candidate |
|---|---|---|---|---|
| A-1101 | `REVIEW`, due 5,000, paid 5,000 | A's ₹50,000 reversed, bank 0 | A is `REVERSED`, fee 0, `NO_PAY`, due 0 | clawback max(0, 5,000 − 0) = **5,000** |
| B-1101 | `REVIEW`, due 3,500, paid 3,500 | nothing moved | the same | none: **unchanged** |
| C-1101 | `REVIEW`, due 7,500, paid 7,500 | D's pending ₹15,000 cleared (settled 40,000), bank 110,000 | D is `FULL`, fee 2,500 → 4,000; earned 9,000; due 9,000 | top-up 9,000 − 7,500 = **1,500** |
| C-1103 | `STOP BANK_GAP` (bank 94,950 against 95,000), nothing paid | bank 95,000 | the same rows as C-1101 originally: `REVIEW`, due 7,500 | top-up 7,500 − 0 = **7,500** |

The other five invoices have no later file: **not re-checked**. Totals: 9 in scope, 4 re-checked (1 unchanged, 3 changed), 5 not re-checked, clawback **₹5,000**, top-up **₹9,000**, tie-out PASS (6 assumed receipts, 6 assumed approvals). Without `--assume-paid` nothing was posted, so the clawback total is ₹0 and the top-up total is still ₹9,000, measured from what the close proposed.

The report also lists refs `A` to `E` as billed on more than one invoice (A on all nine, B to E on C-1101 and C-1103). The sample book reuses those letters as labels on every invoice; under the re-check's rule the same ref on two invoices is listed for a person to look at, whatever the agency.
