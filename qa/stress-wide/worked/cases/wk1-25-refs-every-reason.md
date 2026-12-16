# Worked answer · wk1-25-refs-every-reason

> **Worked by an AI assistant; re-derived by hand by team members on 16 December 2026 (team lead's confirmation).** The input was written and every line below was worked step by step from [docs/JUDGE-RUBRIC.md](../../../../docs/JUDGE-RUBRIC.md) by an AI assistant (Claude). No code produced these figures. The answer was committed (`4215f44`) before the product, the second implementation or the Python reference was run on this file; the first run of all three then agreed with it. **A human check is still owed.**

Input: [wk1-25-refs-every-reason.json](wk1-25-refs-every-reason.json). 25 claim lines on 25 distinct refs, every row reason at least twice.

Invoice WK-1 · cutoff 2026-11-30 · rate 15% · part true · credited 41,057 · paid 90,953 · bank_net 51,89,685 (5,189,685).

`fee(x) = floor((x × 15 + 50) / 100)`.

## 1 · Stop checks before the rows

- FORMAT: 25 claims (cap 25), 25 proofs (cap 25), all nine keys, tokens and dates valid, every amount 1 to 1,000,000, bank_net 5,189,685 ≤ 25,000,000, credited and paid ≤ 7,500,000. Passes.
- KEYS: line IDs L1 to L25 are all different; the 25 proofs have 25 different refs. Passes.
- DUP_CONFLICT: no ref is on two lines. Passes.
- HISTORY: credited and paid are numbers. Passes.

## 2 · One row per ref, in ASCII order (R01 … R25)

PROOF needs a proof row with both dates. CONFLICT fails when settled + pending ≠ claim or reversed > settled. Every ref has one line. Unless shown, assigned is 1 Nov and received 10 Nov, inside 1 Nov ≤ received ≤ 30 Nov.

| Ref |     Claim |   Settled | Reversed | Pending | S + P = claim, R ≤ S                          | Net = S − R | Dates                                               | Reason (first match)                  |      Base |
| --- | --------: | --------: | -------: | ------: | --------------------------------------------- | ----------: | --------------------------------------------------- | ------------------------------------- | --------: |
| R01 |   100,000 |   100,000 |        0 |       0 | 100,000 ✓, 0 ≤ 100,000 ✓                      |     100,000 | in window                                           | FULL (net = claim)                    |   100,000 |
| R02 |   250,000 |   250,000 |        0 |       0 | ✓ ✓                                           |     250,000 | in window                                           | FULL                                  |   250,000 |
| R03 |    33,333 |    33,333 |        0 |       0 | ✓ ✓                                           |      33,333 | in window                                           | FULL                                  |    33,333 |
| R04 |         1 |         1 |        0 |       0 | ✓ ✓                                           |           1 | in window                                           | FULL                                  |         1 |
| R05 |         3 |         3 |        0 |       0 | ✓ ✓                                           |           3 | in window                                           | FULL                                  |         3 |
| R06 |         4 |         4 |        0 |       0 | ✓ ✓                                           |           4 | in window                                           | FULL                                  |         4 |
| R07 | 1,000,000 | 1,000,000 |        0 |       0 | ✓ ✓                                           |   1,000,000 | in window                                           | FULL                                  | 1,000,000 |
| R08 |   999,999 |   999,999 |        0 |       0 | ✓ ✓                                           |     999,999 | in window                                           | FULL                                  |   999,999 |
| R09 |    84,000 |    84,000 |        0 |       0 | ✓ ✓                                           |      84,000 | received 30 Nov = cutoff, counts                    | FULL                                  |    84,000 |
| R10 |    12,345 |    12,345 |        0 |       0 | ✓ ✓                                           |      12,345 | received 1 Nov = assigned, counts                   | FULL                                  |    12,345 |
| R11 |   600,000 |   600,000 |  150,000 |       0 | 600,000 ✓, 150,000 ≤ 600,000 ✓                |     450,000 | in window                                           | PARTIAL (0 < net < claim)             |   450,000 |
| R12 |    80,000 |    50,000 |        0 |  30,000 | 50,000 + 30,000 = 80,000 ✓ ✓                  |      50,000 | in window                                           | PARTIAL                               |    50,000 |
| R13 |    70,007 |    60,007 |        7 |  10,000 | 60,007 + 10,000 = 70,007 ✓, 7 ≤ 60,007 ✓      |      60,000 | in window                                           | PARTIAL                               |    60,000 |
| R14 |       500 |       500 |      499 |       0 | ✓, 499 ≤ 500 ✓                                |           1 | in window                                           | PARTIAL                               |         1 |
| R15 |   900,000 |   900,000 |        1 |       0 | ✓, 1 ≤ 900,000 ✓                              |     899,999 | in window                                           | PARTIAL                               |   899,999 |
| R16 |   400,000 |   400,000 |  400,000 |       0 | ✓, 400,000 ≤ 400,000 ✓                        |           0 | in window                                           | REVERSED (settled > 0, net 0)         |         0 |
| R17 |    45,000 |    20,000 |   20,000 |  25,000 | 20,000 + 25,000 = 45,000 ✓, 20,000 ≤ 20,000 ✓ |           0 | in window                                           | REVERSED                              |         0 |
| R18 |       999 |       999 |      999 |       0 | ✓ ✓                                           |           0 | in window                                           | REVERSED                              |         0 |
| R19 |   300,000 |         0 |        0 | 300,000 | 0 + 300,000 = 300,000 ✓ ✓                     |           0 | in window                                           | PENDING (settled 0)                   |         0 |
| R20 |        50 |         0 |        0 |      50 | ✓ ✓                                           |           0 | in window                                           | PENDING                               |         0 |
| R21 |   123,456 |         0 |        0 | 123,456 | ✓ ✓                                           |           0 | in window                                           | PENDING                               |         0 |
| R22 |   200,000 |   200,000 |        0 |       0 | ✓ ✓                                           |     200,000 | assigned 15 Nov, received 14 Nov: before assignment | EARLY                                 |         0 |
| R23 |    64,000 |    60,000 |   10,000 |   4,000 | 60,000 + 4,000 = 64,000 ✓, 10,000 ≤ 60,000 ✓  |      50,000 | assigned 20 Nov, received 1 Nov: before assignment  | EARLY                                 |         0 |
| R24 | 1,000,000 | 1,000,000 |        0 |       0 | ✓ ✓                                           |   1,000,000 | received 1 Dec: after cutoff                        | LATE                                  |         0 |
| R25 |    10,010 |         0 |        0 |  10,010 | ✓ ✓                                           |           0 | received 15 Dec: after cutoff                       | LATE (LATE is checked before PENDING) |         0 |

No ref fails PROOF or CONFLICT.

## 3 · Bank control

Net once per ref, early and late cash included, pending excluded.

| Refs    | Nets                                                | Running total |
| ------- | --------------------------------------------------- | ------------: |
| R01–R03 | 100,000 + 250,000 + 33,333                          |       383,333 |
| R04–R06 | 1 + 3 + 4                                           |       383,341 |
| R07–R08 | 1,000,000 + 999,999                                 |     2,383,340 |
| R09–R10 | 84,000 + 12,345                                     |     2,479,685 |
| R11–R15 | 450,000 + 50,000 + 60,000 + 1 + 899,999 = 1,460,000 |     3,939,685 |
| R16–R21 | 0                                                   |     3,939,685 |
| R22–R23 | 200,000 + 50,000                                    |     4,189,685 |
| R24–R25 | 1,000,000 + 0                                       |     5,189,685 |

Sum of nets 5,189,685 = bank_net 5,189,685. Not BANK_UNKNOWN, no BANK_GAP.

## 4 · Fees, line by line

| Ref |              claim × 15 + 50 | fee(claim) |                        base × 15 + 50 | fee(base) |
| --- | ---------------------------: | ---------: | ------------------------------------: | --------: |
| R01 |   1,500,000 + 50 = 1,500,050 |     15,000 |                                  same |    15,000 |
| R02 |   3,750,000 + 50 = 3,750,050 |     37,500 |                                  same |    37,500 |
| R03 |       499,995 + 50 = 500,045 |      5,000 |                                  same |     5,000 |
| R04 |                 15 + 50 = 65 |          0 |                                  same |         0 |
| R05 |                 45 + 50 = 95 |          0 |                                  same |         0 |
| R06 |                60 + 50 = 110 |          1 |                                  same |         1 |
| R07 | 15,000,000 + 50 = 15,000,050 |    150,000 |                                  same |   150,000 |
| R08 | 14,999,985 + 50 = 15,000,035 |    150,000 |                                  same |   150,000 |
| R09 |   1,260,000 + 50 = 1,260,050 |     12,600 |                                  same |    12,600 |
| R10 |       185,175 + 50 = 185,225 |      1,852 |                                  same |     1,852 |
| R11 |   9,000,000 + 50 = 9,000,050 |     90,000 |   450,000: 6,750,000 + 50 = 6,750,050 |    67,500 |
| R12 |   1,200,000 + 50 = 1,200,050 |     12,000 |        50,000: 750,000 + 50 = 750,050 |     7,500 |
| R13 |   1,050,105 + 50 = 1,050,155 |     10,501 |        60,000: 900,000 + 50 = 900,050 |     9,000 |
| R14 |           7,500 + 50 = 7,550 |         75 |                       1: 15 + 50 = 65 |         0 |
| R15 | 13,500,000 + 50 = 13,500,050 |    135,000 | 899,999: 13,499,985 + 50 = 13,500,035 |   135,000 |
| R16 |   6,000,000 + 50 = 6,000,050 |     60,000 |                                base 0 |         0 |
| R17 |       675,000 + 50 = 675,050 |      6,750 |                                base 0 |         0 |
| R18 |         14,985 + 50 = 15,035 |        150 |                                base 0 |         0 |
| R19 |   4,500,000 + 50 = 4,500,050 |     45,000 |                                base 0 |         0 |
| R20 |               750 + 50 = 800 |          8 |                                base 0 |         0 |
| R21 |   1,851,840 + 50 = 1,851,890 |     18,518 |                                base 0 |         0 |
| R22 |   3,000,000 + 50 = 3,000,050 |     30,000 |                                base 0 |         0 |
| R23 |       960,000 + 50 = 960,050 |      9,600 |                                base 0 |         0 |
| R24 | 15,000,000 + 50 = 15,000,050 |    150,000 |                                base 0 |         0 |
| R25 |       150,150 + 50 = 150,200 |      1,502 |                                base 0 |         0 |

**gross**, every line: 15,000 + 37,500 + 5,000 = 57,500 · + 0 + 0 + 1 = 57,501 · + 150,000 + 150,000 = 357,501 · + 12,600 + 1,852 = 371,953 · + 90,000 + 12,000 + 10,501 + 75 + 135,000 = 619,529 · + 60,000 + 6,750 + 150 = 686,429 · + 45,000 + 8 + 18,518 = 749,955 · + 30,000 + 9,600 = 789,555 · + 150,000 + 1,502 = **941,057**.

**earned**, once per ref: 371,953 for R01–R10 (their fee(base) equals fee(claim)) · + 67,500 + 7,500 + 9,000 + 0 + 135,000 = **590,953**. R16–R25 earn 0.

## 5 · Money

| Line         | Working                                           |     Value |
| ------------ | ------------------------------------------------- | --------: |
| CREDIT stop? | credited 41,057 > gross 941,057? No               |           |
| net_bill     | 941,057 − 41,057                                  |   900,000 |
| PAID stop?   | paid 90,953 > min(900,000, 590,953) = 590,953? No |           |
| due          | 590,953 − 90,953                                  |   500,000 |
| dispute      | max(0, 900,000 − 590,953)                         |   309,047 |
| check        | 90,953 + 500,000 + 309,047                        | 900,000 ✓ |

## 6 · Decision

due 500,000 > 0, dispute 309,047 > 0 and part is true → **REVIEW**. Approval is requested for exactly ₹5,00,000.

```json
{
  "rows": {
    "R01": ["FULL", 100000, 15000, 0],
    "R02": ["FULL", 250000, 37500, 0],
    "R03": ["FULL", 33333, 5000, 0],
    "R04": ["FULL", 1, 0, 0],
    "R05": ["FULL", 3, 0, 0],
    "R06": ["FULL", 4, 1, 0],
    "R07": ["FULL", 1000000, 150000, 0],
    "R08": ["FULL", 999999, 150000, 0],
    "R09": ["FULL", 84000, 12600, 0],
    "R10": ["FULL", 12345, 1852, 0],
    "R11": ["PARTIAL", 450000, 67500, 0],
    "R12": ["PARTIAL", 50000, 7500, 0],
    "R13": ["PARTIAL", 60000, 9000, 0],
    "R14": ["PARTIAL", 1, 0, 0],
    "R15": ["PARTIAL", 899999, 135000, 0],
    "R16": ["REVERSED", 0, 0, 0],
    "R17": ["REVERSED", 0, 0, 0],
    "R18": ["REVERSED", 0, 0, 0],
    "R19": ["PENDING", 0, 0, 0],
    "R20": ["PENDING", 0, 0, 0],
    "R21": ["PENDING", 0, 0, 0],
    "R22": ["EARLY", 0, 0, 0],
    "R23": ["EARLY", 0, 0, 0],
    "R24": ["LATE", 0, 0, 0],
    "R25": ["LATE", 0, 0, 0]
  },
  "gross": 941057,
  "earned": 590953,
  "net_bill": 900000,
  "due": 500000,
  "dispute": 309047,
  "action": "REVIEW"
}
```
