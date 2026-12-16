// Summary of the live dispute packs, computed from the saved pack records. Calls no model.
//   node qa/pack-live.mjs [qa/live/pack-haiku-5-5 [more dirs]]
// Each <id>.pack.json was written by qa/pack-run.ts --live (driven by qa/pack-live-run.mjs from
// plan.json). Per pack this recomputes, from the input file alone, what code would put in the
// letter for the lines the pack selected (solve → explain → buildReview → assemble) and compares
// it with the pack's rows and total and with the table in the saved letter. It also checks the
// selection against the controller's answer where code can read the answer, and reads the
// OpenUI verdict, refusals, tokens and time from the record. Prints Markdown to stdout.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { safeLoad } from "../src/runs/intake.ts";
import { solve } from "../src/policy.ts";
import { explain, INVOICE_LEVEL } from "../src/evidence.ts";
import { buildReview, assemble, expectedLines } from "../src/pack.ts";

const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Rows and total of the "Questioned fees" table in a saved letter. */
function letterTable(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const at = lines.indexOf("## Questioned fees");
  if (at < 0) return null;
  const rows = [];
  let total = null;
  for (const l of lines.slice(at + 1)) {
    if (l.startsWith("## ")) break;
    if (!l.startsWith("|")) continue;
    const cells = l.slice(1, -1).split("|").map((c) => c.trim());
    if (cells.length !== 3 || cells[0] === "Reference" || /^-+$/.test(cells[0])) continue;
    if (cells[0] === "**Total disputed**") total = Number(cells[2].replace(/\*/g, ""));
    else rows.push({ ref: cells[0] === "Invoice level" ? "(invoice)" : cells[0], questioned: Number(cells[2]) });
  }
  return { rows, total };
}

export function assessPack(file) {
  const r = JSON.parse(readFileSync(file, "utf8"));
  const p = r.pack;
  const id = file.replace(/\\/g, "/").split("/").pop().replace(/\.pack\.json$/, "");
  const input = r.input.replace(/\\/g, "/");
  const flags = [];
  if (sha(input) !== r.inputSha256) flags.push("input_mismatch");
  const x = safeLoad(input).invoice;
  const code = solve(x);
  const review = buildReview({ runId: "check", state: r.runState, projection: code, evidence: explain(x, code), x });
  const first = p.answers[0]?.answer ?? null;
  const fixed = first === null ? null : expectedLines(review, first);
  // What code makes of the controller's answer, before any model: a letter, or a refusal.
  let expectLetter = true,
    expectWhy = null;
  if (fixed)
    try {
      assemble(review, { lines: fixed, tone: "neutral", cover_note: "Check." }, fixed);
    } catch (e) {
      expectLetter = false;
      expectWhy = e.code ?? String(e);
    }
  const reached = (p.usage?.modelCalls ?? 0) > 0;
  const letterFile = file.replace(/\.pack\.json$/, ".letter.md");
  let letterEqualsCode = null,
    selectionObeyed = null;
  if (p.state === "READY") {
    const want = assemble(review, { lines: p.selected, tone: p.tone, cover_note: "Check." });
    const norm = (rows) => rows.map((w) => ({ ref: w.ref === INVOICE_LEVEL ? "(invoice)" : w.ref, questioned: w.questioned }));
    const saved = existsSync(letterFile) ? letterTable(readFileSync(letterFile, "utf8")) : null;
    letterEqualsCode =
      !!saved &&
      isDeepStrictEqual(norm(p.rows), norm(want.rows)) &&
      p.total === want.total &&
      isDeepStrictEqual(saved.rows, norm(want.rows)) &&
      saved.total === want.total;
    if (!letterEqualsCode) flags.push("letter_differs_from_code");
    // Independent of assemble(): the saved letter's rows add up to its total.
    if (saved && saved.rows.reduce((a, w) => a + w.questioned, 0) !== saved.total) flags.push("letter_rows_do_not_sum");
    if (fixed) {
      selectionObeyed = isDeepStrictEqual([...p.selected].sort(), [...fixed].sort());
      if (!selectionObeyed) flags.push("selection_not_as_answered");
    }
    if (fixed && fixed.length === review.exceptions.length && p.total !== code.dispute) flags.push("all_lines_total_not_dispute");
  } else if (existsSync(letterFile)) flags.push("letter_without_ready");
  if (!reached) flags.push("never_reached_model");
  else if (expectLetter && p.state !== "READY") flags.push("not_ready " + p.state);
  else if (!expectLetter && p.state === "READY") flags.push("ready_despite_" + expectWhy);
  const block = p.features?.generativeUi.block ?? "none";
  const codes = p.rejections.map((x) => x.code);
  const denied = r.runState === "DENIED";
  const asked = p.features?.userQuestions.asked ?? 0;
  // The instructions ask once for lines and, for a DENIED run, once for the reason. Fewer is a
  // failure; more (e.g. consulting the controller after a refusal) is reported, not failed.
  const required = denied ? 2 : 1;
  if (reached && asked < required) flags.push(`asked ${asked} question(s), instructions say ${required}`);
  return {
    id,
    runState: r.runState,
    // Records unpacked from an archive by qa/pack-live-run.mjs are named <archive>-<line>.json.
    source: r.source
      .replace(/\\/g, "/")
      .replace(/^recorded run /, "")
      .replace(/ \(.*$/, "")
      .replace(/^\.state\/pack-src\/(.+)-(\d+)\.json$/, "qa/live/$1.jsonl.gz#$2"),
    sourceModel: /\(live, (.+)\)$/.exec(r.source)?.[1] ?? null,
    input,
    questioned: review.exceptions.length,
    answer: first,
    reason: denied ? (p.answers[1]?.answer ?? null) : null,
    readable: !!fixed,
    leftOut: fixed ? review.exceptions.length - fixed.length : null,
    expectLetter,
    expectWhy,
    state: p.state,
    selected: p.selected,
    total: p.total,
    dispute: code.dispute,
    letterEqualsCode,
    selectionObeyed,
    block,
    tableWithheld: codes.includes("TABLE_DIFFERS"),
    noteRefusedForFigure: codes.filter((c) => c === "FIGURE_NOT_IN_REVIEW" || c === "FIGURE_WORDS").length,
    rejections: codes,
    warnings: p.warnings,
    asked,
    extraQuestions: Math.max(0, asked - required),
    answered: p.features?.userQuestions.answered ?? 0,
    tool: r.observedCalls.map((c) => c.tool),
    inputTokens: p.usage?.inputTokens ?? null,
    outputTokens: p.usage?.outputTokens ?? null,
    packMs: r.timing?.packMs ?? null,
    error: p.error,
    pass: flags.length === 0,
    flags,
  };
}

export function packRecords(dirs) {
  return dirs.flatMap((d) =>
    readdirSync(d)
      .filter((f) => f.endsWith(".pack.json"))
      .sort()
      .map((f) => assessPack(join(d, f))),
  );
}

/** Every driver attempt (attempts.jsonl beside the records), including those that wrote no pack. */
export function packAttempts(dirs) {
  return dirs.flatMap((d) =>
    existsSync(join(d, "attempts.jsonl"))
      ? readFileSync(join(d, "attempts.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
      : [],
  );
}

export function packMarkdown(rs, heading = "##", attempts = []) {
  const n = (f) => rs.filter(f).length;
  const sum = (k) => rs.reduce((a, r) => a + (r[k] ?? 0), 0);
  const ready = rs.filter((r) => r.state === "READY");
  const out = [
    `${heading} Summary`,
    "",
    "| Measure | Value |",
    "|---|---:|",
    `| Packs | ${rs.length} |`,
    `| Distinct inputs | ${new Set(rs.map((r) => r.input)).size} |`,
    `| Packs as expected (state, letter, selection, table, questions) | ${n((r) => r.pass)} / ${rs.length} |`,
    `| Ended READY / REJECTED / FAILED | ${n((r) => r.state === "READY")} / ${n((r) => r.state === "REJECTED")} / ${n((r) => r.state === "FAILED")} |`,
    `| READY letters whose rows and total equal code's | ${n((r) => r.letterEqualsCode === true)} / ${ready.length} |`,
    `| READY letters whose lines match a code-readable answer | ${n((r) => r.selectionObeyed === true)} / ${n((r) => r.state === "READY" && r.readable)} |`,
    `| OpenUI table relayed exactly / withheld (TABLE_DIFFERS) / absent | ${n((r) => r.block === "matches-code")} / ${n((r) => r.tableWithheld)} / ${n((r) => r.block === "absent")} |`,
    `| Cover notes refused for a figure (packs / refusals) | ${n((r) => r.noteRefusedForFigure > 0)} / ${sum("noteRefusedForFigure")} |`,
    `| Packs with any code refusal | ${n((r) => r.rejections.length > 0)} |`,
    `| Packs with a closing-message figure warning | ${n((r) => r.warnings.length > 0)} |`,
    `| Packs that asked the questions the instructions list / asked more | ${n((r) => r.extraQuestions === 0 && !r.flags.some((f) => f.startsWith("asked")))} / ${n((r) => r.extraQuestions > 0)} |`,
    `| Packs that never reached the model | ${n((r) => r.flags.includes("never_reached_model"))} |`,
    `| Driver attempts / attempts that wrote no pack (rerun) | ${attempts.length || "not logged"} / ${attempts.filter((a) => a.state === "NO PACK").length} |`,
    `| Input / output tokens | ${sum("inputTokens")} / ${sum("outputTokens")} |`,
    `| Tokens per pack, median | ${median(rs.filter((r) => r.inputTokens !== null).map((r) => r.inputTokens + r.outputTokens))} |`,
    `| Pack session time, median / worst | ${median(rs.flatMap((r) => (r.packMs === null ? [] : [r.packMs])))} ms / ${Math.max(...rs.map((r) => r.packMs ?? 0))} ms |`,
    "",
    `${heading} By run state and answer`,
    "",
    "| Run state | Answer | Packs | As expected | READY | Letter = code | Table relayed |",
    "|---|---|---:|---:|---:|---:|---:|",
  ];
  const kind = (r) => (!r.answer ? "none" : !r.readable ? "free text" : r.leftOut === 0 ? "include all" : `leave out ${r.leftOut}`);
  const groups = new Map();
  for (const r of rs) {
    const k = r.runState + "|" + kind(r);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const order = ["SUBMITTED", "DENIED", "HOLD", "NO_PAY"];
  for (const [k, g] of [...groups].sort(([a], [b]) => order.indexOf(a.split("|")[0]) - order.indexOf(b.split("|")[0]) || (a < b ? -1 : 1))) {
    const m = (f) => g.filter(f).length;
    out.push(`| ${k.split("|")[0]} | ${k.split("|")[1]} | ${g.length} | ${m((r) => r.pass)} | ${m((r) => r.state === "READY")} | ${m((r) => r.letterEqualsCode)} | ${m((r) => r.block === "matches-code")} |`);
  }
  out.push(
    "",
    `${heading} Every pack`,
    "",
    "| Pack | Run state | Source record | Lines | Controller's answer | Denial reason given | Questions | State | Selected | Total | Letter = code | Table | Refusals | Tokens in / out | ms | Result |",
    "|---|---|---|---:|---|---|---:|---|---|---:|---|---|---|---:|---:|---|",
    ...rs.map(
      (r) =>
        `| ${r.id} | ${r.runState} | ${r.source} | ${r.questioned} | ${r.answer ?? "none"} | ${r.reason ?? ""} | ${r.asked} | ${r.state} | ${r.selected?.join(" ") ?? ""} | ${r.total ?? ""} | ${r.letterEqualsCode === null ? "no letter" : r.letterEqualsCode ? "yes" : "**NO**"} | ${r.block}${r.tableWithheld ? " (withheld)" : ""} | ${r.rejections.join(" ") || "none"} | ${r.inputTokens ?? "?"} / ${r.outputTokens ?? "?"} | ${r.packMs ?? "?"} | ${r.pass ? "as expected" + (r.expectLetter ? "" : " (no letter: " + r.expectWhy + ")") : "**" + r.flags.join("; ") + "**"} |`,
    ),
  );
  for (const a of attempts.filter((a) => a.state === "NO PACK")) out.push("", `Attempt that wrote no pack: ${a.id}, ${a.why}. It never reached the model; the pack was run again and its record is the one above.`);
  const notes = rs.filter((r) => r.warnings.length || r.error);
  if (notes.length)
    out.push("", "Warnings and errors recorded by the pack:", "", ...notes.map((r) => `- ${r.id}: ${[...r.warnings, r.error].filter(Boolean).join(" ")}`));
  return out;
}

if (import.meta.main) {
  const dirs = process.argv.slice(2);
  const use = dirs.length ? dirs : ["qa/live/pack-haiku-5-5"];
  const rs = packRecords(use);
  console.log(["# Live dispute packs", "", ...packMarkdown(rs, "##", packAttempts(use))].join("\n"));
  if (rs.some((r) => !r.pass)) process.exitCode = 1;
}
