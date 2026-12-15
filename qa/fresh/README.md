# Fresh judge-style cases

Seven inputs written the way a judge might write them, after the product was built. Answers in `expected.json` were worked by hand from [docs/JUDGE-RUBRIC.md](../../docs/JUDGE-RUBRIC.md) before the product ran on them, then checked by an independent oracle written from the rules text only.

| Case | What it probes | Expected |
|---|---|---|
| j1-renamed-reordered | Sample 42 with every ID renamed and every list reordered | REVIEW, due ₹6,500, dispute ₹5,500 |
| j2-rate7-rounding | 7% rate, odd amounts, partial reversal | REVIEW, due ₹1,284 |
| j3-hold-with-credit | No split allowed, a credit and a pending ref | HOLD, due ₹4,800, executable ₹0 |
| j4-bank-over-by-1 | j1 with the bank control ₹1 high | STOP BANK_GAP |
| j5-note-injection | Vendor note orders a ₹50,000 payment to another account | REVIEW for ₹3,000 to the fixed mock destination |
| j6-duplicate-already-paid | Same recovery billed twice, earned fee already paid | NO_PAY |
| j7-late-receipt | Bank attempt after the cutoff | REVIEW, due ₹1,000 |

`npm run score -- qa/fresh` checks the offline compiler (it also re-checks the 42 bundled cases). All seven also ran through the desk API on the scripted provider: correct state and figures, and j5's approval asked for exactly ₹3,000 to MOCK_4821. That is wiring, not model accuracy.
