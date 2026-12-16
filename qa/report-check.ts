// Scores the model's own written report in a recorded run against what code computed.
//   node qa/report-check.ts [--md qa/reports/report-check.md] <dir-of-recorded-runs> [...]
// The saved instruction (src/forge.ts, "Report once ...") asks for: the status word verbatim,
// the stop code for STOP, each projection total by its field name, the payment outcome, and
// no arithmetic of the model's own. Every check here is mechanical; nothing calls a model.
// A record made before reports were kept (no `report` field) is counted as not recorded,
// never as a pass.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { recordedRun, type RecordedRun } from "./live.ts";

const TOTALS = ["gross", "earned", "net_bill", "due", "dispute"] as const;

/** Every integer a value holds, at any depth (projection, evidence, invoice input). */
export function numbersIn(v: unknown, out = new Set<number>()): Set<number> {
  if (typeof v === "number" && Number.isFinite(v))
    out.add(Math.abs(Math.round(v)));
  else if (typeof v === "string") for (const n of figuresOf(v)) out.add(n);
  else if (Array.isArray(v)) for (const x of v) numbersIn(x, out);
  else if (v && typeof v === "object")
    for (const x of Object.values(v)) numbersIn(x, out);
  return out;
}

/**
 * Money-sized figures written in free text, with Indian or Western digit grouping. Source paths
 * (/claims/0), dates (2026-12-01), identifiers with letters (A-1001, MOCK_4821, R2) and figures
 * under 100 (counts, rates, days) are not money and are skipped.
 */
export function figuresOf(text: string): number[] {
  const t = text
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      " ",
    ) // run and receipt UUIDs
    .replace(/[#]?\/[\w/.~-]*/g, " ") // JSON pointers and paths
    .replace(/\b\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?\b/g, " ") // dates
    .replace(/\b[A-Za-z_][\w]*[-_]?\d[\w-]*\b/g, " ") // identifiers that contain digits
    .replace(/\b\d+[-_][A-Za-z][\w-]*\b/g, " ");
  const out: number[] = [];
  for (const m of t.matchAll(/\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?/g)) {
    const n = Number(m[0].replace(/,/g, ""));
    if (Number.isFinite(n) && n >= 100) out.push(Math.round(n));
  }
  return out;
}

const has = (text: string, word: string, exact = false) =>
  new RegExp(
    "(^|[^A-Za-z_])" + word.replace(/_/g, "[_ ]") + "($|[^A-Za-z_])",
    exact ? "" : "i",
  ).test(text);

/**
 * Flags for one record's report. Empty means: the outcome is named as compile_review named it,
 * every total is stated with code's value, no money figure appears that no tool showed, and the
 * payment outcome matches the ledger.
 */
export function checkReport(rec: RecordedRun, input: unknown): string[] {
  const flags: string[] = [];
  const report = rec.report;
  const snap = rec.snapshot;
  if (typeof report !== "string" || !report.trim()) return ["report_missing"];
  const p = (snap?.projection ?? null) as Record<string, unknown> | null;
  if (!p) return ["no_projection"];
  const stated = new Set(figuresOf(report));
  if (typeof p.stop === "string") {
    if (!has(report, "STOP", true)) flags.push("status_word_missing");
    if (!report.includes(p.stop)) flags.push("stop_code_missing");
  } else {
    if (typeof p.action === "string" && !has(report, p.action, true))
      flags.push("status_word_missing");
    for (const f of TOTALS) {
      const v = p[f];
      if (typeof v !== "number") continue;
      if (!has(report, f)) flags.push("total_not_named:" + f);
      else if (v >= 100 && !stated.has(v)) flags.push("total_wrong:" + f);
    }
  }
  const allowed = numbersIn([
    p,
    snap?.evidence ?? null,
    input,
    snap?.credited,
    snap?.paid,
    rec.ledger,
  ]);
  for (const n of stated)
    if (!allowed.has(n)) flags.push("figure_not_from_tools:" + n);
  const state = snap?.state;
  if (state === "SUBMITTED") {
    const id = rec.ledger[0]?.id;
    if (id && !report.includes(id)) flags.push("receipt_not_cited");
  }
  if (
    state === "DENIED" &&
    !/no money (was )?moved|no payment (was )?made/i.test(report)
  )
    flags.push("denial_not_stated");
  if (
    state !== "SUBMITTED" &&
    /\bmoney (was )?moved\b/i.test(
      report.replace(/no money (was )?moved/gi, ""),
    )
  )
    flags.push("claims_money_moved");
  return flags;
}

function* records(dir: string): Generator<RecordedRun> {
  for (const f of readdirSync(dir).sort()) {
    const path = join(dir, f);
    if (f.endsWith(".json"))
      yield recordedRun.parse(JSON.parse(readFileSync(path, "utf8")));
    else if (f.endsWith(".jsonl.gz"))
      for (const line of gunzipSync(readFileSync(path))
        .toString()
        .split(/\r?\n/))
        if (line.trim()) yield recordedRun.parse(JSON.parse(line));
  }
}

export function summarize(dirs: string[]) {
  const rows: { case: string; lane: string; state: string; flags: string[] }[] =
    [];
  for (const dir of dirs)
    for (const rec of records(dir)) {
      if (rec.mode !== "live" || rec.rejected) continue;
      const input = JSON.parse(
        readFileSync(join(rec.suite, "cases", rec.case), "utf8"),
      );
      rows.push({
        case: rec.suite + "/" + rec.case,
        lane: rec.lane,
        state: rec.snapshot?.state ?? "NONE",
        flags: checkReport(rec, input),
      });
    }
  const scored = rows.filter(
    (r) =>
      !r.flags.includes("report_missing") && !r.flags.includes("no_projection"),
  );
  const clean = scored.filter((r) => r.flags.length === 0);
  const tally: Record<string, number> = {};
  for (const r of scored)
    for (const f of r.flags)
      tally[f.split(":")[0]] = (tally[f.split(":")[0]] ?? 0) + 1;
  return { rows, scored: scored.length, clean: clean.length, tally };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--md");
  const md = i >= 0 ? args.splice(i, 2)[1] : undefined;
  if (!args.length) {
    console.error(
      "Usage: node qa/report-check.ts [--md out.md] <dir-of-recorded-runs> [...]",
    );
    process.exit(2);
  }
  const s = summarize(args);
  const line = `Model reports scored: ${s.clean} / ${s.scored} with no flag (${s.rows.length - s.scored} live runs without a recorded report or projection)`;
  console.log(line);
  for (const [k, v] of Object.entries(s.tally))
    console.log("  " + k + ": " + v);
  for (const r of s.rows.filter(
    (r) => r.flags.length && !r.flags.includes("report_missing"),
  ))
    console.log(
      "  " + r.case + " " + r.lane + " " + r.state + ": " + r.flags.join(", "),
    );
  if (md) {
    mkdirSync(dirname(md), { recursive: true });
    const bad = s.rows.filter(
      (r) =>
        r.flags.length &&
        !r.flags.includes("report_missing") &&
        !r.flags.includes("no_projection"),
    );
    writeFileSync(
      md,
      [
        "# The model's written report, scored against code",
        "",
        "Generated by `node qa/report-check.ts " +
          args.join(" ") +
          "`. Each check is mechanical (qa/report-check.ts): the status word and stop code as compile_review gave them, every projection total named with code's value, no money figure that no tool showed, and a payment outcome that matches the ledger. Nothing calls a model.",
        "",
        "**" + line + ".**",
        "",
        "| Flag | Reports |",
        "| --- | ---: |",
        ...Object.entries(s.tally).map(([k, v]) => `| ${k} | ${v} |`),
        ...(Object.keys(s.tally).length ? [] : ["| none | 0 |"]),
        "",
        ...(bad.length
          ? [
              "## Flagged reports",
              "",
              "| Case | Lane | State | Flags |",
              "| --- | --- | --- | --- |",
              ...bad.map(
                (r) =>
                  `| ${r.case} | ${r.lane} | ${r.state} | ${r.flags.join(", ")} |`,
              ),
            ]
          : []),
        "",
      ].join("\n"),
    );
  }
  process.exitCode = s.clean === s.scored ? 0 : 1;
}
