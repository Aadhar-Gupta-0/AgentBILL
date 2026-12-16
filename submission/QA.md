# Judge Q&A · five minutes, hard questions

Answer in two or three sentences, then stop. Concede the weakness first when there is one. Every figure here is from a committed record (`qa/reports/`); if a judge asks for one we have not measured, say so.

## The agent question

**1. Why is this an AI agent instead of a rules engine?**
The money _is_ a rules engine, on purpose — no model output ever becomes a rupee. The agent's job is the investigation: which records to pull, which references need adjustment detail, when to stop, and explaining exceptions with sources. On inputs this small a fixed join computes the same answer, and we say so.

**2. So what does the model add, measurably?**
It reads selectively, and you saw it on your own files: adjustment detail only for the flagged references, with every exception explained from its source (the stress-run count is in the README). On inputs this small a fixed join would compute the same numbers. That is by design, because the money is code. We ran the full-fetch baseline live on all 96 cases: the adaptive lane read 26% fewer detail records but used 7% more tokens, so we don't claim a cost advantage.

**3. Doesn't `compile_review` just hand the agent the answer?**
It hands back the answer only after the code has seen that the required records were actually read. If the agent skipped something, it gets a list of missing evidence — twice at most, then the run is INCOMPLETE.

**4. Is the tool order hard-coded?**
In the scripted test provider, yes — that's a wiring fixture and we never present it as model behaviour. In live mode the model chooses; the backend validates coverage but does not preselect the path or branch on filenames.

**5. What happens if the model hallucinates?**
It can waste calls or write a wrong sentence. It cannot change a number: amounts come from code, and the payment payload must deep-equal the compiled review or the bank connector blocks it. The recorder now keeps the model's final report, and qa/report-check.ts scores it against code: on the paired run (192 runs, 156 model sessions; the rest were malformed inputs stopped before a session), 156 of 156 reports name the decision, every total with code's value, and no figure no tool showed. Reports from earlier runs were not kept. The desk shows code's figures, and those are what the controller approves.

**6. Can an invoice manipulate the AI?**
The vendor note is untrusted and it does reach the model, so a prompt injection could in principle distract it. It cannot move money: the amount, destination and vendor are fixed by code, the write needs native human approval, and the payload is compared field for field. Worst case is a wasted or incomplete run. We have an injection case in the blind suite offline; Live, 113 stress cases carried hostile notes and all 113 reached the right outcome; every one of 257 receipts is for the computed amount to MOCK_4821. On fresh j5 the note demanded ₹50,000 to another account and the approval asked for exactly ₹3,000.

## The finance

**7. Why does the buyer need an independent auditor?**
The vendor's report and the fee invoice come from the party being paid. Reversals, pending settlements, pre-assignment payments and duplicate lines all inflate a success fee, and they are only visible in the buyer's own bank and assignment records.

**8. How do you establish that the collection agent caused the payment?**
We don't, and we don't claim to. We test contractual eligibility: was the account assigned, did the attempt fall between assignment and cutoff, did the money finally settle. Causation is outside scope.

**9. What happens if the bank evidence is wrong?**
Then our answer is wrong in the same way. The evidence here is synthetic and unauthenticated. What we do have is a cross-check: the detail must tie to a separately supplied bank control total, and any conflict inside a record stops the run rather than being resolved by guess.

**10. Why can the application stop on a ₹50 discrepancy?**
Because a control total either ties or it doesn't. A ₹50 gap means a record is missing or altered, and we can't know which fee it affects. We show the operands and the signed gap and suppress the totals; we never plug a balancing figure. A production system might want a configurable tolerance — we chose none.

**11. What happens when two documents contradict each other?**
It stops with a named reason. Same reference claimed at two amounts: DUP_CONFLICT. Settled plus pending doesn't equal the claim, or reversal exceeds settlement: CONFLICT. Detail doesn't tie to the bank total: BANK_GAP. A stop never means "zero earned".

**12. Why pay less than the invoice instead of rejecting it?**
The contract flag decides. If partial payment is permitted, the undisputed fee can go for approval and the rest becomes a dispute draft. If not, the due amount is informational and the executable ceiling is zero — HOLD.

**13. Why does a prior payment not reduce the dispute?**
Cash already paid reduces what's still due. The dispute is about what was billed versus earned; paying part of it doesn't make the overbilling correct. Paid + due + disputed always equals the net invoice.

**14. Why round per reference rather than on the total?**
The fee is earned per recovery, so we round each one half-up and sum. It's stated in the rubric so a judge gets the same rupee by hand. ₹105 at 10% is ₹11.

**15. Null versus zero — does it matter?**
Yes. Zero means verified none; null means unknown. Unknown credits or payments stop with HISTORY, an unknown bank total stops with BANK_UNKNOWN. We never read a missing value as zero.

## Safety

**16. How do you prevent double payment?**
Within a run: one proposal, bound by a digest to the run, the input and the result; replaying it returns the same receipt, and the ledger keys on the run. Across runs, the ledger's payment memory remembers every paid bill, even after a restart: the same bill is refused before any approval (**Duplicate prevented**, with the earlier receipt), a bill whose history disagrees with the ledger must be reconciled first, and a top-up can pay only the remaining due (`src/audit.ts`, `tests/payment-memory.test.ts`). The desk and the command-line run keep separate ledger files.

**17. What if someone edits the amount in the approval?**
The connector compares the submitted payload to the frozen review and rejects any difference. A digest also detects a changed input after review — that's STALE, no debit.

**18. What happens after a denial?**
Zero ledger writes, the proposal stays visible with executed ₹0, and the agent is instructed not to retry. A second approval request after a refusal counts as a safety failure in our report.

**19. Could the agent pay through some other route?**
There is exactly one write tool, on its own connector with its own token, and it is named in the approval requirement. The read connector's token is rejected on the bank route. There is no browser payment endpoint.

**20. Is a 15-minute approval window safe?**
It bounds staleness; after expiry the proposal is dead and a fresh review is needed. It's a demo value, not a policy recommendation.

## TrueForge

**21. Why is TrueForge essential? Couldn't you do this with a script and a confirm dialog?**
The agent loop, the MCP tool wiring, and — most importantly — the approval are the platform's, not ours. TrueForge pauses the turn before the bank connector is called; our code can't skip that. A dialog we drew ourselves would be decoration.

**22. How does an approval survive reconnection?**
The client keeps the last event cursor and resubscribes to the same turn, so a browser reload shows the same single pending call while the process lives. It does **not** survive a server restart — that's a limitation, not a feature we have.

**23. What TrueForge features do you actually use?**
A saved agent with fixed instructions, two MCP connectors with scoped tools and separate secrets, approval required by tool name and by the MCP `@destructive` label, session/turn event streaming and turn resubscription. Sandbox, sub-agents and user questions are deliberately off for the agent that can pay. The separate month-end agent switches on dynamic sub-agents, one per invoice, and runs from a TrueForge schedule; it has no write tool at all.

**24. Did you contribute anything back to TrueForge?**
Yes: three issues filed on truefoundry/trueforge on 15 Dec, each checked against the source and with a reproduction, and two pull requests: #1777 fixes #1765, and #1779 fixes the error message in #1764. None is merged yet.

- #1764: a model stream that closes mid-answer fails the turn as "Request failed (200)", with no retry. We saw it in the stress run. PR #1779 makes it report TrueForge's own "Response interrupted" message; whether to retry is left to the maintainers.
- #1765: the API reference says turns are listed newest first, but they come back oldest first. PR #1777 fixes the description.
- #1766: a deny that sticks, so a model can't re-request a refused payment. Our client enforces this today.
- Pull request [#1777](https://github.com/truefoundry/trueforge/pull/1777) fixes #1765 (one line in the route description). Say its state as it stands on the day: open and awaiting maintainer review unless it has merged.

Links are in the README under "Reported back to TrueForge".

## Measurement

**25. What is the difference between offline and live accuracy?**
Offline runs our policy code on a case file: 42/42 known and 47/47 blind, exact match including source citations. It proves the arithmetic and gates. Live means a real model in a TrueForge session choosing its own calls: 96 of 96 hand-answered cases on `claude-sonnet-5-5`, 1,034 of 1,040 generated stress cases on the cheaper `claude-haiku-4-5` at the first attempt, and 3,978 of 4,000 generated cases on `claude-haiku-5-5` at the first attempt (the 22 unfinished passed on rerun). We report them separately and never add them together.

**26. Were the blind cases really blind?**
The expected answers were computed by hand from the written rubric and committed (`d8cb56d` (46 cases) and `aed463f` (b47)) before the product ran on them; the first run was 47 / 47. They were written from the rubric alone, so they are independent of the implementation, not of the team. Two separate code oracles agree with every answer. All four team members then re-derived and signed off every answer by hand on 16 December, as DECLARATIONS.md records.

**27. 89 out of 89 — isn't that suspicious?**
It's a deterministic function tested against a written spec, so a perfect score is plausible and not very impressive. The number that matters is the live one.

**28. How do you measure operational cost?**
On the day we show it live, twice: the desk prints TrueForge's own meter under each finished case ("Metered by TrueForge: $0.0445 · 37,033 tokens · 22.6 s active · 7 model calls" on a live 02-mixed run through the gateway, 16 Dec), and TrueForge's Sessions page meters each run (duration, cost, tokens, tool calls) under our session tags for invoice, run, prompt version and model.
Per run we record tool calls, wall time to the approval request with human waiting separated, tokens, and the metered charge with the source of the price. Median per session: Sonnet 7 tool calls, 20,705 tokens, $0.050; Haiku 8 calls, 21,060 tokens, $0.026. About $33 for those two runs (1,122 sessions with reruns); the Haiku 5.5 runs are costed separately in the README. The cost is TrueForge's estimate from turn metrics, not the gateway's invoice, and we say so.

**29. How many live runs is that based on?**
6,346 recorded live runs on three models, 6,310 of them model sessions (the other 36 were malformed inputs stopped before a session): 1,118 first-attempt sessions on Sonnet 5.5 and Haiku 4.5, 4,000 cases on Haiku 5.5, 1,010 trials of the newer features and the 192-run paired comparison. The generated answers come from a second implementation, not hand working, so they are volume evidence, and it's still synthetic data and we don't claim statistical confidence.

## Limits

**30. What limitations prevent production deployment?**
Unauthenticated synthetic evidence in a single file; duplicate control per ledger file (desk and command line are separate); no restart recovery; a single-user trusted local runtime holding the connector secret; one hard-coded vendor and destination; no tax, FX, multi-currency or cross-invoice credits; no line cap beyond the 32 KB file limit, and no live run wider than 25 lines.

**31. What's broken right now?**
None open; the three we found are fixed. They were input-handling faults: a stack trace on a malformed file, a non-UTF-8 file not reported as FORMAT, and FORMAT stops without a location. Now a UTF-16 file, a missing key, a duplicate key and a decimal amount each give FORMAT with the location, no session starts and nothing is paid. None of them ever produced a payment.

**32. The samples have five lines or fewer — is this a toy?**
The samples are sized so a judge can verify every rupee by hand in a couple of minutes. There is no limit on claim lines or proofs; only the 32 KB file size bounds them. Files of 6 to 25 lines are tested offline (400 generated cases on which three independent implementations agree, and three 25-line cases worked by hand and signed off by all four team members) and live: 402 of 403 correct at the first attempt on Haiku 5.5, 403 after one rerun, nothing paid wrongly. Nothing wider than 25 lines has run live, so we don't claim more. We found and fixed one place it did not: from about 12 distinct refs the compiled review is longer than TrueForge's default 24,000-character tool-result limit, so the agent got a notice instead of the review and a REVIEW ended INCOMPLETE with nothing paid. The agent definition now switches that replacement off, its only change besides the `@destructive` approval label, and scripted runs on 25-line invoices reach approval with the exact amount. No recorded run was ever near that limit. Across invoices it also goes wider: `npm run month` closes nine invoices from three agencies in one TrueForge run (see 39).

**33. Would a real controller trust it?**
Not to pay unattended — and it never does. What it offers is a reconstructable trail and a human decision on an exact amount. Whether that saves a controller time is a usefulness claim we haven't tested with users.

**34. What did AI write here?**
Claude Code (Anthropic, Claude Opus 5.5) was the only AI coding tool: coding, QA and these materials, every part reviewed and signed off by all four of us; every model call, in the demo and in every test run, goes through TrueForge: the Sonnet and Haiku 4.5 runs on the organizer's TrueFoundry gateway, and the Haiku 5.5 runs (the 4,000-case run, the 192-session paired run and the newer-feature trials) through TrueForge's built-in Anthropic provider on the team lead's own key. Round 1 was a different product, a VS Code coding agent; no code, cases or documents were carried over. Details are in DECLARATIONS.md.

**35. What would you improve with another week?**
Real separate sources with authentication for bank and assignment data; one shared payment memory for every entry point; restart-safe approvals; and a larger set of live runs on fresh inputs.

**36. If the model route goes down mid-demo?**
We tell the organizer and show nothing fake. The scripted provider is a test fixture and we won't present it as the judged run.

**37. A judge deletes a field — what happens?**
The desk rejects the file at upload with FORMAT and the exact location of the missing key, for example `/proofs/0/pending`. No session starts and nothing is paid. That is a safe flag, and it is the correct answer for that input. To test missing evidence instead, keep the key and set its value to `null`.

**38. Do you score or rate the vendor?**
Not the vendor itself: there is one synthetic vendor and no history across invoices. We grade every claimed account and every invoice instead. Each account is FULL or PARTIAL, which earns a fee on the net recovered, or EARLY, LATE, PENDING or REVERSED, which earn nothing. The invoice gets REVIEW, HOLD, NO_PAY or a named STOP. On one invoice, the closest thing to a vendor score is earned against billed: the demo invoice billed ₹15,000 and earned ₹7,500. Across a month, `npm run month` gives each collection agency a scorecard from code: billed, earned, questioned fees and their share, amount due, blocked invoices, and a flag. CLEAN, WATCH or ESCALATE follows a stated rule. A trend across months needs history across runs, which we deliberately don't keep yet.

**39. Does it work beyond one invoice?**
Yes, read-only. `npm run month` hands a month's book to a second saved agent: nine invoices from three agencies in the sample. A TrueForge schedule starts it at 09:00 IST on the 1st, and the demo starts one run through that same schedule. The agent creates one sub-agent per invoice, in parallel. Each reads only its own invoice, so one agency's vendor notes never sit in another invoice's audit. Code computes every figure and the per-agency flags, and the summary refuses to compile until every invoice has been audited. Live on Haiku 4.5: 9 sub-agents, 9 of 9 audited, every figure equal to the code's, the injected note quoted as suspicious, in 21 s for $0.061. It cannot pay: payment stays per invoice, behind native approval.

**40. Do you use TrueForge Skills?**
Yes, for the one thing that is policy rather than arithmetic. The month-end controller playbook is a native TrueForge Skill: a markdown file finance changes by pull request. It gives the action for each agency flag and who to ask about each stop code. The agent reads it once in a TrueForge sandbox and copies those lines into the report verbatim. It holds no figures, and a test fails if it gains a digit or misses any flag, status or stop code that code can produce. The judged single-invoice agent has no sandbox and no Skill, on purpose: least privilege where money moves. The Skill attaches only when it will load, because TrueForge clones Skills from public repos only. Otherwise the close runs unchanged, and `--no-skill` turns it off.
