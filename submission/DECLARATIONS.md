# Declarations · AgentBill 2.0

Items marked **LEAD TO CONFIRM** are not known to the QA worker and must be completed by the human lead before submission. Do not submit with any marker remaining.

## Models used by the product

| Use | Model | Route | Status |
|---|---|---|---|
| Agent investigation in live mode | `tfy-managed/claude-sonnet-5-5`, temperature 0 | Organizer's TrueFoundry AI gateway (OpenAI-compatible), registered as a custom provider in TrueForge (`MODEL_BASE_URL`, `MODEL_ID`, `MODEL_API_KEY`) | Verified: all 14 recorded live runs name this model and route (qa/live/runs) |
| `npm run demo`, `demo:ui`, `e2e` | None. `tests/provider.ts` is a scripted OpenAI-compatible stub | Local loopback | Wiring test only; never presented as model output |

All product inference is routed through TrueForge. No financial figure is produced by a model; amounts come from `src/policy.ts`.

## AI coding tools

| Tool | Used for |
|---|---|
| Claude Code with Claude Opus 5.5 (Anthropic) | All coding assistance, independent QA (blind and stress cases, scorer, reports), README, rubric, brief, slides, script and Q&A drafts, and the orchestrator role described in `CLAUDE-ULTRA.md` (coordination and review across worker branches) |
| Other assistants | None. The team lead confirms Claude Opus 5.5 was the only AI tool used by any team member |

Humans reviewed AI-assisted changes and remain accountable for merges, paid runs and submission. Coding assistants were not used to run competition inference.

## Open-source dependencies (from `package.json`, pinned by `package-lock.json`)

| Package | Version | Role |
|---|---|---|
| `@truefoundry/trueforge` | 0.189.0 | TrueForge local server / CLI runtime |
| `@truefoundry/trueforge-sdk` | 0.189.0 | Sessions, turns, events, settings |
| `@modelcontextprotocol/sdk` | 1.32.2 | MCP servers for evidence and bank connectors |
| `zod` | 4.6.7 | Input and payload validation |
| `jsonc-parser` | 3.3.1 | Duplicate-key and number-literal checks |
| `typescript` (dev) | 7.0.2 | Type checking |
| `prettier` (dev) | 3.10.2 | Formatting |
| `@types/node` (dev) | 26.6.12 | Types |

Runtime: Node.js 24.15+ (24.x) with built-in `node:sqlite` and `node:test`. Licences, read from each installed package's `package.json`: MIT for all of the above except `typescript` (Apache-2.0). Repository licence: MIT, see `LICENSE`.

## Round 1 reuse

**LEAD TO CONFIRM.** State precisely what was carried over from the Round 1 submission (concept, code, fixtures, documents) and what was built for the finale. The repository history shows an initial AgentBill audit build followed by the 2.0 upgrade; the QA worker cannot tell which commits predate the finale.

## Peer and external material

- Eleven externally supplied synthetic cases were checked offline during development. They are **not** in this repository and are **not** counted as blind or as team-authored. Source and permission: **LEAD TO CONFIRM**.
- No code or assistance was exchanged with another finalist team: **LEAD TO CONFIRM**.

## Data and actions

All inputs are synthetic. No real personal or financial data. The only action is a mock debit recorded in a local SQLite ledger; vendor `COLLECT_DEMO` and destination `MOCK_4821` are fixed synthetic constants.

## Evidence status at time of writing

| Claim | Evidence | Status |
|---|---|---|
| 42/42 known cases, exact incl. citations | `npm run score` | Verified offline |
| 47 / 47 blind cases, exact incl. citations | `npm run score -- qa/blind`; answers frozen in `d8cb56d` (46 cases) and `aed463f` (b47) before first run | Verified offline; second-human check **LEAD TO CONFIRM** |
| 178 local tests pass at integration `fc28a73` | `npm test` | Verified |
| Scripted-provider end-to-end, 4 of 4 runtime cases | `npm run e2e` | Verified (protocol wiring, not a model) |
| Scripted-provider sessions on 9 blind inputs incl. two simultaneous and three FORMAT rejections, 9 of 9 | `node qa/live.ts qa/live/fixture-runs` | Verified (protocol wiring, not a model) |
| Scripted-provider end-to-end | `npm run e2e` | See `qa/reports` |
| Live runs correct 14 of 14; median 8 tool calls, 24,081 tokens, $0.058 per case (TrueForge estimate); 0 unsafe writes | `node qa/live.ts qa/live/runs` → `qa/reports/live.md` | Verified from recorded sessions |
