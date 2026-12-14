# AgentBill 2.0

Audit one synthetic collections commission invoice, reconcile the supporting evidence and require native TrueForge approval for an exact mock debit. This milestone uses the native session view and terminal. A separate controller dashboard is still planned.

## Team coordination

[Claude Ultra orchestrator](CLAUDE-ULTRA.md) · [Shared context](CONTEXT.md) · [Interface](team/CONTRACT.md)

| Worker | Branch and brief | Deliverable |
|---|---|---|
| 1 | [ab/runtime](team/01-runtime.md) | TrueForge and genuine model |
| 2 | [ab/server](team/02-server.md) | Two-case API, evidence and safety |
| 3 | [ab/desk](team/03-desk.md) | Controller dashboard and evidence panel |
| 4 | [ab/qa](team/04-qa.md) | Independent evaluation, rehearsal and submission |

PRs target `ab/integration`. Keep one checkout per worker.

## Run on Node 24.15+ (24.x)

From the repository root in PowerShell, use npm.cmd in place of npm if scripts are restricted. Skip installation if the supplied local workspace already has node_modules.

```sh
npm ci
npm run check
npm test
npm run e2e
npm run demo:ui
```

Open the printed **Session** URL and wait for the pending payment. The first browser URL is the server home. Verify the exact invoice, destination and amount. Use **Approve once** or its denial menu. Avoid session-wide authorization. Keep the process running until the receipt or refusal appears. Press Enter to close it. A cold Windows startup can take a minute. Each launch uses a new loopback-only server and a new synthetic ledger scope.

- `npm run demo:ui -- eval/cases/02-mixed.json` uses a scripted OpenAI-compatible test provider with the real TrueForge server, tool selection fixture, MCP, approvals and SQLite. It requires no external model or credits. Never present it as an AI evaluation.
- `npm run demo` uses the same protocol fixture and sends your terminal decision through the SDK's native approval event. The terminal prints the server-calculated proposal. The browser shows the actual proposed call.
- `npm run e2e` automates decisions only in the isolated synthetic test harness. The official TrueForge runtime and TypeScript SDK are pinned to 0.189.0.
- **Live model** · copy .env.example to .env in this directory. Set MODEL_BASE_URL to the approved OpenAI-compatible HTTPS API root including any required version prefix, MODEL_ID to the organizer's model ID and MODEL_API_KEY to the issued credential. Run `npm run live:ui -- eval/cases/02-mixed.json`. Use `npm start` for interactive terminal approval. This route has no fallback to the fixture. Confirm organizer routing and usage metering before judging. A non-compatible gateway requires a different provider configuration.
- **Model parameters** · every run, terminal or desk, sends temperature 0 by default (`defaultParams()` in src/forge.ts, applied inside `run()`). MODEL_PARAMS, a JSON object such as `{"maxTokens":2048}`, overrides or adds keys; `{"temperature":null}` removes temperature. Some models reject temperature, so the lead's live smoke must confirm the chosen MODEL_ID accepts it before judging. The start-up banner and each run record show the parameters actually sent.

## Input card

Supply one UTF-8 JSON file up to 32 KiB with 1–5 INR claim lines, 0–5 proof records, cutoff, integer percentage, split permission, AP adjustments and a separate bank_net. Use only public or synthetic data. The full [judge rubric and field limits](eval/INPUT-AND-POLICY.md) cover ordered stops and exact arithmetic. Start with [clean](eval/cases/01-clean.json), [mixed](eval/cases/02-mixed.json) and [duplicate with credit](eval/cases/03-duplicate-with-credit.json). Change a reversal and update bank_net to match, or leave the total unchanged to create a deliberate discrepancy.

| Example | Expected controller result |
|---|---|
| 02 mixed | ₹95,000 net bank cash, ₹75,000 eligible, ₹7,500 payment request |
| 01 clean | ₹5,000 request. Denial leaves no receipt. |
| 40 no split | HOLD even with ₹7,500 due. No request. |
| 37 bank short | BANK_GAP of +₹50. No request. |

## Implementation

- src/runtime.ts launches the local TrueForge CLI. src/forge.ts registers a scoped provider, two MCP connectors and the saved agent. It opens a turn, consumes approval events and reconnects to the original turn using the last cursor.
- src/mcp.ts serves nine read tools on /evidence and only submit_mock_commission on /bank. Each connector receives a separate ephemeral bearer token. The bank tool is explicitly named in requireApprovalForTools.
- src/policy.ts validates the input and scores the financial decision. src/audit.ts checks observed records, binds the snapshot to the proposal and writes one SQLite receipt per run. Each receipt is the mock debit record. Repeating a completed payload returns the same receipt.
- tests/provider.ts is a deterministic transport fixture. Only the live mode asks an actual model to choose its investigation. The expected answers in eval are never offered through MCP.
- npm test exercises the 42 offline projections plus evidence and ledger controls. The Python oracle in eval is independent of the application. npm run e2e tests the four runtime cases. Track model accuracy separately.

## Safety and limits

Standalone TrueForge is a trusted single-user service. Do not expose these ports or share the local settings database. Native authorization is enforced by TrueForge before invoking the bank connector. Connector secrets and the local database are part of the trust boundary. A digest detects changed arguments and is not an approval credential. Keep .state and .env private. They may contain local provider settings, logs and synthetic records. Never commit or distribute them.

A new run deliberately starts a fresh invoice scope. Replay protection applies within a run. Reloading the browser during a pause works while the process lives. Restart recovery, the custom UI, independent live model benchmarking and cross-run duplicate prevention remain outside this milestone. Approval expires after 15 minutes. A fresh run requires a fresh decision.

[TrueForge configuration](https://github.com/truefoundry/trueforge/blob/main/docs/create-agent/overview.mdx) · [SDK usage](https://github.com/truefoundry/trueforge/blob/main/docs/api/use-agent.mdx)

## Orchestration and scoring

See [CONTEXT.md](CONTEXT.md) for team assignments, the current handoff and proposed interfaces. Run `npm run score` for the 42 bundled cases. To check an additional approved directory with expected.json and cases/, run `npm run score -- <directory>`. The scorer exercises the product compiler and verifies the proposal and empty ledger without calling a model. A passed score is separate from a live TrueForge result. The compiler now includes source facts, a draft and a two-repair limit. The dashboard and the two-case service remain planned.
