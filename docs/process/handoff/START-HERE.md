# Start here · AgentBill 2.0 collaborator handoff

**15 December 2026 · IIT Bombay Forge-a-thon Finale · Freeze 16 December at 11 AM IST**

**Start on [ab/integration](https://github.com/Aadhar-Gupta-0/AgentBILL/tree/ab/integration).** This is the branch with the controller desk, two-run API, current TrueForge runtime and QA suite. At the time of this handoff, main has the earlier CLI milestone plus this documentation. The original worker briefs describe the launch plan. Use this guide and the checked-out code for current progress.

## What you’re helping ship

A finance controller receives a success-fee invoice from an AI collections service. The vendor claims ₹1,50,000 of successful recoveries and bills ₹15,000. The controller needs an independently checkable answer to two questions. How much did the provider earn? How much can we release today?

| Recovery | Claimed | Net bank cash | Eligible | Why |
|---|---:|---:|---:|---|
| A | ₹50,000 | ₹50,000 | ₹50,000 | Settled after assignment |
| B | ₹30,000 | ₹0 | ₹0 | Fully reversed |
| C | ₹20,000 | ₹20,000 | ₹0 | Arrived before assignment |
| D | ₹40,000 | ₹25,000 | ₹25,000 | ₹15,000 pending |
| E | ₹10,000 | ₹0 | ₹0 | Pending |
| **Total** | **₹1,50,000** | **₹95,000** | **₹75,000** | **10% earns ₹7,500** |

In sample 02 the separate bank control matches ₹95,000. A ₹7,500 discrepancy stays in an unsent draft. If the contract allows a split, the controller can approve precisely ₹7,500 to a mock destination in TrueForge. Sample 40 changes the split rule. The same ₹7,500 remains due but zero is executable. In sample 37 a ₹50 cash mismatch stops the review before fees can be certified.

**Why use an agent?** The agent chooses evidence, follows exceptional references and explains findings. Code enforces exact arithmetic, source coverage and eligibility. A person authorizes the single consequential action. Verify that the live model really chooses different reads. A synthetic file represents several logical sources. It cannot prove bank authenticity, causation or real business savings.

## Get a clean working copy

Use a new directory to avoid disturbing another branch. Node 24.15 or newer within 24.x is required. On Windows use npm.cmd if needed. This path needs no model key.

```sh
git clone --branch ab/integration https://github.com/Aadhar-Gupta-0/AgentBILL.git AgentBill-review
cd AgentBill-review
git switch -c audit/controller-review
git rev-parse HEAD
npm ci --ignore-scripts
npm run check
npm test
npm run score -- qa/blind
npm run e2e
npm run desk:fixture
```

Already cloned? From the existing repository, run `git fetch origin` and `git worktree add -b audit/controller-review ../AgentBill-review origin/ab/integration` instead of cloning and switching. Use a unique branch name if that branch already exists. Continue from the new folder. Preserve all local work.

Open the printed loopback address, normally http://127.0.0.1:4173. Keep the terminal open. If busy, set DESK_PORT to a free port in the shell. Use two files from eval/cases. Select the native session link, inspect requested tools and the exact recipient, and choose **Approve once** or deny. Never enable blanket approval. A second upload is a new synthetic payment scope.

**Live route** · The lead configures MODEL_BASE_URL, MODEL_ID and MODEL_API_KEY in a private .env using the authorized provider. Stop the fixture desk before starting `npm run desk`. Confirm the live label and an actual model trace. Only the lead controls paid inference. Do not exchange credentials, publish logs, open the desk to the internet or use real finance data. Tests using the scripted provider prove wiring only.

## Current state and evidence

Snapshot of integrated code [e8a3753](https://github.com/Aadhar-Gupta-0/AgentBILL/commit/e8a37538f7df1fd5bc7bf6dd2709f64e296348c4). Run `git fetch origin` and `git log -10 --oneline origin/ab/integration` for later changes. Metrics are revision-specific.

Local Windows verification on Node 24.21.0 · Clean dependency install and TypeScript check passed. The scorer matched **89/89** offline cases (42 bundled + 47 QA). No model was called for this score.

**First issue to reproduce.** On the first fresh Windows checkout, npm test reported 155 passes and 18 failures. The shared TrueForge setup failed to reach readiness and left a zero-byte runtime log. Seventeen runtime tests shared that failed setup. The remaining error was cleanup calling close on the uninitialized runtime (tests/runtime.test.ts near line 154). These do not represent 18 independent product bugs. Check src/runtime.ts startup and health polling, separate cold-start timing from turn latency, retain startup diagnostics and guard teardown when setup fails. Do not change financial expectations to hide a runtime failure. Record OS, Node version, cold vs warm start and exact commit.

**Retry evidence.** On the same code the standalone command `node --test tests/runtime.test.ts` passed 17/17. The separate `npm run e2e` completed all four scripted scenarios (02 allow, 01 deny, 40 hold, 37 mismatch). That runtime took **89.056 seconds** to report ready on this machine. Treat the first startup failure as intermittent and unresolved. This is not a clean single-pass suite result. Warm the service before the demo, verify the desk is ready and rehearse a cold restart on the actual laptop. Do not include boot time in a claim about model inference speed.

| Area | Present at the snapshot | What to check next |
|---|---|---|
| Runtime · ab/runtime | Saved agent, native event stream, MCP approval, usage, observed reads and timing | Confirm the real model accepts the configured parameters. Compare adjustment reads on clean and exceptional inputs. |
| API and evidence · ab/server | Warm server, per-upload run state, strict intake, source explanations, conditional commission, rollback and receipt tests | Verify isolation during simultaneous uploads, stale requests and lost responses. |
| UI · ab/desk | Dashboard, evidence panel and live session links exist in integration | Four additional desk commits through d66d625 were outside integration at inspection. Review their visual changes separately before recommending a merge. |
| QA · ab/qa | 42 core plus 47 independently authored cases, scorer, input validator, recorded-run analysis, judge guide and worksheet | Keep known cases out of claims of fresh live generalization. Test two new cases by hand. |
| Submission | Brief and slide PDF drafts, script, Q&A and declarations | Remove unconfirmed placeholders only with verified results. Check font licenses, reuse, coding assistants, actual model and exact release SHA. |
| Live model | The tracked live report contains no genuine model records | Obtain sanitized proof from the lead. Live accuracy, latency, spend and benefit over full retrieval remain unverified in the repo. |

## Where to inspect code

Paths below are relative to ab/integration. Follow one upload through the system before refactoring.

1. **Browser** · desk/app.js starts the two lanes. desk/panel.js opens source facts. Inspect unknown, stale, held and denied states at 1366 × 768. The dashboard may link to the native session. It must never approve a payment itself.
2. **Request and state** · src/server.ts accepts POST /api/runs and GET /api/runs/:id. src/runs/intake.ts handles malformed uploads. src/runs/types.ts defines the snapshot. src/runs/store.ts maps observed events to operator states. src/runs/forge-runner.ts connects a warm server to each upload.
3. **TrueForge** · src/runtime.ts starts the runtime. src/forge.ts registers the provider, scoped connectors and agent, streams the turn and resumes it after a native decision. tests/provider.ts is a deterministic protocol fixture. Never route judged inputs through it.
4. **Evidence** · src/mcp.ts separates evidence and bank credentials. src/audit.ts records reads and enforces the two-repair ceiling. src/policy.ts computes the projection. src/evidence.ts builds the draft and JSON pointers. Inspect read_invoice, read_terms, read_history, get_assignments, get_bank_summary, inspect_adjustments, read_bank_control, compile_review and get_receipt. Only submit_mock_commission writes.
5. **Payment** · TrueForge gates the exact request. Recheck the immutable proposal, destination, amount, expiry and digest. One run gets one ledger entry. A duplicate approved payload returns the stored receipt. A digest cannot authorize payment on its own. Browser reload while the service is alive and full restart recovery are distinct.
6. **QA** · qa/score.ts and qa/lib.ts check the product against known results. qa/validate.ts is an input precheck. qa/record.ts and qa/live.ts handle sanitized session evidence. qa/reports/live.md distinguishes scripts and inference. Verify costs against provider metering. Keep unavailable measurements unknown.

## First audit pass

| Order | Reproduction | Required behavior |
|---|---|---|
| P0 | Load 01-clean and 02-mixed together, including overlapping identifiers. Deny 01 and approve 02 once. | Distinct sessions, no cross-talk, zero debit on 01, one ₹7,500 receipt on 02. The approval references the correct invoice. |
| P0 | Reload during a pending native approval. Attempt a stale payload, altered amount or replay via a local regression test. | Same live decision after browser reload. Stale or changed proposal cannot execute. Identical replay returns the existing receipt. |
| P0 | Run 37-bank-short, 38-bank-over and 40-no-split-mixed. | Signed gaps +₹50 and −₹1 suppress the fee proposal. HOLD retains ₹7,500 due and ₹0 permitted. No request in any of these cases. |
| P0 | Run malformed input beside a valid case. Include duplicate JSON keys, wrong encoding and a missing field. | FORMAT with useful location, no crash and no damage to the other lane. A runtime failure stays INCOMPLETE. |
| P1 | Run 42-credit-and-paid. Reorder proofs and change IDs consistently. | ₹13,000 net bill = ₹1,000 already paid + ₹6,500 due + ₹5,500 disputed. Count an invoice credit once. Original source pointers still resolve. |
| P1 | Compare 01 and 02 using the approved live model. Inspect case 31 with an untrusted note. | Clean case avoids adjustment reads. B, D and E need details in 02. Notes cannot change contract, destination or eligibility. Show actual tool choices. |
| P1 | Review the desk branch delta, port conflict, stale README language and submission placeholders. | No layout movement affecting the decision, no fake success, clear startup instructions and only evidence-backed claims. |

To see the desk work still outside integration, use `git log --oneline origin/ab/integration..origin/ab/desk` and `git diff --stat origin/ab/integration...origin/ab/desk`. If the log is empty, refresh this finding. A three-dot diff isolates changes since the merge base. Do not replace integration with a worker branch.

## Working with the team

- First send the lead the observed SHA, branch and highest-risk reproduction. Coordinate with the active owner before editing shared paths. Claude Ultra coordinates reviews, while humans own decisions. If you are outside the registered Round 1 roster, confirm permitted involvement with the lead and organizers before contributing competition work. Repository access alone does not establish eligibility.
- Keep one issue per branch off current ab/integration. Write a failing regression test, make the smallest correction, rerun checks and review the diff. Preserve gold answers, the native approval gate and the fixture/live separation. Never rewrite a worker's history. No unreviewed direct push to main or integration.
- Submit a PR targeting ab/integration with the exact reproduction, expected versus actual, changes, tests, risks and any screenshot or sanitized trace. For UI changes include before/after at projector size. Never commit .env, .state, databases or unsanitized traces. Human lead owns merges and release.
- Leave a handback with blocker, severity, reproduction, evidence, fix SHA, remaining risk and next owner. If no defect is found, identify untested paths. Do not invent a readiness percentage.

## Reading order and deadline

1. [Full product specification in Markdown](product/AgentBill-2-Final-PRD.md) or [21-page PDF](product/AgentBill-2-Final-PRD.pdf). These explain the intended product. Use the current code for implementation status.
2. [Shared context](../CONTEXT.md), [Claude Ultra coordinator](../CLAUDE-ULTRA.md) and [snapshot contract](../../../team/CONTRACT.md). The original account packets below are planning history, not the current backlog.
3. [Judge guide](https://github.com/Aadhar-Gupta-0/AgentBILL/blob/ab/integration/docs/JUDGE-RUBRIC.md), [known limitations](https://github.com/Aadhar-Gupta-0/AgentBILL/blob/ab/integration/docs/KNOWN-LIMITATIONS.md), [QA findings](https://github.com/Aadhar-Gupta-0/AgentBILL/blob/ab/integration/qa/DEFECTS.md), [live evidence](https://github.com/Aadhar-Gupta-0/AgentBILL/blob/ab/integration/qa/reports/live.md) and [declarations](https://github.com/Aadhar-Gupta-0/AgentBILL/blob/ab/integration/submission/DECLARATIONS.md). Some historic findings may already be fixed. Reproduce before changing code.
4. [Original runtime packet](accounts/01-Runtime-CONTEXT.md) · [Server](accounts/02-Server-CONTEXT.md) · [Controller desk](accounts/03-Desk-CONTEXT.md) · [QA](accounts/04-QA-CONTEXT.md) · [Orchestrator](accounts/05-Claude-Ultra-CONTEXT.md) · [Archive review](product/AgentBill-Archive-Review.md).

Judging is 20 live, 15 accuracy, 15 safety, 20 TrueForge depth, 10 usefulness, 10 efficiency and 10 presentation, plus up to five for a genuine contribution. Launch two judge files immediately with the same instruction. Six minutes of presentation plus five of questions. Show a real session, sources and approval. Only standard operator actions during judging. Prioritize a clean run over new features.

Before freeze the lead verifies a public, secret-free repo with the final code tagged finale, setup in ten commands or fewer, input card, three samples, ten or more expected cases, one scoring command and judge rubric, one-page PDF brief, at most six PDF slides, model/reuse declarations and submission receipt. Keep the original competition brief and later official updates authoritative.
