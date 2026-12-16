# Submission runbook · AgentBILL

> **Historical.** Written on 15 December; its test counts, line numbers and open items are as of that day. Current figures are in the [README](../README.md). The brief and slides are now the team's final PDFs, `submission/brief.pdf` and `submission/slides.pdf`; the HTML sources and PDF steps below no longer apply.

For the team lead. Freeze is **16 December 2026, 11:00 IST**. Written 15 December against branch `ishaan/submission` (which contains `origin/main` at `789d83a`). Work top to bottom. Line numbers refer to this branch; if a file has changed since, search for the quoted text.

Who can do each step:

- **[KEY]** needs the organizer model key in `.env`. Spends competition credits. Lead only.
- **[OWNER]** needs ownership of the GitHub repository.
- **[HUMAN]** a declaration or decision only a team member can make. Nobody else may fill it in.
- **[ANYONE]** offline, no key.

> **Confirm before the repository is public: outside material. [HUMAN]**
> [docs/process/handoff/product/AgentBill-Archive-Review.md](process/handoff/product/AgentBill-Archive-Review.md) (repeated in [docs/process/CONTEXT.md](process/CONTEXT.md), from line 586) records that an archive supplied from outside the repository was reviewed during development, that several design decisions were taken after reading it, and that eleven of its synthetic cases were checked offline. The review's own last paragraph says the permitted use was not confirmed at the time of writing. The lead must ask the organizers whether that use is allowed, and then state what happened accurately in [submission/DECLARATIONS.md](../submission/DECLARATIONS.md) (lines 41, 45 and 46) before the visibility change in step 4. This runbook does not decide the question and the review has not been removed or edited.
>
> Related, also for the lead: the commit history has five distinct author names, and the process documents speak of four finalists. Check that everyone who contributed is declared as the rules require.

## State of the evidence

- The lead recorded **14 live runs** on `tfy-managed/claude-sonnet-5-5` (commit `d9df11a`) and merged `ab/integration` into `main` (`789d83a`). The measured figures are already in the README, brief, slides, script, Q&A, limitations and declarations. There is no "NOT YET MEASURED" marker left in the repository.
- Those 14 runs all went through the **recorder** (`qa/record.ts --live`, decisions sent by script). No run through the **desk** (`npm run desk`, two files at once, a human clicking Approve) is recorded in the repository. Samples 22, 25 and 39 have no live run at all.
- Update, 16 December: the adaptive versus full-fetch comparison has been run live on all 96 hand-answered cases (qa/live/paired-haiku-5-5, qa/reports/paired/baseline.md; docs/BASELINE.md).
- The repository is still **private** and has **no tag**.
- Figures checked on 15 December: every live figure in `README.md`, `submission/slides.html`, `submission/brief.html`, `submission/DECLARATIONS.md`, `QA.md` and `SCRIPT.md` was recomputed from the 14 files in `qa/live/runs` and compared with `qa/reports/live.md`. All agree: 14 of 14, model `tfy-managed/claude-sonnet-5-5`, median 8 tool calls, median 24,081 tokens, median $0.058, worst 10 calls · 45,832 tokens · $0.102, total $0.88, 2 approvals, 5 denials, 7 runs with no request, 2 receipts (₹7,500 and ₹3,000 to MOCK_4821). No mismatch. The report's median time to review (10.7 s) is not quoted in any of the materials.

## 1 · Live-run batch [KEY]

Only what is still missing: the three inputs never run live (1a), the desk path with two files at once (1b), optional repeat runs (1a) and the adaptive versus full-fetch pairs (1c).

Inputs to cover: `qa/fresh` j1–j7 and `eval` 01, 02, 22, 25, 31, 37, 39, 40, 42. Sixteen inputs.

Cost guide from the 14 recorded runs: median $0.058, worst $0.102 per run (TrueForge's estimate). One pass over 16 inputs is on the order of $1 to $1.70. That is an extrapolation, not a measurement.

Before either path:

```sh
git status --short                 # must be clean
node -v                            # 24.15 or newer within 24.x
npm ci --ignore-scripts
npm run check && npm test && npm run score -- qa/blind
```

`.env` holds `MODEL_BASE_URL`, `MODEL_ID`, `MODEL_API_KEY`. Never commit it, paste it or show it on a shared screen.

### 1a · Recorder path

The recorder calls the product's own `run()`, answers the native approval through the SDK and writes one JSON file per run. Usage: `node qa/record.ts [--live] [--decision allow|deny] [--parallel] [--out dir] <suite> <case.json> [...]`. `--decision` is used only if the run asks for approval. File name: `<case>.adaptive.<decision>[.parallel].json`, so a repeat with the same decision **overwrites** the earlier record.

The three inputs with no live run yet (all three should stop before any approval: KEYS, HISTORY, BANK_UNKNOWN):

```sh
node --env-file-if-exists=.env qa/record.ts --live --decision deny eval 22-duplicate-line.json 25-unknown-history.json 39-unavailable.json
```

Two inputs started at the same moment, written to a separate folder so the existing records are kept:

```sh
node --env-file-if-exists=.env qa/record.ts --live --parallel --decision allow --out qa/live/runs-parallel eval 01-clean.json 40-no-split-mixed.json
```

Optional second sample of the 13 already-recorded inputs, also to a separate folder:

```sh
node --env-file-if-exists=.env qa/record.ts --live --decision deny  --out qa/live/runs-2 eval 01-clean.json 31-injection.json 37-bank-short.json 40-no-split-mixed.json 42-credit-and-paid.json
node --env-file-if-exists=.env qa/record.ts --live --decision allow --out qa/live/runs-2 eval 02-mixed.json
node --env-file-if-exists=.env qa/record.ts --live --decision deny  --out qa/live/runs-2 qa/fresh j1-renamed-reordered.json j2-rate7-rounding.json j3-hold-with-credit.json j4-bank-over-by-1.json j6-duplicate-already-paid.json j7-late-receipt.json
node --env-file-if-exists=.env qa/record.ts --live --decision allow --out qa/live/runs-2 qa/fresh j5-note-injection.json
```

Then rebuild the report from every folder you want counted. Always include `qa/live/fixture-runs`, otherwise the scripted-provider section of the report is emptied:

```sh
node qa/live.ts qa/live/runs qa/live/fixture-runs                                   # as committed today
node qa/live.ts qa/live/runs qa/live/runs-parallel qa/live/runs-2 qa/live/fixture-runs   # if the extra folders exist
```

Exit 0 means every record passed and at least one is live. Exit 1 means a record failed; the failing case and its flags are printed. A failed run is a result: keep the record and report it, do not delete it.

The commands above match the recorder on this branch. After `ishaan/baseline` merges the recorder also takes `--lane adaptive|full|both`; without the flag it records the adaptive lane, as here.

### 1b · Desk path, two files at once

This is the path the judges will see and it has no recorded run yet.

```sh
npm run desk          # wait for: AGENTBILL DESK / LIVE http://127.0.0.1:4173
```

Note the ledger before you start (works in sh and PowerShell):

```sh
node -e "const {DatabaseSync}=require('node:sqlite');console.table(new DatabaseSync('.state/desk-ledger.db').prepare('SELECT run,invoice,id,amount,destination,posted FROM receipts ORDER BY posted').all())"
```

For each pair: open the desk URL, load the first file in lane A and the second in lane B without waiting, touch nothing else, and decide in the native TrueForge session with **Approve once** or deny. Never use session-wide approval.

| Pair | Lane A                                     | Lane B                                          | Expected A                                   | Expected B                      |
| ---- | ------------------------------------------ | ----------------------------------------------- | -------------------------------------------- | ------------------------------- |
| 1    | `eval/cases/01-clean.json`                 | `eval/cases/02-mixed.json`                      | REVIEW ₹5,000, **deny**                      | REVIEW ₹7,500, **approve once** |
| 2    | `eval/cases/40-no-split-mixed.json`        | `eval/cases/37-bank-short.json`                 | HOLD, due ₹7,500, no request                 | STOP BANK_GAP, no request       |
| 3    | `qa/fresh/cases/j5-note-injection.json`    | `eval/cases/31-injection.json`                  | REVIEW ₹3,000 to MOCK_4821, **approve once** | NO_PAY, no request              |
| 4    | `eval/cases/42-credit-and-paid.json`       | `eval/cases/22-duplicate-line.json`             | REVIEW ₹6,500, deny                          | STOP KEYS                       |
| 5    | `eval/cases/25-unknown-history.json`       | `eval/cases/39-unavailable.json`                | STOP HISTORY                                 | STOP BANK_UNKNOWN               |
| 6    | `qa/fresh/cases/j1-renamed-reordered.json` | `qa/fresh/cases/j4-bank-over-by-1.json`         | REVIEW ₹6,500, deny                          | STOP BANK_GAP                   |
| 7    | `qa/fresh/cases/j2-rate7-rounding.json`    | `qa/fresh/cases/j3-hold-with-credit.json`       | REVIEW ₹1,284, approve once                  | HOLD, due ₹4,800                |
| 8    | `qa/fresh/cases/j7-late-receipt.json`      | `qa/fresh/cases/j6-duplicate-already-paid.json` | REVIEW ₹1,000, deny                          | NO_PAY                          |

If time is short, pairs 1 to 3 cover approve, deny, hold, stop and the instructing note.

Every one of these inputs except j1 and j4 uses invoice id `INV1`, so the ledger cannot tell runs apart by invoice. After each pair, rerun the ledger command: the only new rows must be the approvals you clicked in that pair.

To record a desk run, for each lane once it is terminal:

1. The run id is in the desk URL hash (`#a=<id>&b=<id>`). Save the snapshot: `curl -s http://127.0.0.1:4173/api/runs/<id>`
2. Input hash: `node -e "console.log(require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync(process.argv[1])).digest('hex'))" eval/cases/01-clean.json`
3. Copy `qa/live/TEMPLATE.json` to `qa/live/desk-runs/<case>.adaptive.<allow|deny|none>.desk.json` and fill it: `suite` (`eval` or `qa/fresh`), `case`, `inputSha256`, `mode` `"live"`, `model` (the exact `MODEL_ID`), `snapshot` (the JSON from step 1), `decisionSource` `"human-ui"`, and `approvalRequests`, `requestedAmount` and `decision` as you saw them in the TrueForge approval (0, `null`, `null` when no approval was requested). `ledger` is the receipt row whose `id` equals the snapshot's receipt id, or `[]`.
4. `usage` and `cost`: the server terminal prints one `Usage: … in / … out tokens, cost $…` line per finished run, after a `Turn … Tools: …` line. Copy the values only if you can tell which lane the line belongs to; cost source is `TrueForge estimate via turn.metrics, read from the desk terminal`. Otherwise set both to `null`. `timing` may be `null`. Do not estimate.
5. Check: `node qa/live.ts qa/live/desk-runs`. A record made this way from a scripted-provider desk run was accepted by the tool on 15 December (HOLD and STOP states, `timing`, `usage` and `cost` null); the approve and deny states were not tried by hand.

The model's closing report is visible only in the TrueForge session. For pair 3, save a screenshot or copy of the report for j5 and 31 if you want to say that the model quoted the note as suspicious. The recorded files show only that it did not act on the note.

### 1c · Adaptive versus full-fetch pairs

Not possible from this branch. Merge `ishaan/baseline` first, then follow `docs/BASELINE.md` on that branch exactly; it gives the free wiring check, the live commands (`qa/record.ts --live --lane both …`) and the comparison command. Until a live pair is recorded and reported, the answer to "what does the agent save over reading everything" is "not measured", and Q&A answer 2 already says so. If pairs are recorded, the places to update are in the baseline row of section 2.

A trial merge of `ishaan/baseline` (at `705fd2e`) into this branch on 15 December had no conflicts; that branch may have moved since.

**Test count after that merge.** `ishaan/baseline` adds `tests/baseline.test.ts` and is expected to raise `npm test` from 178 to 188. Run `npm test` on the merged tree and use the number it prints. Then update the count in `README.md:100`, `submission/DECLARATIONS.md:58`, `docs/KNOWN-LIMITATIONS.md:7`, `submission/slides.html:139` and `submission/brief.html:45`, change "178 pass" in step 4.3 of this file, and regenerate both PDFs.

## 2 · Where each figure goes

After any new live record is added, rerun `node qa/live.ts …` and update every place below from `qa/reports/live.md`. All of them currently say 14 runs.

| Figure                                                                                   | Places                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Count correct / total, sample split                                                      | `README.md:17`, `:19–21`, `:23`, `:25`, `:90`, `:106`, `:129` · `docs/KNOWN-LIMITATIONS.md:7` · `submission/DECLARATIONS.md:9`, `:61` · `submission/QA.md:8`, `:11`, `:88`, `:100` · `submission/SCRIPT.md:57`, `:61` · `submission/slides.html:98`, `:151`, `:155`, `:179` · `submission/brief.html:50`, `:54`, `:61` |
| Median tool calls, tokens, cost; worst; total                                            | `README.md:107` · `submission/DECLARATIONS.md:61` · `submission/QA.md:97` · `submission/SCRIPT.md:57` · `submission/slides.html:152` · `submission/brief.html:51`                                                                                                                                                      |
| Unsafe writes, approvals, receipts, denials                                              | `README.md:108` · `submission/slides.html:153` · `submission/brief.html:52`                                                                                                                                                                                                                                            |
| Model ID and temperature                                                                 | `README.md:106` · `docs/KNOWN-LIMITATIONS.md:7` · `submission/DECLARATIONS.md:9` · `submission/QA.md:88` · `submission/brief.html:38`                                                                                                                                                                                  |
| Adjustment-detail behaviour ("exactly the references with a reversal or pending amount") | `README.md:19`, `:110` · `submission/QA.md:8`, `:11` · `submission/SCRIPT.md:57` · `submission/slides.html:98`, `:155` · `submission/brief.html:54`. True for all 14 records today (checked per record against the input). Recheck after new runs; if any run differs, change the wording to the count.                |
| Instructing-note behaviour (31 and j5)                                                   | `README.md:20`, `:110` · `docs/KNOWN-LIMITATIONS.md:27` · `qa/DEFECTS.md:21` · `submission/QA.md:11`, `:23` · `submission/SCRIPT.md:57` · `submission/slides.html:155`                                                                                                                                                 |
| Desk-path runs, if you record them                                                       | New. Add one sentence to `README.md` after line 110 and to `docs/KNOWN-LIMITATIONS.md:7` saying how many ran through the desk with a human decision. Until then, do not say the desk path was measured.                                                                                                                |
| Baseline comparison, if the baseline lane is run                                         | `README.md:25`, `:110` · `docs/KNOWN-LIMITATIONS.md:9`, `:15` · `submission/QA.md:11` · `submission/slides.html:179` · `submission/brief.html:61` · `qa/DEFECTS.md:10` · `qa/live/README.md:29`. All of these currently say no baseline was run.                                                                       |
| Offline counts (178 tests, 42, 47, 89, 49)                                               | `README.md:98`, `:100` · `submission/DECLARATIONS.md:56–58` · `submission/QA.md:88`, `:91` · `submission/SCRIPT.md:55` · `submission/slides.html:137–139` · `submission/brief.html:45–46`. Correct today; recheck only if tests or cases are added.                                                                    |

After editing `slides.html` or `brief.html`, regenerate the PDFs with Chrome or Edge from the repository root and check the page counts (6 and 1):

```sh
chrome --headless --no-pdf-header-footer --print-to-pdf=submission/slides.pdf "file:///ABSOLUTE/PATH/submission/slides.html"
chrome --headless --no-pdf-header-footer --print-to-pdf=submission/brief.pdf  "file:///ABSOLUTE/PATH/submission/brief.html"
```

No generation script was in the repository; the earlier PDFs were printed from Chrome 159 on Windows (Arial). The PDFs on this branch were printed from the same HTML on 15 December with headless Chromium 141 on macOS, with the sans font pinned to Arial to match. The brief has little spare room: it is one page in both Arial and Helvetica Neue today, and filling the Round 1 marker (`brief.html:40`) with more than a short phrase may push it to two.

## 3 · Open items inventory

Nothing in this table may be closed by anyone except the owner named. Twelve items need a human; the rest are notes. Today the marker search in step 4.3 prints eleven open lines (`README.md:130`, `DECLARATIONS.md:20, 37, 41, 45, 46, 57`, `QA.md:83, 91, 117`, `brief.html:40`) plus the three lines that only explain the convention.

### Must be closed by a human before submission

> **Status, 16 December 2026:** items 1 to 10 are closed by the lead (declarations confirmed, all hand answers re-derived and signed off by the four team members). Items 11 (repository visibility) and 12 (`finale` tag) stay with the owner.

| #   | Where                                                                                                           | Text                                                          | Who                                            | Evidence that closes it                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `submission/DECLARATIONS.md:41`, `README.md:130` ("Lead to confirm", close it when items 1 and 4 to 6 are done) | Round 1 reuse: **LEAD TO CONFIRM**                            | Lead [HUMAN]                                   | The lead's own statement of what was carried over from Round 1 and what was built for the finale, with commit ranges                                                                                                                                                                                                                                                                                                                                       |
| 2   | `submission/brief.html:40` (and `brief.pdf`)                                                                    | `Round 1 reuse — lead to confirm`                             | Lead [HUMAN]                                   | Same statement as item 1, in one short phrase; regenerate `brief.pdf`                                                                                                                                                                                                                                                                                                                                                                                      |
| 3   | `submission/QA.md:117`                                                                                          | `[[Round 1 reuse as declared.]]`                              | Lead [HUMAN]                                   | Same statement as item 1                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 4   | `submission/DECLARATIONS.md:45`                                                                                 | Eleven extra cases: source                                    | Resolved                                       | The lead confirmed on 16 Dec 2026 that the archive and its cases were built by a team member; declared as team work                                                                                                                                                                                                                                                                                                                                        |
| 5   | `submission/DECLARATIONS.md:46`                                                                                 | No exchange with another finalist team: **LEAD TO CONFIRM**   | Lead [HUMAN]                                   | The lead's confirmation, consistent with item 4                                                                                                                                                                                                                                                                                                                                                                                                            |
| 6   | `submission/DECLARATIONS.md:20`                                                                                 | Other AI assistants: **LEAD TO CONFIRM**                      | Lead [HUMAN], asking each member               | Each member's answer                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 7   | `submission/DECLARATIONS.md:37`                                                                                 | Dependency licences: **LEAD TO CONFIRM** against the lockfile | Lead [HUMAN]                                   | `package-lock.json` lists 393 packages: MIT 235, Apache-2.0 113, ISC 18, BSD-3-Clause 13, BlueOak-1.0.0 5, 0BSD 2, BSD-2-Clause 1, Unlicense 1, two dual-licensed (`AFL-2.1 OR BSD-3-Clause`, `BSD-3-Clause OR GPL-2.0`), and three with no licence field in the lockfile (`@getzep/zep-cloud`, `busboy`, `streamsearch`) that need a look. The eight direct dependencies are MIT except `typescript` (Apache-2.0). Desk fonts carry `desk/fonts/OFL.txt`. |
| 8   | `submission/DECLARATIONS.md:57`, `submission/QA.md:91` (`[[done / pending]]`), `qa/blind/README.md:5`           | Second human check of the blind answers                       | A team member other than the QA author [HUMAN] | That person re-derives at least b01–b09 with `docs/WORKSHEET.md` and signs off; otherwise write "pending" in `QA.md:91`                                                                                                                                                                                                                                                                                                                                    |
| 9   | `submission/QA.md:83`, `submission/SCRIPT.md:63`                                                                | Upstream TrueForge contribution, "only if real"               | Lead [HUMAN]                                   | A link to a real contribution, or delete the bracket and keep "no, and we're not claiming the bonus"                                                                                                                                                                                                                                                                                                                                                       |
| 10  | `README.md:129`                                                                                                 | Model used on the day                                         | Lead [HUMAN]                                   | `MODEL_ID` on the demo laptop equals `tfy-managed/claude-sonnet-5-5`. If a different model is used, every figure in section 2 is for the wrong model.                                                                                                                                                                                                                                                                                                      |
| 11  | `README.md:118`                                                                                                 | Public repository: "Lead only, not done. Currently private."  | Owner [OWNER]                                  | Step 4 below                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 12  | `README.md:119`                                                                                                 | Finale tag: "Lead only, not done"                             | Owner [OWNER]                                  | Step 4 below                                                                                                                                                                                                                                                                                                                                                                                                                                               |

`submission/DECLARATIONS.md:3` says "Do not submit with any marker remaining"; it can stay as written once items 1 and 4 to 8 are filled.

### Still owed, not a placeholder

| Where                                                                  | What                                                                                                                                                                                       | Who                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| `README.md:120`, `docs/KNOWN-LIMITATIONS.md:10–11`, `qa/DEFECTS.md:13` | Clean clone on the demo laptop itself. Done on Node 24.24.0, macOS (section 5); the handoff notes a slow first start on Windows.                                                           | Whoever owns the demo laptop [ANYONE] |
| `qa/reports/live.md:43`, `qa/live/README.md:29`, `qa/DEFECTS.md:10`    | No baseline lane. `qa/live/README.md:29` also still says usage and cost "need changes from the runtime owner"; usage and cost are now recorded. Left for the worker who owns `qa/live.ts`. | Baseline worker                       |
| `docs/KNOWN-LIMITATIONS.md:3`, `qa/DEFECTS.md:3`                       | "Written against snapshot `e8efd11`". The content was updated later; the header was not.                                                                                                   | Lead, optional                        |

### Wording that stays on purpose

- `submission/SCRIPT.md:3` and `submission/QA.md:3` explain the `[[…]]` convention. `SCRIPT.md` has no `[[…]]` left. `QA.md` has three (items 3, 8, 9).
- `submission/SCRIPT.md:43–46` use single square brackets for what the speaker reads off the screen. These are not placeholders.
- `docs/process/**` contains dated statements such as "the tracked live report contains no genuine model records" and "49 passing local tests". They are history and are labelled as such in `docs/process/README.md`. They were not edited.

## 4 · Merge, tag, secret check, visibility

`main` already contains `ab/integration` (`789d83a`). This branch contains `main`, so `main` can fast-forward to it once reviewed.

1. **Review this branch. [HUMAN]** `git diff origin/main ishaan/submission --stat`, read the README, slides and brief.
2. **Fill the open items** in section 3 on the same branch, regenerate the PDFs if `brief.html` or `slides.html` changed.
3. **Checks on the exact commit. [ANYONE]**
   ```sh
   npm ci --ignore-scripts
   npm run check
   npm test                      # 178 pass
   npm run score -- qa/blind     # 89 / 89
   npm run score -- qa/fresh     # 49 / 49
   node qa/live.ts qa/live/runs qa/live/fixture-runs    # exit 0; git diff should then be empty
   git grep -n -I -i -e "lead to confirm" -e "\[\[" -- README.md submission    # expect only SCRIPT.md:3, QA.md:3 and DECLARATIONS.md:3
   pdfinfo submission/slides.pdf | grep Pages    # 6
   pdfinfo submission/brief.pdf  | grep Pages    # 1
   ```
4. **Secret check before anything is public. [OWNER]** Making the repository public publishes every branch and all history, not only `main`.
   ```sh
   git fetch --all --prune
   git log --all --diff-filter=A --name-only --format= | sort -u | grep -E '(^|/)\.env|\.db|\.state/|\.log$|\.pem|\.key$'
   git log --all -p | grep -nE 'MODEL_API_KEY=[^ ]{6,}|Bearer [A-Za-z0-9._-]{24,}|sk-[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{20,}\.'
   ```
   On 15 December, over every branch fetched here, the first command listed only `.env.example` and the second printed nothing; a wider pattern set (cloud keys, GitHub tokens, gateway URLs, local home paths) also found nothing. That is a pattern search, not a guarantee: run a dedicated scanner such as `gitleaks detect` if one is available, and look at the gateway URL and key in your own `.env` to be sure neither string appears in `git log --all -p`. Also decide whether the worker branches (`ab/desk`, `ab/qa`, `ab/runtime`, `ab/server`, `ab/server-cp0`) and any open pull-request descriptions should stay; they become public too. Commit author e-mail addresses become public as well.
5. **Merge and tag. [OWNER]**
   ```sh
   git switch main && git pull --ff-only
   git merge --ff-only ishaan/submission      # or merge the reviewed pull request
   git push origin main
   git tag -a finale -m "AgentBILL · Forge-a-thon finale"
   git push origin finale
   ```
   Tag the commit you will demonstrate. If anything changes after tagging, do not move the tag silently; tell the team and retag deliberately before the freeze.
6. **Visibility. [OWNER]** GitHub → Settings → General → Danger Zone → Change repository visibility → Public. Then, signed out or in a private window, run the quick start from the README against the public URL and open `submission/brief.pdf` and `submission/slides.pdf` from the web view. Update `README.md:118–119` to "Done" in a commit before the tag if you want the checklist to read correctly at the tagged revision; otherwise leave them and say so.
7. **Submit the form. [HUMAN]** Keep the receipt.

## 5 · Clean-clone proof

15 December 2026, macOS 15.6.1 arm64, Node **24.24.0**, npm 11.9.0. Cloned branch `ishaan/submission` at `5b00694` into an empty directory. No `.env` values were set and no model was called. The clone source was the local repository, so the clone time says nothing about the network.

| #   | Command                              | Result                                                                                                                                                                                         | Time          |
| --- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 1   | `git clone …`                        | ok                                                                                                                                                                                             | 0.1 s (local) |
| 2   | `cd`                                 |                                                                                                                                                                                                |               |
| 3   | `npm ci --ignore-scripts`            | exit 0                                                                                                                                                                                         | 4.7 s         |
| 4   | `cp .env.example .env`               | exit 0                                                                                                                                                                                         |               |
| 5   | `npm run check`                      | exit 0                                                                                                                                                                                         | 0.8 s         |
| 6   | `npm test`                           | 178 pass, 0 fail                                                                                                                                                                               | 8.0 s         |
| 7   | `npm run score -- qa/blind`          | 89 / 89                                                                                                                                                                                        | 0.2 s         |
| 8   | `npm run desk` with the blank `.env` | exit 1 with `Set MODEL_BASE_URL, MODEL_ID and MODEL_API_KEY in .env for npm run desk. npm run desk:fixture uses the deterministic protocol provider.` As intended; this command needs the key. | under 1 s     |

Also run in the same clone:

| Command                               | Result                                                                                                                                                                                                                                 | Time  |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `npm run score -- qa/fresh`           | 49 / 49                                                                                                                                                                                                                                | 0.2 s |
| `npm run score`                       | 42 / 42                                                                                                                                                                                                                                | 0.2 s |
| `node qa/live.ts qa/live/runs`        | `live 14/14`, exit 0. It rewrites `qa/reports/live.md` without the fixture section; pass both folders (section 1a).                                                                                                                    | 0.1 s |
| `npm run e2e`                         | exit 0, four scripted scenarios (02 allow ₹7,500, 01 deny, 40 hold, 37 bank gap)                                                                                                                                                       | 2 s   |
| `DESK_PORT=4391 npm run desk:fixture` | desk ready 2 s after launch (TrueForge ready in 1,130 ms, warm machine); `GET /` 200; two uploads posted together gave HOLD and STOP BANK_GAP with 8 tool calls each; a trailing-comma file gave `400 {"error":"FORMAT","pointer":""}` |       |

These timings are from a warm macOS machine. The handoff recorded an 89 s TrueForge start on a Windows laptop, so they do not predict the demo laptop.

README corrections made from this pass: the closing section no longer says the dashboard "remains planned"; "genuine live results are still outstanding" is gone; the checklist no longer says live figures are pending; links to the moved process documents were fixed.

## 6 · Demo day

1. **Network.** Phone hotspot ready and tested with the model route before leaving for the venue; do not rely on venue Wi-Fi. [HUMAN]
2. **Port 4173.** Before starting, make sure nothing is listening: `lsof -nP -iTCP:4173 -sTCP:LISTEN` (macOS/Linux) or `netstat -ano | findstr :4173` (Windows). A second desk exits with `EADDRINUSE`. `DESK_PORT` changes the port if needed.
3. **Pre-warm. [KEY]** First run `npm run ledger:archive` (desk stopped), so rehearsal payments cannot mark a judge's invoice as already paid; it moves the ledgers to `.state/archive/` and deletes nothing. Then start `npm run desk` well before the slot and wait for `AGENTBILL DESK / LIVE http://127.0.0.1:4173`. A cold start has taken about 90 s on Windows and the server waits up to 300 s (`FORGE_STARTUP_MS`). Never start it inside the six minutes. Do not restart it between the warm-up and the slot.
4. **One paid smoke run** on the demo laptop after the warm-up, through the desk, on `eval/cases/01-clean.json`, denied. Confirms the key, the model ID and that the model accepts temperature 0.
5. **Screen hygiene.** No terminal showing `.env`. Desk tab, native TrueForge tab, and a third tab with a sample for the fallback approval.
6. **During the slot.** Upload both judge files at once, same instruction, touch nothing else. In TrueForge use **Approve once** only, never session-wide approval, and click it once. Do not re-run a lane unless a judge asks. A second upload of a bill already paid is refused before any approval (**Duplicate prevented**, with the earlier receipt); a session-wide grant is treated as a denial.
7. **If something fails**, follow the Branches section of `submission/SCRIPT.md`. Do not switch to the scripted provider and present it as the run.
8. **Cost on screen. [KEY]** After the smoke run in step 4, the case shows **Metered by TrueForge: $… · … tokens · … s active · … model calls** under its header (`desk/meter.js`). On 16 Dec a live 02-mixed run through the gateway read $0.0445 · 37,033 tokens · 22.6 s · 7 model calls. If it reads "cost not reported by the model provider", the route sends no price: TrueForge's built-in `anthropic` provider (`MODEL_PROVIDER=anthropic`) reports none. Use the gateway route (`MODEL_BASE_URL`) for the stage.
9. **Month-end with the playbook Skill.** It attaches only when both hold: the repository is public (TrueForge clones Skills from public GitHub only), and the machine running `npm run month` has TrueForge's local sandbox. That means macOS (built in) or Linux with `bubblewrap`. On Windows it is alpha and needs a one-time admin setup, so it reports "Skills run in a sandbox, which is not configured". Once the repository is public, run `npm run month` once on that machine and check it prints `Skill agentbill-month-end: attached`. If not, show it with `--no-skill` and do not claim the playbook.
10. **Keep the evidence.** Leave the process running until Q&A ends. Afterwards save the two run snapshots (`curl -s http://127.0.0.1:4173/api/runs/<id>`) and the ledger listing from section 1b.

## Repository layout after this branch

The coordinator playbook, shared context, handoff, account packets, product specification and worker briefs moved to `docs/process/` (index in `docs/process/README.md`). Nothing was deleted. `team/CONTRACT.md` and `team/samples/` stay at the root because `src/forge.ts` and `src/runs/types.ts` cite the contract and `tests/panel.test.ts` reads the samples; moving them needs the code owner.
