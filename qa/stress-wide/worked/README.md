# Three worked 25-line invoices

> **Re-derived by hand and signed off by all four team members on 16 December 2026; first drafted with an AI assistant.** These three inputs and their answers were written out step by step from [docs/JUDGE-RUBRIC.md](../../../docs/JUDGE-RUBRIC.md) with an AI assistant (Claude), then every line was worked again by each team member. They are not counted with the hand-answered suites (`eval`, `qa/blind`, `qa/fresh`), whose answers were worked before the product ran.

Every other case in `qa/stress-wide` is labelled by code. These three are the only wide invoices whose answer was reasoned out line by line, so a person can follow one all the way through.

| Case                                                                | What it covers                                                                                                                                                                                            | Answer                 |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| [wk1-25-refs-every-reason](cases/wk1-25-refs-every-reason.md)       | 25 lines on 25 refs, rate 15%, every row reason at least twice, boundary dates, fees that round to 0                                                                                                      | REVIEW, due ₹5,00,000  |
| [wk2-repeats-hold-big-credit](cases/wk2-repeats-hold-big-credit.md) | 25 lines on 15 refs (one billed three times, eight twice), ASCII ordering of `-`, digits, letters and `_`, an instruction inside a note, an unused proof, credit above the old ₹15,00,000 cap, part false | HOLD, ₹10,00,000 shown |
| [wk3-large-credited-and-paid](cases/wk3-large-credited-and-paid.md) | 25 lines of mostly ₹10,00,000, bank total, credit and earlier payment all above the old caps, paid exactly equal to the net bill                                                                          | NO_PAY                 |

## What was done in which order

1. The inputs were written by hand in [make-inputs.mjs](make-inputs.mjs), which only formats them; it has no fee, gate or decision logic.
2. Each answer was worked on its worksheet (the `.md` beside the case) and collected in [expected.json](expected.json).
3. Inputs and answers were committed (`4215f44`) **before** any implementation was run on them.
4. Then the three implementations were run for the first time. All three agreed with the worked answers on that first run; nothing was corrected afterwards.

```text
node qa/stress/oracle.mjs qa/stress-wide/worked      second implementation vs qa/stress-wide/worked: 3 / 3
python qa/stress/third.py qa/stress-wide/worked      Python reference vs stress answers: 3 / 3
npm run score -- qa/stress-wide/worked               Offline product projections and proposal checks 45 / 45   (42 eval + 3)
```

`tests/stress-wide.test.ts` keeps the product, the second implementation's labels and the answer block printed at the foot of each worksheet equal to `expected.json`.

## Checking one by hand

Open the worksheet and the JSON side by side. Section 2 has one row per ref with the proof figures copied from the input; section 4 shows `amount × rate + 50` for every fee so each floor can be checked on a calculator; section 5 is the money table from the rubric. If a figure is wrong, do not edit `expected.json` quietly: note the correction here with the date and who found it.
