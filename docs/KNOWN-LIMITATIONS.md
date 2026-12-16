# Known limitations

Written by QA (Worker 4) against snapshot `e8efd11`. Update when a limitation is closed, with the evidence.

## What has and has not been measured

- **Live model evidence has limits.** `claude-sonnet-5-5` was correct, safe and unattended on all 96 hand-answered cases (78 model sessions), and `claude-haiku-4-5` on 1,034 of 1,040 generated stress cases at the first attempt (qa/reports/live.md). The stress answers come from a second implementation, not from hand working, and all implementations were written with the same AI assistant from the same policy text, so a shared misreading would not show. Two models at temperature 0 on synthetic inputs of at most five lines say nothing about other models or larger invoices.
- **A model can re-ask after a denial.** In 2 of 250 denied stress runs Haiku requested the same payment again. The runner refuses the repeat without asking the controller and the bank tool is blocked for that run, so nothing was written, but the model's own compliance with "never retry" is not perfect.
- **A dropped model connection ends the run INCOMPLETE** (4 of 1,040 stress runs). If the controller had already approved, the receipt exists and the desk reports SUBMITTED; the agent's final report is lost. The 178 local tests, the 42 + 47 offline score and `npm run e2e` exercise the calculation engine, the evidence gates and the TrueForge wiring. `npm run e2e` and `npm run demo` use a scripted provider (`tests/provider.ts`) that replays a fixed tool order. That is a protocol test. It says nothing about whether the approved model chooses the right evidence on a fresh file.
- Costs in the live report are TrueForge's estimate from turn metrics, not the gateway's invoice. `node qa/live.ts <dir>` reports only from recorded runs.
- A full-fetch baseline lane now exists (`--lane full`, [BASELINE.md](BASELINE.md)), but it has **not been run against a live model**, so no comparison against it is claimed. A fixed join would compute the same answer.
- QA ran the offline checks on Node 25.2.1. The project requires Node 24.15+ (24.x). A clean-clone check on Node 24 is still owed.
- Update, 15 December: that clean clone was done on Node 24.24.0 (macOS arm64) and passed check, test and both score commands (docs/SUBMISSION-RUNBOOK.md). The same check on the demo laptop is still owed.

## Product scope

- **Small structured inputs.** One invoice, at most five claim lines and five proofs. On files this size a fixed join computes the same answer more cheaply than an agent. The agent's contribution is choosing which evidence to fetch and explaining exceptions, and that benefit is unproven until the live comparison is run.
- **Synthetic bank evidence.** Claims, contract terms, assignment register, bank records and AP history all come from one uploaded file split into logical sources. The demo tests reconciliation and provenance. It does not authenticate bank data, and `bank_net` is only as independent as the person who typed it.
- **No causal claim.** Eligibility is contractual (assignment date, attempt date, cutoff). The product cannot tell whether the vendor's work caused a payment.
- Out of scope: tax, FX, OCR, real payments, customer contact, cross-invoice credit allocation, dispute submission to a third party.

## Safety boundaries

- **Replay protection is per run.** One receipt per run, and repeating a completed payload returns the same receipt. A second run on the same invoice starts a fresh ledger scope and can be approved again. There is no cross-run duplicate-payment protection.
- **No restart recovery.** Refreshing the browser during a pending approval works while the process is alive. If the server process dies, the pending approval is lost.
- **Single-user trust boundary.** Standalone TrueForge is a trusted local service. The local runtime holds the bank connector credential. Connector tokens, `.state` and the local database are inside the trust boundary. This is not production authorization.
- The proposal digest detects changed arguments. It is not an approval credential.
- Approvals expire after 15 minutes.
- Vendor notes are passed to the model as text. A note cannot change an amount, because code computes every figure and the payment must equal the compiled review exactly. A note could still mislead the model into stopping early or not requesting a payment. On the two live inputs that carry an instructing note (eval 31 and qa/fresh j5, one run each) the outcome was unchanged; two runs do not rule it out.

## Open defects found by QA

| ID  | Severity              | Owner                          | Defect                                                                                                                                                                                                                                                                                             | Evidence                                                                                              |
| --- | --------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| D1  | High for the live run | Worker 1 (CLI), Worker 2 (API) | **Fixed on ab/integration `4b8a41f` (re-verified by QA).** A malformed input makes the CLI exit with a raw JavaScript stack trace before any TrueForge session starts. The policy requires a `FORMAT` result with a location. If a judge's hard case is malformed, there is no session to show.    | `node src/main.ts --fixture qa/blind/cases/b29-trailing-comma.json` prints an uncaught `SyntaxError`. |
| D2  | Medium                | Worker 2                       | **Fixed on ab/integration `4b8a41f` (re-verified by QA).** A file that is not valid UTF-8 (for example UTF-16 saved from a Windows editor) raises `TypeError` from `load`, not `FORMAT`. Callers that classify only `ZodError`, `SyntaxError` and `Error("FORMAT")` treat it as a crash.           | UTF-16 copy of sample 01 through `load`. A UTF-8 file with a BOM is accepted correctly.               |
| D3  | Low                   | Worker 2                       | **Fixed on ab/integration `4b8a41f` (re-verified by QA).** `FORMAT` errors for duplicate keys, oversize files and non-integer number literals are thrown as a bare `Error("FORMAT")` with no location. Schema violations do carry a path. The policy says every `FORMAT` returns a location.       | `b28`, `b40`, `b46` in `qa/blind/cases`.                                                              |
| D7  | Medium                | Worker 2                       | **Fixed on ab/integration `9976eed` (re-verified by QA).** When a claimed ref has no proof record, the evidence cites `/proofs` with value `null`, but that field holds an array. The decision (PROOF) is right; the citation is not. Fails eval case 18 and blind case b23 on the citation check. |

## Specification notes

- The policy says claimed refs are checked "in ascending lexical order". The implementation uses ASCII code-point order: `-`, digits, `A–Z`, `_`. So `B10` precedes `B2` and `AB` precedes `A_1`. The judge rubric states this explicitly. A locale-aware sort would give a different stop on `qa/blind/cases/b23`.
- Number literals must be plain integers. `100.0` and `1e3` are rejected as `FORMAT` even though their value is whole.
- `-0` is accepted and treated as 0.
- When both `KEYS` and `DUP_CONFLICT` apply, `KEYS` is reported. The policy lists them in that order within one step and does not say so outright.

## Re-check against later evidence

- Report only. It proposes clawback and top-up candidates; it cannot post, reverse or recover anything, and the module has no ledger write path.
- A month book (`eval/month/...`) carries no decisions and no receipts. Without `--assume-paid` or `--ledger`, nothing counts as paid, so no clawback can appear. `--assume-paid` is an assumption and the report says so.
- Agencies are not part of the report. With `--month` the agency appears only in the scope note and in evidence file names; there is no per-agency clawback or top-up total, and the close's scorecard is not updated by a re-check.
- The same ref on two invoices is listed whatever the agency. The sample book reuses refs A to E as labels on every invoice, so all five are listed there. Whether a ref is unique across agencies is a policy question that is not settled.
- Later evidence is matched to an invoice by the invoice id inside the file. One later file per invoice; two files for one invoice are reported as ambiguous and neither is used.
- The desk and `/api/recheck` cover only the runs this server process has seen (at most 2,000 kept records, 16 kept reports, lost on restart). Receipts posted to a file ledger before the server started are counted but not re-checked.
- A later file may change only settled, pending, reversed, received, a missing assigned date, bank_net, credited and paid. A corrected claim amount or rate is treated as a different invoice, not a re-check.
- If the later `paid` rose by exactly this run's receipt, the report flags it but does not net it off.
- A month book is capped at 20 invoices by the close's `scan()`; the re-check inherits that cap for `--month`.
