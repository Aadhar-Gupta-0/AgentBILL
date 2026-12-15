# Worker 2 · Two-case API, evidence and safety

Your AI coordinator is Claude Ultra. Read the repository CONTEXT.md and team/CONTRACT.md. Stay on **ab/server**. Open your reviewed PR against **ab/integration**. Work in your own checkout. Never reset another person's changes. Monetary actions are mock only.

**Owned files** — src/server.ts, src/runs/**, src/audit.ts, src/mcp.ts, src/evidence.ts, tests/server.test.ts, tests/evidence.test.ts, tests/controls.test.ts and package.json scripts only.

**First priority** — Prioritize the API. Existing controls, the two-repair cap, compiler, evidence helper and rollback tests are already implemented. Audit these instead of rebuilding them. Use audit.explanation after compilation and prevent unseen data from leaking. Publish the first compatible API change before extra hardening.

From a fresh clone, use the following commands. For an existing checkout, preserve local changes and confirm your tracked branch before working.

```sh
git fetch origin
git switch --track origin/ab/server
npm ci
npm run check
npm test
npm run score
```

Use a human-reviewed change for any interface shared with another worker. Keep the original policy, expected outputs, credentials, dependency lock and other workers' files untouched. Explicitly label fixtures. Never read or transmit .env values to a chat. All product inference runs through TrueForge.


## Two-case API and integration

Build a loopback-only Node HTTP server serving static desk/ and the v1 endpoints. Add npm run desk and desk:fixture. Keep same-origin access, check Origin and Host, validate UTF-8 and limits, never use the filename as a path. Initialize one runtime before accepting inputs. Use a new Audit, agent, MCP credentials and session per upload. Import load() via a server-selected temp path, clean up after parsing. Turn malformed input into FORMAT per lane. Run each case asynchronously. Use run(client,audit,model,null,baseUrl,onEvent). Emit read snapshots from audit.log, compiled values from audit.last and actual receipt from audit.receipt(). Handle missing interfaces using a test adapter until merged. No browser payment endpoint. Keep expected answers inaccessible. Check whether each run re-registers provider settings and avoid deleting active settings.

Acceptance: First ship the two endpoint shapes with a test-only injected runner. Then connect A after merging. Demonstrate two uploads with identical identifiers and distinct receipt scopes. One invalid input must leave the other lane working. Keep runtime alive for session inspection. Own final integration after feature merges. If blocked, the terminal plus native UI remains the demonstration path.
Check: node --test tests/server.test.ts

## Source evidence and discrepancy draft

Continue from the existing helper and target missing citation coverage. Verify explain(x,projection) from src/evidence.ts as a pure read-only helper using Invoice and the observed projection. Preserve original JSON pointers before grouping, explain source paths and formulas per amount and reason, and include the gross questioned fee per ref and one invoice-level credit. Show bank detail minus control as signed gap on BANK_GAP. Cite missing keys via their containing records. Only display observed proof, never leak unseen facts on an early stop. Keep the draft unsent. Avoid reimplementing the decision engine. No changes to src/audit.ts. Coordinate source fields with the server and evidence panel owners.

Acceptance: Check 02 eligible 75000, earned 7500 and bank net 95000. Check 03 repeats only once, 37 gap +50, 40 ceiling zero, 42 due 6500 and dispute 5500. Shuffle proofs and require pointers to follow original positions. Ensure unused proof rows do not change totals.
Check: node --test tests/evidence.test.ts

## Payment safety and ledger

Audit the compiler and mock bank. Preserve existing public fields, MCP names, input and projection. Prove that skipped reads cannot produce a payment, that evidence tokens cannot invoke bank actions, and that the actual write rechecks snapshot, destination, expiry and amount in one transaction. Keep native TrueForge approval as the only user authorization. Test idempotency under replay and rollback, including failure after persistence begins. Review omission of flagged adjustments and high-priority early stops. Keep the result stable on receipt retry. Use the existing run scope. Share any interface changes before coding them. Do not add a second payment service.

Acceptance: Write a regression test first for each bug found. Include expired, tampered, denied, disconnected, different-lane and same-ID cases. Keep frontend and model from authorizing writes. Record what remains outside the trusted local boundary. No real payments or external endpoints.
Check: node --test tests/controls.test.ts

## Handoff to Claude Ultra

Report branch, commit or local diff, changed files, exact test commands and counts, fixture versus live status, remaining risks and the next dependent owner. Request review before integration. The human lead controls external publication, model spend, the final tag and submission.
