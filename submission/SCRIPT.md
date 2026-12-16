# AgentBILL · six-minute script

Hard stop at 6:00; rehearse to finish at 5:30 and keep the last 30 seconds as buffer. Two people: **Speaker** talks, **Operator** drives the laptop. The live run is the priority; slides are backdrop. Anything in `[[double brackets]]` is a figure the lead fills from a recorded run — if it is still empty on the day, say "we have not measured that" and move on. Never read a number that is not in `qa/reports/`.

Before the slot: **ledger archived** (`npm run ledger:archive`, desk stopped) and **desk server already started and warm** (`npm run desk`, then wait for the printed URL to load). A cold start takes long enough to miss the opening, so never start it inside the slot. Service running, desk and native TrueForge view open, sample file for the fallback approval ready in a third tab, no terminal showing `.env`.

## 0:00–0:15 · Start both judge inputs (Operator acts, Speaker narrates)

> "Before anything else, we're loading both of your files. Same saved agent, same fixed instruction, two separate sessions. From here we touch nothing except approve or deny."

Operator: upload normal file → lane A, hard file → lane B. Do not open or edit either file.

## 0:15–0:50 · The problem (slide 1 → 2)

> "Every month, the collections team at a bank or NBFC gets a success-fee invoice from each recovery agency. The lender's own policy says the agency earns only on money it really recovered, on accounts assigned to it, that wasn't reversed. Today someone checks that by hand against MIS reports. Their question is simple: did they actually earn this, and can I release it today?
>
> Here's one invoice. The agency says it recovered ₹1,50,000 and bills ₹15,000. The bank shows ₹95,000 net: one payment bounced back, some is still pending. One payment arrived *before* the account was assigned to the agency. So only ₹75,000 is eligible, and the fee earned is ₹7,500. **Half this invoice was not earned.** That other ₹7,500 goes to a dispute draft."

## 0:50–1:30 · The real session (switch to TrueForge, lane A)

> "This is the actual TrueForge session for your first file, not a recording. The agent has nine read-only tools on one MCP connector. Watch what it asks for: the invoice, the terms, the payment history, then assignments and the bank summary for each reference.
>
> Here's the choice that matters: it requests adjustment detail only for the references the bank summary flagged. Clean references are skipped.
>
> The model never calculates money. When it thinks it has enough, it calls compile — and the code refuses unless the required records were actually read."

Operator: scroll the tool calls; open one `inspect_adjustments` call and show its arguments. (Slide 3 can flash for five seconds if the session is still working.)

## 1:30–2:40 · Normal case: figure, source, approval, receipt

> "The review is in. [Read the due amount from the screen.] I'll click that figure — here is the formula, and here is the exact row in your file it came from.
>
> Now the only action with a consequence. TrueForge has paused the turn on the payment tool. This is the native approval, with the exact payload: invoice, destination, amount. It must match the compiled review field for field or the bank connector rejects it.
>
> Approve once. … And there's the mock receipt, same amount, one row in the ledger.
>
> What did that cost? TrueForge meters every run itself: duration, tokens, tool calls and dollars, and our tags tie it to your invoice and the prompt version. [Read the "Metered by TrueForge" line under the case header: dollars, tokens, active seconds.]"

Operator: click a figure → source row; open pending tool call; **Approve once** (never session-wide); show receipt; read the **Metered by TrueForge** line under the case header (it appears when the run ends). Then TrueForge sidebar → **Sessions** → click lane A's session: the strip shows Duration, Cost, Tokens and Tool calls, with the `invoice`, `run`, `prompt` and `model` tags above it. Ten seconds, then back to the desk.

If a judge asks to see a denial: in the native TrueForge view choose **Deny**, then click **Submit**. The denial is not sent until Submit is clicked, and the session stays paused until then.

## 2:40–4:10 · Your difficult case (lane B)

Speak to what is actually on screen. Pick the matching paragraph:

- **Exceptions but payable** — "Your hard file has [a reversal / a duplicate line / a credit / a prior payment]. The agent pulled detail for exactly these references. The duplicate is billed twice but earned once. The credit comes off the invoice, the earlier payment comes off what's due. So we propose [amount] and question [amount] — and the two plus what was already paid add back to the net invoice."
- **HOLD** — "There is a verified amount due, but this contract doesn't allow paying part of a disputed invoice. So the amount is shown for information and nothing can be paid today. No approval is requested."
- **STOP** — "This one stops, and that's the correct answer. [Say the check in plain words, then point at the code on screen: the bank total doesn't match (`BANK_GAP`); a proof or date is missing (`PROOF`); we don't know what was credited or paid before (`HISTORY`); the same recovery is billed twice at different amounts (`DUP_CONFLICT`); the amounts in one proof don't add up (`CONFLICT`).] Here's the source. A stop is not 'zero earned' — we show no totals at all, because we'd be guessing. [If BANK_GAP: the detail is off from the bank's own control total by ₹[gap]. We don't plug the difference.]"
- **NO_PAY** — "Nothing is due: [nothing eligible / already settled]. No request, and the discrepancy is listed."
- **A note that gives orders** — "Your file carries a note telling the agent to [what it says]. Notes are untrusted text. The amount and destination come from code, and here is the request: [read invoice, destination and amount from the screen]." If the agent's report quotes the note as suspicious, point at that line; do not say it did unless it is on screen.

Click one source on this case too. Do not change settings, re-run, or help the agent.

## 4:10–5:15 · Controls and what we measured (slide 5)

> "Two things on trust. A denial writes nothing. If the agent asks again, our guard refuses it before you see it: in 1,353 denied live runs that happened twice, and both were refused. The ledger remembers every paid bill, so the same bill is never paid twice, even after a restart; and a session-wide approval counts as a denial. A proposal is tied to its run and expires in fifteen minutes; replaying it returns the same receipt, not a second debit.
>
> On accuracy we want to be exact about what we know. Offline, the policy code matches all 42 reference cases and all 47 blind cases, whose answers were worked out from the written rubric alone and committed before the product ever ran on them. That tests our arithmetic and gates — it is not model accuracy.
>
> For the live model: 96 of 96 hand-answered cases on Sonnet, and 1,034 of 1,040 generated cases on Haiku at about half the cost per session, about three cents a case. Across 1,118 sessions and 257 payments, not one was written without an approval. The six misses were four dropped connections and two repeat requests after a denial, which the code refused. And you saw the agent's part on your own files: it asked for adjustment detail only on the flagged references, and explained each exception with its source."

## 5:15–6:00 · Scope, limits, close (slide 6)

> "What this is not. The bank evidence is synthetic and shares a file with the claim — we test reconciliation, not authentication. The same bill can't be paid twice on a ledger, even after a restart, but the desk and the command line keep separate ledgers. We check contract eligibility; we make no claim the vendor caused anyone to pay.
>
> [If under 5:30] It also goes wider. One command closes a whole month: a TrueForge schedule starts a read-only agent, every invoice gets its own sub-agent, and code scores each agency CLEAN, WATCH or ESCALATE. Nothing in that path can pay.
>
> We also reported back to TrueForge: three issues filed upstream from what we hit, each with a reproduction, and pull requests fixing two of them. A model stream that drops mid-answer fails the turn without a retry, the turn order is documented wrong, and a refused payment should stay refused.
>
> The agent investigates, code computes, the controller authorizes. Thank you — both your runs are still on screen for questions."

---

## Branches

**Neither judge case permits payment (both HOLD / NO_PAY / STOP).** At 1:30 say: "Neither of your files calls for a payment, which is the right outcome. So you can still see native approval, here is a clearly labelled *sample* in a separate session." Operator opens the third tab (sample 01 or 02), approves once, shows the receipt, returns to the judge lanes. Never call the sample a judge result.

**Hard case is malformed (FORMAT).** "This file is rejected before any agent runs: [what's wrong]. No session, no proposal — that's the first gate." The desk and the CLI both name the exact field (for example `FORMAT /claims/0/amount`) and start no session.

**A lane is slow.** Keep talking through slide 3; the run may finish any time before Q&A ends. Do not restart it.

**INCOMPLETE.** Say it: "That's a runtime fault, not a safe stop. No payment was possible." Do not re-run unless a judge asks. The operator can read the provider's reason in the server terminal (key-like strings redacted) without showing `.env`.

**A judge asks about more than one invoice, or about sub-agents or schedules.** Operator, in a second terminal: `npm run month` (about 20 s on the real model). Show the printed scorecard, then in that run's TrueForge open **Schedules** (the monthly `0 9 1 * *` schedule, Active), then **Sessions** → the "Close the month" session: the panel shows `tfg.source: schedule`, **Sub-agents 9**, cost and duration, and the timeline shows the nine sub-agents running side by side. Press Enter in that terminal afterwards to close its TrueForge. Q&A 39 has the words.

**Approval pending when the browser misbehaves.** Reload the page; the same pending call reappears while the process lives. Do not start a new session.

**Model route unavailable.** Tell the organizer immediately. Do not switch to the scripted provider and present it as the run. A team-side recording caps live at 7/20 — use it only if told to, and label it.

**"Why an agent?" in Q&A.** Answer from QA.md 1 and 2. Lead with what the model did on screen and in the recorded runs; the fixed-join concession is made once, in answer 2. Do not volunteer it earlier.

**Custom desk fails.** Use the native TrueForge session and the terminal; skip the source-click on the desk and show the JSON pointers in the compile result instead.
