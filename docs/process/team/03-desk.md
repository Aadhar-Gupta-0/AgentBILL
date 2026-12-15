# Worker 3 · Controller dashboard and evidence panel

Your AI coordinator is Claude Ultra. Read the repository CONTEXT.md and team/CONTRACT.md. Stay on **ab/desk**. Open your reviewed PR against **ab/integration**. Work in your own checkout. Never reset another person's changes. Monetary actions are mock only.

**Owned files** — desk/**, tests/panel.test.ts.

**First priority** — One person owns the launcher, UI and evidence drawer together. Use team/samples/*.json for development only. The null session URL in design samples must disable the native link. Replace design data with the API for the live screen. No build dependency or approval modal.

From a fresh clone, use the following commands. For an existing checkout, preserve local changes and confirm your tracked branch before working.

```sh
git fetch origin
git switch --track origin/ab/desk
npm ci
npm run check
npm test
npm run score
```

Use a human-reviewed change for any interface shared with another worker. Keep the original policy, expected outputs, credentials, dependency lock and other workers' files untouched. Explicitly label fixtures. Never read or transmit .env values to a chat. All product inference runs through TrueForge.


## Controller dashboard and case launcher

Build a framework-free browser client served by the Node API, using ES modules. Create two independent file lanes with simultaneous launch, polling, active-case tabs and persistent run IDs for refresh. Show model mode, invoice, gross, earned, dispute, credit, paid, due, execution ceiling and confirmed posted amount. Show source-linked rows, an observable tool trail and a conspicuous link to the native session. Do not duplicate approval in the desk. Missing values stay blank. Make HOLD, STOP, DENIED, INCOMPLETE and SUBMITTED visually distinct. Use Indian INR formatting and accessible keyboard controls. Connect the evidence panel via the shared named export. Use a development-only stub in desk/test if necessary. No network fonts or external libraries.

Acceptance: Test at 1366 by 768. Demonstrate a held invoice with due 7500, ceiling zero and no receipt. Confirm one failed lane never changes the other. Prevent stale poll responses from replacing a newer case. Show receipt only from the API. Provide screenshots of mixed, stop and hold states.
Check: Browser smoke test with local development snapshots, then npm run desk:fixture

## Evidence drawer and investigation view

Implement the named export renderPanel(root,snapshot,ref) in desk/panel.js. Use DOM APIs, no framework. Scope CSS under .ab-panel. Render formula, original source fields and clickable pointers for the selected reference or totals if ref is null. Explain timing, reversals, pending, repeats, posted credit and prior payment. Render the read-only discrepancy draft marked UNSENT. If evidence is missing show a reason instead of guessing. Keep bank gap signed. Provide an accessible keyboard path. Render notes via textContent only. No requests to the bank or model. Do not touch the desk entry file.

Acceptance: Demonstrate row D at 40000 claimed and 25000 eligible with evidence pointers. Show the four gross exceptions in case 02 and separate invoice credit in 42. Confirm the malicious note in 31 renders inertly. Test narrow display and empty state.
Check: Test renderPanel against sample snapshots and check focus and escaping in a browser

## Handoff to Claude Ultra

Report branch, commit or local diff, changed files, exact test commands and counts, fixture versus live status, remaining risks and the next dependent owner. Request review before integration. The human lead controls external publication, model spend, the final tag and submission.
