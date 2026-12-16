# Finale upgrade (branch `ab/finale-championship-upgrade`)

Three additions, each tested offline and checked in the desk in test mode (scripted model stand-in). None of them changes a rule, an expected answer or the agent prompt: the prompt hash the recorded live runs used is unchanged, and every score suite gives the same result as main.

## 1. Persistent payment memory: the same bill is paid once

Before: the duplicate guard was per run. The same file uploaded in a new session, or after a restart, could be proposed and paid again (`tests/controls.test.ts` asserted two receipts for one bill).

Now: every receipt writes a settlement row in the same SQLite transaction (`src/audit.ts`).

- **Obligation**: vendor, destination, invoice number, cutoff and the claimed references with their amounts. Row order, field order, line ids and notes do not change it, so an edited note is still the same bill. A different claimed amount is a different bill, so test files that reuse `INV1` do not block each other.
- **Fingerprint**: the canonical content of the whole file.
- `UNIQUE(obligation, fingerprint)` is the backstop.

| Earlier payment on the same obligation | Result | What can be paid |
| --- | --- | --- |
| None | Normal run | Verified due, after approval |
| Same fingerprint | **DUPLICATE**: no approval is requested; the desk shows the earlier receipt, its amount and time | ₹0 |
| Different evidence, and the file's `paid` already covers the earlier payments | **TOP_UP** | Only the remaining verified due (already net of `paid`, nothing subtracted twice), through a fresh approval |
| Different evidence, and the file's `paid` does not record the earlier payment | **RECONCILE**: no approval is requested | ₹0 until the history and the ledger agree |

The memory is checked in three places:
1. at `compile_review`, where no payment object is issued if it blocks;
2. at the approval guard (`src/forge.ts`), which refuses a blocked request before a human is asked;
3. again inside `BEGIN IMMEDIATE` in `post()`, which handles two sessions racing.

Denied, expired, tampered and incomplete runs write no settlement.

Scoring uses in-memory ledgers, so no scored case remembers another. The desk's live and test-mode ledgers are separate files under `.state/`.

`npm run ledger:archive` moves them to `.state/archive/<time>/`; nothing is deleted. **Run it before the judged run**, so rehearsal payments cannot mark a judge's file as already paid.

Tests: `tests/payment-memory.test.ts` covers 10 cases:
- identical replay;
- reordered fields and rows;
- edited note;
- conflicting evidence;
- top-up;
- concurrent sessions;
- restart;
- denied, expired and tampered requests;
- same-run replay;
- distinct bills sharing `INV1`;
- in-memory isolation.

## 2. Verify audit

`GET /api/runs/:id/verify` and a **Verify audit** panel on every case. Each check says whether it is independent of `src/policy.ts`:

| Check | Independent |
| --- | --- |
| Second implementation (`qa/stress/oracle.mjs`, written from the policy text) gives the same action, totals and per-recovery findings | yes |
| Settled − reversed over claimed references equals the bank control | yes |
| Gross billed: every claim line × rate, rounded half up | yes |
| Net billed = gross − credits; due = min(net billed, earned) − paid | yes |
| Every cited source field resolves in the file with the same value | yes |
| Proposal ≤ verified due (both implementations), right invoice and destination | yes |
| Receipt read back from the ledger matches the proposal and the payment memory | yes |
| Approval fingerprint still matches this file and result | no (production hash) |
| Payment memory allows it | no (production code) |

It is also enforced. A REVIEW that the second implementation does not reproduce ends INCOMPLETE with no amount proposed, and `post()` re-checks before writing.

`tests/verify.test.ts` alters the due, gross, earned and dispute figures, one recovery's finding, a cited value and the file after the proposal; each is caught.

## 3. Month overview

The `desk/month.html` page reads `GET /api/month`, which computes the month with the month-end agent's own deterministic tools (`src/month.ts`) over `eval/month/2026-12`. Nothing is stored or hardcoded; `tests/month-view.test.ts` edits a file and the totals move.

- **Totals:** billed ₹52,500, verified earned ₹38,500, questioned ₹14,000 (labelled "not savings, not recovered"), credited ₹0, paid earlier ₹7,000, due ₹31,500, eligible for release ₹31,500 (REVIEW invoices only, each with its own approval).
- **Risk:** 1 blocked invoice; 2 of 3 agencies need attention.
- **Agency table:** CLEAN / WATCH / ESCALATE by the existing rule, with a next action.
- **Drill-down:** agency → invoice → recovery → finding, fee and calculation from the bank record → source pointer.
- **Recorded live run:** shown as metadata, including that the playbook Skill was not attached.

## Already present, not rebuilt

- Post-payment re-check (clawback and top-up candidates): `desk/recheck.html`, `src/recheck.ts`.
- Selection evidence: `node qa/rehearsal/selection.mjs` reproduces 3,120 decisions, 9,271 vs 2,681 adjustment references, 71.08% fewer. That is fewer adjustment records requested, not cost, time or tool-call savings.

## Verified on this branch (16 Dec 2026)

- `npm run check`: clean.
- `npm test`: 457 / 457 after the final merge into `main` (447 / 447 on the branch).
- `npm run score`: eval 84/84, qa/blind 89/89, qa/stress 1082/1082, qa/stress-wide 442/442, qa/stress-xl 4042/4042.
- `npm run e2e`: exit 0.
- Rehearsal check: 4/4.
- Desk in test mode at 1366×768 and 1280×720, with no console errors:
  - pay, then resubmit from a fresh browser, shows "Duplicate payment prevented";
  - Verify audit shows 8/8 checks before approval and 9/9 after;
  - Month overview drill-down works.

## Not done, not claimed

- No live model run on this branch: no organiser or personal credits were spent. The live figures in the README come from earlier recorded runs. The agent prompt is unchanged, but the new statuses DUPLICATE and RECONCILE have not been seen by a live model; a model that tried to pay anyway would be refused by the guard.
- No paired live benchmark (rules vs full-fetch vs adaptive); the command for it is in `docs/BASELINE.md`.
- No multi-source CSV adapters, no native Skill (no sandbox on this machine), and no new bound on wide invoices: see the known limitations.
- The brief and slides PDFs were not regenerated for these features.
