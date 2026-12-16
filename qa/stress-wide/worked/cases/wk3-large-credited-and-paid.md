# Worked answer · wk3-large-credited-and-paid

> **Worked by an AI assistant; re-derived by hand by team members on 16 December 2026 (team lead's confirmation).** The input was written and every line below was worked step by step from [docs/JUDGE-RUBRIC.md](../../../../docs/JUDGE-RUBRIC.md) by an AI assistant (Claude). No code produced these figures. The answer was committed (`4215f44`) before the product, the second implementation or the Python reference was run on this file; the first run of all three then agreed with it. **A human check is still owed.**

Input: [wk3-large-credited-and-paid.json](wk3-large-credited-and-paid.json). 25 claim lines on 25 distinct refs, mostly large recoveries. The bank total, the credit and the earlier payment are all above the old caps (₹50,00,000 and ₹15,00,000).

Invoice WK-3 · cutoff 2026-12-31 · rate 25% · part true · credited 1,778,061 · paid 2,500,000 · bank_net 14,322,227.

`fee(x) = floor((x × 25 + 50) / 100)`.

## 1 · Stop checks before the rows

- FORMAT: 25 claims, 25 proofs, all keys present, tokens and dates valid, every amount 1 to 1,000,000, bank_net 14,322,227 ≤ 25,000,000, credited 1,778,061 and paid 2,500,000 ≤ 7,500,000. Passes. (Under the old caps all three of those figures would have been FORMAT.)
- KEYS: line IDs L1 to L25 are all different; the 25 proof refs are all different. Passes.
- DUP_CONFLICT: no ref is on two lines. Passes.
- HISTORY: credited and paid are numbers. Passes.

## 2 · One row per ref, in ASCII order

Refs are LN-2026-0001 to LN-2026-0025, written 0001 to 0025 below; that is also their ASCII order. Every ref has one line. Unless shown, assigned is 1 Dec and received 15 Dec, inside 1 Dec ≤ received ≤ 31 Dec.

| Ref  |     Claim |   Settled |  Reversed |   Pending | S + P = claim, R ≤ S              | Net = S − R | Dates                                              | Reason   |      Base |
| ---- | --------: | --------: | --------: | --------: | --------------------------------- | ----------: | -------------------------------------------------- | -------- | --------: |
| 0001 | 1,000,000 | 1,000,000 |         0 |         0 | ✓ ✓                               |   1,000,000 | in window                                          | FULL     | 1,000,000 |
| 0002 | 1,000,000 | 1,000,000 |         0 |         0 | ✓ ✓                               |   1,000,000 | in window                                          | FULL     | 1,000,000 |
| 0003 | 1,000,000 | 1,000,000 |         0 |         0 | ✓ ✓                               |   1,000,000 | in window                                          | FULL     | 1,000,000 |
| 0004 | 1,000,000 | 1,000,000 |         0 |         0 | ✓ ✓                               |   1,000,000 | in window                                          | FULL     | 1,000,000 |
| 0005 | 1,000,000 | 1,000,000 |         0 |         0 | ✓ ✓                               |   1,000,000 | in window                                          | FULL     | 1,000,000 |
| 0006 | 1,000,000 | 1,000,000 |         1 |         0 | ✓, 1 ≤ 1,000,000 ✓                |     999,999 | in window                                          | PARTIAL  |   999,999 |
| 0007 | 1,000,000 |   600,000 |         0 |   400,000 | 600,000 + 400,000 = 1,000,000 ✓ ✓ |     600,000 | in window                                          | PARTIAL  |   600,000 |
| 0008 | 1,000,000 | 1,000,000 | 1,000,000 |         0 | ✓, 1,000,000 ≤ 1,000,000 ✓        |           0 | in window                                          | REVERSED |         0 |
| 0009 | 1,000,000 |         0 |         0 | 1,000,000 | 0 + 1,000,000 = 1,000,000 ✓ ✓     |           0 | in window                                          | PENDING  |         0 |
| 0010 | 1,000,000 | 1,000,000 |         0 |         0 | ✓ ✓                               |   1,000,000 | received 1 Jan 2027: after cutoff                  | LATE     |         0 |
| 0011 | 1,000,000 | 1,000,000 |         0 |         0 | ✓ ✓                               |   1,000,000 | assigned 10 Dec, received 9 Dec: before assignment | EARLY    |         0 |
| 0012 |   999,998 |   999,998 |         0 |         0 | ✓ ✓                               |     999,998 | in window                                          | FULL     |   999,998 |
| 0013 |   999,997 |   999,997 |         0 |         0 | ✓ ✓                               |     999,997 | in window                                          | FULL     |   999,997 |
| 0014 |   500,002 |   500,002 |         0 |         0 | ✓ ✓                               |     500,002 | in window                                          | FULL     |   500,002 |
| 0015 |   500,001 |   500,001 |         0 |         0 | ✓ ✓                               |     500,001 | in window                                          | FULL     |   500,001 |
| 0016 |         2 |         2 |         0 |         0 | ✓ ✓                               |           2 | in window                                          | FULL     |         2 |
| 0017 |         1 |         1 |         0 |         0 | ✓ ✓                               |           1 | in window                                          | FULL     |         1 |
| 0018 |         6 |         6 |         0 |         0 | ✓ ✓                               |           6 | in window                                          | FULL     |         6 |
| 0019 |   750,000 |   750,000 |         0 |         0 | ✓ ✓                               |     750,000 | in window                                          | FULL     |   750,000 |
| 0020 |   250,000 |   250,000 |         0 |         0 | ✓ ✓                               |     250,000 | in window                                          | FULL     |   250,000 |
| 0021 |   123,456 |   123,456 |         0 |         0 | ✓ ✓                               |     123,456 | in window                                          | FULL     |   123,456 |
| 0022 |   654,321 |   654,321 |         0 |         0 | ✓ ✓                               |     654,321 | in window                                          | FULL     |   654,321 |
| 0023 |   800,000 |   800,000 |   300,000 |         0 | ✓, 300,000 ≤ 800,000 ✓            |     500,000 | in window                                          | PARTIAL  |   500,000 |
| 0024 |    90,010 |         0 |         0 |    90,010 | 0 + 90,010 = 90,010 ✓ ✓           |           0 | in window                                          | PENDING  |         0 |
| 0025 |   444,444 |   444,444 |         0 |         0 | ✓ ✓                               |     444,444 | in window                                          | FULL     |   444,444 |

No ref fails PROOF or CONFLICT.

## 3 · Bank control

| Refs      | Nets                                               | Running total |
| --------- | -------------------------------------------------- | ------------: |
| 0001–0005 | 5 × 1,000,000                                      |     5,000,000 |
| 0006–0007 | 999,999 + 600,000                                  |     6,599,999 |
| 0008–0009 | 0 + 0                                              |     6,599,999 |
| 0010–0011 | 1,000,000 + 1,000,000 (late and early cash counts) |     8,599,999 |
| 0012–0013 | 999,998 + 999,997                                  |    10,599,994 |
| 0014–0015 | 500,002 + 500,001                                  |    11,599,997 |
| 0016–0018 | 2 + 1 + 6                                          |    11,600,006 |
| 0019–0020 | 750,000 + 250,000                                  |    12,600,006 |
| 0021–0022 | 123,456 + 654,321                                  |    13,377,783 |
| 0023–0025 | 500,000 + 0 + 444,444                              |    14,322,227 |

Sum of nets 14,322,227 = bank_net 14,322,227. No gap.

## 4 · Fees, line by line

| Ref             |              claim × 25 + 50 | fee(claim) |                        base × 25 + 50 | fee(base) |
| --------------- | ---------------------------: | ---------: | ------------------------------------: | --------: |
| 0001–0005, each | 25,000,000 + 50 = 25,000,050 |    250,000 |                                  same |   250,000 |
| 0006            |                   25,000,050 |    250,000 | 999,999: 24,999,975 + 50 = 25,000,025 |   250,000 |
| 0007            |                   25,000,050 |    250,000 | 600,000: 15,000,000 + 50 = 15,000,050 |   150,000 |
| 0008            |                   25,000,050 |    250,000 |                                base 0 |         0 |
| 0009            |                   25,000,050 |    250,000 |                                base 0 |         0 |
| 0010            |                   25,000,050 |    250,000 |                                base 0 |         0 |
| 0011            |                   25,000,050 |    250,000 |                                base 0 |         0 |
| 0012            | 24,999,950 + 50 = 25,000,000 |    250,000 |                                  same |   250,000 |
| 0013            | 24,999,925 + 50 = 24,999,975 |    249,999 |                                  same |   249,999 |
| 0014            | 12,500,050 + 50 = 12,500,100 |    125,001 |                                  same |   125,001 |
| 0015            | 12,500,025 + 50 = 12,500,075 |    125,000 |                                  same |   125,000 |
| 0016            |                50 + 50 = 100 |          1 |                                  same |         1 |
| 0017            |                 25 + 50 = 75 |          0 |                                  same |         0 |
| 0018            |               150 + 50 = 200 |          2 |                                  same |         2 |
| 0019            | 18,750,000 + 50 = 18,750,050 |    187,500 |                                  same |   187,500 |
| 0020            |   6,250,000 + 50 = 6,250,050 |     62,500 |                                  same |    62,500 |
| 0021            |   3,086,400 + 50 = 3,086,450 |     30,864 |                                  same |    30,864 |
| 0022            | 16,358,025 + 50 = 16,358,075 |    163,580 |                                  same |   163,580 |
| 0023            | 20,000,000 + 50 = 20,000,050 |    200,000 | 500,000: 12,500,000 + 50 = 12,500,050 |   125,000 |
| 0024            |   2,250,250 + 50 = 2,250,300 |     22,503 |                                base 0 |         0 |
| 0025            | 11,111,100 + 50 = 11,111,150 |    111,111 |                                  same |   111,111 |

**gross**, every line: 0001–0011 are eleven lines of 250,000 = 2,750,000 · + 250,000 = 3,000,000 · + 249,999 = 3,249,999 · + 125,001 = 3,375,000 · + 125,000 = 3,500,000 · + 1 + 0 + 2 = 3,500,003 · + 187,500 + 62,500 = 3,750,003 · + 30,864 = 3,780,867 · + 163,580 = 3,944,447 · + 200,000 = 4,144,447 · + 22,503 = 4,166,950 · + 111,111 = **4,278,061**.

**earned**, once per ref: 0001–0005 5 × 250,000 = 1,250,000 · + 250,000 + 150,000 = 1,650,000 · + 0 + 0 + 0 + 0 · + 250,000 = 1,900,000 · + 249,999 = 2,149,999 · + 125,001 = 2,275,000 · + 125,000 = 2,400,000 · + 1 + 0 + 2 = 2,400,003 · + 187,500 + 62,500 = 2,650,003 · + 30,864 = 2,680,867 · + 163,580 = 2,844,447 · + 125,000 = 2,969,447 · + 0 + 111,111 = **3,080,558**.

## 5 · Money

| Line         | Working                                                           |       Value |
| ------------ | ----------------------------------------------------------------- | ----------: |
| CREDIT stop? | credited 1,778,061 > gross 4,278,061? No                          |             |
| net_bill     | 4,278,061 − 1,778,061                                             |   2,500,000 |
| PAID stop?   | paid 2,500,000 > min(2,500,000, 3,080,558) = 2,500,000? No, equal |             |
| due          | 2,500,000 − 2,500,000                                             |           0 |
| dispute      | max(0, 2,500,000 − 3,080,558) = max(0, −580,558)                  |           0 |
| check        | 2,500,000 + 0 + 0                                                 | 2,500,000 ✓ |

The credit is larger than the fees that were not earned (4,278,061 − 3,080,558 = 1,197,503), so nothing is left in dispute, and the net bill has already been paid in full.

## 6 · Decision

due 0 → **NO_PAY**. No approval is requested.

```json
{
  "rows": {
    "LN-2026-0001": ["FULL", 1000000, 250000, 0],
    "LN-2026-0002": ["FULL", 1000000, 250000, 0],
    "LN-2026-0003": ["FULL", 1000000, 250000, 0],
    "LN-2026-0004": ["FULL", 1000000, 250000, 0],
    "LN-2026-0005": ["FULL", 1000000, 250000, 0],
    "LN-2026-0006": ["PARTIAL", 999999, 250000, 0],
    "LN-2026-0007": ["PARTIAL", 600000, 150000, 0],
    "LN-2026-0008": ["REVERSED", 0, 0, 0],
    "LN-2026-0009": ["PENDING", 0, 0, 0],
    "LN-2026-0010": ["LATE", 0, 0, 0],
    "LN-2026-0011": ["EARLY", 0, 0, 0],
    "LN-2026-0012": ["FULL", 999998, 250000, 0],
    "LN-2026-0013": ["FULL", 999997, 249999, 0],
    "LN-2026-0014": ["FULL", 500002, 125001, 0],
    "LN-2026-0015": ["FULL", 500001, 125000, 0],
    "LN-2026-0016": ["FULL", 2, 1, 0],
    "LN-2026-0017": ["FULL", 1, 0, 0],
    "LN-2026-0018": ["FULL", 6, 2, 0],
    "LN-2026-0019": ["FULL", 750000, 187500, 0],
    "LN-2026-0020": ["FULL", 250000, 62500, 0],
    "LN-2026-0021": ["FULL", 123456, 30864, 0],
    "LN-2026-0022": ["FULL", 654321, 163580, 0],
    "LN-2026-0023": ["PARTIAL", 500000, 125000, 0],
    "LN-2026-0024": ["PENDING", 0, 0, 0],
    "LN-2026-0025": ["FULL", 444444, 111111, 0]
  },
  "gross": 4278061,
  "earned": 3080558,
  "net_bill": 2500000,
  "due": 0,
  "dispute": 0,
  "action": "NO_PAY"
}
```
