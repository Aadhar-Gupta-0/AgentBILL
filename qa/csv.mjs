// Renders a valid JSON case as the fixed CSV template (eval/csv/README.md).
// Formats INPUTS only: no fee, gate or decision logic lives here, and nothing
// is rendered unless the product's own intake (safeParse) accepts the file.
//   node qa/csv.mjs eval/cases/02-mixed.json                  prints the CSV
//   node qa/csv.mjs eval/cases/02-mixed.json out/02-mixed.csv writes it (UTF-8, LF)
import { readFileSync, writeFileSync } from "node:fs";
import { safeParse } from "../src/runs/intake.ts";
import { TEMPLATE } from "../src/runs/csv.ts";

// RFC 4180: quote a cell that holds a delimiter, a quote or a line break.
function cell(v) {
  if (v === null) return "";
  if (typeof v !== "string") return Object.is(v, -0) ? "-0" : String(v);
  // A lone surrogate can be written in JSON (\ud800) but not in a UTF-8 file.
  if (!v.isWellFormed())
    throw Error("A note holds text that UTF-8 cannot carry");
  return /[",;\t\r\n]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v;
}
const line = (cols, row) => cols.map((c) => cell(row[c])).join(",");

/** The template text for an invoice that already passed safeParse. */
export function toCsv(x) {
  const block = (name, rows) => [
    "[" + name + "]",
    TEMPLATE[name].join(","),
    ...rows.map((r) => line(TEMPLATE[name], r)),
  ];
  return (
    [
      ...block("invoice", [x]),
      "",
      ...block("claims", x.claims),
      "",
      ...block("proofs", x.proofs),
    ].join("\n") + "\n"
  );
}

/** JSON file bytes to template text. Throws when the product intake rejects the file. */
export function render(bytes) {
  const loaded = safeParse(bytes);
  if (loaded.error)
    throw Error(`Not rendered: ${loaded.error} at "${loaded.pointer}"`);
  return toCsv(loaded.invoice);
}

if (import.meta.main) {
  const [from, to] = process.argv.slice(2);
  if (!from) {
    console.error("usage: node qa/csv.mjs <case.json> [out.csv]");
    process.exit(2);
  }
  try {
    const csv = render(readFileSync(from));
    if (to) writeFileSync(to, csv);
    else process.stdout.write(csv);
  } catch (err) {
    console.error(String(err.message ?? err));
    process.exit(1);
  }
}
