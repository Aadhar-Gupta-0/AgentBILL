# Declarations · AgentBill 2.0

Items that only the team could know were confirmed by the team on 16 Dec 2026.

## Models used by the product

| Use                                                                    | Model                                                                                           | Route                                                                                                                                                         | Status                                                                                                                                        |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent investigation in live mode (demo and the 96 hand-answered cases) | `tfy-managed/claude-sonnet-5-5`, temperature 0                                                  | Organizer's TrueFoundry AI gateway (OpenAI-compatible), registered as a custom provider in TrueForge (`MODEL_BASE_URL`, `MODEL_ID`, `MODEL_API_KEY`)          | Verified: every record in qa/live/runs names this model and route                                                                             |
| Agent investigation, 1,040-case stress run                             | `tfy-managed/claude-haiku-4-5-20251001`, temperature 0                                          | Same gateway and TrueForge provider registration                                                                                                              | Verified: every record in qa/live/stress-haiku-4-5 names this model                                                                           |
| Agent investigation, 4,000-case stress run                             | `anthropic/claude-haiku-5-5`, provider-default sampling (`MODEL_PARAMS='{"temperature":null}'`) | Anthropic API through TrueForge's built-in `anthropic` provider (`MODEL_PROVIDER=anthropic`), on the team lead's own Anthropic key, not the organizer gateway | Verified: every record in qa/live/xl-haiku-5-5.jsonl.gz and qa/live/xl-haiku-5-5-retry.jsonl.gz names this model                              |
| Live trials: wide invoices, document intake, dispute pack              | `anthropic/claude-haiku-5-5`, provider-default sampling                                         | Anthropic API through TrueForge's built-in anthropic provider, team lead's own key, not the organizer gateway                                                 | Verified: every record in `qa/live/wide-haiku-5-5*.jsonl.gz`, `qa/docs/runs-haiku-5-5.jsonl.gz` and `qa/live/pack-haiku-5-5` names this model |
| `npm run demo`, `demo:ui`, `e2e`                                       | None. `tests/provider.ts` is a scripted OpenAI-compatible stub                                  | Local loopback                                                                                                                                                | Wiring test only; never presented as model output                                                                                             |

All product inference is routed through TrueForge. No financial figure is produced by a model; amounts come from `src/policy.ts`.

## AI coding tools

| Tool                    | Used for                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code (Anthropic) | All coding assistance, independent QA (blind and stress cases, scorer, reports), README, rubric, brief, slides, script and Q&A drafts, drafting and reproducing the three upstream TrueForge issues (#1764, #1765, #1766), the one-line fix PR #1777 and the error-message fix PR #1779, each reviewed and approved for filing by a team member, and the orchestrator role described in `docs/process/CLAUDE-ULTRA.md` (coordination and review across worker branches) |
| Other assistants        | None. The team lead confirms Claude Code was the only AI coding tool used by any team member                                                                                                                                                                                                                                                                                                                                                                            |

Humans reviewed AI-assisted changes and remain accountable for merges, paid runs and submission. Coding assistants were not used to run competition inference.

## Open-source dependencies (from `package.json`, pinned by `package-lock.json`)

| Package                      | Version | Role                                         |
| ---------------------------- | ------- | -------------------------------------------- |
| `@truefoundry/trueforge`     | 0.189.0 | TrueForge local server / CLI runtime         |
| `@truefoundry/trueforge-sdk` | 0.189.0 | Sessions, turns, events, settings            |
| `@modelcontextprotocol/sdk`  | 1.32.2  | MCP servers for evidence and bank connectors |
| `zod`                        | 4.6.7   | Input and payload validation                 |
| `jsonc-parser`               | 3.3.1   | Duplicate-key and number-literal checks      |
| `typescript` (dev)           | 7.0.2   | Type checking                                |
| `prettier` (dev)             | 3.10.2  | Formatting                                   |
| `@types/node` (dev)          | 26.6.12 | Types                                        |

Runtime: Node.js 24.15+ (24.x) with built-in `node:sqlite` and `node:test`. Licences, read from each installed package's `package.json`: MIT for all of the above except `typescript` (Apache-2.0). Repository licence: MIT, see `LICENSE`.

## Round 1 reuse

The Round 1 submission was **cIAo Forge**, a VS Code coding agent on TrueForge: <https://github.com/ronitpahuja08/ciao-forge>. AgentBill is a different product, built for the finale. This repository starts at commit `1ccb7cf`.

| Carried over from Round 1           | Answer                                                                                                                                                                                                               |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Concept                             | No. Round 1 was a coding assistant (inline edits, diff review in the editor). AgentBill audits commission invoices. The team chose this problem for the finale (team lead's statement).                              |
| Code                                | No. No file is identical. 3 of this repository's 4,280 distinct non-trivial lines also appear in Round 1; all three are generic one-liners (a DOM lookup, a sleep helper, one field of the OpenAI streaming format). |
| Test cases, fixtures, recorded runs | No. The Round 1 repository contains no invoice, commission, ledger or receipt material.                                                                                                                              |
| Documents                           | No.                                                                                                                                                                                                                  |

What the two have in common: the platform (TrueForge and its SDK, MCP SDK 1.32.2) and two working habits, a human decision before any write and a scripted stand-in model for offline tests. Both were written again for this project.

How this was checked: git blob ids of every branch of the Round 1 repository against this repository's tree at `abf6417`; then whitespace-normalised lines of 40 or more characters, leaving out imports, comments, lock files and generated cases.

## Peer and external material

- A team member built a separate prototype of the same product during development (`agentbill-2026-12-15.zip`). [docs/process/handoff/product/AgentBill-Archive-Review.md](../docs/process/handoff/product/AgentBill-Archive-Review.md) records what was taken from it into this code: per-reference evidence explanations, the two-repair limit, safety tests for stale and contradictory evidence, and a scorer that checks several answer sets. It is team work, not outside material.
- That prototype also held eleven further synthetic cases, written by the same team member, separately from the 42 bundled cases. They were checked offline during development. They are **not** in this repository and are **not** counted in any result here, blind or otherwise.
- No outside material was used (confirmed by the team).
- No code or assistance was exchanged with another finalist team (confirmed by the team).

## Data and actions

All inputs are synthetic. No real personal or financial data. The only action is a mock debit recorded in a local SQLite ledger; vendor `COLLECT_DEMO` and destination `MOCK_4821` are fixed synthetic constants.

## Evidence status at time of writing

| Claim                                                                                                                                                                                                                   | Evidence                                                                                                      | Status                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 42/42 known cases, exact incl. citations                                                                                                                                                                                | `npm run score`                                                                                               | Verified offline                                                                                                                                                            |
| 47 / 47 blind cases, exact incl. citations                                                                                                                                                                              | `npm run score -- qa/blind`; answers frozen in `d8cb56d` (46 cases) and `aed463f` (b47) before first run      | Verified offline, and two independent code oracles agree. Written by an AI assistant; on 16 December 2026 the team lead confirmed that team members re-derived them by hand |
| 424 local tests pass                                                                                                                                                                                                    | `npm test`                                                                                                    | Verified                                                                                                                                                                    |
| Scripted-provider end-to-end, 7 of 7 runtime cases                                                                                                                                                                      | `npm run e2e`                                                                                                 | Verified (protocol wiring, not a model)                                                                                                                                     |
| Scripted-provider sessions on 9 blind inputs incl. two simultaneous and three FORMAT rejections, 9 of 9                                                                                                                 | `node qa/live.ts qa/live/fixture-runs`                                                                        | Verified (protocol wiring, not a model)                                                                                                                                     |
| Live: Sonnet 96 of 96 hand-answered cases (78 model sessions); Haiku 1,034 of 1,040 stress cases at first attempt; 257 receipts, 0 written without approval; medians $0.050 and $0.026 per session (TrueForge estimate) | `node qa/live.ts qa/live/runs qa/live/stress-haiku-4-5 qa/live/stress-haiku-4-5-retry` → `qa/reports/live.md` | Verified from recorded sessions                                                                                                                                             |
| Live: wide invoices 402/403 at first attempt (403/403 after rerun), intake 0 ready-but-wrong of 546, dispute pack 59/59 READY letters equal to code                                                                     | `node qa/live-new-features.mjs` → `qa/reports/live-new-features.md`                                           | Verified from recorded sessions                                                                                                                                             |
| 1,040 stress answers agree across three implementations                                                                                                                                                                 | `npm run score -- qa/stress` · `node qa/stress/oracle.mjs qa/stress` · `python qa/stress/third.py`            | Verified                                                                                                                                                                    |
