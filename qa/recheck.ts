// Re-check against later evidence from the command line. Offline and deterministic: no model
// is called, no server is needed and nothing is paid or recovered.
//
//   node qa/recheck.ts --runs <dir>  --evidence <dir> [--ledger <file>] [--assume-paid] [--json]
//   node qa/recheck.ts --month <dir> --evidence <dir> [--ledger <file>] [--assume-paid] [--json]
//
//   --runs      a folder of *.json files. Each is either
//                 a run record  {"id", "decision", "receipts":[{"id","amount","posted"}], "input":{…invoice…}, "result"?}
//                 or a plain invoice case (as in eval/cases). A plain case is
//                 taken as audited but never paid, unless --assume-paid is given.
//   --month     a month book as the month-end close reads it (src/month.ts):
//               <dir>/<agency>/<INVOICE>.json, e.g. eval/month/2026-12. The folder is
//               read with that module's scan() and each invoice is a plain case.
//   --evidence  a folder of later evidence files (same schema as an invoice).
//               A file is matched to an invoice by the invoice id inside it. A
//               folder of agency folders (a later copy of a month book) also works.
//   --ledger    optional JSON array of extra receipt rows
//               [{"run","invoice","id","amount","destination","posted"}], for
//               receipts that belong to no run record.
//   --assume-paid  treat every plain case whose result is REVIEW as approved and
//               paid once for exactly its due. An assumption, stated in the report.
//   --json      print the structured report instead of markdown.
//
// Try it:  node qa/recheck.ts --runs qa/recheck/runs --evidence qa/recheck/evidence
//          node qa/recheck.ts --month eval/month/2026-12 --evidence qa/recheck/later-2026-12 --assume-paid
import { readFileSync, readdirSync } from "node:fs";
import {
  book,
  laterBook,
  type Booked,
  type Entry,
} from "../src/recheck-month.ts";
import { basename, join } from "node:path";
import {
  digestOf,
  outcomeOf,
  recheck,
  renderMarkdown,
  type Decision,
  type EvidenceFile,
  type LedgerReceipt,
  type RecheckInput,
  type Outcome,
  type RunRecord,
} from "../src/recheck.ts";
import { safeLoad, safeParse } from "../src/runs/intake.ts";

const DESTINATION = "MOCK_4821";
const files = (dir: string) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort();
const text = (v: unknown, fallback: string) =>
  typeof v === "string" && v ? v : fallback;

const slash = (p: string) => p.replaceAll("\\", "/");
const inBook = (e: Entry) => e.agency + "/" + e.id + ".json";

/** Does the month-end close's finding say what the re-check computed for the same file? */
function agrees(f: Booked["finding"], o: Outcome | null): boolean {
  if (!o) return f.status === "STOP" && f.stop === "FORMAT";
  if ("stop" in o) return f.status === "STOP" && f.stop === o.stop;
  const p = f.projection;
  return (
    f.status === o.action &&
    !!p &&
    p.gross === o.gross &&
    p.earned === o.earned &&
    p.net_bill === o.net_bill &&
    p.due === o.due &&
    p.dispute === o.dispute
  );
}

/**
 * Read a runs folder (or a scanned month book) and an evidence folder (or a scanned
 * later book) into the re-check's plain input.
 */
export function gather(o: {
  runs?: string;
  evidence: string;
  ledger?: string;
  assumePaid?: boolean;
  /** From book() in src/recheck-month.ts. Replaces runs. */
  book?: Booked[];
  /** From laterBook() in src/recheck-month.ts. Replaces the flat read of evidence. */
  laterBook?: Entry[];
}): { input: RecheckInput; notes: string[] } {
  const runs: RunRecord[] = [];
  const receipts: LedgerReceipt[] = [];
  const notes: string[] = [];
  let assumed = 0,
    unpaid = 0;
  if (!o.book && !o.runs) throw Error("gather needs runs or book");
  const sources = o.book
    ? o.book.map((b) => ({
        path: b.entry.file,
        name: inBook(b.entry),
        stem: b.entry.id,
        finding: b.finding,
      }))
    : files(o.runs!).map((name) => ({
        path: join(o.runs!, name),
        name,
        stem: basename(name, ".json"),
        finding: null,
      }));
  const differ: string[] = [];
  for (const { path, name, stem, finding } of sources) {
    let raw: unknown = null;
    try {
      raw = JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
    } catch {
      // Not JSON at all: safeLoad below reports it as FORMAT.
    }
    const rec =
      raw && typeof raw === "object" && !Array.isArray(raw) && "input" in raw
        ? (raw as Record<string, unknown>)
        : null;
    const loaded = rec
      ? safeParse(Buffer.from(JSON.stringify(rec.input), "utf8"))
      : safeLoad(path);
    if (
      finding &&
      !agrees(finding, loaded.invoice ? outcomeOf(loaded.invoice) : null)
    )
      differ.push(stem);
    if (!loaded.invoice) {
      notes.push(
        `Left out of scope: ${name} is not a valid input (FORMAT${loaded.pointer ? " at " + loaded.pointer : ""}).`,
      );
      continue;
    }
    const x = loaded.invoice;
    const id = rec ? text(rec.id, stem) : stem;
    const result = (rec?.result as Outcome | undefined) ?? outcomeOf(x);
    let decision: Decision =
      rec && ["approved", "denied", "none"].includes(rec.decision as string)
        ? (rec.decision as Decision)
        : "none";
    const rows = rec && Array.isArray(rec.receipts) ? rec.receipts : [];
    for (const [i, r] of rows.entries()) {
      const q = (r ?? {}) as Record<string, unknown>;
      receipts.push({
        run: id,
        invoice: text(q.invoice, x.invoice),
        id: text(q.id, `${id}-R${i + 1}`),
        amount: Number(q.amount),
        destination: text(q.destination, DESTINATION),
        posted: text(q.posted, ""),
      });
    }
    if (!rec && "action" in result && result.action === "REVIEW") {
      if (o.assumePaid) {
        decision = "approved";
        assumed++;
        receipts.push({
          run: id,
          invoice: x.invoice,
          id: "ASSUMED-" + id,
          amount: result.due,
          destination: DESTINATION,
          posted: "assumed-" + String(assumed).padStart(5, "0"),
        });
      } else unpaid++;
    }
    runs.push({
      id,
      ledger: id,
      input: x,
      digest: digestOf(x),
      result,
      decision,
    });
  }
  if (o.book) {
    const per = new Map<string, number>();
    for (const b of o.book)
      per.set(b.entry.agency, (per.get(b.entry.agency) ?? 0) + 1);
    notes.push(
      `Month book: ${o.book.length} invoice(s) in ${per.size} agency folder(s) (${[...per].map(([a, n]) => `${a}: ${n}`).join(", ")}), read with scan() from src/month.ts.`,
      differ.length
        ? `The month-end close (audit() in src/month.ts) and the re-check DISAGREE on the original result of: ${differ.join(", ")}. Treat every figure for these as unconfirmed.`
        : `The month-end close (audit() in src/month.ts) and the re-check give the same original result for all ${o.book.length} invoice(s).`,
    );
  }
  if (assumed)
    notes.push(
      `Assumption (--assume-paid): ${assumed} plain case(s) with a REVIEW result are treated as approved and paid once for exactly their due. No such receipt exists.`,
    );
  if (unpaid)
    notes.push(
      `${unpaid} plain case(s) with a REVIEW result are treated as audited but never paid. Use run records or --assume-paid to say otherwise.`,
    );
  if (o.ledger) {
    const extra = JSON.parse(readFileSync(o.ledger, "utf8")) as unknown;
    if (!Array.isArray(extra)) throw Error("--ledger must be a JSON array");
    for (const [i, r] of extra.entries()) {
      const q = (r ?? {}) as Record<string, unknown>;
      receipts.push({
        run: text(q.run, ""),
        invoice: text(q.invoice, ""),
        id: text(q.id, `LEDGER-${i + 1}`),
        amount: Number(q.amount),
        destination: text(q.destination, DESTINATION),
        posted: text(q.posted, ""),
      });
    }
  }
  const evidence: EvidenceFile[] = o.laterBook
    ? o.laterBook.map((e) => ({ name: inBook(e), loaded: safeLoad(e.file) }))
    : files(o.evidence).map((name) => ({
        name,
        loaded: safeLoad(join(o.evidence, name)),
      }));
  return { input: { runs, receipts, evidence }, notes };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const opt = (k: string) => {
    const i = args.indexOf(k);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--")
      ? args[i + 1]
      : undefined;
  };
  const runs = opt("--runs"),
    month = opt("--month"),
    evidence = opt("--evidence");
  if (!runs === !month || !evidence) {
    console.error(
      "Usage: node qa/recheck.ts (--runs <dir> | --month <dir>) --evidence <dir> [--ledger <file>] [--assume-paid] [--json]",
    );
    process.exit(2);
  }
  const foldered = readdirSync(evidence, { withFileTypes: true }).some((d) =>
    d.isDirectory(),
  );
  let scanned: { book?: Booked[]; laterBook?: Entry[] };
  try {
    scanned = {
      book: month ? await book(month) : undefined,
      laterBook: foldered ? await laterBook(evidence) : undefined,
    };
  } catch (e) {
    console.error((e as Error).message);
    process.exit(2);
  }
  const { input, notes } = gather({
    runs,
    evidence,
    ledger: opt("--ledger"),
    assumePaid: args.includes("--assume-paid"),
    ...scanned,
  });
  const report = recheck(input);
  console.log(
    args.includes("--json")
      ? JSON.stringify({ notes, report }, null, 2)
      : renderMarkdown(report, [
          `Scope: ${month ? "month book " + slash(month) : "run records in " + slash(runs!)}, later evidence in ${slash(evidence)}.`,
          ...notes,
        ]),
  );
}
