# Engineering review of agentbill-2026-12-15.zip

The submitted archive has 95 entries including directories. I inspected its source, test suite, registration code, configuration and scoring data separately from the active project. I did not install or run the archive's scripts. All execution results below come from our current TypeScript implementation and local reference, with the peer inputs used only as data.

## What changed

| Archive finding | Decision for our code |
|---|---|
| tools.ts associates exceptions with a reason, source and action | Implemented src/evidence.ts with original JSON pointers, per-reference formulas, signed batch difference, next steps and an unsent gross discrepancy draft. The scored projection stays unchanged. |
| tools.ts limits repeated evidence requests | Applied a two-repair limit in Audit.compile. A third failure ends as INCOMPLETE without a proposal. No guessed zero amounts. |
| The review distinguishes a verified amount from an executable amount | The compiler emits an explicit execution ceiling. A hold retains the financial due amount and permits zero movement. |
| safety.test.ts exercises stale, isolated and contradictory evidence | Added tests for reordered pointers, cross-scope authorization, stale reviews, held amounts, terminal repair exhaustion and rollback. The test harness uses synthetic SQLite and local endpoints. |
| scripts/score.ts compares product outputs against multiple manifests | Added npm run score. It accepts optional fixture folders, validates manifest coverage and compares the actual compiler and proposed amount. It does not delete a pre-existing captured-output directory. |
| eval/team provides 11 more examples | Checked all 11 with our Python oracle and our TypeScript product. They live in the separate development pack. They are known inputs. Use genuinely new blind cases for rehearsal. |

## Two data differences worth preserving

All 42 expected projections match structurally. Forty inputs match structurally. The originals remain unchanged.

- 23-duplicate-bank.json uses bank_net 100000 locally and 50000 in the archive. Both stop at KEYS before evaluating the control. A system reporting BANK_GAP instead would be out of order.
- 38-bank-over.json uses 95001 locally and 95050 in the archive. Both stop at BANK_GAP. The signed differences are −₹1 and −₹50 respectively. This is why a projection-only test cannot prove the UI is correct.

## What should stay separate

The archive targets TrueForge CLI 0.185.1, SDK 0.185.0 and Zod 3. It uses a persistent two-lane setup, a load command and different model variables. Our runtime and SDK are both 0.189.0 and already passed the SDK approval and browser rehearsal. Combining the two setup scripts or lockfiles would introduce a second configuration path. Keep our launch commands.

The archive's persistent run, read and review tables would be useful for restart recovery. Its stable lanes resolve the current invoice through a lane credential. Switching a lane while an older investigation is active needs explicit run binding. Keep our per-upload connector secrets. If persistent storage is added, key every event by immutable run ID, forbid writes after replacement and test concurrent sessions with the same invoice ID. Do not claim we implemented crash recovery.

The archive computes a policy evaluation when resolving its tool context. We keep data access separate from final computation and enforce read coverage. A scripted sequence and a deterministic calculator both have roles in testing. Neither demonstrates genuine agent decisions. A note keyword heuristic can warn an operator but cannot establish safety. Authorization is enforced at the native approval gate, plus a server-side check of the typed payload.

## Verification and provenance

Static checking passed. All 49 tests passed. The offline product matched all 42 original and 11 external cases. Four real local TrueForge runtime sessions passed with a scripted provider. No paid model test, external gateway validation or peer runtime benchmark is claimed.

The engineering changes were implemented against our own code and the PRD. The external pack contains synthetic test records and their expected answers only. Confirm whether the friend is an eligible teammate and what reuse is allowed before submitting any outside artifacts. Disclose any permitted borrowed work accurately. Keep external cases outside the public competition tree unless cleared.

> **Resolved, 16 December 2026:** the team lead confirmed the archive was built by a team member, so it is team work, not outside material. What was taken from it is listed in [submission/DECLARATIONS.md](../../../../submission/DECLARATIONS.md).
