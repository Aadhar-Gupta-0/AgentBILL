# Worker 1 · TrueForge and genuine model

Your AI coordinator is Claude Ultra. Read the repository CONTEXT.md and team/CONTRACT.md. Stay on **ab/runtime**. Open your reviewed PR against **ab/integration**. Work in your own checkout. Never reset another person's changes. Monetary actions are mock only.

**Owned files** — src/forge.ts, src/runtime.ts, src/main.ts, tests/runtime.test.ts.

**First priority** — Deliver the optional callback before tuning the prompt. Coordinate event names with worker 2. Verify the real payment tool name and proposed arguments in the pending call. Do not switch away from the current runtime. The human lead runs any paid checks.

From a fresh clone, use the following commands. For an existing checkout, preserve local changes and confirm your tracked branch before working.

```sh
git fetch origin
git switch --track origin/ab/runtime
npm ci
npm run check
npm test
npm run score
```

Use a human-reviewed change for any interface shared with another worker. Keep the original policy, expected outputs, credentials, dependency lock and other workers' files untouched. Explicitly label fixtures. Never read or transmit .env values to a chat. All product inference runs through TrueForge.


## Live model and native approvals

Connect the approved model through TrueForge. Keep explicit fixture mode. No silent fallback. Keep run() compatible and add an optional sixth argument onEvent. Emit session, pending, decision and terminal events under the shared contract. Print the exact session link. Reject repeat prompts after denial, cap investigation retries, and handle dropped streams using the same turn and cursor. Do not modify the original evidence or issue a new payment after a timeout. Keep sandbox and unrelated tools disabled. Inspect which SDK settings actually apply to the assigned model. Verify whether model costs can be measured. Protect the provider credential and never include it in events.

Acceptance: First deliver the event callback and a single clean case. The team lead owns all paid calls. With approval, test clean deny and mixed allow in native UI, then 37 and 40 with zero payment requests. Confirm B, D and E are the only adjustment refs needed for 02. Log actual differences. If credentials are missing, test callbacks with the fixture and flag the live blocker.
Check: npm run check && npm run e2e

## Handoff to Claude Ultra

Report branch, commit or local diff, changed files, exact test commands and counts, fixture versus live status, remaining risks and the next dependent owner. Request review before integration. The human lead controls external publication, model spend, the final tag and submission.
