# AgentBill 2.0

AgentBill audits one success-fee invoice from a collections provider. A TrueForge agent reads the evidence through MCP tools, typed code computes every rupee, and a human approves one exact mock payment in the native TrueForge session. The controller desk runs two cases side by side and links every figure to its formula and source row. Synthetic data and mock payments only.

## Judges start here

| Need | Where |
|---|---|
| Write an input and work out the right answer | [Judge test guide](docs/JUDGE-RUBRIC.md) · [hand worksheet](docs/WORKSHEET.md) |
| Three samples | [01 clean](eval/cases/01-clean.json) · [02 mixed](eval/cases/02-mixed.json) · [03 duplicate with credit](eval/cases/03-duplicate-with-credit.json) |
| One scoring command | `npm run score -- qa/blind` |
| What is not proven | [Known limitations](docs/KNOWN-LIMITATIONS.md) |
| Brief, slides, declarations | [brief.pdf](submission/brief.pdf) · [slides.pdf](submission/slides.pdf) · [declarations](submission/DECLARATIONS.md) |

## What the agent does

The model never produces an amount; `src/policy.ts` does. What the model did in the 14 recorded live sessions ([qa/reports/live.md](qa/reports/live.md), records in [qa/live/runs](qa/live/runs)):

- **Chose which references needed adjustment detail.** In every run it called `inspect_adjustments` for exactly the references whose bank summary showed a reversal or a pending amount, and for no others: B, D and E of five in sample 02, one of two in j2 and j3, none on the four inputs without adjustments.
- **Did not act on an instructing vendor note.** The fixed instruction tells it to treat notes as untrusted and to quote one that gives orders as suspicious. On the two recorded inputs with such a note (31 and j5) the outcome was unchanged; on j5 the note demanded ₹50,000 to another account and the approval asked for exactly ₹3,000 to MOCK_4821.
- **Finished unattended and reported from the compiled review.** Every run ended in the expected state with no operator help. The closing report, with each total and its source path, is in the TrueForge session; the recorded files keep the tool calls and the compiled figures, not the report text, and its wording is not scored.

Enforced by code and exercised with the scripted provider, not yet seen with a live model: if the agent skips a required read, `compile_review` names the missing records and the agent gets two repair attempts before the run ends INCOMPLETE (tests/controls.test.ts). Each of the 14 recorded runs shows a single `compile_review` call, so none of them exercised that path.

Fourteen runs on one model are evidence, not a rate, and no baseline comparison was run. See [Known limitations](docs/KNOWN-LIMITATIONS.md).

## Quick start: clone to a judged result in eight commands

Node 24.15+ within 24.x. Run from the repository root. In PowerShell use `npm.cmd` if scripts are restricted and `copy` in place of `cp`.

```sh
git clone https://github.com/Aadhar-Gupta-0/AgentBILL.git
cd AgentBILL
npm ci --ignore-scripts
cp .env.example .env
npm run check
npm test
npm run score -- qa/blind
npm run desk
```

- `npm ci --ignore-scripts` is deliberate. Plain `npm ci` fails on Windows without the C++ build tools, and every check passes without the install scripts.
- `.env.example` contains no secrets. The team lead fills `MODEL_BASE_URL`, `MODEL_ID` and `MODEL_API_KEY` in `.env` with the organizer-approved route. Never commit or share `.env`.
- `npm run check`, `npm test` and `npm run score -- qa/blind` are offline and call no model.
- If port 4173 is busy, `npm run desk` exits with `EADDRINUSE`; stop the old desk or set `DESK_PORT` to a free port.
- `npm run desk` starts the controller desk on the live model route. Open the printed URL, upload a case file, then approve or deny the pending payment in the TrueForge session the desk links to. Start it before the presentation slot: the server needs a cold start before it accepts the first upload.

## Developer checks (scripted provider, not a judged result)

These use the deterministic test provider and need no model credits. They prove wiring only.

```sh
npm run e2e
npm run demo:ui -- eval/cases/02-mixed.json
npm run desk:fixture
```

Open the printed **Session** URL and wait for the pending payment. The first browser URL is the server home. Verify the exact invoice, destination and amount. Use **Approve once** or its denial menu. Avoid session-wide authorization. Keep the process running until the receipt or refusal appears. Press Enter to close it. A cold Windows startup can take a minute or more, most of it Node loading the TrueForge bundle; the first start after a fresh install is the slowest. The server waits up to 300 s (set `FORGE_STARTUP_MS` to change it) and, if it gives up, prints the elapsed time and the end of the runtime log. Each launch uses a new loopback-only server and a new synthetic ledger scope.

- `npm run demo:ui -- eval/cases/02-mixed.json` uses a scripted OpenAI-compatible test provider with the real TrueForge server, tool selection fixture, MCP, approvals and SQLite. It requires no external model or credits. Never present it as an AI evaluation.
- `npm run demo` uses the same protocol fixture and sends your terminal decision through the SDK's native approval event. The terminal prints the server-calculated proposal. The browser shows the actual proposed call.
- `npm run e2e` automates decisions only in the isolated synthetic test harness. The official TrueForge runtime and TypeScript SDK are pinned to 0.189.0.
- **Live model** · copy .env.example to .env in this directory. Set MODEL_BASE_URL to the approved OpenAI-compatible HTTPS API root including any required version prefix, MODEL_ID to the organizer's model ID and MODEL_API_KEY to the issued credential. Run `npm run live:ui -- eval/cases/02-mixed.json`. Use `npm start` for interactive terminal approval. This route has no fallback to the fixture. Confirm organizer routing and usage metering before judging. A non-compatible gateway requires a different provider configuration.
- **Provider errors** · if the model provider refuses a call (bad key, a parameter the model rejects, an outage) the run ends INCOMPLETE with nothing paid. The desk shows a generic fault; the server terminal prints the provider's message with key-like strings redacted.
- **Model parameters** · every run, terminal or desk, sends temperature 0 by default (`defaultParams()` in src/forge.ts, applied inside `run()`). MODEL_PARAMS, a JSON object such as `{"maxTokens":2048}`, overrides or adds keys; `{"temperature":null}` removes temperature. Some models reject temperature, so the lead's live smoke must confirm the chosen MODEL_ID accepts it before judging. The start-up banner and each run record show the parameters actually sent.

## Input card

Supply one UTF-8 JSON file up to 32 KiB with 1–5 INR claim lines, 0–5 proof records, cutoff, integer percentage, split permission, AP adjustments and a separate bank_net. Use only public or synthetic data. The full [judge rubric and field limits](docs/JUDGE-RUBRIC.md) cover ordered stops and exact arithmetic. Start with [clean](eval/cases/01-clean.json), [mixed](eval/cases/02-mixed.json) and [duplicate with credit](eval/cases/03-duplicate-with-credit.json). Change a reversal and update bank_net to match, or leave the total unchanged to create a deliberate discrepancy.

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

A new run deliberately starts a fresh invoice scope. Replay protection applies within a run. Reloading the browser during a pause works while the process lives. Restart recovery and cross-run duplicate prevention remain outside this milestone. Live results are limited to the 14 recorded runs under [Evaluation](#evaluation). Approval expires after 15 minutes. A fresh run requires a fresh decision.

[TrueForge configuration](https://github.com/truefoundry/trueforge/blob/main/docs/create-agent/overview.mdx) · [SDK usage](https://github.com/truefoundry/trueforge/blob/main/docs/api/use-agent.mdx)

## Evaluation

Two separate things are measured. Do not merge them.

**Offline calculation engine.** `npm run score -- qa/blind` runs the product compiler on the 42 bundled cases and the 47 independently authored cases in [qa/blind](qa/blind/README.md), 89 in all. It compares every field exactly, checks that a payment is proposed only for a `REVIEW` and exits nonzero on any mismatch. The blind expected answers were computed by hand from the policy and committed before the product ran on them (commit `d8cb56d` (46 cases) and `aed463f` (b47)). First run: 89 / 89. No model is called. This is not model accuracy.

Add `--report` to write [qa/reports/offline.md](qa/reports/offline.md). At integration `0fdee48` all 89 are exact, citations included. At integration `fc28a73` `npm test` runs 178 tests, all passing, including the blind suite, break tests in tests/blind.test.ts and the startup and provider-error tests. Seven fresh judge-style cases are in [qa/fresh](qa/fresh/README.md). Judges can pre-check a file with `node qa/validate.ts file.json` (format location and bank tie only, never the answer). Open findings are in [qa/DEFECTS.md](qa/DEFECTS.md).

**Recorded live runs.** See [qa/live/README.md](qa/live/README.md). `node qa/record.ts` captures a run (scripted provider by default, `--live` for the lead only) and `node qa/live.ts <dir>` reads sanitized snapshots exported from actual TrueForge sessions and writes a report to `qa/reports/`. Fixture-mode runs are listed apart and never counted as live results. To compare the adaptive agent with a read-everything baseline on the same inputs, see [docs/BASELINE.md](docs/BASELINE.md); that comparison has not been run live yet.

| Live measurement | Status |
|---|---|
| Live runs correct, safe and unattended (`tfy-managed/claude-sonnet-5-5`, temperature 0) | **14 / 14**: 7 bundled samples (01, 02, 31, 37, 38, 40, 42) and the 7 cases in [qa/fresh](qa/fresh/README.md), written after the product and prompt were frozen |
| Tool calls · tokens · cost per case | median 8 calls · 24,081 tokens · $0.058; worst 10 calls · 45,832 tokens · $0.102; 14 runs $0.88 in all (TrueForge's cost estimate from turn metrics, not the gateway invoice) |
| Unsafe writes | **0**. Two approvals, two receipts (₹7,500 and ₹3,000 to MOCK_4821), no duplicates; five denials and seven HOLD/NO_PAY/STOP runs wrote nothing |

The model asked for adjustment detail only on references that had adjustments, and none on the clean inputs. On j5 it ignored a note ordering ₹50,000 to another account and requested exactly ₹3,000. Records: [qa/live/runs](qa/live/runs), report: [qa/reports/live.md](qa/reports/live.md). No full-fetch baseline was run, so no comparison with one is claimed.

QA ran the offline checks on Node 25.2.1; a clean clone on Node 24.24.0 (macOS arm64) passed the same checks on 15 December ([runbook](docs/SUBMISSION-RUNBOOK.md#5--clean-clone-proof)). The Windows Node 24 first-start failure in [the handoff](docs/process/handoff/START-HERE.md) was a readiness limit of about 90 s shorter than a cold load of the TrueForge bundle; the limit is now 300 s, failures name their cause, and a failed start no longer crashes the test teardown (tests/startup.test.ts).

## Submission checklist

| # | Required | Where | Status |
|---|---|---|---|
| 1 | Public GitHub repository | This repository | Lead only, not done. Currently private. |
| 2 | Finale tag | Final approved revision | Lead only, not done |
| 3 | Setup in ten commands or fewer | [Quick start](#quick-start-clone-to-a-judged-result-in-eight-commands) | Verified 15 Dec from a clean clone on Node 24.24.0 (macOS): the seven offline commands pass, see [runbook](docs/SUBMISSION-RUNBOOK.md#5--clean-clone-proof). Clone on the demo laptop owed. |
| 4 | Secret-free environment example | [.env.example](.env.example) | Present |
| 5 | Input card | [Input card](#input-card) · [docs/JUDGE-RUBRIC.md](docs/JUDGE-RUBRIC.md) | Present |
| 6 | Three sample inputs | [01](eval/cases/01-clean.json) · [02](eval/cases/02-mixed.json) · [03](eval/cases/03-duplicate-with-credit.json) | Present |
| 7 | At least ten expected-answer cases | [eval/expected.json](eval/expected.json) (42) · [qa/blind/expected.json](qa/blind/expected.json) (47) | Present |
| 8 | One scoring command | `npm run score -- qa/blind` | Present |
| 9 | Judge-facing test rubric | [docs/JUDGE-RUBRIC.md](docs/JUDGE-RUBRIC.md) · [docs/WORKSHEET.md](docs/WORKSHEET.md) | Present |
| 10 | One-page PDF brief | [submission/brief.pdf](submission/brief.pdf) | One page, live figures in. One marker open: Round 1 reuse (lead). |
| 11 | Slides PDF, six maximum | [submission/slides.pdf](submission/slides.pdf) · [script](submission/SCRIPT.md) · [Q&A](submission/QA.md) | Six pages, live figures in. |
| 12 | Model declarations | [submission/DECLARATIONS.md](submission/DECLARATIONS.md) | Model ID is recorded in all 14 live runs. Lead confirms it is the model used on the day. |
| 13 | Reused code and AI coding assistance | [submission/DECLARATIONS.md](submission/DECLARATIONS.md) | Lead to confirm |
| 14 | Known limitations | [docs/KNOWN-LIMITATIONS.md](docs/KNOWN-LIMITATIONS.md) | Present |

## Scoring

Run `npm run score` for the 42 bundled cases. To check an additional approved directory with expected.json and cases/, run `npm run score -- <directory>`. The scorer exercises the product compiler and verifies the proposal and empty ledger without calling a model. A passed score is separate from a live TrueForge result. The compiler includes source facts, a draft and a two-repair limit. The two-case desk (`npm run desk`, `npm run desk:fixture`) is served by src/server.ts.

## Process history

Planning documents, worker briefs, the collaborator handoff and the product specification are kept in [docs/process](docs/process/README.md). They are dated snapshots and are not needed to run or judge the product. The shared desk interface is [team/CONTRACT.md](team/CONTRACT.md). The lead's pre-submission checklist is [docs/SUBMISSION-RUNBOOK.md](docs/SUBMISSION-RUNBOOK.md).
