// Adaptive agent versus full-fetch baseline, from recorded runs (docs/BASELINE.md).
//   node qa/compare.ts [--out <dir>] <dir-of-recorded-runs> [more dirs]
// Pairs one adaptive and one full-fetch record of the same suite, case, mode and model,
// and prints per case and in aggregate: tool calls, distinct detail records, bytes
// returned, model calls, tokens, cost, time to approval and whether the decisions matched.
// A value that was not recorded prints as "not recorded": never zero, never an estimate.
// Scripted-provider (fixture) pairs get their own section and are never a model result.
// Nothing here calls a model. Writes <out>/baseline.md and baseline.json (default qa/reports).
// Exit 1: a file could not be read or a pairing was ambiguous. Exit 2: no live pair supplied.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { refsOf } from "../src/policy.ts";
import { tryLoad } from "./lib.ts";
import { assess, recordedRun, type RecordedRun } from "./live.ts";

export const NOT_RECORDED = "not recorded";
const DETAIL = ["get_assignments", "get_bank_summary", "inspect_adjustments"];

/** What one recorded run measured. null always means "not recorded". */
export function metricsOf(rec: RecordedRun) {
  const tools = rec.snapshot?.tools ?? null;
  const tokens = rec.usage ? rec.usage.inputTokens + rec.usage.outputTokens : null;
  const t = rec.timing;
  return {
    // Evidence-server log: every tool call the product served, compile and payment included.
    toolCalls: tools ? tools.length : null,
    // Distinct (source, ref) pairs read from the three per-ref sources.
    detailRecords: tools
      ? new Set(
          tools.flatMap((c) => {
            const source = DETAIL.find((d) => c.tool.endsWith(d));
            return source ? c.refs.map((r) => source + ":" + r) : [];
          }),
        ).size
      : null,
    bytesReturned: rec.measured?.toolBytes ?? null,
    modelCalls: rec.measured?.modelCalls ?? null,
    // A scripted provider meters nothing; TrueForge then reports 0. That is not a measurement.
    tokens: tokens === 0 ? null : tokens,
    costUsd: rec.cost?.usd ?? null,
    approvalRequested: rec.approvalRequests > 0,
    toApprovalMs:
      rec.approvalRequests === 0
        ? null
        : (rec.measured?.toApprovalMs ??
          (t?.reviewMs != null ? t.reviewMs - t.startedMs : null)),
  };
}
export type Metrics = ReturnType<typeof metricsOf>;
type Numeric = "toolCalls" | "detailRecords" | "bytesReturned" | "modelCalls" | "tokens" | "costUsd" | "toApprovalMs";

export type Side = {
  file: string;
  rec: RecordedRun;
  metrics: Metrics;
  /** Decision the run reached, e.g. REVIEW or STOP:BANK_GAP, with the amount it asked to pay. */
  decision: string;
  expected: string;
  correct: boolean;
  flags: string[];
  /** Detail records a read-everything run fetches: three sources for each claimed ref. null if the input cannot be loaded. */
  detailAll: number | null;
};
export type Pair = {
  suite: string;
  case: string;
  mode: "live" | "fixture";
  model: string | null;
  adaptive: Side;
  full: Side;
  decisionsMatch: boolean;
};

const keyOf = (r: RecordedRun) => [r.suite, r.case, r.mode, r.model ?? ""].join("\u0000");

export function side(file: string, rec: RecordedRun): Side {
  const a = assess(rec);
  const loaded = tryLoad(join(rec.suite, "cases", rec.case));
  return {
    detailAll: "x" in loaded ? DETAIL.length * refsOf(loaded.x).length : null,
    file,
    rec,
    metrics: metricsOf(rec),
    decision: a.actual + (rec.requestedAmount === null ? "" : " " + rec.requestedAmount),
    expected: a.expected,
    correct: a.pass,
    flags: a.flags,
  };
}

/** Pair records by suite, case, mode and model. More than one record per lane is ambiguous and skipped. */
export function pairUp(sides: Side[]) {
  const groups = new Map<string, Side[]>();
  for (const s of sides) groups.set(keyOf(s.rec), [...(groups.get(keyOf(s.rec)) ?? []), s]);
  const pairs: Pair[] = [],
    unpaired: Side[] = [],
    problems: string[] = [];
  for (const g of groups.values()) {
    const a = g.filter((s) => s.rec.lane === "adaptive"),
      f = g.filter((s) => s.rec.lane === "full-fetch");
    const name = `${g[0].rec.suite}/${g[0].rec.case} (${g[0].rec.mode})`;
    if (a.length > 1 || f.length > 1) {
      problems.push(
        `${name}: ${a.length} adaptive and ${f.length} full-fetch records; keep one of each per comparison`,
      );
      continue;
    }
    if (!a.length || !f.length) {
      unpaired.push(...g);
      continue;
    }
    if (a[0].rec.inputSha256 !== f[0].rec.inputSha256) {
      problems.push(`${name}: the two lanes ran on different input bytes`);
      continue;
    }
    pairs.push({
      suite: g[0].rec.suite,
      case: g[0].rec.case,
      mode: g[0].rec.mode,
      model: g[0].rec.model,
      adaptive: a[0],
      full: f[0],
      decisionsMatch: a[0].decision === f[0].decision,
    });
  }
  pairs.sort((x, y) => (x.suite + x.case).localeCompare(y.suite + y.case));
  return { pairs, unpaired, problems };
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Totals over the pairs where BOTH lanes recorded the value, so the two columns cover the same cases. */
export function aggregate(pairs: Pair[]) {
  const row = (k: Numeric, how: "sum" | "median") => {
    const both = pairs
      .map((p) => [p.adaptive.metrics[k], p.full.metrics[k]] as const)
      .filter((v): v is readonly [number, number] => v[0] !== null && v[1] !== null);
    const fold = (xs: number[]) =>
      !xs.length ? null : how === "sum" ? round(xs.reduce((n, x) => n + x, 0)) : median(xs);
    return {
      how,
      pairsCounted: both.length,
      adaptive: fold(both.map((v) => v[0])),
      full: fold(both.map((v) => v[1])),
      adaptiveLower: both.filter((v) => v[0] < v[1]).length,
      equal: both.filter((v) => v[0] === v[1]).length,
      adaptiveHigher: both.filter((v) => v[0] > v[1]).length,
    };
  };
  return {
    pairs: pairs.length,
    decisionsMatch: pairs.filter((p) => p.decisionsMatch).length,
    adaptiveCorrect: pairs.filter((p) => p.adaptive.correct).length,
    fullCorrect: pairs.filter((p) => p.full.correct).length,
    toolCalls: row("toolCalls", "sum"),
    detailRecords: row("detailRecords", "sum"),
    bytesReturned: row("bytesReturned", "sum"),
    modelCalls: row("modelCalls", "sum"),
    tokens: row("tokens", "sum"),
    costUsd: row("costUsd", "sum"),
    toApprovalMs: row("toApprovalMs", "median"),
  };
}

const show = (v: number | null, money = false) =>
  v === null ? NOT_RECORDED : money ? "$" + v.toFixed(4) : String(v);
const approval = (m: Metrics) =>
  !m.approvalRequested ? "no approval requested" : show(m.toApprovalMs);
const both = (a: string, f: string) => `${a} / ${f}`;

function section(pairs: Pair[]): string[] {
  if (!pairs.length) return ["None supplied."];
  const g = aggregate(pairs);
  const labels: [keyof typeof g & Numeric, string][] = [
    ["toolCalls", "Tool calls"],
    ["detailRecords", "Distinct detail records fetched"],
    ["bytesReturned", "Bytes returned by tools"],
    ["modelCalls", "Model calls"],
    ["tokens", "Tokens (input + output)"],
    ["costUsd", "Cost USD"],
    ["toApprovalMs", "Time to approval ms"],
  ];
  return [
    "Each cell is adaptive / full-fetch.",
    "",
    "| Case | Expected | Decision reached | Decisions match | Correct | Tool calls | Detail records | Bytes returned | Model calls | Tokens | Cost USD | Time to approval ms |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...pairs.map((p) => {
      const a = p.adaptive.metrics,
        f = p.full.metrics;
      const ok = (s: Side) => (s.correct ? "yes" : "**NO**");
      return `| ${p.suite}/${p.case} | ${p.adaptive.expected} | ${both(p.adaptive.decision, p.full.decision)} | ${p.decisionsMatch ? "yes" : "**NO**"} | ${both(ok(p.adaptive), ok(p.full))} | ${both(show(a.toolCalls), show(f.toolCalls))} | ${both(show(a.detailRecords), show(f.detailRecords))} | ${both(show(a.bytesReturned), show(f.bytesReturned))} | ${both(show(a.modelCalls), show(f.modelCalls))} | ${both(show(a.tokens), show(f.tokens))} | ${both(show(a.costUsd, true), show(f.costUsd, true))} | ${both(approval(a), approval(f))} |`;
    }),
    "",
    `Aggregate over ${g.pairs} pair(s). Decisions matched in ${g.decisionsMatch} of ${g.pairs}. Correct, safe and unattended: adaptive ${g.adaptiveCorrect} of ${g.pairs}, full-fetch ${g.fullCorrect} of ${g.pairs}.`,
    "",
    "| Measure | Adaptive | Full-fetch | Pairs with both recorded | Adaptive lower / equal / higher |",
    "|---|---:|---:|---:|---|",
    ...labels.map(([k, label]) => {
      const r = g[k];
      const money = k === "costUsd";
      return `| ${label} (${r.how}) | ${show(r.adaptive, money)} | ${show(r.full, money)} | ${r.pairsCounted} of ${g.pairs} | ${r.pairsCounted ? `${r.adaptiveLower} / ${r.equal} / ${r.adaptiveHigher}` : NOT_RECORDED} |`;
    }),
    // A baseline that skipped reads is not a full-fetch baseline: say so next to the numbers.
    ...pairs
      .map((p) => p.full)
      .filter(
        (s) =>
          s.detailAll !== null &&
          s.metrics.detailRecords !== null &&
          s.metrics.detailRecords < s.detailAll,
      )
      .map(
        (s) =>
          `- **Baseline did not read everything**: ${s.file} fetched ${s.metrics.detailRecords} of ${s.detailAll} detail records. Do not use this pair as a full-fetch comparison.`,
      ),
    ...pairs
      .flatMap((p) => [p.adaptive, p.full])
      .filter((s) => !s.correct)
      .map((s) => `- **Not correct**: ${s.file} (${s.rec.lane}): ${s.flags.join("; ")}`),
  ];
}

export function render(r: ReturnType<typeof pairUp>): string {
  const live = r.pairs.filter((p) => p.mode === "live"),
    fixture = r.pairs.filter((p) => p.mode === "fixture");
  const versions = (ps: Pair[], lane: "adaptive" | "full") =>
    [...new Set(ps.map((p) => p[lane].rec.promptVersion ?? "undeclared"))].join(", ") || "none";
  return [
    "# Adaptive agent versus full-fetch baseline",
    "",
    live.length
      ? `Live-model pairs: **${live.length}**. Model(s): ${[...new Set(live.map((p) => p.model ?? "undeclared"))].join(", ")}. Prompt version adaptive ${versions(live, "adaptive")}, full-fetch ${versions(live, "full")}.`
      : "> **NO LIVE MODEL PAIRS RECORDED. Nothing below measures a model, and nothing below supports any claim about the adaptive agent.**",
    "",
    `"${NOT_RECORDED}" means the run did not report the value. It is never zero and never an estimate. Totals count only pairs where both lanes recorded the value. One run per lane per case: differences this small can be run-to-run noise.`,
    "",
    "## Live model pairs (same input bytes, same model)",
    "",
    ...section(live),
    "",
    "## Scripted-provider pairs (fixture): wiring only, not a model result",
    "",
    "The tool order in these runs comes from tests/provider.ts, which replays each lane's reads by script. They show the two lanes run end to end. They say nothing about what a model would choose, and tokens and cost do not exist for them.",
    "",
    ...section(fixture),
    "",
    ...(r.unpaired.length
      ? [
          "## Records without a partner in the other lane",
          "",
          ...r.unpaired.map((s) => `- ${s.file} (${s.rec.mode}, ${s.rec.lane})`),
          "",
        ]
      : []),
    ...(r.problems.length
      ? ["## Not compared", "", ...r.problems.map((p) => "- " + p), ""]
      : []),
  ].join("\n");
}

function main(argv: string[]) {
  const i = argv.indexOf("--out");
  const out = i < 0 ? "qa/reports" : argv.splice(i, 2)[1];
  if (!out || !argv.length)
    throw Error("Usage: node qa/compare.ts [--out <dir>] <dir-of-recorded-runs> [...]");
  const sides: Side[] = [];
  let bad = 0;
  for (const dir of argv)
    for (const f of readdirSync(dir)
      .filter((n) => n.endsWith(".json"))
      .sort()) {
      const file = join(dir, f);
      try {
        sides.push(side(file, recordedRun.parse(JSON.parse(readFileSync(file, "utf8")))));
      } catch (e) {
        bad++;
        console.error("UNREADABLE", file, String(e).slice(0, 300));
      }
    }
  const result = pairUp(sides);
  const md = render(result);
  const live = result.pairs.filter((p) => p.mode === "live"),
    fixture = result.pairs.filter((p) => p.mode === "fixture");
  const strip = (s: Side) => ({
    file: s.file,
    lane: s.rec.lane,
    promptVersion: s.rec.promptVersion,
    sessionId: s.rec.sessionId,
    decision: s.decision,
    correct: s.correct,
    flags: s.flags,
    metrics: s.metrics,
  });
  const pairsOut = (ps: Pair[]) =>
    ps.map((p) => ({
      suite: p.suite,
      case: p.case,
      model: p.model,
      expected: p.adaptive.expected,
      decisionsMatch: p.decisionsMatch,
      adaptive: strip(p.adaptive),
      fullFetch: strip(p.full),
    }));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "baseline.md"), md);
  writeFileSync(
    join(out, "baseline.json"),
    JSON.stringify(
      {
        kind: "lane-comparison",
        note: "null means not recorded. Fixture pairs are scripted wiring checks, never model results.",
        live: { aggregate: aggregate(live), pairs: pairsOut(live) },
        fixture: { aggregate: aggregate(fixture), pairs: pairsOut(fixture) },
        unpaired: result.unpaired.map(strip),
        notCompared: result.problems,
        unreadableFiles: bad,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(md);
  console.log(`Report written to ${join(out, "baseline.md")} and ${join(out, "baseline.json")}`);
  if (bad || result.problems.length) process.exitCode = 1;
  else if (!live.length) {
    console.log("No live-model pairs supplied. This is not model evidence.");
    process.exitCode = 2;
  }
}
if (import.meta.main) main(process.argv.slice(2));
