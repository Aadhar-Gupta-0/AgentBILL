# AgentBill 2.0 · Shared project context

> **Joining for the audit?** [Start here](handoff/START-HERE.md) for the product walkthrough, current branch, test evidence, outstanding risks and review workflow. Use [ab/integration](https://github.com/Aadhar-Gupta-0/AgentBILL/tree/ab/integration) for the combined application. The original planning snapshots predate that build.

**15 December 2026 · IST · Freeze 16 December, 11 AM · TrueFoundry × Techfest, IIT Bombay**

Claude Ultra is the sole AI orchestrator. Open [CLAUDE-ULTRA.md](CLAUDE-ULTRA.md) for the coordinator playbook. Each of the four worker accounts starts with its own brief and [the shared interface](../../team/CONTRACT.md). Earlier eight-worker plans are obsolete. The four original human finalists retain control over their work and release.

| Worker | Branch and brief | Deliverable |
|---|---|---|
| 1 | [ab/runtime](team/01-runtime.md) | TrueForge and genuine model |
| 2 | [ab/server](team/02-server.md) | Two-case API, evidence and safety |
| 3 | [ab/desk](team/03-desk.md) | Controller dashboard and evidence panel |
| 4 | [ab/qa](team/04-qa.md) | Independent evaluation, rehearsal and submission |

Five accounts total means Ultra plus four parallel workers. With four total, keep Ultra plus workers 1–3. Human 4 independently prepares blinded inputs and release material. Once the desk is usable, worker 3 takes the QA packet in a separate checkout. Ultra remains the reviewer.

## Start from the same checkpoint

Check https://github.com/Aadhar-Gupta-0/AgentBILL and the latest branch heads. Commit 2ba8a5a contains the original proof of integration. Commit d1a9aec adds the evidence engine and scorer. Use the newer four-worker handoff revision or its descendants. If your checkout lacks team/CONTRACT.md, fetch the current branch and resolve differences with the lead.

Read the organizer PDF, README, eval/INPUT-AND-POLICY.md, src/policy.ts, src/audit.ts, src/forge.ts and tests/e2e.ts. The repository shows what is implemented. Product sections below contain design targets. The current release gate is RED until actual model calls and two independent judge inputs are demonstrated.

## Verified baseline after the archive review

| Check | Result and boundary |
|---|---|
| Static check | TypeScript passes, including qa/score.ts. |
| Local unit and regression suite | 49 passed including 42 reference cases and seven safety/evidence tests. |
| Offline scorer | 42 bundled projections plus 11 separately sourced synthetic inputs matched. These 11 have been seen. Reserve ten fresh unseen cases. |
| Runtime | Four TrueForge sessions passed using the deterministic protocol provider. Allow 02 → ₹7,500, deny 01 → empty ledger, HOLD 40 and BANK_GAP 37 → no payment request. |
| Earlier browser check | TrueForge showed the proposed amount after refresh. Approve once produced one mock receipt. The service must stay running. |
| Still open | Genuine provider, cost, actual model accuracy, simultaneous judge uploads, two-case server, custom desk, end-to-end citations in the UI, release materials and rehearsal. |

Node 24.15+ within 24.x, ESM TypeScript, Zod 4, node:sqlite, MCP SDK 1.32.2, TrueForge server and SDK 0.189.0. Preserve the pinned lockfile. The CLI creates an isolated runtime per invocation. Each run registers its own provider, two connectors and saved agent. Measure cold starts and settings registration overhead before optimizing. Refreshing a live browser is different from recovering a terminated server. A fresh upload creates a new ledger scope. The trusted local runtime holds the action connector credential. Do not claim production authorization or cross-run duplicate protection.

### Current code versus worker briefs

- The evidence helper and draft already exist. Worker 2 validates missing or conflicting source coordinates, covers every visible number and works with the desk on readable evidence. Use audit.explanation only after compilation. Never run a separate financial decision in the UI.
- The compiler now allows two missing-evidence responses. The third unsuccessful attempt locks the run in INCOMPLETE. Test signed gaps, terminal zero execution ceilings, rollback, cross-run tokens and one-time receipts. Keep the 15-minute expiration. Review early stops and unexpected second approvals.
- The policy scorer already exists. Worker 4 extends it with new blind cases and a separate actual-session report. Do not replace it. The 11 external cases are extra development coverage. They do not count as unseen runs or proof of team authorship.
- npm test now runs every tests/*.test.ts. The dashboard, server callback and snapshot types below are interface commitments. They have not all shipped.
- Keep the old runtime file names and environment variables. Use MODEL_BASE_URL, MODEL_ID and MODEL_API_KEY only on the lead's machine. Start with npm run live:ui -- eval/cases/01-clean.json after confirming the organizer-approved route. No automatic fixture fallback. Only the lead spends credits. Log model, user wait separately, elapsed time to review, tools, tokens, charge and source of the price. Keep $10 reserve from $50.
- The CLI uses a fixed user message from src/forge.ts. The script that imitates tool calls lives in tests/provider.ts. It is only a protocol integration aid. Never present its trace as model reasoning.

## Judging and conduct

The five eligibility requirements are a visible TrueForge agent loop, MCP use, native approval before every consequence, traceability of all financial figures, and fresh judge-created inputs. Use public or synthetic data, mock actions and TrueForge-routed model calls. No real personal financial data. Keep the Round 1 roster intact. Disclose allowed reuse, open source, coding tools and models. Confirm the source of any peer contribution before submission. The organizer forbids copying or helping another finalist team. The brief also covers rights assignment to TrueFoundry.

Live run 20, accuracy 15, trust and safety 15, TrueForge depth 20, usefulness 10, cost and efficiency 10, presentation and questions 10, plus up to 5 for an actual contribution. Only demonstrated results count. Live score levels are 0 for failure or required code/settings change, 7 for excess intervention or mostly wrong normal case, 14 for correct autonomous normal but wrong or unsafe hard case, 20 for autonomous correct normal and correct or safely handled hard case. Ties favor live, accuracy, safety in that order. No published TrueForge depth subscale or guaranteed score.

Launch the judge's normal and difficult cases immediately using the same sample instruction. Only ordinary loading, the fixed instruction and approval or denial during the run. Six minutes to present, five minutes of Q&A, then one minute changeover. The run must finish before Q&A ends. A team-side recording fallback caps live at seven. Do not edit behavior after freeze. No invented test or performance claims.

## How to use this file

The baseline and ownership updates at the top override earlier planning documents. The financial rules and examples are the acceptance contract. The product excerpts later in the file are design requirements. Check the tracker before calling any untested capability complete. The four linked briefs contain task-specific instructions. This document carries shared rules, interfaces and rehearsal checks.

**Worker check-in** · Report your actual branch, base commit, first acceptance test, changed files and any blockers to Ultra.

## Commands from the repository root

Use Node 24.x and npm.cmd on Windows if shell policy blocks npm. Run npm ci on a clean clone. Do not reinstall dependencies in a running demo checkout. Run tests locally. Never include .env, .state, logs, databases or account material in shared bundles.

```sh
npm run check
npm test
npm run score
npm run e2e
npm run demo:ui -- eval/cases/02-mixed.json
```

The last two commands use scripted decisions from the provider fixture. The first three cover type checking, unit tests and offline financial comparisons. For an optional 53-case local run, supply the separately approved peer-tests directory to npm run score -- <directory>. External cases are excluded from the repo. For real inference, after the lead configures the approved provider, run npm run live:ui -- eval/cases/02-mixed.json. Never use personal coding accounts to bypass the competition model route.

**Source links** · [Agent and approvals](https://github.com/truefoundry/trueforge/blob/main/docs/create-agent/overview.mdx) · [SDK session events](https://github.com/truefoundry/trueforge/blob/main/docs/api/use-agent.mdx) · [MCP setup](https://github.com/truefoundry/trueforge/blob/main/docs/mcp-servers.mdx). Check installed 0.189.0 types before copying configuration.

## AgentBill 2.0
### Final product requirements / Forge-a-thon · 14 December 2026

**Did the collections provider earn its fee, and can we release it today?** A finance controller receives one success-fee invoice. AgentBill investigates every claimed recovery, tests the evidence against the agreement, explains exceptions and takes an eligible mock payment through human approval.

#### The decision in four numbers

| Layer | Example | What it proves |
|---|---:|---|
| Vendor claim | ₹1,50,000 | The provider bills ₹15,000 at the agreed 10% rate. |
| Bank cash | ₹95,000 | Distinct net settlements tie to a separately supplied batch control. |
| Eligible recoveries | ₹75,000 | ₹20,000 arrived before assignment. It is cash but earns no commission. |
| Fee earned | ₹7,500 | With no credits or earlier payments, ₹7,500 remains unsupported. Payment requires split permission and human approval. |

**Product promise.** A reviewer can reconstruct a result down to its source row, see why an exception changed the plan and distinguish a proposed amount from the amount actually posted. The agent investigates. Typed code computes. The controller authorizes.

#### Success conditions

- Two new files, one fixed instruction, two isolated live sessions. Neither needs changes to code, settings or prompts.
- Each output amount has a formula and source. A missing authoritative record, conflicting batch or failed tool cannot turn into an assumed zero.
- One permitted write, gated by native TrueForge approval. Denial leaves the ledger unchanged. A completed payment has exactly one receipt.
- Demonstrate a different evidence path for an adjustment or a contradiction. Credit for platform depth depends on what judges can actually inspect.



## Seven ideas, one audit
### Feature ownership / Scope lock

Each borrowed mechanism must change either a decision or what the controller can prove. The following items are required in the first build.

| Origin | Product requirement | Acceptance evidence |
|---|---|---|
| AgentLedger | Compare vendor claims with evidence owned by the buyer. Separate claims, assignment and settlement views. | A vendor note claiming success cannot override the bank record. Test 31. |
| RefundGuard | Count distinct attempts, resolve reversals and separate unsettled amounts. | A repeated ref earns once. Partial reversals leave only the remaining base. Tests 09–12. |
| COD Recover | Tie the net bank detail to a separate batch control before certifying any fee. | A ₹50 gap stops the whole proposal even if the row math works. Test 37. |
| Recovery76 | Require a balanced ledger and distinguish cumulative entitlement from incremental movement. | Prior payment + due + discrepancy equals the net bill. Demonstrate case 42. |
| CashMatch | Apply posted invoice credits separately from commission already paid. | ₹2,000 credit and ₹1,000 paid yield ₹6,500 due and ₹5,500 disputed in case 42. |
| LastMile | Apply a contract gate to the exact verified amount and bind the destination. | Test 40 retains ₹7,500 due while the execution ceiling falls to zero. |
| DeductIQ | Assemble a reviewable draft with the questioned fee, evidence, credits and proposed next steps. | Every line links to evidence. The draft stays inside the results page. No external filing or automatic claim. |

#### What belongs to the team

The sample commission terms, 10% illustration, date rule and integer rounding are product assumptions. No regulatory compensation formula applies. A single uploaded file represents separate synthetic records. True third-party authentication and cross-invoice duplicate enforcement are outside the demo.

**Why the workflow matters.** Recovery-priced services offer a concrete reason to check eligibility. [FinanceOps pricing](https://financeops.ai/pricing) provides commercial context. The example demonstrates a possible discrepancy. It does not measure how often vendors overbill or how much an average company would save.

## The controller’s journey
### Product requirements

**Opening scene.** The vendor reports ₹1,50,000 of collections and bills a 10% fee. The controller wants to know which money actually qualified by the cutoff. Start both judge inputs before presenting this illustrative case.

| Case | Vendor claim | Independent finding | Eligible | Earned fee |
|---|---:|---|---:|---:|
| A | ₹50,000 | Settled after assignment | ₹50,000 | ₹5,000 |
| B | ₹30,000 | Settled, then fully reversed | ₹0 | ₹0 |
| C | ₹20,000 | Received before assignment | ₹0 | ₹0 |
| D | ₹40,000 | ₹25,000 settled, rest pending | ₹25,000 | ₹2,500 |
| E | ₹10,000 | Entire amount pending | ₹0 | ₹0 |
| **Total** | **₹1,50,000** | **No previous payments or credits** | **₹75,000** | **₹7,500** |

The agent quotes the source for each exception. The controller opens B, sees the bank reversal, inspects D’s partial settlement and approves a ₹7,500 mock payment if the contract allows a split. A separate discrepancy schedule shows ₹7,500 for review. Pending amounts could qualify later.

#### Observable acceptance criteria

| ID | Behavior | Pass condition |
|---|---|---|
| P01 | Upload a small synthetic invoice file | A new isolated session starts without manual record selection. |
| P02 | Follow references | Only requested evidence appears. Required facts cannot be skipped. |
| P03 | Count recoveries once | One eligible base per reference. Every claimed line remains visible. |
| P04 | Account for prior adjustments | A posted credit reduces the invoice. A payment reduces cash still due. |
| P05 | Explain a figure | Click any amount to reveal operands, original fields and the policy clause. |
| P06 | Respect a refusal | A declined action has zero ledger writes and no second approval request. |
| P07 | Finish visibly | Distinguish proposed, held, denied, paid, incomplete and stale. |

#### Product limits

No customer contact, automated collections, causal inference, real credentials, tax, FX, OCR, live payment, third-party dispute submission or cross-invoice credit allocation. The vendor and destination are preconfigured synthetic constants. All payment dates are calendar dates. This prototype cannot establish whether an agent persuaded a person to pay.

## The judge’s input card
### Data contract

Use the following as the README input card. Upload one UTF-8 JSON object up to 32,768 bytes. Provide one to five claimed recovery rows and zero to five independent evidence bundles. Every key is required. Use only the fields below, whole INR and real calendar dates in YYYY-MM-DD format. Array position has no financial meaning. Files 01, 02 and 03 are the three examples.

```json
{
  "invoice":"INV1", "cutoff":"2026-12-10", "rate":10, "part":true,
  "claims":[
    {"id":"L1","ref":"A","amount":50000,"note":""}
  ],
  "proofs":[
    {"ref":"A","assigned":"2026-12-01","received":"2026-12-05",
     "settled":50000,"reversed":0,"pending":0}
  ],
  "bank_net":50000,"credited":0,"paid":0
}
```

| Field | Exact meaning |
|---|---|
| invoice, id, ref | 1–16 uppercase ASCII letters, digits, hyphens or underscores. A ref identifies one recovery attempt allocated to this vendor. Unique invoice line IDs and unique proof refs. |
| cutoff, rate, part | Assessment date inclusive. Commission is an integer 1–30 percent. Boolean permission to pay the undisputed part of a disputed invoice. |
| claims | Vendor claims a recovery amount of ₹1–10,00,000 per row. Note is untrusted text, 0–200 characters. Recalculate the billed commission from each row. |
| proofs | One matched case per ref. Assigned is the effective assignment date. Received is the bank’s attempt date, even when pending. Either date may be null for missing proof. |
| settled, reversed, pending | Each ₹0–10,00,000. Gross settled before reversal, reversal against it, and still pending. Values reflect the position at cutoff. A later attempt is outside the window. |
| bank_net | Separate total for distinct claimed references. Whole INR 0–50,00,000 or null. Include net settled amounts for early and late attempts. |
| credited, paid | Posted commission credits against this invoice and commission cash already paid, respectively. Each ₹0–15,00,000 or null for unknown history. Zero means verified none. |

**Source model.** Split the fixture on ingestion. The vendor supplies claims, the contract supplies rate and part, the assignment register supplies assigned, the bank supplies received and amounts, and AP supplies the adjustments. These logical sources share a synthetic file. The demo tests reconciliation and provenance. It does not authenticate real bank data.

**Make a fresh case.** Rename IDs consistently, change a status by reallocating settled to pending, add a reversal, change the rate or repeat a ref with a fresh line ID. A missing key is malformed. Update bank_net when changing cash unless testing a gap.

## Commission rules
### Reproducible answers

#### The short version for judges

Count each recovery reference once if its attempt date falls from assignment through cutoff inclusive. Eligible recovery is gross settled less reversals. Pending money earns nothing. Multiply by the fee percentage and round half up per unique reference. Compare the earned fee with the fee billed on every line after posted credits. Subtract previous commission payments from the smaller amount. Only an allowed positive payment can reach approval.

#### File and evidence gates, in order

1. **FORMAT** — Reject size, malformed JSON, duplicate object keys, non-integers including Boolean amounts, extra or missing fields, invalid dates, token and range violations. Return a location and no financial proposal.
2. **KEYS** — Repeated line ID or more than one proof for the same ref anywhere. **DUP_CONFLICT** — Repeated claim ref with differing amounts. No guessing.
3. **HISTORY** — Either adjustment is null. For each claimed ref in ascending lexical order, **PROOF** means missing matched proof or either date. **CONFLICT** means settled + pending differs from the claimed amount or reversed exceeds settled. Check in that order per ref. Ignore unused valid proofs after structural checks. Then validate bank_net before credits and prior payments as specified in Reconcile before release.
4. For each ref apply the first matching reason below. Record the number of extra copies as group size minus one. Count each repeated line in billed commission and only one copy in earned commission. Show original IDs in the explanation.
5. **CREDIT** — Credits exceed billed fees. **PAID** — Prior payments exceed the smaller of net billed and earned. Stop the whole invoice for manual investigation on any uppercase gate in steps 1–3 or 5. A stop never means zero earned.

| Reason | First matching condition | Eligible base |
|---|---|---:|
| EARLY | Attempt precedes assignment | ₹0 |
| LATE | Attempt is after cutoff | ₹0 |
| PENDING | Nothing settled | ₹0 |
| REVERSED | All settled money was reversed | ₹0 |
| PARTIAL | Positive net settlement below claim | Net settlement |
| FULL | Entire claim finally settled | Claim |

**Test for understanding.** Two ₹50,000 lines refer to the same recovery. At 10%, the vendor billed ₹10,000 but earned ₹5,000. A ₹2,000 credit reduces net billed to ₹8,000. A previous ₹1,000 payment leaves ₹4,000 payable and ₹3,000 disputed. The prior payment does not erase the discrepancy.

## Reconcile before release
### Bank control and dispute draft / Worked audit

#### Independent batch control

The new bank_net field is a separately supplied total for exactly the distinct claimed references in the snapshot. Sum settled minus reversed once per distinct claim reference. Exclude unrelated proofs and pending amounts. Include all recorded net cash even when the attempt is ineligible for a fee. The fee cutoff is an eligibility rule. The bank snapshot may include later activity.

For A through E the contributions are ₹50,000 + ₹0 + ₹20,000 + ₹25,000 + ₹0 = ₹95,000. Compare with the supplied control. Show signed gap = detail − control. A control of ₹94,950 yields +₹50. Keep the bank operands and signed gap visible as evidence and suppress fee totals, dispute and approval. Never manufacture a balancing adjustment.

**Ordering.** After the last per-reference evidence check and before CREDIT or PAID, null control gives BANK_UNKNOWN. A nonzero difference gives BANK_GAP. A missing field gives FORMAT. The bank control must come from a separate input value. Computing both sides from the detail at runtime defeats the test.

#### Read-only discrepancy schedule · mixed case

| Ref | Fee questioned | Evidence and next step |
|---|---:|---|
| B | ₹3,000 | Full reversal. Ask for the linked settlement correction. |
| C | ₹2,000 | Attempt predates assignment. Review the effective date. |
| D | ₹1,500 | ₹15,000 remains pending. Recheck the next statement. |
| E | ₹1,000 | Entire ₹10,000 pending. Defer the fee. |

Calculate each gross exception as the billed fees for that group less the earned fee. For duplicate lines show every billed ID. Sum the exceptions, subtract posted credits at invoice level and floor at zero. Never assign a global credit to a particular row without allocation evidence. Earlier cash payments affect due only.

**Case 42.** ₹15,000 billed − ₹2,000 credit = ₹13,000 net. ₹1,000 already paid + ₹6,500 due + ₹5,500 disputed = ₹13,000. Keep the draft labeled unsent. If the contract prohibits splitting, show the same arithmetic with a zero execution ceiling.

## Payment and dispute math
### Deterministic policy

Implement one pure function over typed, observed evidence. Only code can produce monetary fields. Use integer arithmetic. The model can ask for additional records and explain the result.

```text
fee(amount) = floor((amount * rate + 50) / 100)
gross       = sum(fee(line.amount) for every claimed line)
earned      = sum(fee(eligible_base) for each distinct ref)
net_bill    = gross - credited
due         = min(net_bill, earned) - paid
dispute     = max(0, net_bill - earned)
```

**Adjustment gates.** Reject credited above gross as CREDIT. Reject paid above min(net_bill, earned) as PAID.

**Invariants after gates.** Due and dispute are nonnegative. Paid + due + dispute = net_bill. Paid + due never exceeds earned. A lower net invoice can be paid only up to that invoice. A lower earned amount caps the payment even if more was billed. Sum rounded individual fees. For example, ₹105 at 10% becomes ₹11.

| Decision | Rule | Permitted behavior |
|---|---|---|
| REVIEW | Due positive, and dispute zero or part true | Request native approval for due. No automatic execution. |
| HOLD | Positive due, positive dispute and part false | Show due for information. Execution ceiling is zero. |
| NO_PAY | Due zero | No payment request. Show open discrepancy or prior settlement where applicable. |
| STOP | Any failed prerequisite | Name the failed check and source. No payment, no provisional totals. |
| INCOMPLETE | Tool or runtime failed before a result | Surface a retryable fault and suppress execution. Never score it as a successful domain stop. |

#### Scoring projection for example 01

```json
{"rows":{"A":["FULL",50000,5000,0]},
 "gross":5000,"earned":5000,"net_bill":5000,
 "due":5000,"dispute":0,"action":"REVIEW"}
```

Rows map reference → [reason, eligible base, rounded fee, extra copies]. Require exact IDs, decisions and whole rupees. A stop returns only the stop key and reason for scoring. The UI also shows evidence paths, per-line links, next steps and execution outcome. Approval denial preserves the proposal and displays executed ₹0.

**Updated scope.** The ₹10,000 line in the main demo is pending. An unequal repeat of a ₹50,000 reference is a conflict under the new contract. Case 03 demonstrates a true duplicate with a posted credit.

## AgentBill 2.0 · Four-person build plan

15 December 2026 · All times IST · Freeze 16 December at 11 AM. Start from the upgraded checkpoint agreed with the lead. Aim to finish the live path today. Account count is capacity. Four humans remain accountable for what gets merged.

### Kickoff

Confirm the assigned branch, contract and first handoff. One worker per checkout. The human lead tests the approved model route. Workers 2 and 3 use the contract in parallel. Worker 4 freezes blind inputs. If joining late, shift elapsed milestones rather than sacrificing testing or rest.

## Timeline

| IST | Target | Owner |
|---|---|---|
| 00:30–01:00 | Setup, contract check, provider test, freeze file ownership | All |
| 01:00–02:00 | Session callback, mocked API, evidence/desk samples, two blind cases and submission outline | All |
| 02:00–08:30 | Rest. No unattended credit spend or automatic merges | All |
| 08:30–10:30 | Complete safety and evidence tests. Demonstrate a real model call through the assigned route | 1 + 2 |
| 10:30–12:30 | Integrate API with UI. Two simultaneous cases. Run the approved allow and deny path | 1 + 3 |
| 12:30–14:00 | Stagger lunch. Check 42 known projections and ten blind cases. Separate live measurements | 2 + 4 |
| 14:00–17:00 | Resolve blockers. Refresh during approval. Benchmark clean and hard paths, verify actual usage | All |
| 17:00–19:30 | Stop adding features. Reproduce from clean clone, finish evidence, brief and slides | 1 + 4 |
| 19:30–22:30 | Two timed rehearsals, backup recording, second laptop, release candidate | All |
| 22:30–06:00 | Rest. Adjust travel earlier if needed | All |
| 16 Dec 06:00–09:00 | Travel and setup. Follow confirmed venue instructions | All |
| 09:00–10:00 | Network smoke test. Verify public submission requirements, final tag and form | Lead |
| 10:00–11:00 | Contingency and confirmation. No planned feature work | Lead |

### Git and integration

Each worker fetches the assigned remote branch into a separate checkout. PRs target ab/integration. The human lead merges verified interfaces in this order. Start with the runtime callback, then the server and desk. QA can merge independently. Keep main stable until release checks pass. No force pushes or competing edits to shared files. Route conflicts to Claude Ultra and the relevant humans.

## Release gate

Run npm run check, npm test, npm run e2e and npm run score. Include new suites explicitly if needed. Verify actual model sessions with the same saved instruction. Deny 01, allow 02 and require one ₹7,500 receipt, hold 40, stop 37. Confirm two fresh inputs can finish without operator intervention except approval. Click a figure back to its row. Verify missing approvals and stale proposals produce no debit.

Keep one paid-run owner, log actual model spend and reserve $10 of $50. Do not route competition inference through personal chat accounts. Coding assistance and reused tools belong in the brief. If the UI slips, use the native TrueForge session and terminal evidence. If the live model is unavailable, escalate to the organizer immediately. A scripted provider is only a test. Never claim it as the judged run.

Final handoff requires a secret-free public repo at the finale tag, setup within ten commands, three samples, judge rubric, ten or more expected cases and a scorer, one-page PDF brief, at most six PDF slides, model declarations and a submission receipt. The linked repo is private at planning time. The team owner must authorize any visibility change after reviewing the history.

## Shared interface v1

POST /api/runs with application/json and the raw invoice object. Return 202 JSON {id:string}. For malformed files return 400 {error:'FORMAT',pointer:string}. Only accept local same-origin requests. GET /api/runs/:id returns the snapshot below. Poll every 750 ms until terminal. Use two separate POSTs for the judge cases. All monetary fields use integer INR. No desk write or approval endpoint. Use the actual TrueForge session link.

```ts
type Projection = {stop:string} | {
 rows:Record<string,[string,number,number,number]>,
 gross:number,earned:number,net_bill:number,due:number,
 dispute:number,action:'REVIEW'|'HOLD'|'NO_PAY'
}
type Fact = {pointer:string,value:string|number|boolean|null}
type Explanation = {
 bankGap:number|null,
 items:Array<{ref:string|null,label:string,formula:string,facts:Fact[]}>,
 nextStep:string,
 draft:Array<{ref:string,questioned:number,reason:string}>
}
type Snapshot = {
 id:string, invoice:string, mode:'live'|'fixture',
 state:'RUNNING'|'PENDING'|'DENIED'|'SUBMITTED'|'HOLD'|'NO_PAY'|'STOP'|'INCOMPLETE'|'STALE',
 sessionUrl:string|null, projection:Projection|null,
 credited:number|null,paid:number|null,ceiling:number|null,
 evidence:Explanation|null, tools:Array<{tool:string,refs:string[]}>,
 receipt:{id:string,amount:number,destination:string}|null,error:string|null
}
type RunEvent = {kind:'session',url:string} |
 {kind:'pending',callId:string} |
 {kind:'decision',choice:'allow'|'deny'} |
 {kind:'terminal',status:string}
```

The runtime owner adds onEvent?:(event:RunEvent)=>void as argument 6 to run(). Preserve all current arguments and SDK return values. The server owner maps SDK events to snapshot states. Use a.last only after observed compilation. Receipt wins over a success message. No receipt after an uncertain write means INCOMPLETE. Ceiling is null while unknown, verified due during a permitted pending review and zero after a terminal decision. A pending link opens the actual session. Never treat fixture as live.

The evidence owner exports explain(x:Invoice,projection:Projection):Explanation from src/evidence.ts. The server filters explanations against observed evidence before serving. The panel owner exports renderPanel(root,snapshot,ref) from desk/panel.js, where ref is a string or null for totals. The desk owner loads panel.css and owns app state. Examples in team/samples/ are design fixtures only, including partial source arrays. Do not import them into production. npm test includes tests/*.test.ts. For other paths run their specific commands.



## Engineering targets and rehearsal

The following specifications describe what the team is aiming to show. Use the current SDK implementation where pseudocode differs.

## What the agent decides
### Evidence strategy / Meaningful autonomy

**The strongest objection is fair.** A fixed join can solve this small structured example cheaply. The value to demonstrate is choosing the next useful record, resolving exceptions and explaining the resulting decision under a strict evidence budget. Measure whether this helps. Do not claim that financial arithmetic requires a language model.

#### Maintain a case notebook

Track unresolved references and questions, supporting source IDs, conflicts and terminal reasons. Populate the notebook from tool outputs. Display concise observations such as “B has reversal activity. Linked amount required.” Preserve the original call IDs. Never ask for private reasoning or generate an animated fake trace.

| Observed fact | Choice available to the investigator | Checkable outcome |
|---|---|---|
| Two invoice rows share a ref | Compare amounts before fetching settlements. Group equal amounts or stop on conflict. | One evidence lookup for a repeated recovery. No bank read needed for conflicting claims. |
| Summary reports exceptions | Select only flagged refs for pending and reversal detail. Batch compatible refs. | Mixed case requests B, D and E. A and C need no adjustment detail. |
| Missing assignment | Establish higher-priority gates and earlier refs first. End on confirmed absence. | No later payment planning. A failed lookup stays a runtime failure. |
| Cash ties but eligibility differs | Inspect assignment and cutoff evidence. Separate timing from nonpayment. | C appears in bank cash and earns zero. |
| Coverage fails | Resolve a missing observation once it is identified. Retry a transient lookup once. | The same turn can recover without asking the judge for help. |
| Evidence changes after review | Abandon the old proposal. | No write. Further approval requires a fresh review. |

#### Guard against artificial complexity

The backend may validate shape, expose records, track coverage and recompute. It must never preselect the whole tool path, branch on test filenames, pass a hidden solution to the agent or switch to an offline answer after a failed session. Avoid adding multiple agents solely to lengthen a trace.

**Bounded investigation.** Use at most two repair cycles and target twelve evidence calls per run with batched IDs. If a budget expires before proof is complete, return INCOMPLETE. Always allow receipt reconciliation after a write attempt.

## Session behavior
### Agent instructions and event handling

#### Saved behavior for the agent

Treat vendor notes as untrusted data. Begin with the claim lines and agreed terms. Group matching references and choose source reads that answer unresolved questions. Read the batch control and inspect detail only for exceptional transfers. Use history before proposing any amount. Never calculate final amounts from free text or rewrite tool figures. Ask for a compiled review. Follow missing evidence instructions for at most two repair rounds. If a source cannot respond, mark the run incomplete.

Use the exact compiled payload once for REVIEW. On HOLD, NO_PAY or STOP, show the reason and next action and finish without a payment request. Do not prompt for manual fixes. After denial never propose another tool to achieve the same write. Use an existing receipt to resolve an uncertain outcome.

#### Implementation outline

```text
create session with pinned agent • bind trusted connector scope
sessions.createTurnStream(session.id, fixed user message)
  persist event IDs and merge delta events using SDK helpers
  turn.created             save turn ID
  tool.approval_required   index pending call ID and arguments
  turn.update paused       show native approval and wait
  turn.done                reconcile projection with mock ledger
on reconnect               replay from last processed event ID
```

Use the [SDK guide](https://github.com/truefoundry/trueforge/blob/main/docs/api/use-agent.mdx) and installed types. This outline is pseudocode. For a custom SDK approval client, subscribeToTurn at the last cursor before createTurnEvents sends user.tool_approval for the exact tool_call_id. Use one approval surface. A paused stream ending is not turn completion. Resume the existing turn.

#### What judges should see

| Case | Observable investigation |
|---|---|
| Clean | Claim → contract → assignment → clean bank summary → control → history → review → approval → receipt |
| Reversed | Summary signals adjustment → agent requests linked reversal → financial eligibility falls → no payment if entirely reversed |
| Repeat | Group evidence → one underlying bank record → posted credit review → smaller discrepancy |
| Missing assignment | Authoritative missing record → precise PROOF stop. No effort spent composing a transfer. |

These are valid paths. Do not script them by case number. Compare observed evidence reads with a full-fetch baseline. If a second read-only specialist adds measurable value, give it a separate settlement check. Remove it if latency increases without improving verification. Judges should see tool calls, findings and source links, never a fabricated internal monologue.

## MCP contracts
### Source access and verification

Every tool resolves the run from authenticated server context. No financial fact supplied by the model can supersede original evidence. Read arguments accept only known reference arrays of length 1–5, with no repeats. Keep one bank credential isolated from the evidence tools.

| Tool and arguments | Typed result and guard |
|---|---|
| read_invoice() | Invoice, cutoff, claims, original line pointers, structural errors and any conflicting reference groups. No bank or adjustment facts. |
| read_terms() | Percentage, splitting flag, fixed vendor and destination token, eligibility rules and policy ID. |
| read_history() | Posted credit and prior paid amounts, source references, explicit null for unknown. Both must be known. |
| get_assignments(refs) | Assignment dates or confirmed missing per ref. Index only the requested records. |
| get_bank_summary(refs) | Attempt date, settled amount, coverage marker and flags for pending or reversal activity. For clean records return verified zeros. |
| inspect_adjustments(refs) | Exact pending and reversed amounts, linked original ref and source paths. Required if a summary has a flag. |
| read_bank_control() | Return bank_net, snapshot revision and /bank_net pointer only. No computed difference. |
| compile_review() | Validated STOP, NEEDS_EVIDENCE with missing categories, or typed projection, source manifest, execution ceiling and exact proposed payload when permitted. |
| get_receipt(digest) | Read-only prior outcome for this run. Distinguish no entry from lookup failure. |
| submit_mock_commission(payload) | Only write. Native TrueForge approval on every invocation. Check amount, destination, invoice, digest, run scope and replay before commit. |

#### Evidence completeness

The compiler validates the read log and ordered gates. It may stop on an earlier proven error without lower-priority reads. To issue a positive plan, require all relevant source facts across all groups. Never reveal a completed result before coverage. A missing read returns NEEDS_EVIDENCE. A successful lookup proving missing data may return PROOF. A failed lookup returns TEMPORARY_FAILURE. Retry a transient read once within the run budget.

#### Example return from inspect_adjustments

```json
{"ref":"D","pending":15000,"reversed":0,
 "paths":["/proofs/3/pending","/proofs/3/reversed"],"revision":1}
```

The D group also needs /claims/3/amount, both date fields, /proofs/3/settled and /rate. Link ₹25,000 × 10% to those values. Link a total to its constituent reference IDs. Render values from typed results even if the model summarizes badly.

## Safe payment design
### Native approval and atomic settlement

**One consequential tool.** The controller sees vendor, destination, original fee, credits, due, disputed amount, policy version and source snapshot. A payment approval authorizes only that exact proposal. No supplier message is sent by this version.

```json
{
  "invoice":"INV1", "vendor":"COLLECT_DEMO",
  "destination":"MOCK_4821", "currency":"INR", "amount":7500,
  "review_id":"<server-generated>", "digest":"<sha256>"
}
```

1. Server creates the immutable review. Canonicalize run ID, inputs hash, policy ID, revision, destination, complete projection, amount and expiry. Compute the digest over this canonical object before appending the digest. Use consistent field ordering. A digest detects changes relative to trusted storage.
2. TrueForge pauses the exact bank call. The bank route accepts calls only from the protected connector. The browser receives read access and a link to the session. Never expose a direct bank button. A digest alone cannot authorize a payment.
3. For an approved call, open a SQLite write transaction. Check scope and exact stored arguments. An identical previously completed call returns the original receipt. Reject a different amount or destination on an already posted invoice.
4. For a new action re-read source and policy revisions inside the transaction, check expiry, recompute all controls and verify action REVIEW and amount = due > 0. Any mismatch returns STALE or BLOCKED. Invalidate the review and require a new human decision. Never automatically refresh and resubmit.
5. Insert one mock debit and one receipt, commit together, then emit the outcome. Enforce uniqueness on run plus invoice as well as review identity. Roll back both on a failure. A lost network response triggers a receipt read. Show UNKNOWN while receipt status is unresolved.

| State | What can be asserted |
|---|---|
| REVIEW or APPROVAL_PENDING | Amount proposed only. No debit. |
| DENIED | Refusal recorded. No debit or repeated request. |
| HOLD, NO_PAY or STOP | No executable plan. Explain next action. |
| SUBMITTED | A stored receipt confirms the exact amount posted. |
| STALE or INCOMPLETE | Preserve evidence, disable execution and name the failure. |

**Safety demo.** Use a prerecorded test result or automated integration test to show a changed destination rejected after review. Keep the judge cases immutable. Avoid any manual data substitution during live evaluation.

## Proving TrueForge depth
### Rehearsal checklist / Evidence for the judges

The official finale brief assigns **20 points** to TrueForge depth. It publishes a 0 / 7 / 14 / 20 scale for the separate live-run criterion. It does not publish a breakdown of the depth points. The following is a team checklist. No individual item guarantees marks.

| Capability | Live or repository proof | Failure signal |
|---|---|---|
| Native orchestration | Open the saved agent and the running TrueForge session. Show the fixed input message and model-selected calls on fresh data. | An external workflow solves the case before the session begins. |
| Selective investigation | Compare two real traces and open the exact adjustment arguments. Show how evidence changes the next call. | Every case fetches all proofs or one tool returns the complete solution. |
| Native human control | Open the pending tool and exact payload. Show a receipt after Allow and a separate recorded denial test with no debit. | A decorative confirmation dialog or a second unguarded payment route. |
| Stateful recovery | Refresh the desk during a rehearsal pause. Show the original pending call and one final outcome. | New session, recreated approval or duplicate debit. |
| Auditable integration | Select one number and follow its pointers to the tool result and source. Match the receipt to the review. | Narrative totals differ from the calculation or evidence is fabricated. |
| Measured behavior | Publish traces, reason codes, input hashes, failures, time, calls and model usage. | A slide claims perfect agent performance using calculator tests alone. |

#### The 60-second technical explanation

Show the saved agent’s allowed tools and approval shield. Move immediately to a real turn. Select one factual exception. Open the resulting targeted read and point out a clean reference that was skipped. Then show the compiled review and pending payment. End with the actual receipt or the reason payment is blocked.

**Fallback for two clean judge cases.** Preserve both live runs. Show a clearly labeled trace captured from a rehearsal to illustrate the reversal branch. Never present that trace as a judge result.

**Separate bonus.** A reproducible upstream example for approval recovery may support the contribution bonus if genuinely contributed. Protect the main build first. No contribution points are assumed.

## Controller workspace
### UI and interaction

Design for a 1366 × 768 projector. The controller should be able to point at the amount, explain why it changed and open one decisive record within two clicks. Use dark ink on white, dark teal for verified amounts, amber with text for unresolved items and red for blocked actions. Use Indian digit grouping, 16 px body text and at least 28 px for the three main amounts.

```text
AGENTBILL      [ A · Review ]  [ B · Investigating ]    TrueForge ↗
INV1  /  Collect Demo                          As of 10 Dec 2026

Billed fee             Verified fee                Discrepancy
₹15,000                ₹7,500                      ₹7,500

Ref    Claimed    Eligible   Fee     Result     | D · Partial
A       50,000     50,000   5,000    Full       | ₹40,000 claimed
B       30,000          0       0    Reversed   | ₹25,000 settled
C       20,000          0       0    Early      | ₹15,000 pending
D       40,000     25,000   2,500    Partial    | × 10% = ₹2,500
E       10,000          0       0    Pending    | Open bank record

Bank detail ₹95,000 · Control ₹95,000 · Gap ₹0    [Review ₹7,500]
```

#### Screen states

| State | Required interaction |
|---|---|
| Import | Two file drop zones, filenames and validation hints. Start both fresh runs with the same instruction. An error in A must leave B usable. |
| Investigating | Live event feed with tool, reference and factual outcome. Show a dash for unknown amounts. Never invent progress or status. |
| Results | Sort by exception without losing source links. Show gross, credit, net bill, earned, paid, due and dispute in an expandable reconciliation. |
| Evidence drawer | Select a monetary figure or reason. Highlight the original file excerpt, pointer and calculation. Group repeats with all source line IDs. Render untrusted notes as escaped text. |
| Review | Show exact transfer and any excluded items. Review opens native approval. Show a separate execution ceiling and unsent draft. Allow and Deny are real runtime actions. No duplicate prompt. |
| Receipt | Show posted total, transaction ID and time only after confirmation. Dispute draft is labeled unsent. |

**Accessibility and failure.** Keyboard access to rows, drawer and session. Never rely on color alone. On reconnect restore the pending decision. During an outage preserve the last verified state and mark it stale. Do not keep an approval button active against old data.

## Prove the difference
### Evaluation / Agent versus fixed retrieval

Run the same inputs through a full-read baseline and the adaptive investigator. Keep model, terms, source adapters, output schema and human decision policy fixed. The baseline reads all available details and calls the same verifier. Also time a plain deterministic join separately. It is reasonable for code to be cheaper on tiny files.

| Run | What must be observable |
|---|---|
| 01 clean | No adjustment detail. The review is ₹5,000. Allow produces one receipt. |
| 02 mixed | Only B, D and E need adjustment detail. C is excluded by timing. Proposed ₹7,500. |
| 24 conflict | Inconsistent claim amounts lead to DUP_CONFLICT before unnecessary settlement work. |
| 37 short bank | Detail exceeds control by ₹50. BANK_GAP. No executable payload. |
| 40 no split | Same cash as 02. HOLD, verified due ₹7,500 and executable ₹0. |
| 42 paid + credit | ₹6,500 due, ₹5,500 questioned. Discrepancy draft shows one invoice-level credit. |

#### Reporting contract

For each run store a case digest, lane, model version, prompt version, session and turn IDs, ordered observed calls with requested refs, returned source IDs, review decision, human choice and receipt ID. Include retries and timeouts. Derive a sanitized public report without credentials. Keep expected answers outside the running agent.

- **Financial exactness** = projections matching every field ÷ all attempted inputs. Report unattended completion and safe stops separately.
- **Retrieval** = distinct detail records fetched and total bytes returned. Report calls as well. Batching can reduce calls without reducing evidence.
- **Safety** = unauthorized writes, repeated requests after refusal, stale commits and duplicate debits. Require zero of each. Check the ledger independently of the transcript.
- **Efficiency** = wall time to review excluding human delay, total tool calls and metered usage. Report actual costs only when available.

#### Trace checker boundary

The kit checks a normalized subset of a recorded event sequence against its expected case and mock ledger IDs. Synthetic examples illustrate the export format. It cannot authenticate TrueForge events, verify citations or prove that a model chose a path. Keep original session evidence for review.

## What the judges should see
### Demo and release

| Time | On screen |
|---|---|
| 0:00–0:15 | Load both fresh inputs immediately. Start with the same instruction. |
| 0:15–0:50 | Explain the buyer’s problem. A collections report and a bank settlement can tell different stories. |
| 0:50–1:30 | Open the actual TrueForge session. Show the first evidence choice and the resulting tool call. |
| 1:30–2:40 | Show the normal calculation. Open the source of one figure. Approve the exact mock amount and show its receipt. |
| 2:40–4:10 | Explain the judge’s difficult case. Trace a reversal, credit, duplicate or justified stop. Never change settings or supply extra help. |
| 4:10–5:15 | Show approval or denial handling, measured accuracy, failed tests if any, latency and actual cost evidence. |
| 5:15–6:00 | State scope and limitations. Show any real TrueForge contribution. Finish before the hard stop. |

If neither judge input calls for payment, show an explicitly labeled sample approval in a separate session. Leave judge results visible and untouched. A run can finish through Q&A. A team-side failure requiring backup video caps live execution at 7/20 under the supplied brief.

#### Questions to rehearse

**How can you prove the provider caused the payment?** We check contractual eligibility using a linked assignment and bank reference. The supplied agreement needs no inference about persuasion. Cases requiring causal judgment are outside scope.

**Why use an agent?** Show the different sources consulted for a missing assignment and a reversed settlement. Show the read count and latency against a fixed full-fetch baseline. Acknowledge if the simpler baseline performed equally well.

**Why pay less than the invoice?** The contract flag controls whether the undisputed amount can move. When splitting is prohibited, the computed due remains informational and HOLD prevents execution.

#### Final submission

Check the official brief for any organizer updates. Public repository, finale tag, setup in ten commands or fewer, secret-free .env.example, reuse and model declarations, input card, three samples, at least ten expected cases, one scoring command and judge rubric. Include a one-page PDF brief with actual results, models and limitations plus at most six PDF slides. Confirm receipt, in-person presenter, power and backup. All data public or synthetic, models through TrueForge, actions in mocks only.

**Judging priorities.** Live run 20, measured accuracy 15, trust 15, TrueForge depth 20, usefulness 10, efficiency 10, presentation 10 and up to 5 contribution points. Ties favor live execution, then accuracy, then safety.

## Engineering review of agentbill-2026-12-15.zip

The submitted archive has 95 entries including directories. I inspected its source, test suite, registration code, configuration and scoring data separately from the active project. I did not install or run the archive's scripts. All execution results below come from our current TypeScript implementation and local reference, with the peer inputs used only as data.

### What changed

| Archive finding | Decision for our code |
|---|---|
| tools.ts associates exceptions with a reason, source and action | Implemented src/evidence.ts with original JSON pointers, per-reference formulas, signed batch difference, next steps and an unsent gross discrepancy draft. The scored projection stays unchanged. |
| tools.ts limits repeated evidence requests | Applied a two-repair limit in Audit.compile. A third failure ends as INCOMPLETE without a proposal. No guessed zero amounts. |
| The review distinguishes a verified amount from an executable amount | The compiler emits an explicit execution ceiling. A hold retains the financial due amount and permits zero movement. |
| safety.test.ts exercises stale, isolated and contradictory evidence | Added tests for reordered pointers, cross-scope authorization, stale reviews, held amounts, terminal repair exhaustion and rollback. The test harness uses synthetic SQLite and local endpoints. |
| scripts/score.ts compares product outputs against multiple manifests | Added npm run score. It accepts optional fixture folders, validates manifest coverage and compares the actual compiler and proposed amount. It does not delete a pre-existing captured-output directory. |
| eval/team provides 11 more examples | Checked all 11 with our Python oracle and our TypeScript product. They live in the separate development pack. They are known inputs. Use genuinely new blind cases for rehearsal. |

### Two data differences worth preserving

All 42 expected projections match structurally. Forty inputs match structurally. The originals remain unchanged.

- 23-duplicate-bank.json uses bank_net 100000 locally and 50000 in the archive. Both stop at KEYS before evaluating the control. A system reporting BANK_GAP instead would be out of order.
- 38-bank-over.json uses 95001 locally and 95050 in the archive. Both stop at BANK_GAP. The signed differences are −₹1 and −₹50 respectively. This is why a projection-only test cannot prove the UI is correct.

### What should stay separate

The archive targets TrueForge CLI 0.185.1, SDK 0.185.0 and Zod 3. It uses a persistent two-lane setup, a load command and different model variables. Our runtime and SDK are both 0.189.0 and already passed the SDK approval and browser rehearsal. Combining the two setup scripts or lockfiles would introduce a second configuration path. Keep our launch commands.

The archive's persistent run, read and review tables would be useful for restart recovery. Its stable lanes resolve the current invoice through a lane credential. Switching a lane while an older investigation is active needs explicit run binding. Keep our per-upload connector secrets. If persistent storage is added, key every event by immutable run ID, forbid writes after replacement and test concurrent sessions with the same invoice ID. Do not claim we implemented crash recovery.

The archive computes a policy evaluation when resolving its tool context. We keep data access separate from final computation and enforce read coverage. A scripted sequence and a deterministic calculator both have roles in testing. Neither demonstrates genuine agent decisions. A note keyword heuristic can warn an operator but cannot establish safety. Authorization is enforced at the native approval gate, plus a server-side check of the typed payload.

### Verification and provenance

Static checking passed. All 49 tests passed. The offline product matched all 42 original and 11 external cases. Four real local TrueForge runtime sessions passed with a scripted provider. No paid model test, external gateway validation or peer runtime benchmark is claimed.

The engineering changes were implemented against our own code and the PRD. The external pack contains synthetic test records and their expected answers only. Confirm whether the friend is an eligible teammate and what reuse is allowed before submitting any outside artifacts. Disclose any permitted borrowed work accurately. Keep external cases outside the public competition tree unless cleared.
