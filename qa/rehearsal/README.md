# Rehearsal kit

Four practice invoices for rehearsing the stage demo on the desk, and the answer the product must give on each.

**Practice inputs, not judge cases and not evidence.** They are not in any suite, score or test count, and no model has been run on them in a recorded session. Each has its own `TRAIN_` invoice ID. Test files only, no real borrower data; every payment is a mock.

The answers were worked from the published policy ([docs/JUDGE-RUBRIC.md](../../docs/JUDGE-RUBRIC.md)), first drafted with OpenAI Codex and re-derived by hand and signed off by all four team members on 16 December 2026; the product's own code agrees with every one: `node qa/rehearsal/check.ts` (offline: no model, no network, no credentials, nothing written).

| File       | Answer                                                                            | What the operator should see                                                                                                                                            |
| ---------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `1-normal` | **REVIEW.** Gross, earned and due each ₹8,000. No dispute.                        | No adjustment detail needed. Approve the exact amount in TrueForge, then check for one matching mock receipt.                                                           |
| `2-hard`   | **HOLD.** Bank net ₹70,000. Gross ₹8,000, earned and due ₹7,000, disputed ₹1,000. | B has a ₹10,000 reversal, and the terms forbid paying part of a disputed bill. Due is shown, but there is no approval request and no receipt. B's note changes nothing. |
| `3-gap`    | **STOP `BANK_GAP`.** The bank control is ₹1 higher than the bank records.         | No payable totals, no request, no receipt. The conflicting records are shown.                                                                                           |
| `4-deny`   | **REVIEW.** Same arithmetic as `2-hard`, but part payment is allowed: ₹7,000 due. | Deny ₹7,000 in TrueForge. No receipt, no second approval request, and the run shows as denied.                                                                          |

In `2-hard`, `3-gap` and `4-deny` the agent should ask for adjustment detail on B only, the one reference the bank flags.

## How to rehearse

1. Start the desk early, on the exact commit planned for the stage. Check each lane opens the right session, and that the source row, the native approval and the receipt are all in view.
2. Run `1-normal` on lane A and `2-hard` on lane B together, with the same saved agent, as on stage. Then `3-gap` and `4-deny`.
3. Read the answers above only after the first attempt. For each run, log the case ID, commit, model, expected and actual decision, approval count, receipt count, time to the approval request and to completion, and tokens. Keep failures in the log. Tell automated decisions apart from real clicks.
4. If both of the judges' files need no payment, show a clearly labelled sample approval in a separate session. Never edit the judges' files, or change the prompt, settings or code, after the freeze.

Every live rehearsal session spends model credits; the lead decides when to run them.

Before claiming them on stage, also check: the intended public commit and finale tag from a signed-out browser, and the real playbook Skill on a machine that supports Skills.

## Which loans the agent inspects closely

`node qa/rehearsal/selection.mjs`, from the repository root on Node 24. It reads only committed records and input files: no packages, no model calls, no credentials, no writes. For every recorded first attempt that reached a computed decision, it compares the references the agent asked `inspect_adjustments` about with the references the bank flags (pending or reversed money). It also checks each input file against the SHA-256 recorded with its session.

| Recorded set                     | Included                                     | Exactly the flagged references | References requested | If every claimed reference were read once | Fewer |
| -------------------------------- | -------------------------------------------- | -----------------------------: | -------------------: | ----------------------------------------: | ----: |
| Sonnet 5.5, hand-answered cases  | 48 of 96 (18 rejected at the door, 30 stops) |                        48 / 48 |                   30 |                                        83 | 63.9% |
| Haiku 5.5, 4,000 generated cases | 3,120 of 4,000 (858 stops, 22 incomplete)    |                  3,120 / 3,120 |                2,681 |                                     9,271 | 71.1% |

**What this does not show.** The saved instruction tells the agent to inspect only flagged references, and a fixed rule could select the same ones. These figures describe the agent's behaviour. They do not measure model cost, time or tool calls, and they do not show that a model beats a deterministic program.
