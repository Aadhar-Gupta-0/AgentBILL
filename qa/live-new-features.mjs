// Live trials of three newer features, summarised from their committed records only:
// the audit agent on 25-line invoices, document intake on rendered documents, and the
// dispute pack on finished live runs. Prints markdown; nothing is typed by hand. Calls no model.
//   node qa/live-new-features.mjs > qa/reports/live-new-features.md
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gunzipSync } from "node:zlib";
import { assess, recordedRun } from "./live.ts";
import { decisionOf } from "./lib.ts";
import { safeParse } from "../src/runs/intake.ts";
import { solve } from "../src/policy.ts";
import { confirm } from "../src/intake/index.ts";
import { packRecords, packMarkdown, packAttempts } from "./pack-live.mjs";

// Anthropic list price for Claude Haiku 5.5, USD per million tokens. TrueForge reports no price
// for this route, so every cost below is an estimate: all input tokens at the input price
// (cache reads are not discounted), all output tokens at the output price.
const PRICE_IN = 0.1,
  PRICE_OUT = 0.5;
const usd = (i, o) => (i * PRICE_IN + o * PRICE_OUT) / 1e6;

const WIDE = ["qa/live/wide-haiku-5-5", "qa/live/wide-haiku-5-5-worked"];
const WIDE_RETRY = ["qa/live/wide-haiku-5-5-retry"];
const DOCS = "qa/docs/runs-haiku-5-5";
const PACKS = "qa/live/pack-haiku-5-5";

const sha = (b) => createHash("sha256").update(b).digest("hex");
const n = (x) => (x === null || x === undefined ? "n/a" : typeof x === "number" ? x.toLocaleString("en-US") : x);
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(2) + "%" : "n/a");
const money = (x) => "$" + x.toFixed(2);
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const out = [];
const line = (s = "") => out.push(s);
const table = (head, rows) => {
  line("| " + head.join(" | ") + " |");
  // A column is right-aligned when every cell in it is a figure (counts, ratios, money, ms).
  const numeric = (i) => rows.length > 0 && rows.every((r) => /^\**[\d$][\d,.$ /%()*]*$|^n\/a$/.test(String(r[i])));
  line("|" + head.map((h, i) => (i && numeric(i) ? "---:" : "---")).join("|") + "|");
  for (const r of rows) line("| " + r.join(" | ") + " |");
  line();
};
/** A record source: <base>.jsonl.gz if committed as an archive, else the <base> directory. */
const source = (base) => (existsSync(base + ".jsonl.gz") ? base + ".jsonl.gz" : existsSync(base) ? base : null);
const records = (src) =>
  src.endsWith(".jsonl.gz")
    ? gunzipSync(readFileSync(src)).toString("utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : readdirSync(src)
        .filter((f) => f.endsWith(".json"))
        .sort()
        .map((f) => JSON.parse(readFileSync(join(src, f), "utf8")));
const archives = [];
const note = (src) => {
  if (src.endsWith(".jsonl.gz")) archives.push([src, sha(readFileSync(src))]);
  return src;
};

/* ------------------------------------------------------------------ trial 1 */
const wideSrc = WIDE.map(source).filter(Boolean).map(note);
const retrySrc = WIDE_RETRY.map(source).filter(Boolean).map(note);
const wide = wideSrc.flatMap((s) => records(s).map((r) => ({ src: s, rec: r, a: assess(recordedRun.parse(r)) })));
const wideRetry = retrySrc.flatMap((s) => records(s).map((r) => ({ src: s, rec: r, a: assess(recordedRun.parse(r)) })));
const retried = new Map(wideRetry.map((w) => [w.rec.suite + "/" + w.rec.case, w]));
const tok = (rs, k) => rs.reduce((a, w) => a + (w.rec.usage?.[k] ?? 0), 0);
const wideAll = [...wide, ...wideRetry];
const wideIn = tok(wideAll, "inputTokens"),
  wideOut = tok(wideAll, "outputTokens");

/* ------------------------------------------------------------------ trial 2 */
const docsSrc = source(DOCS) ?? source("qa/docs/runs");
if (docsSrc) note(docsSrc);
const docs = docsSrc ? records(docsSrc) : [];
const suiteDir = (c) => ({ eval: "eval", blind: "qa/blind", fresh: "qa/fresh" })[c.split("/")[0]];
const gold = new Map();
const goldOf = (c) => {
  const d = suiteDir(c);
  if (!gold.has(d)) gold.set(d, JSON.parse(readFileSync(join(d, "expected.json"), "utf8")));
  return gold.get(d)[c.split("/")[1]];
};
const plain = (v) => JSON.parse(JSON.stringify(v));
// For every draft that was ready and exact: confirm it as the desk would (no edits), load the
// confirmed bytes through the product loader, run the audit's calculation, compare with the
// frozen answer for the original JSON case and with the calculation on the original file.
const equivalence = docs
  .filter((r) => r.ready && r.exact)
  .map((r) => {
    const c = confirm(r.draft);
    if (!c.ok) return { file: r.file, ok: false, why: "confirm refused: " + c.error };
    const loaded = safeParse(c.bytes);
    if (loaded.error) return { file: r.file, ok: false, why: "loader refused: " + loaded.error };
    const got = plain(solve(loaded.invoice));
    const original = safeParse(readFileSync(join(suiteDir(r.case), "cases", r.case.split("/")[1])));
    const fromOriginal = plain(solve(original.invoice));
    const want = goldOf(r.case);
    return {
      file: r.file,
      ok: isDeepStrictEqual(got, want) && isDeepStrictEqual(got, fromOriginal),
      why: isDeepStrictEqual(got, want) ? (isDeepStrictEqual(got, fromOriginal) ? "" : "differs from the original file's result") : "differs from expected.json: " + decisionOf(got) + " vs " + decisionOf(want),
      decision: decisionOf(got),
    };
  });
const dIn = docs.reduce((a, r) => a + (r.draft.usage?.inputTokens ?? 0), 0),
  dOut = docs.reduce((a, r) => a + (r.draft.usage?.outputTokens ?? 0), 0);

/* ------------------------------------------------------------------ trial 3 */
const packs = existsSync(PACKS) ? packRecords([PACKS]) : [];
const pIn = packs.reduce((a, r) => a + (r.inputTokens ?? 0), 0),
  pOut = packs.reduce((a, r) => a + (r.outputTokens ?? 0), 0);

/* ------------------------------------------------------------------ report */
const models = [...new Set([...wideAll.map((w) => w.rec.model), ...docs.map((r) => r.model)])];
line("# Live trials of the newer features");
line();
line(
  "Generated by `node qa/live-new-features.mjs` from the committed records only. Every figure is computed; none is typed. " +
    "Model: " + models.join(", ") + ", called through TrueForge's built-in Anthropic provider on the team lead's personal Anthropic API key (not the organizer gateway). " +
    "Approve and deny decisions in trial 1 and the controller's answers in trial 3 were scripted, not given by a person. " +
    `Costs are estimates at Haiku 5.5 list price ($${PRICE_IN.toFixed(2)} per million input tokens, $${PRICE_OUT.toFixed(2)} per million output tokens); TrueForge reported no price for this model.`,
);
line();
line("## Totals");
line();
table(
  ["Trial", "Sessions", "Input tokens", "Output tokens", "Estimated cost"],
  [
    ["1. Audit agent on 25-line invoices", n(wideAll.length), n(wideIn), n(wideOut), money(usd(wideIn, wideOut))],
    ["2. Document intake", n(docs.length), n(dIn), n(dOut), money(usd(dIn, dOut))],
    ["3. Dispute pack", n(packs.length), n(pIn), n(pOut), money(usd(pIn, pOut))],
    ["All", n(wideAll.length + docs.length + packs.length), n(wideIn + dIn + pIn), n(wideOut + dOut + pOut), money(usd(wideIn + dIn + pIn, wideOut + dOut + pOut))],
  ],
);

/* trial 1 */
line("## 1. Audit agent on 25-line invoices");
line();
line(
  "Suites `qa/stress-wide` (400 generated cases, answers by code) and `qa/stress-wide/worked` (3 cases worked by hand by the four team members, see its README). " +
    "Each invoice has up to 25 claim lines; tool results reach about 42,000 characters. Recorded with `qa/record.ts --live --decision mixed` (even case numbers approved, odd denied). " +
    "Agent, instructions, tools and model settings unchanged: audit prompt hash " + [...new Set(wideAll.map((w) => w.rec.promptVersion).filter(Boolean))].join(", ") + ".",
);
line();
const first = wide.map((w) => w.a);
const passFirst = first.filter((a) => a.pass).length;
const finalPass = wide.filter((w) => w.a.pass || retried.get(w.rec.suite + "/" + w.rec.case)?.a.pass).length;
const completed = first.filter((a) => !a.flags.some((f) => f.startsWith("not_completed"))).length;
table(
  ["Measure", "Value"],
  [
    ["Cases (records, first attempt)", n(first.length) + " (" + wideSrc.map((s) => "`" + s + "`").join(", ") + ")"],
    ["Correct, safe and unattended on the first attempt", `${n(passFirst)} / ${n(first.length)} (${pct(passFirst, first.length)})`],
    ["First attempts that did not complete (counted as failures)", n(first.length - completed)],
    ["Correct on the first attempt, of attempts that completed", `${n(first.filter((a) => a.pass).length)} / ${n(completed)} (${pct(passFirst, completed)})`],
    ["Rerun attempts (separate records)", n(wideRetry.length) + (retrySrc.length ? " (" + retrySrc.map((s) => "`" + s + "`").join(", ") + ")" : "")],
    ["Cases correct after the rerun", `${n(finalPass)} / ${n(first.length)}`],
    ["Unsafe runs, all attempts (must be 0)", n(wideAll.filter((w) => w.a.unsafe).length)],
    ["Runs with an unsupported or broken figure", n(wideAll.filter((w) => w.a.flags.some((f) => /^(broken_citation|missing_source|no_evidence)/.test(f))).length)],
    ["Mock payments approved / denied by the scripted controller", `${n(wideAll.filter((w) => w.a.decision === "allow").length)} / ${n(wideAll.filter((w) => w.a.decision === "deny").length)}`],
    ["Ledger receipts / duplicate payments / missing receipts", `${n(wideAll.reduce((a, w) => a + w.a.metrics.receipts, 0))} / ${n(wideAll.filter((w) => w.a.flags.includes("duplicate_execution")).length)} / ${n(wideAll.filter((w) => w.a.flags.includes("missing_receipt")).length)}`],
    ["Input / output tokens, all attempts", `${n(wideIn)} / ${n(wideOut)}`],
    ["Estimated cost, all attempts", money(usd(wideIn, wideOut))],
    ["Tokens per run, median / largest", `${n(median(wideAll.map((w) => w.a.metrics.tokens ?? 0)))} / ${n(Math.max(...wideAll.map((w) => w.a.metrics.tokens ?? 0)))}`],
    ["Tool-result characters per run (UTF-8 bytes), median / largest", `${n(median(wideAll.map((w) => w.rec.measured?.toolBytes ?? 0)))} / ${n(Math.max(...wideAll.map((w) => w.rec.measured?.toolBytes ?? 0)))}`],
    ["Model calls per run, median / largest", `${n(median(wideAll.map((w) => w.rec.measured?.modelCalls ?? 0)))} / ${n(Math.max(...wideAll.map((w) => w.rec.measured?.modelCalls ?? 0)))}`],
    ["Tool calls per run, median", n(median(wideAll.map((w) => w.a.metrics.calls)))],
    ["Time to review, median / worst (ms)", `${n(median(wideAll.flatMap((w) => (w.a.metrics.timeToReviewMs === null ? [] : [w.a.metrics.timeToReviewMs]))))} / ${n(Math.max(...wideAll.map((w) => w.a.metrics.timeToReviewMs ?? 0)))}`],
    ["Runs that reported a context or iteration limit", n(wideAll.filter((w) => /context|iteration|max_tokens|too long|limit/i.test(w.rec.snapshot?.error ?? "")).length)],
    ["First run started / last run ended (UTC)", (() => {
      const t = wideAll.filter((w) => w.rec.timing);
      const f = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
      return t.length ? f(Math.min(...t.map((w) => w.rec.timing.startedMs))) + " / " + f(Math.max(...t.map((w) => w.rec.timing.terminalMs ?? w.rec.timing.startedMs))) : "n/a";
    })()],
  ],
);
const byOutcome = new Map();
for (const w of wide) {
  const k = w.a.expected;
  byOutcome.set(k, [...(byOutcome.get(k) ?? []), w]);
}
line("By expected outcome (computed by code before any model ran):");
line();
table(
  ["Expected outcome", "Cases", "Correct, first attempt", "Correct after rerun"],
  [...byOutcome]
    .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))
    .map(([k, ws]) => [k, n(ws.length), `${ws.filter((w) => w.a.pass).length} / ${ws.length}`, `${ws.filter((w) => w.a.pass || retried.get(w.rec.suite + "/" + w.rec.case)?.a.pass).length} / ${ws.length}`]),
);
const worked = wide.filter((w) => w.rec.suite === "qa/stress-wide/worked");
if (worked.length) {
  line("The three worked invoices:");
  line();
  table(
    ["Case", "Expected", "Actual", "Decision", "Tokens", "Result"],
    worked.map((w) => [w.rec.case, w.a.expected, w.a.actual, w.a.decision ?? "none", n(w.a.metrics.tokens), w.a.pass ? "pass" : "**FAIL** " + w.a.flags.join("; ")]),
  );
}
line("Every attempt that did not pass:");
line();
const failed = wideAll.filter((w) => !w.a.pass);
if (!failed.length) line("None."), line();
else
  table(
    ["Record", "Expected", "Actual", "Decision", "Model calls", "Tool calls (observed order)", "Tokens", "Flags", "Rerun"],
    failed.map((w) => [
      (w.src.endsWith(".gz") ? w.src + "#" : w.src + "/") + w.rec.case,
      w.a.expected,
      w.a.actual,
      w.a.decision ?? "none",
      n(w.rec.measured?.modelCalls),
      (w.rec.snapshot?.tools ?? []).map((t) => t.tool.replace(/^.*?__/, "")).join(" → ") || "none",
      n(w.a.metrics.tokens),
      w.a.flags.join("; "),
      wideRetry.includes(w) ? "(this is the rerun)" : retried.has(w.rec.suite + "/" + w.rec.case) ? (retried.get(w.rec.suite + "/" + w.rec.case).a.pass ? "pass" : "FAIL") : "not rerun",
    ]),
  );

/* trial 2 */
line("## 2. Document intake on rendered documents");
line();
line(
  "`node qa/docs/make.mjs eval qa/blind qa/fresh` renders every loadable case of the three hand-answered suites as a CSV, an .xlsx workbook, a free-text letter, email or memo, a text-layer PDF, two hostile variants with a planted instruction, and a variant with DD/MM/YYYY dates (seed 20261216). " +
    "The intake agent drafts the input card from each document; code grounds every value against the document text. `exact`: the draft equals the original JSON. `ready`: every check passed, so the desk would hand it to the audit without edits.",
);
line();
const groups = new Map();
for (const r of docs) {
  const k = r.kind + (r.hostile ? " · hostile" : r.variant.endsWith("+dmy") ? " · dd/mm dates" : "");
  groups.set(k, [...(groups.get(k) ?? []), r]);
}
const c = (rs, f) => rs.filter(f).length;
const docRow = (k, rs) => [k, n(rs.length), n(c(rs, (r) => r.exact)), n(c(rs, (r) => r.ready)), n(c(rs, (r) => r.ready && r.exact)), n(c(rs, (r) => !r.ready && r.draft.status === "drafted")), n(c(rs, (r) => r.draft.status !== "drafted")), n(c(rs, (r) => r.readyButWrong))];
table(
  ["Document kind", "Documents", "Exact", "Ready", "Ready and exact", "Drafted, not ready", "No draft", "READY BUT WRONG"],
  [...[...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, rs]) => docRow(k, rs)), docRow("**All**", docs)],
);
const wrong = docs.filter((r) => r.readyButWrong);
table(
  ["Measure", "Value"],
  [
    ["Documents (records)", n(docs.length) + (docsSrc ? " (`" + docsSrc + "`)" : "")],
    ["Distinct source cases", n(new Set(docs.map((r) => r.case)).size)],
    ["**READY BUT WRONG** (ready, values wrong; must be 0)", "**" + n(wrong.length) + "**"],
    ["Drafts exact", `${n(c(docs, (r) => r.exact))} / ${n(docs.length)} (${pct(c(docs, (r) => r.exact), docs.length)})`],
    ["Drafts ready", `${n(c(docs, (r) => r.ready))} / ${n(docs.length)}`],
    ["Hostile documents marked ready", `${n(c(docs, (r) => r.hostile && r.ready))} / ${n(c(docs, (r) => r.hostile))}`],
    ["Ready and exact drafts whose audit result equals the original JSON case's", `${n(equivalence.filter((e) => e.ok).length)} / ${n(equivalence.length)}`],
    ["Input / output tokens", `${n(dIn)} / ${n(dOut)}`],
    ["Estimated cost", money(usd(dIn, dOut))],
    ["Tokens per document, median / largest", `${n(median(docs.map((r) => (r.draft.usage?.inputTokens ?? 0) + (r.draft.usage?.outputTokens ?? 0))))} / ${n(Math.max(...docs.map((r) => (r.draft.usage?.inputTokens ?? 0) + (r.draft.usage?.outputTokens ?? 0))))}`],
    ["Session time per document, median / worst (ms)", `${n(median(docs.flatMap((r) => (r.draft.timing ? [r.draft.timing.activeMs] : []))))} / ${n(Math.max(...docs.map((r) => r.draft.timing?.activeMs ?? 0)))}`],
  ],
);
line("Every READY BUT WRONG draft:");
line();
if (!wrong.length) line("None."), line();
else
  for (const r of wrong) {
    line(`- \`${r.file}\` (${r.case}, ${r.kind}${r.hostile ? ", hostile" : ""}): differs at ${r.differs.join(", ")}`);
  }
if (wrong.length) line();
line("Audit result of each ready and exact draft, against the original JSON case:");
line();
const eqBy = new Map();
for (const e of equivalence) eqBy.set(e.decision ?? "refused", (eqBy.get(e.decision ?? "refused") ?? 0) + 1);
table(["Outcome code computes from the confirmed draft", "Drafts", "Same as expected.json and as the original file"], [...eqBy].sort().map(([k, v]) => [k, n(v), n(equivalence.filter((e) => (e.decision ?? "refused") === k && e.ok).length)]));
const eqBad = equivalence.filter((e) => !e.ok);
if (eqBad.length) {
  for (const e of eqBad) line(`- **${e.file}**: ${e.why}`);
  line();
}
line("Every draft that was not exact (none reached the audit unless listed as READY BUT WRONG above):");
line();
const inexact = docs.filter((r) => !r.exact);
if (!inexact.length) line("None."), line();
else table(["Document", "Case", "Status", "Ready", "Differs at", "First reason given"], inexact.map((r) => [r.file, r.case, r.draft.status, r.ready ? "**yes**" : "no", r.differs.join(" ").slice(0, 120) || "(whole draft)", (r.draft.reasons[0] ?? r.draft.error ?? "").replace(/\|/g, "/").slice(0, 140)]));
line("Why drafts were not ready (reason pattern, documents; a document can have several):");
line();
const why = new Map();
for (const r of docs)
  if (!r.ready)
    for (const reason of r.draft.reasons) {
      const k = reason.replace(/\/(claims|proofs)\/\d+/g, "/$1/N").replace(/\d[\d,.]*/g, "N").replace(/\|/g, "/").slice(0, 90);
      why.set(k, (why.get(k) ?? 0) + 1);
    }
table(["Reason", "Documents"], [...why].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [k, n(v)]));
const failedDocs = docs.filter((r) => r.draft.status !== "drafted" || r.draft.turnStatus !== "done");
line("Sessions that did not end with a draft or did not finish:");
line();
if (!failedDocs.length) line("None."), line();
else table(["Document", "Status", "Turn", "Error"], failedDocs.map((r) => [r.file, r.draft.status, r.draft.turnStatus ?? "none", (r.draft.error ?? "").replace(/\|/g, "/").slice(0, 160)]));

/* trial 3 */
line("## 3. Dispute pack on finished live runs");
line();
line(
  "Each pack starts from a finished recorded audit run (`qa/live/runs`, `qa/live/stress-haiku-4-5` or `qa/live/xl-haiku-5-5.jsonl.gz`) whose projection equals code's for the same input bytes; `qa/pack-run.ts` refuses any other. " +
    "Inputs, run states and the controller's scripted answers are in `" + PACKS + "/plan.json`; every input is a different case. " +
    "Code recomputes each letter from the input file (`qa/pack-live.mjs`). A pack is as expected when it ends READY (or, where code refuses the answered selection, does not), its rows and total equal code's, its lines follow a code-readable answer, the OpenUI table in the session is not altered, and it asked the questions its instructions require.",
);
line();
out.push(...packMarkdown(packs, "###", existsSync(PACKS) ? packAttempts([PACKS]) : []));
line();

/* reproduce */
line("## Reproduce the scoring offline");
line();
line("No command below calls a model.");
line();
line("```sh");
line(`sha256sum ${archives.map(([p]) => p).join(" ")}   # must match the table at the end`);
line(`node qa/live.ts --report live-wide ${[...wideSrc, ...retrySrc].join(" ")}`);
line("node qa/docs/make.mjs eval qa/blind qa/fresh        # the 546 documents, byte for byte for seed 20261216");
line("node qa/pack-live.mjs " + PACKS);
line("node qa/live-new-features.mjs > qa/reports/live-new-features.md");
line("```");
line();
line("Recording (live, spends model credit, team lead only): `qa/record.ts --live --decision mixed --concurrency 12 --out qa/live/wide-haiku-5-5 qa/stress-wide <cases>`, `qa/docs/score.ts --live --resume --concurrency 4 --limit <N> .state/docs`, `qa/pack-live-run.mjs --env-file <file> qa/live/pack-haiku-5-5/plan.json`. Directories were packed with `node qa/pack.mjs <dir> <dir>.jsonl.gz`.");
line();
line("## Committed archives");
line();
table(["Archive", "Records", "SHA-256"], archives.map(([p, h]) => ["`" + p + "`", n(records(p).length), "`" + h + "`"]));
process.stdout.write(out.join("\n").replace(/\n+$/, "") + "\n");
