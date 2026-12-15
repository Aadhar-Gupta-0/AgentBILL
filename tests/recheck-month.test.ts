// Re-check against later evidence, run on the month-end close's own book. Offline: no
// model, no MCP server and no agent is started anywhere in this file. Expected figures
// are literals worked by hand from docs/JUDGE-RUBRIC.md (the arithmetic is in
// qa/recheck/README.md), never the function's own output.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audit, scan } from "../src/month.ts";
import { book, laterBook } from "../src/recheck-month.ts";
import { recheck } from "../src/recheck.ts";
import { gather } from "../qa/recheck.ts";

const BOOK = "eval/month/2026-12";
const LATER = "qa/recheck/later-2026-12";
const lines = (r: ReturnType<typeof recheck>) =>
  r.invoices.map((l) => [l.invoice, l.decision, l.posted, l.status, l.clawback, l.topup]);

test("the month-end close's sample book re-checks to the hand-worked figures", async () => {
  const { input, notes } = gather({
    book: await book(BOOK),
    laterBook: await laterBook(LATER),
    evidence: LATER,
    assumePaid: true,
  });
  const r = recheck(input);
  assert.deepEqual(lines(r), [
    ["A-1101", "approved", 5000, "CHANGED", 5000, 0], // the recovery bounced after the fee was paid
    ["A-1102", "approved", 7500, "NOT_RECHECKED", null, null],
    ["A-1103", "none", 0, "NOT_RECHECKED", null, null],
    ["B-1101", "approved", 3500, "UNCHANGED", 0, 0],
    ["B-1102", "approved", 3000, "NOT_RECHECKED", null, null],
    ["B-1103", "approved", 5000, "NOT_RECHECKED", null, null],
    ["C-1101", "approved", 7500, "CHANGED", 0, 1500], // 15,000 pending on D cleared: fee 2,500 -> 4,000
    ["C-1102", "none", 0, "NOT_RECHECKED", null, null],
    ["C-1103", "none", 0, "CHANGED", 0, 7500], // was STOP BANK_GAP, the bank figure now ties
  ]);
  const s = r.summary;
  assert.deepEqual(
    [s.in_scope, s.rechecked, s.unchanged, s.changed, s.now_stopped, s.not_rechecked, s.mismatched],
    [9, 4, 1, 3, 0, 5, 0],
  );
  assert.deepEqual([s.evidence_files, s.evidence_problems], [4, 0]);
  assert.deepEqual([s.clawback_total, s.topup_total, s.held_total], [5000, 9000, 0]);
  // Six REVIEW invoices assumed approved and paid once each: the ledger ties.
  assert.deepEqual([r.tieout.ok, r.tieout.receipts, r.tieout.approvals, r.tieout.findings], [true, 6, 6, []]);
  assert.equal(r.invoices[8].original && "stop" in r.invoices[8].original && r.invoices[8].original.stop, "BANK_GAP");
  assert.equal(r.invoices[0].evidence?.file, "agency-a/A-1101.json");
  assert.deepEqual(notes, [
    "Month book: 9 invoice(s) in 3 agency folder(s) (agency-a: 3, agency-b: 3, agency-c: 3), read with scan() from src/month.ts.",
    "The month-end close (audit() in src/month.ts) and the re-check give the same original result for all 9 invoice(s).",
    "Assumption (--assume-paid): 6 plain case(s) with a REVIEW result are treated as approved and paid once for exactly their due. No such receipt exists.",
  ]);
});

test("a month book has no receipts of its own: nothing to claw back unless a payment is stated", async () => {
  const { input, notes } = gather({ book: await book(BOOK), laterBook: await laterBook(LATER), evidence: LATER });
  const r = recheck(input);
  assert.deepEqual(input.receipts, []);
  assert.ok(input.runs.every((x) => x.decision === "none"));
  // The top-up is measured from the amount the close proposed, so it is the same ₹9,000.
  assert.deepEqual([r.summary.clawback_total, r.summary.topup_total], [0, 9000]);
  assert.deepEqual([r.tieout.ok, r.tieout.receipts, r.tieout.approvals], [true, 0, 0]);
  assert.ok(notes.some((n) => n.startsWith("6 plain case(s) with a REVIEW result are treated as audited but never paid.")));
});

test("the re-check's original result for each invoice is the month-end close's audit()", async () => {
  const booked = await book(BOOK);
  assert.deepEqual(
    booked.map((b) => b.entry),
    scan(BOOK),
  );
  const r = recheck(gather({ book: booked, evidence: LATER, laterBook: [] }).input);
  for (const [i, e] of scan(BOOK).entries()) {
    const f = audit(e),
      o = r.invoices[i].original;
    assert.ok(o, e.id);
    assert.equal(r.invoices[i].invoice, f.invoice);
    if ("stop" in o) assert.deepEqual([f.status, f.stop, f.projection], ["STOP", o.stop, null], e.id);
    else
      assert.deepEqual(
        [f.status, f.projection],
        [o.action, { gross: o.gross, earned: o.earned, net_bill: o.net_bill, due: o.due, dispute: o.dispute }],
        e.id,
      );
  }
  // If the two ever differ, the report says so instead of picking one.
  const bent = booked.map((b) =>
    b.entry.id === "B-1102" ? { ...b, finding: { ...b.finding, projection: { ...b.finding.projection!, due: 3001 } } } : b,
  );
  const said = gather({ book: bent, evidence: LATER, laterBook: [] }).notes;
  assert.ok(
    said.includes(
      "The month-end close (audit() in src/month.ts) and the re-check DISAGREE on the original result of: B-1102. Treat every figure for these as unconfirmed.",
    ),
  );
});

test("the sample book reuses refs A to E on several invoices, and the re-check lists them", async () => {
  const r = recheck(gather({ book: await book(BOOK), evidence: LATER, laterBook: [] }).input);
  assert.deepEqual(
    r.duplicates.map((d) => [d.ref, d.invoices.length]),
    [
      ["A", 9],
      ["B", 2],
      ["C", 2],
      ["D", 2],
      ["E", 2],
    ],
  );
  assert.deepEqual(r.duplicates[1].invoices, ["C-1101", "C-1103"]);
  // Nothing was posted, so nobody was paid first.
  assert.ok(r.duplicates.every((d) => d.paid_first === null));
});

test("scan() decides what a month book is: its refusals are the re-check's refusals", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ab-recheck-book-"));
  try {
    mkdirSync(join(dir, "agency-x"));
    copyFileSync(join(BOOK, "agency-a", "A-1101.json"), join(dir, "agency-x", "GOOD-1.json"));
    writeFileSync(join(dir, "agency-x", "BAD-1.json"), "{");
    // An unreadable invoice is a STOP FORMAT for the close and is left out by the re-check.
    const g = gather({ book: await book(dir), evidence: LATER, laterBook: [] });
    assert.deepEqual(
      g.input.runs.map((x) => [x.id, x.input.invoice]),
      [["GOOD-1", "A-1101"]],
    );
    assert.ok(g.notes.includes("Left out of scope: agency-x/BAD-1.json is not a valid input (FORMAT)."));
    assert.ok(g.notes.some((n) => n.endsWith("give the same original result for all 2 invoice(s).")));
    writeFileSync(join(dir, "agency-x", "notes.txt"), "x");
    await assert.rejects(book(dir), /Invoice file name not allowed: agency-x\/notes\.txt/);
    await assert.rejects(laterBook(join(dir, "nowhere")), /ENOENT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a later book checked against other invoices is reported file by file, with its folder in the name", async () => {
  const { input } = gather({ runs: "qa/recheck/runs", evidence: LATER, laterBook: await laterBook(LATER) });
  const r = recheck(input);
  assert.deepEqual(
    r.evidence_problems.map((p) => [p.file, p.code, p.pointer]),
    [
      ["agency-a/A-1101.json", "UNKNOWN_INVOICE", "/invoice"],
      ["agency-b/B-1101.json", "UNKNOWN_INVOICE", "/invoice"],
      ["agency-c/C-1101.json", "UNKNOWN_INVOICE", "/invoice"],
      ["agency-c/C-1103.json", "UNKNOWN_INVOICE", "/invoice"],
    ],
  );
  assert.equal(r.summary.rechecked, 0);
});

test("only the adapter names the month-end close, and it uses scan() and audit() alone", () => {
  for (const f of ["src/recheck.ts", "src/runs/recheck.ts", "src/runs/store.ts", "src/server.ts", "qa/recheck.ts"]) {
    const src = readFileSync(f, "utf8");
    assert.ok(!/from\s+"[^"]*\/month(-run)?\.ts"/.test(src), f + " must not import the month-end close");
    assert.ok(!/import\(\s*"[^"]*\/month(-run)?\.ts"/.test(src), f + " must not load the month-end close");
  }
  const adapter = readFileSync("src/recheck-month.ts", "utf8");
  const code = adapter.replace(/^\s*\/\/.*$/gm, "");
  assert.deepEqual([...code.matchAll(/"(\.[^"]+)"/g)].map((m) => m[1]).filter((v, i, a) => a.indexOf(v) === i), ["./month.ts"]);
  for (const word of ["exposeMonth", "Month(", "month-run", "summarize", "solve(", "readdirSync", "node:"])
    assert.ok(!code.includes(word), "src/recheck-month.ts must not use " + word);
});

test("the CLI takes a month book, and refuses what scan() refuses", () => {
  const cli = (...args: string[]) => execFileSync(process.execPath, ["qa/recheck.ts", ...args], { encoding: "utf8" });
  const out = cli("--month", BOOK, "--evidence", LATER, "--assume-paid");
  assert.ok(out.includes("- Scope: month book eval/month/2026-12, later evidence in qa/recheck/later-2026-12."));
  assert.ok(out.includes("| Clawback candidates, total | ₹5,000 |"));
  assert.ok(out.includes("| Top-up candidates, total | ₹9,000 |"));
  assert.ok(out.includes("Clawback total ₹5,000 = A-1101 ₹5,000. Top-up total ₹9,000 = C-1101 ₹1,500 + C-1103 ₹7,500."));
  assert.equal(out, cli("--month", BOOK, "--evidence", LATER, "--assume-paid"));
  const fail = (...args: string[]) => {
    const p = spawnSync(process.execPath, ["qa/recheck.ts", ...args], { encoding: "utf8" });
    return [p.status, p.stdout, p.stderr.trim().split("\n")[0]];
  };
  // A flat folder is not a month book; --runs and --month together are a usage error.
  assert.deepEqual(fail("--month", "qa/recheck/runs", "--evidence", LATER), [2, "", "Agency folder name not allowed: RC-01.json"]);
  const both = fail("--runs", "qa/recheck/runs", "--month", BOOK, "--evidence", LATER);
  assert.deepEqual([both[0], both[1]], [2, ""]);
  assert.match(String(both[2]), /^Usage: /);
});
