# Blind evaluation suite · Worker 4

47 inputs written by QA from `eval/INPUT-AND-POLICY.md` alone. The expected answers in `expected.json` were worked by hand and committed in `d8cb56d` (46 cases) and `aed463f` (b47) **before** the product, its policy source or its tests were read or run against them. First product run after the freeze: 47 / 47. The repository's separate Python oracle (`eval/check.py --case`) also returns 47 / 47. Neither the 42 bundled cases nor the 11 external cases are counted here.

**Still owed:** a second human must re-derive at least b01–b09 with `docs/WORKSHEET.md` and sign off. Until then the answers have one human-independent author (an AI assistant) and two code oracles.

`make-inputs.mjs` only formats the input files. It contains no fee, gate or decision logic.

```sh
npm run score -- qa/blind            # 42 known + 47 blind, exits nonzero on any mismatch
npm run score -- qa/blind --report   # also writes qa/reports/offline.{json,md}
npm test                             # includes tests/blind.test.ts
```

## Rehearsal pair for the lead

| | File | Answer |
|---|---|---|
| Normal | `b01-normal-two-full.json` | REVIEW ₹14,460, no dispute |
| Hard | `b02-hard-mixed-dup-credit-paid.json` | REVIEW ₹5,000, dispute ₹7,500, ₹2,500 already paid |

**b01** · rate 12, cutoff 2026-11-30. R-7 ₹84,000 received on the cutoff day (inclusive) → FULL, fee 10,080. R-9 ₹36,500 → FULL, fee 4,380. Bank 84,000 + 36,500 = 1,20,500 = control. Gross = earned = 14,460. No credit, nothing paid. Due 14,460. The proofs are listed in the opposite order to the claims.

**b02** · rate 15, cutoff 2026-12-10, split allowed.

| Ref | Claim | Settled − reversed, pending | Dates | Reason | Base | Fee |
|---|---:|---|---|---|---:|---:|
| M1 (lines T1, T3) | 33,333 | 33,333 − 3,330 = 30,003, 0 | in window | PARTIAL, 1 extra copy | 30,003 | floor((30,003×15+50)/100) = 4,500 |
| M2 | 20,000 | 20,000 − 0, 0 | received on cutoff | FULL | 20,000 | 3,000 |
| M3 | 12,345 | 12,345 − 0, 0 | received 2026-12-11 | LATE | 0 | 0 |
| M4 | 8,000 | 5,000 − 5,000, 3,000 | same-day assignment | REVERSED | 0 | 0 |

Bank control = 30,003 + 20,000 + 12,345 + 0 = 62,348 (late cash counts, unused proof ZZ-9 does not). Gross = 5,000 + 5,000 + 3,000 + 1,852 + 1,200 = 16,052, where fee(33,333) = floor(5,00,045/100) = 5,000 and fee(12,345) = floor(1,85,225/100) = 1,852. Earned = 7,500. Net bill = 16,052 − 1,052 = 15,000. Due = min(15,000, 7,500) − 2,500 = 5,000. Dispute = 15,000 − 7,500 = 7,500. Check: 2,500 + 5,000 + 7,500 = 15,000. An adaptive investigator needs adjustment detail for M1 and M4 only.

Case b47 (null assignment date on a claimed ref → PROOF) was added at the coordinator's request and frozen in `aed463f` before its first run.

## What each case attacks

| Cases | Target |
|---|---|
| b03, b08, b27, b43 | Split permission: HOLD with reversal plus pending, credit that clears the dispute, HOLD with credit and prior payment, hostile vendor note |
| b04, b05, b26 | Assignment and cutoff boundaries, leap-day cutoff, first matching reason wins (EARLY before LATE before PENDING before REVERSED) |
| b05, b06, b07, b36 | Half-up rounding per reference, fee(₹1) = 0 at 30%, sum of rounded fees, upper bounds of every field |
| b09–b12, b44 | Prior payment and credit gates at the exact boundary and one rupee over; CREDIT before PAID |
| b13–b15 | Null versus zero for history and bank control; HISTORY before PROOF and BANK_UNKNOWN before CREDIT |
| b16–b18 | Bank control includes late cash, excludes unused proofs and pending, counts a duplicated ref once |
| b19–b21 | DUP_CONFLICT before HISTORY, repeated line ID, duplicate proof for a ref nobody claimed |
| b22–b25 | Per-ref gate order by reference in ASCII code-point order (B10 before B2, AB before A_1), CONFLICT on an early ref, pending with no attempt date |
| b41, b42 | Two different invoices that share invoice, line and reference identifiers |

## Structural failures (rejected before any audit, expected `{"stop":"FORMAT"}`)

b28 nested duplicate key · b29 trailing comma · b30 lowercase ref · b31 29 February in a non-leap year · b32 extra field · b33 Boolean amount · b34 six claims · b35 201-character note · b37 17-character invoice · b38 missing key · b39 string amount · b40 fractional amount · b45 rate 0 · b46 file over 32,768 bytes.

## Runtime failures (not scorable offline)

Tool faults, timeouts, lost approvals and model errors must end as INCOMPLETE and are never a successful stop. They are measured only from recorded sessions with `node qa/live.ts`; see `qa/live/README.md`. Offline, `tests/blind.test.ts` covers stale proposals, tampered payloads, replay, cross-run isolation in a shared ledger file and unknown references.

## One interpretation to confirm

The policy says "ascending lexical order". b23 assumes ASCII code-point order, which is what the product and the Python oracle both do. A locale-aware sort would give CONFLICT instead of PROOF. The judge rubric now says code-point order explicitly.
