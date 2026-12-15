# AgentBill hand-calculation worksheet

Rules: [JUDGE-RUBRIC.md](JUDGE-RUBRIC.md). `fee(x) = floor((x × rate + 50) / 100)`.

**Invoice** ______ **cutoff** ______ **rate** ____ % **part** ____ **credited** ______ **paid** ______ **bank_net** ______

**1 · Stop checks, in order. First failure is the answer.**

☐ FORMAT ☐ KEYS ☐ DUP_CONFLICT ☐ HISTORY (credited or paid null)

**2 · One row per distinct ref, in ASCII order.** PROOF: no proof or a null date. CONFLICT: settled + pending ≠ claim, or reversed > settled.

| Ref | Lines | Claim | Settled | Reversed | Pending | PROOF / CONFLICT? | Net = S − R | assigned ≤ received ≤ cutoff? | Reason | Base | fee(base) |
|---|---:|---:|---:|---:|---:|---|---:|---|---|---:|---:|
| | | | | | | | | | | | |
| | | | | | | | | | | | |
| | | | | | | | | | | | |
| | | | | | | | | | | | |
| | | | | | | | | | | | |

Add a row for each further ref: an invoice may carry up to 25 claim lines and 25 proofs. Three fully worked 25-line examples are in [qa/stress-wide/worked](../qa/stress-wide/worked/README.md).

Reason, first match: EARLY · LATE · PENDING (settled 0) · REVERSED (net 0) · PARTIAL (net below claim) · FULL.

**3 · Bank control.** Sum of Net = ______ bank_net = ______ ☐ BANK_UNKNOWN (null) ☐ BANK_GAP (different)

**4 · Money**

| Line | Formula | Value |
|---|---|---:|
| gross | fee(claim) for every line, repeats included | |
| earned | sum of fee(base), once per ref | |
| ☐ CREDIT | stop if credited > gross | |
| net_bill | gross − credited | |
| ☐ PAID | stop if paid > min(net_bill, earned) | |
| due | min(net_bill, earned) − paid | |
| dispute | max(0, net_bill − earned) | |
| check | paid + due + dispute = net_bill | |

**5 · Decision** ☐ REVIEW (due > 0, and dispute 0 or part true) ☐ HOLD (due > 0, dispute > 0, part false) ☐ NO_PAY (due 0) ☐ STOP: ______

---

## Worked example · [b02](../qa/blind/cases/b02-hard-mixed-dup-credit-paid.json)

Invoice Q-102 · cutoff 2026-12-10 · rate 15% · part true · credited 1,052 · paid 2,500 · bank_net 62,348. No stop in step 1.

| Ref | Lines | Claim | Settled | Reversed | Pending | PROOF / CONFLICT? | Net | In window? | Reason | Base | fee(base) |
|---|---:|---:|---:|---:|---:|---|---:|---|---|---:|---:|
| M1 | 2 | 33,333 | 33,333 | 3,330 | 0 | no | 30,003 | 20 Nov ≤ 1 Dec ≤ 10 Dec, yes | PARTIAL | 30,003 | 4,500 |
| M2 | 1 | 20,000 | 20,000 | 0 | 0 | no | 20,000 | 1 Dec ≤ 10 Dec ≤ 10 Dec, yes | FULL | 20,000 | 3,000 |
| M3 | 1 | 12,345 | 12,345 | 0 | 0 | no | 12,345 | received 11 Dec, after cutoff | LATE | 0 | 0 |
| M4 | 1 | 8,000 | 5,000 | 5,000 | 3,000 | no | 0 | 5 Dec ≤ 5 Dec ≤ 10 Dec, yes | REVERSED | 0 | 0 |

fee(30,003) = floor((450,045 + 50) / 100) = 4,500. Proof ZZ-9 matches no claim and is ignored.

Bank: 30,003 + 20,000 + 12,345 + 0 = 62,348 = bank_net. No gap.

| Line | Working | Value |
|---|---|---:|
| gross | fee(33,333) × 2 + fee(20,000) + fee(12,345) + fee(8,000) = 5,000 × 2 + 3,000 + 1,852 + 1,200 | 16,052 |
| earned | 4,500 + 3,000 + 0 + 0 | 7,500 |
| CREDIT | 1,052 ≤ 16,052, pass | |
| net_bill | 16,052 − 1,052 | 15,000 |
| PAID | 2,500 ≤ min(15,000, 7,500), pass | |
| due | 7,500 − 2,500 | 5,000 |
| dispute | 15,000 − 7,500 | 7,500 |
| check | 2,500 + 5,000 + 7,500 | 15,000 ✓ |

Decision: **REVIEW**, approval request for exactly ₹5,000.

```json
{"rows":{"M1":["PARTIAL",30003,4500,1],"M2":["FULL",20000,3000,0],
         "M3":["LATE",0,0,0],"M4":["REVERSED",0,0,0]},
 "gross":16052,"earned":7500,"net_bill":15000,"due":5000,"dispute":7500,"action":"REVIEW"}
```
