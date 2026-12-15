// Re-check against later evidence. Offline: no model is called anywhere in this file. Expected
// figures are literals worked by hand from docs/JUDGE-RUBRIC.md (see
// qa/recheck/README.md for the arithmetic), never the function's own output.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Invoice } from "../src/policy.ts";
import { LIMIT, safeLoad, safeParse } from "../src/runs/intake.ts";
import { evidenceFile, parseUpload, readLedger } from "../src/runs/recheck.ts";
import {
  crossInvoiceDuplicates,
  digestOf,
  mismatch,
  outcomeOf,
  recheck,
  renderMarkdown,
  repeatInvoices,
  tieOut,
  type Decision,
  type EvidenceFile,
  type LedgerReceipt,
  type Line,
  type Outcome,
  type Report,
  type RunRecord,
} from "../src/recheck.ts";
import { gather } from "../qa/recheck.ts";

// Every invoice in this file goes through the product's own safeParse.
const valid = (x: unknown): Invoice => {
  const l = safeParse(Buffer.from(JSON.stringify(x)));
  assert.ok(l.invoice, "test input must be a valid invoice: " + JSON.stringify(l));
  return l.invoice;
};
type Draft = Invoice & { [k: string]: unknown };
// The quick-start template of docs/JUDGE-RUBRIC.md: REVIEW, due 7,500, dispute 1,500.
const template = (edit: (x: Draft) => void = () => {}): Invoice => {
  const x: Draft = {
    invoice: "J-1",
    cutoff: "2026-12-10",
    rate: 10,
    part: true,
    claims: [
      { id: "L1", ref: "A", amount: 50000, note: "" },
      { id: "L2", ref: "B", amount: 40000, note: "" },
    ],
    proofs: [
      { ref: "A", assigned: "2026-12-01", received: "2026-12-05", settled: 50000, reversed: 0, pending: 0 },
      { ref: "B", assigned: "2026-12-01", received: "2026-12-05", settled: 25000, reversed: 0, pending: 15000 },
    ],
    bank_net: 75000,
    credited: 0,
    paid: 0,
  };
  edit(x);
  return valid(x);
};
let seq = 0;
const run = (
  x: Invoice,
  decision: Decision = "none",
  o: { id?: string; result?: Outcome | null } = {},
): RunRecord => {
  const id = o.id ?? "RUN-" + ++seq;
  return {
    id,
    ledger: id,
    input: x,
    digest: digestOf(x),
    result: o.result === undefined ? outcomeOf(x) : o.result,
    decision,
  };
};
const receipt = (
  r: RunRecord,
  amount: number,
  posted = "2026-12-11T09:00:00.000Z",
  id = "RCPT-" + r.id + "-" + posted,
): LedgerReceipt => ({
  run: r.ledger,
  invoice: r.input.invoice,
  id,
  amount,
  destination: "MOCK_4821",
  posted,
});
const later = (x: Invoice, name = x.invoice + ".json"): EvidenceFile =>
  evidenceFile(name, Buffer.from(JSON.stringify(x)));
// One approved-and-paid (or otherwise decided) template run against one later file.
function one(
  after: Invoice | Uint8Array,
  o: {
    before?: Invoice;
    decision?: Decision;
    posted?: number[];
    for_invoice?: string;
  } = {},
): { report: Report; line: Line } {
  const before = o.before ?? template();
  const r = run(before, o.decision ?? "approved");
  const receipts = (o.posted ?? [7500]).map((a, i) =>
    receipt(r, a, `2026-12-11T09:00:0${i}.000Z`),
  );
  const evidence =
    after instanceof Uint8Array
      ? [evidenceFile("later.json", after, o.for_invoice ?? null)]
      : [{ ...later(after), for_invoice: o.for_invoice ?? null }];
  const report = recheck({ runs: [r], receipts, evidence });
  return { report, line: report.invoices[0] };
}

/* ---------- the worked set in qa/recheck ---------- */

const worked = () =>
  gather({ runs: "qa/recheck/runs", evidence: "qa/recheck/evidence" });

test("the fixture set produces exactly the hand-worked figures", () => {
  const { input, notes } = worked();
  assert.deepEqual(notes, []);
  const r = recheck(input);
  assert.deepEqual(r.summary, {
    in_scope: 8,
    rechecked: 5,
    unchanged: 1,
    changed: 4,
    now_stopped: 0,
    not_rechecked: 2,
    mismatched: 1,
    evidence_files: 7,
    evidence_problems: 2,
    clawback_total: 5000,
    topup_total: 7500,
    held_total: 0,
    duplicates: 1,
    repeat_invoices: 0,
    tieout: "FAIL",
    tieout_findings: 2,
  });
  // invoice, status, posted, original due, later due, clawback, top-up
  const want: [string, string, number, number, number | null, number | null, number | null][] = [
    ["RC-01", "CHANGED", 7500, 7500, 2500, 5000, 0],
    ["RC-02", "CHANGED", 7500, 7500, 9000, 0, 1500],
    ["RC-03", "UNCHANGED", 5000, 5000, 5000, 0, 0],
    ["RC-04", "NOT_RECHECKED", 0, 5000, null, null, null],
    ["RC-05", "CHANGED", 0, 4200, 6000, 0, 6000],
    ["RC-06", "CHANGED", 0, 4000, 0, 0, 0],
    ["RC-07", "MISMATCHED", 6000, 6000, null, null, null],
    ["RC-08", "NOT_RECHECKED", 16000, 8000, null, null, null],
  ];
  assert.deepEqual(
    r.invoices.map((l) => [
      l.invoice,
      l.status,
      l.posted,
      (l.original as { due: number }).due,
      l.later ? (l.later as { due: number }).due : null,
      l.clawback,
      l.topup,
    ]),
    want,
  );
  const by = (id: string) => r.invoices.find((l) => l.invoice === id)!;
  // RC-01: the clawback is the fee on the one ref that bounced.
  assert.deepEqual(by("RC-01").rows, [
    {
      ref: "R1-A",
      old: { reason: "FULL", base: 50000, fee: 5000 },
      new: { reason: "REVERSED", base: 0, fee: 0 },
      fee_delta: -5000,
    },
  ]);
  assert.deepEqual(by("RC-01").later, {
    rows: {
      "R1-A": ["REVERSED", 0, 0, 0],
      "R1-B": ["REVERSED", 0, 0, 0],
      "R1-C": ["EARLY", 0, 0, 0],
      "R1-D": ["PARTIAL", 25000, 2500, 0],
      "R1-E": ["PENDING", 0, 0, 0],
    },
    gross: 15000,
    earned: 2500,
    net_bill: 15000,
    due: 2500,
    dispute: 12500,
    action: "REVIEW",
  });
  // RC-02: the pending 15,000 cleared, so its fee went from 2,500 to 4,000.
  assert.deepEqual(by("RC-02").rows, [
    {
      ref: "R2-B",
      old: { reason: "PARTIAL", base: 25000, fee: 2500 },
      new: { reason: "FULL", base: 40000, fee: 4000 },
      fee_delta: 1500,
    },
  ]);
  assert.equal(by("RC-03").evidence!.identical, true);
  // RC-05 was HOLD (nothing payable), and now clears: the whole later due is offered.
  assert.equal((by("RC-05").original as { action: string }).action, "HOLD");
  assert.equal((by("RC-05").later as { action: string }).action, "REVIEW");
  assert.equal(by("RC-05").baseline, 0);
  // RC-06 was denied: nothing was posted, so there is nothing to claw back.
  assert.equal(by("RC-06").decision, "denied");
  assert.equal((by("RC-06").later as { action: string }).action, "NO_PAY");
  assert.equal(by("RC-07").pointer, "/claims/0/amount");
  assert.equal(by("RC-07").reason, "IMMUTABLE_CHANGED");
  assert.equal(by("RC-04").reason, "NO_EVIDENCE");
  assert.deepEqual(r.evidence_problems, [
    { file: "RC-04-later.json", code: "UNKNOWN_INVOICE", pointer: "/invoice", invoice: "RC-40", run: null },
    { file: "RC-07-later.json", code: "IMMUTABLE_CHANGED", pointer: "/claims/0/amount", invoice: "RC-07", run: "RUN-RC-07" },
  ]);
  assert.equal(r.duplicates.length, 1);
  assert.equal(r.duplicates[0].ref, "X-77");
  assert.deepEqual(r.duplicates[0].invoices, ["RC-07", "RC-08"]);
  assert.deepEqual(
    r.duplicates[0].occurrences.map((o) => [o.invoice, o.lines, o.fee, o.receipt?.amount]),
    [
      ["RC-07", [{ id: "L1", amount: 60000 }], 6000, 6000],
      ["RC-08", [{ id: "L1", amount: 60000 }], 6000, 8000],
    ],
  );
  assert.deepEqual(r.duplicates[0].paid_first, {
    invoice: "RC-07",
    run: "RUN-RC-07",
    posted: "2026-12-12T10:00:00.000Z",
  });
  // Six receipts against six approvals: the count ties by coincidence, the runs do not.
  assert.equal(r.tieout.receipts, 6);
  assert.equal(r.tieout.approvals, 6);
  assert.deepEqual(
    r.tieout.findings.map((f) => [f.code, f.invoice, f.expected, f.actual]),
    [
      ["APPROVED_NO_RECEIPT", "RC-04", 5000, null],
      ["DUPLICATE_RECEIPT", "RC-08", 1, 2],
    ],
  );
});

test("the markdown report states the same figures and is stable", () => {
  const { input } = worked();
  const md = renderMarkdown(recheck(input));
  for (const s of [
    "| Invoices in scope | 8 |",
    "| Re-checked | 5 |",
    "| Unchanged | 1 |",
    "| Changed | 4 |",
    "| Not re-checked | 2 |",
    "| Evidence does not match the invoice | 1 |",
    "| Clawback candidates, total | ₹5,000 |",
    "| Top-up candidates, total | ₹7,500 |",
    "| Refs billed on more than one invoice | 1 |",
    "| Ledger tie-out | FAIL (2 findings) |",
    "Clawback total ₹5,000 = RC-01 ₹5,000. Top-up total ₹7,500 = RC-02 ₹1,500 + RC-05 ₹6,000.",
    "| R1-A | FULL | ₹5,000 | REVERSED | ₹0 | −₹5,000 |",
    "Clawback candidate = max(0, posted ₹7,500 − later due ₹2,500) = ₹5,000.",
    "Top-up candidate = max(0, later due ₹9,000 − baseline ₹7,500) = ₹1,500.",
    "| RC-07-later.json | IMMUTABLE_CHANGED | /claims/0/amount | RC-07 | RUN-RC-07 |",
    "**X-77** is billed on 2 invoices (RC-07, RC-08). Paid first: RC-07",
    "| APPROVED_NO_RECEIPT | RC-04 |",
    "| DUPLICATE_RECEIPT | RC-08 |",
  ])
    assert.ok(md.includes(s), "markdown must contain: " + s);
  // Same data in any order gives the same report and the same text.
  const shuffled = {
    runs: [...input.runs].reverse(),
    receipts: [...input.receipts].reverse(),
    evidence: [...input.evidence].reverse(),
  };
  assert.deepEqual(recheck(shuffled), recheck(input));
  assert.equal(renderMarkdown(recheck(shuffled)), md);
});

/* ---------- clawback and top-up, one rule at a time (rubric quick-start table) ---------- */

test("a reversal after payment claws back the fee on that ref", () => {
  // Rubric: A's reversed → 50000 and bank_net → 25000 gives REVIEW, due 2,500.
  const { line } = one(
    template((x) => {
      x.proofs[0].reversed = 50000;
      x.bank_net = 25000;
    }),
  );
  assert.equal(line.status, "CHANGED");
  assert.equal(line.clawback, 5000);
  assert.equal(line.topup, 0);
  assert.deepEqual(line.rows.map((c) => [c.ref, c.old!.reason, c.old!.fee, c.new.reason, c.new.fee]), [
    ["A", "FULL", 5000, "REVERSED", 0],
  ]);
  assert.deepEqual(line.fields.map((f) => [f.pointer, f.old, f.new]), [
    ["/proofs/0/reversed", 0, 50000],
    ["/bank_net", 75000, 25000],
  ]);
});

test("a replaced attempt after the cutoff is LATE and claws back its fee", () => {
  // Rubric: A's received → 2026-12-11 gives REVIEW, due 2,500.
  const { line } = one(template((x) => void (x.proofs[0].received = "2026-12-11")));
  assert.equal(line.clawback, 5000);
  assert.deepEqual(line.rows.map((c) => [c.ref, c.new.reason]), [["A", "LATE"]]);
});

test("pending money that clears is a top-up of the extra fee only", () => {
  // B settles in full: fee(40,000) = 4,000, earned 9,000 = gross, due 9,000.
  const cleared = template((x) => {
    x.proofs[1].settled = 40000;
    x.proofs[1].pending = 0;
    x.bank_net = 90000;
  });
  const { line } = one(cleared);
  assert.equal(line.clawback, 0);
  assert.equal(line.topup, 1500);
  // Denied: the refused 7,500 is not offered again, only the rise is.
  const denied = one(cleared, { decision: "denied", posted: [] }).line;
  assert.deepEqual([denied.posted, denied.baseline, denied.clawback, denied.topup], [0, 7500, 0, 1500]);
  // Never requested (review compiled, no decision, no receipt): the same.
  const unasked = one(cleared, { decision: "none", posted: [] }).line;
  assert.deepEqual([unasked.baseline, unasked.clawback, unasked.topup], [7500, 0, 1500]);
});

test("a denied or unpaid payment has nothing to claw back", () => {
  const bounced = template((x) => {
    x.proofs[0].reversed = 50000;
    x.bank_net = 25000;
  });
  for (const decision of ["denied", "none"] as const) {
    const { line } = one(bounced, { decision, posted: [] });
    assert.deepEqual([line.status, line.clawback, line.topup], ["CHANGED", 0, 0]);
  }
  // Approved but the ledger holds no receipt: still nothing was posted.
  const missing = one(bounced, { decision: "approved", posted: [] });
  assert.equal(missing.line.clawback, 0);
  assert.ok(missing.line.flags.includes("LEDGER_EXCEPTION"));
});

test("credit and payment history move the amounts as the rules say", () => {
  // Rubric: credited → 1500 gives REVIEW, due 7,500, dispute 0. Cash is unaffected.
  const note = one(template((x) => void (x.credited = 1500))).line;
  assert.deepEqual([note.status, note.clawback, note.topup], ["CHANGED", 0, 0]);
  // credited 4,000: net bill 9,000 − 4,000 = 5,000, due = min(5,000, 7,500) = 5,000.
  const big = one(template((x) => void (x.credited = 4000))).line;
  assert.equal(big.clawback, 2500);
  assert.deepEqual(big.rows, []);
  assert.deepEqual(big.fields.map((f) => [f.pointer, f.old, f.new]), [["/credited", 0, 4000]]);
  // paid 1,000 found in AP history: due = 7,500 − 1,000 = 6,500.
  const prior = one(template((x) => void (x.paid = 1000))).line;
  assert.equal(prior.clawback, 1000);
  assert.ok(!prior.flags.includes("PAID_ROSE_BY_RECEIPT"));
  // Rubric: paid → 7500 gives NO_PAY. If that is this run's own receipt it is
  // counted twice, so the line carries a warning.
  const twice = one(template((x) => void (x.paid = 7500))).line;
  assert.equal(twice.clawback, 7500);
  assert.ok(twice.flags.includes("PAID_ROSE_BY_RECEIPT"));
});

test("a HOLD that clears offers its whole due, and one that stays held offers nothing", () => {
  // Rubric: part → false gives HOLD, 7,500 shown, nothing requested.
  const hold = template((x) => void (x.part = false));
  const clears = one(
    template((x) => {
      x.part = false;
      x.proofs[1].settled = 40000;
      x.proofs[1].pending = 0;
      x.bank_net = 90000;
    }),
    { before: hold, decision: "none", posted: [] },
  ).line;
  assert.deepEqual([clears.baseline, clears.clawback, clears.topup, clears.held], [0, 0, 9000, 0]);
  // B settles 30,000 of 40,000: fee 3,000, earned 8,000, dispute 1,000, still HOLD.
  const still = one(
    template((x) => {
      x.part = false;
      x.proofs[1].settled = 30000;
      x.proofs[1].pending = 10000;
      x.bank_net = 80000;
    }),
    { before: hold, decision: "none", posted: [] },
  ).line;
  assert.equal((still.later as { action: string }).action, "HOLD");
  assert.deepEqual([still.clawback, still.topup, still.held], [0, 0, 8000]);
});

test("a later STOP reports the code and no amount", () => {
  // The reversal is recorded but bank_net is not restated: BANK_GAP (rubric rule 3).
  const { report, line } = one(template((x) => void (x.proofs[0].reversed = 50000)));
  assert.equal(line.status, "CHANGED");
  assert.equal(line.now_stop, "BANK_GAP");
  assert.deepEqual([line.clawback, line.topup, line.held], [null, null, null]);
  assert.deepEqual(line.rows, []);
  assert.deepEqual(
    [report.summary.now_stopped, report.summary.clawback_total, report.summary.topup_total],
    [1, 0, 0],
  );
  assert.match(renderMarkdown(report), /Now STOP BANK_GAP: no amount reported/);
});

test("a STOP that later clears offers the whole later due", () => {
  // Rubric: paid → null is STOP HISTORY. AP later confirms paid 0.
  const { line } = one(template(), {
    before: template((x) => void (x.paid = null)),
    decision: "none",
    posted: [],
  });
  assert.deepEqual(line.original, { stop: "HISTORY" });
  assert.deepEqual([line.status, line.baseline, line.clawback, line.topup], ["CHANGED", 0, 0, 7500]);
  assert.deepEqual(line.rows.map((c) => [c.ref, c.old, c.new.fee, c.fee_delta]), [
    ["A", null, 5000, null],
    ["B", null, 2500, null],
  ]);
});

test("a doubled receipt on an unchanged invoice shows as cash to recover", () => {
  const { line } = one(template(), { posted: [7500, 7500] });
  assert.deepEqual([line.status, line.posted, line.clawback, line.topup], ["UNCHANGED", 15000, 7500, 0]);
  assert.ok(line.flags.includes("LEDGER_EXCEPTION"));
});

/* ---------- what later evidence may and may not change ---------- */

test("mismatch names the first pointer that cannot change, and allows the rest", () => {
  const a = template();
  const cases: [string | null, (x: Draft) => void][] = [
    ["/invoice", (x) => void (x.invoice = "J-2")],
    ["/cutoff", (x) => void (x.cutoff = "2026-12-31")],
    ["/rate", (x) => void (x.rate = 11)],
    ["/part", (x) => void (x.part = false)],
    ["/claims", (x) => void x.claims.pop()],
    ["/claims/1/amount", (x) => void (x.claims[1].amount = 40001)],
    ["/claims/0/ref", (x) => void (x.claims[0].ref = "B")],
    ["/claims/0/note", (x) => void (x.claims[0].note = "urgent")],
    ["/claims/1/id", (x) => void (x.claims[1].id = "L9")],
    ["/proofs/0/assigned", (x) => void (x.proofs[0].assigned = "2026-11-30")],
    ["/proofs/1/assigned", (x) => void (x.proofs[1].assigned = null)],
    ["/proofs", (x) => void x.proofs.pop()],
    // Allowed: bank position, attempt date, control total, history.
    [null, (x) => void (x.proofs[0].settled = 1)],
    [null, (x) => void (x.proofs[0].reversed = 50000)],
    [null, (x) => void (x.proofs[1].pending = 0)],
    [null, (x) => void (x.proofs[1].received = "2026-12-09")],
    [null, (x) => void (x.proofs[1].received = null)],
    [null, (x) => void (x.bank_net = null)],
    [null, (x) => void (x.credited = 9)],
    [null, (x) => void (x.paid = null)],
    // Array order has no meaning, and a proof for an unclaimed ref is ignored.
    [null, (x) => void x.claims.reverse()],
    [null, (x) => void x.proofs.reverse()],
    [null, (x) => void x.proofs.push({ ...x.proofs[0], ref: "ZZ-9" })],
  ];
  for (const [want, edit] of cases)
    assert.equal(mismatch(a, template(edit)), want, String(edit));
  // A missing assignment date may be supplied later, but not withdrawn.
  const missing = template((x) => void (x.proofs[0].assigned = null));
  assert.equal(mismatch(missing, a), null);
  assert.equal(mismatch(a, missing), "/proofs/0/assigned");
  // A proof that did not exist may arrive later.
  const none = template((x) => void x.proofs.shift());
  assert.equal(mismatch(none, a), null);
});

test("a missing proof supplied later is re-checked, not rejected", () => {
  // Rubric: A's assigned → null is STOP PROOF.
  const before = template((x) => void (x.proofs[0].assigned = null));
  const { line } = one(template(), { before, decision: "none", posted: [] });
  assert.deepEqual(line.original, { stop: "PROOF" });
  assert.deepEqual([line.status, line.topup], ["CHANGED", 7500]);
  assert.deepEqual(line.fields.map((f) => [f.pointer, f.old, f.new]), [
    ["/proofs/0/assigned", null, "2026-12-01"],
  ]);
});

test("evidence that does not match is reported, never compared, never thrown", () => {
  const amounts = (l: Line) => [l.later, l.clawback, l.topup, l.rows.length];
  // Changes the claim itself.
  let r = one(template((x) => void (x.claims[0].amount = 60000)));
  assert.deepEqual([r.line.status, r.line.reason, r.line.pointer], ["MISMATCHED", "IMMUTABLE_CHANGED", "/claims/0/amount"]);
  assert.deepEqual(amounts(r.line), [null, null, null, 0]);
  assert.equal(r.report.summary.mismatched, 1);
  assert.equal(r.report.summary.rechecked, 0);
  // Not JSON at all, sent for this invoice.
  r = one(Buffer.from("{ not json"), { for_invoice: "J-1" });
  assert.deepEqual([r.line.status, r.line.reason, r.line.pointer], ["MISMATCHED", "FORMAT", ""]);
  // A schema fault keeps its pointer.
  r = one(Buffer.from(JSON.stringify({ ...template(), rate: 31 })), { for_invoice: "J-1" });
  assert.deepEqual([r.line.reason, r.line.pointer], ["FORMAT", "/rate"]);
  // Too large: the same 32,768-byte limit as an invoice upload.
  r = one(Buffer.alloc(LIMIT + 1, 32), { for_invoice: "J-1" });
  assert.deepEqual([r.line.status, r.line.reason], ["MISMATCHED", "FORMAT"]);
  // Sent for J-1 but the file names another invoice.
  r = one(template((x) => void (x.invoice = "J-9")), { for_invoice: "J-1" });
  assert.deepEqual([r.line.status, r.line.reason, r.line.pointer], ["MISMATCHED", "WRONG_INVOICE", "/invoice"]);
  assert.deepEqual(amounts(r.line), [null, null, null, 0]);
  // No stated target: an unknown invoice id or an unreadable file belongs to no invoice.
  r = one(template((x) => void (x.invoice = "J-9")));
  assert.deepEqual([r.line.status, r.line.reason], ["NOT_RECHECKED", "NO_EVIDENCE"]);
  assert.deepEqual(r.report.evidence_problems, [
    { file: "J-9.json", code: "UNKNOWN_INVOICE", pointer: "/invoice", invoice: "J-9", run: null },
  ]);
  r = one(Buffer.from("[]"));
  assert.deepEqual([r.line.status, r.report.evidence_problems[0].code, r.report.evidence_problems[0].invoice], ["NOT_RECHECKED", "FORMAT", null]);
  // Two files for one invoice: neither is used.
  const run1 = run(template(), "approved");
  const two = recheck({
    runs: [run1],
    receipts: [receipt(run1, 7500)],
    evidence: [later(template(), "a.json"), later(template((x) => void (x.credited = 1)), "b.json")],
  });
  assert.deepEqual([two.invoices[0].status, two.invoices[0].reason], ["MISMATCHED", "AMBIGUOUS"]);
  assert.deepEqual(two.evidence_problems.map((p) => [p.file, p.code]), [["a.json", "AMBIGUOUS"], ["b.json", "AMBIGUOUS"]]);
});

test("no later evidence means not re-checked, and a run without a result is not compared", () => {
  const a = run(template(), "approved");
  const b = run(template((x) => void (x.invoice = "J-2")), "none", { result: null });
  const r = recheck({
    runs: [a, b],
    receipts: [receipt(a, 7500)],
    evidence: [later(template((x) => void (x.invoice = "J-2")))],
  });
  assert.deepEqual(
    r.invoices.map((l) => [l.invoice, l.status, l.reason, l.clawback, l.topup]),
    [
      ["J-1", "NOT_RECHECKED", "NO_EVIDENCE", null, null],
      ["J-2", "NOT_RECHECKED", "NO_RESULT", null, null],
    ],
  );
  assert.deepEqual([r.summary.unchanged, r.summary.not_rechecked], [0, 2]);
});

test("a stored result that no longer reproduces is flagged", () => {
  const stale = run(template(), "approved", { result: { stop: "BANK_GAP" } });
  const r = recheck({ runs: [stale], receipts: [], evidence: [] });
  assert.equal(r.invoices[0].reproduces, false);
  assert.ok(r.invoices[0].flags.includes("RESULT_NOT_REPRODUCED"));
});

/* ---------- property checks over the existing suites ---------- */

const suiteFiles = (dir: string, limit = Infinity) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .slice(0, limit)
    .map((f) => join(dir, f));
const SUITES = [
  ...suiteFiles("eval/cases"),
  ...suiteFiles("qa/blind/cases"),
  ...suiteFiles("qa/stress/cases", 300),
];
const loadedCases = SUITES.map((path) => ({ path, loaded: safeLoad(path) })).filter(
  (c): c is { path: string; loaded: { invoice: Invoice } } => !!c.loaded.invoice,
);

test("identical evidence is unchanged with zero clawback and zero top-up on every valid case", () => {
  assert.ok(loadedCases.length > 350, "expected a few hundred valid cases, got " + loadedCases.length);
  const actions = new Set<string>();
  for (const { path, loaded } of loadedCases) {
    const x = loaded.invoice;
    const result = outcomeOf(x);
    const review = "action" in result && result.action === "REVIEW";
    actions.add("stop" in result ? "STOP" : result.action);
    // What the human could have done with this result.
    const variants: [Decision, number[]][] = review
      ? [["approved", [result.due]], ["denied", []], ["none", []]]
      : [["none", []]];
    for (const [decision, posted] of variants) {
      const r = run(x, decision);
      const report = recheck({
        runs: [r],
        receipts: posted.map((a) => receipt(r, a)),
        // The later file is the same file, read from disk again.
        evidence: [{ name: path, loaded: safeLoad(path) }],
      });
      const l = report.invoices[0];
      const at = `${path} (${decision})`;
      assert.equal(l.status, "UNCHANGED", at);
      assert.equal(l.evidence!.identical, true, at);
      assert.equal(l.clawback ?? 0, 0, at);
      assert.equal(l.topup ?? 0, 0, at);
      // "held" is a position, not a change: an unchanged HOLD still shows its due.
      assert.equal(l.held ?? 0, "action" in result && result.action === "HOLD" ? result.due : 0, at);
      assert.deepEqual([l.rows, l.fields], [[], []], at);
      assert.deepEqual(
        [report.summary.unchanged, report.summary.changed, report.summary.clawback_total, report.summary.topup_total],
        [1, 0, 0, 0],
        at,
      );
      assert.equal(report.tieout.ok, true, at);
    }
  }
  for (const a of ["REVIEW", "HOLD", "NO_PAY", "STOP"]) assert.ok(actions.has(a), a);
});

test("clawback and top-up are never both positive, and totals are the sum of the lines", () => {
  // Deterministic generator (mulberry32): the same perturbations on every run.
  let seed = 20261216;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = (n: number) => Math.floor(rnd() * n);
  const runs: RunRecord[] = [];
  const receipts: LedgerReceipt[] = [];
  const evidence: EvidenceFile[] = [];
  loadedCases.forEach(({ loaded }, i) => {
    const name = "P" + String(i).padStart(4, "0");
    const x = valid({ ...loaded.invoice, invoice: name });
    const result = outcomeOf(x);
    const r = run(x, "none", { id: "RUN-" + name });
    if ("action" in result && result.action === "REVIEW") {
      const d = pick(4);
      r.decision = d === 0 ? "denied" : d === 1 ? "none" : "approved";
      if (d >= 2) receipts.push(receipt(r, result.due));
    }
    runs.push(r);
    if (pick(8) === 0) return; // some invoices get no later evidence
    const y = JSON.parse(JSON.stringify(x)) as Invoice;
    for (const p of y.proofs) {
      switch (pick(6)) {
        case 0: p.reversed = p.settled; break; // bounced
        case 1: p.settled += p.pending; p.pending = 0; break; // cleared
        case 2: p.pending += p.settled; p.settled = 0; p.reversed = 0; break; // unsettled
        case 3: p.received = "2027-01-15"; break; // replaced by a late attempt
      }
    }
    const used = new Set(y.claims.map((c) => c.ref));
    if (y.bank_net !== null && pick(5) !== 0)
      y.bank_net = y.proofs
        .filter((p, j) => used.has(p.ref) && y.proofs.findIndex((q) => q.ref === p.ref) === j)
        .reduce((n, p) => n + p.settled - p.reversed, 0);
    if (pick(6) === 0 && y.credited !== null) y.credited += pick(500);
    if (pick(6) === 0 && y.paid !== null) y.paid = Math.max(0, y.paid + pick(2000) - 1000);
    if (pick(25) === 0) y.rate = y.rate === 30 ? 29 : y.rate + 1; // not allowed to change
    evidence.push(evidenceFile(name + ".json", Buffer.from(JSON.stringify(y))));
  });
  const report = recheck({ runs, receipts, evidence });
  const s = report.summary;
  let claw = 0, top = 0, held = 0, changed = 0, positiveClaw = 0, positiveTop = 0;
  for (const l of report.invoices) {
    const compared = l.status === "UNCHANGED" || l.status === "CHANGED";
    assert.ok(!((l.clawback ?? 0) > 0 && (l.topup ?? 0) > 0), l.invoice + " has both");
    assert.ok((l.clawback ?? 0) <= l.posted, l.invoice + " claws back more than was posted");
    if (!compared || l.now_stop) assert.deepEqual([l.clawback, l.topup, l.held], [null, null, null], l.invoice);
    else {
      assert.ok(l.clawback! >= 0 && l.topup! >= 0 && l.held! >= 0, l.invoice);
      const after = l.later as { due: number; action: string };
      assert.equal(l.clawback, Math.max(0, l.posted - after.due), l.invoice);
      if (l.topup! > 0) assert.equal(after.action, "REVIEW", l.invoice);
      if (l.held! > 0) assert.equal(after.action, "HOLD", l.invoice);
    }
    if (l.decision !== "approved") assert.equal(l.clawback ?? 0, 0, l.invoice + " was never paid");
    claw += l.clawback ?? 0;
    top += l.topup ?? 0;
    held += l.held ?? 0;
    if (l.status === "CHANGED") changed++;
    if ((l.clawback ?? 0) > 0) positiveClaw++;
    if ((l.topup ?? 0) > 0) positiveTop++;
  }
  assert.deepEqual([s.clawback_total, s.topup_total, s.held_total], [claw, top, held]);
  assert.equal(s.in_scope, runs.length);
  assert.equal(s.in_scope, s.rechecked + s.not_rechecked + s.mismatched);
  assert.equal(s.rechecked, s.unchanged + s.changed);
  assert.equal(s.changed, changed);
  // The generator really exercised both directions and the rejection path.
  assert.ok(positiveClaw > 10 && positiveTop > 10 && s.mismatched > 0 && s.now_stopped > 0, JSON.stringify(s));
  // Stable under any input order.
  const again = recheck({ runs: [...runs].reverse(), receipts: [...receipts].reverse(), evidence: [...evidence].reverse() });
  assert.equal(renderMarkdown(again), renderMarkdown(report));
});

/* ---------- cross-invoice duplicates ---------- */

const single = (invoice: string, refs: string[], amount = 10000): Invoice =>
  valid({
    invoice,
    cutoff: "2026-12-10",
    rate: 10,
    part: true,
    claims: refs.map((ref, i) => ({ id: "L" + (i + 1), ref, amount, note: "" })),
    proofs: [...new Set(refs)].map((ref) => ({
      ref, assigned: "2026-12-01", received: "2026-12-05", settled: amount, reversed: 0, pending: 0,
    })),
    bank_net: new Set(refs).size * amount,
    credited: 0,
    paid: 0,
  });

test("a ref billed on two invoices is flagged with who was paid first", () => {
  const a = run(single("INV-A", ["K1", "K2"]), "approved", { id: "RA" });
  const b = run(single("INV-B", ["K2", "K3"]), "approved", { id: "RB" });
  const c = run(single("INV-C", ["K4"]), "approved", { id: "RC" });
  // B was paid before A.
  const receipts = [
    receipt(a, 2000, "2026-12-20T10:00:00.000Z"),
    receipt(b, 2000, "2026-12-14T10:00:00.000Z"),
    receipt(c, 1000, "2026-12-01T10:00:00.000Z"),
  ];
  const d = crossInvoiceDuplicates([a, b, c], receipts);
  assert.equal(d.length, 1);
  assert.equal(d[0].ref, "K2");
  assert.deepEqual(d[0].invoices, ["INV-A", "INV-B"]);
  assert.deepEqual(
    d[0].occurrences.map((o) => [o.invoice, o.run, o.lines, o.reason, o.fee]),
    [
      ["INV-A", "RA", [{ id: "L2", amount: 10000 }], "FULL", 1000],
      ["INV-B", "RB", [{ id: "L1", amount: 10000 }], "FULL", 1000],
    ],
  );
  assert.deepEqual(d[0].paid_first, { invoice: "INV-B", run: "RB", posted: "2026-12-14T10:00:00.000Z" });
  // Nobody paid yet: still flagged, with no first payer.
  assert.equal(crossInvoiceDuplicates([a, b], [])[0].paid_first, null);
  assert.equal(recheck({ runs: [a, b, c], receipts, evidence: [] }).summary.duplicates, 1);
});

test("a ref repeated inside one invoice is not a cross-invoice duplicate", () => {
  const twice = run(single("INV-D", ["K7", "K7"]), "approved");
  const other = run(single("INV-E", ["K8"]), "approved");
  assert.deepEqual(crossInvoiceDuplicates([twice, other], []), []);
  // The per-invoice rule already holds it: one extra copy on the row.
  assert.deepEqual((twice.result as { rows: Record<string, unknown[]> }).rows.K7, ["FULL", 10000, 1000, 1]);
});

test("refs are compared exactly, as the policy compares them", () => {
  const a = run(single("INV-F", ["K-1"]));
  const b = run(single("INV-G", ["K_1"]));
  assert.deepEqual(crossInvoiceDuplicates([a, b], []), []);
  // A lower-case ref can never reach the comparison: it is FORMAT.
  const bad = safeParse(Buffer.from(JSON.stringify({ ...single("INV-H", ["K1"]), claims: [{ id: "L1", ref: "k1", amount: 10000, note: "" }] })));
  assert.deepEqual(bad, { error: "FORMAT", pointer: "/claims/0/ref" });
});

test("the same invoice audited twice is a repeat, not a cross-invoice duplicate", () => {
  const first = run(single("INV-R", ["K9"]), "approved", { id: "R1" });
  const second = run(single("INV-R", ["K9"]), "approved", { id: "R2" });
  const receipts = [receipt(first, 1000, "2026-12-11T10:00:00.000Z"), receipt(second, 1000, "2026-12-12T10:00:00.000Z")];
  assert.deepEqual(crossInvoiceDuplicates([first, second], receipts), []);
  const rep = repeatInvoices([first, second], receipts);
  assert.equal(rep.length, 1);
  assert.deepEqual(
    [rep[0].invoice, rep[0].same_input, rep[0].receipts, rep[0].posted, rep[0].paid_first],
    ["INV-R", true, 2, 2000, { run: "R1", posted: "2026-12-11T10:00:00.000Z" }],
  );
  // The ledger itself ties out: each run has one approval and one receipt.
  const r = recheck({ runs: [first, second], receipts, evidence: [] });
  assert.equal(r.tieout.ok, true);
  assert.equal(r.summary.repeat_invoices, 1);
  assert.match(renderMarkdown(r), /\*\*INV-R\*\*: 2 runs \(identical input\), 2 receipt\(s\) totalling ₹2,000/);
});

/* ---------- ledger tie-out ---------- */

test("a clean ledger ties out", () => {
  const paid = run(template(), "approved");
  const denied = run(single("INV-N", ["N1"]), "denied");
  const held = run(template((x) => { x.invoice = "J-H"; x.part = false; }), "none");
  const t = tieOut([paid, denied, held], [receipt(paid, 7500)]);
  assert.deepEqual(t, { ok: true, receipts: 1, approvals: 1, findings: [] });
});

test("each tie-out failure is its own named finding", () => {
  const codes = (runs: RunRecord[], receipts: LedgerReceipt[]) =>
    tieOut(runs, receipts).findings.map((f) => f.code);
  const paid = () => run(template(), "approved");
  let r = paid();
  // An approval with no receipt.
  assert.deepEqual(codes([r], []), ["COUNT_MISMATCH", "APPROVED_NO_RECEIPT"]);
  // Two receipts under one run.
  assert.deepEqual(codes([r], [receipt(r, 7500, "2026-12-11T09:00:00.000Z"), receipt(r, 7500, "2026-12-11T09:00:01.000Z")]), ["COUNT_MISMATCH", "DUPLICATE_RECEIPT"]);
  // A receipt for a different amount than the approved due.
  const wrong = tieOut([r], [receipt(r, 7400)]);
  assert.deepEqual(wrong.findings.map((f) => [f.code, f.expected, f.actual]), [["AMOUNT_MISMATCH", 7500, 7400]]);
  // A receipt on a denied run.
  r = run(template(), "denied");
  assert.deepEqual(codes([r], [receipt(r, 7500)]), ["COUNT_MISMATCH", "DENIED_HAS_RECEIPT"]);
  // A receipt on a run nobody approved (a HOLD).
  r = run(template((x) => void (x.part = false)), "none");
  assert.deepEqual(codes([r], [receipt(r, 7500)]), ["COUNT_MISMATCH", "RECEIPT_WITHOUT_APPROVAL"]);
  // A receipt that belongs to no run in scope.
  r = paid();
  const stray = { ...receipt(r, 7500), run: "NOT-A-RUN", id: "STRAY" };
  assert.deepEqual(codes([r], [receipt(r, 7500), stray]), ["COUNT_MISMATCH", "UNKNOWN_RUN"]);
  // A receipt filed under the run but naming another invoice.
  assert.deepEqual(codes([r], [{ ...receipt(r, 7500), invoice: "J-X" }]), ["INVOICE_MISMATCH"]);
  // An approval recorded on a result that approved no payment.
  r = run(template((x) => void (x.part = false)), "approved");
  assert.deepEqual(tieOut([r], [receipt(r, 7500)]).findings.map((f) => [f.code, f.expected]), [["AMOUNT_MISMATCH", null]]);
  // Findings never throw and never stop the rest of the report.
  const report = recheck({ runs: [paid()], receipts: [stray], evidence: [] });
  assert.equal(report.summary.tieout, "FAIL");
  assert.equal(report.summary.in_scope, 1);
});

/* ---------- the re-check cannot write to the ledger ---------- */

test("the core imports no ledger, file or network module", () => {
  const src = readFileSync("src/recheck.ts", "utf8");
  const imports = [...src.matchAll(/^import\s+(type\s+)?[^;]*?from\s+"([^"]+)";/gms)].map((m) => m[2]);
  assert.deepEqual(imports.sort(), ["./policy.ts", "node:crypto", "node:util"]);
  assert.ok(!/\bimport\s*\(/.test(src), "no dynamic import");
  assert.ok(!/require\s*\(/.test(src), "no require");
  for (const word of ["DatabaseSync", "sqlite", "INSERT", "UPDATE ", "DELETE", ".post(", "fetch(", "writeFile"])
    assert.ok(!src.includes(word), "src/recheck.ts must not mention " + word);
});

test("the core works on frozen plain data and changes none of it", () => {
  const freeze = <T>(v: T): T => {
    if (v && typeof v === "object") {
      Object.freeze(v);
      for (const k of Object.values(v)) freeze(k);
    }
    return v;
  };
  const { input } = worked();
  const before = JSON.stringify(input);
  const frozen = freeze(JSON.parse(before)) as typeof input;
  const report = recheck(frozen);
  assert.equal(JSON.stringify(frozen), before);
  assert.deepEqual(report, recheck(input));
  // Plain data only: the report survives a JSON round trip unchanged.
  assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
});

test("the ledger is read through a read-only connection", () => {
  const dir = mkdtempSync(join(tmpdir(), "ab-recheck-"));
  const path = join(dir, "ledger.db");
  try {
    const db = new DatabaseSync(path);
    db.exec(
      "CREATE TABLE receipts(run TEXT PRIMARY KEY, invoice TEXT, digest TEXT UNIQUE, id TEXT UNIQUE, amount INTEGER, destination TEXT, posted TEXT)",
    );
    db.prepare("INSERT INTO receipts VALUES(?,?,?,?,?,?,?)").run("r1", "INV1", "d1", "RC1", 7500, "MOCK_4821", "2026-12-11T09:00:00.000Z");
    db.close();
    const bytes = readFileSync(path);
    assert.deepEqual(readLedger(path), [
      { run: "r1", invoice: "INV1", id: "RC1", amount: 7500, destination: "MOCK_4821", posted: "2026-12-11T09:00:00.000Z" },
    ]);
    assert.deepEqual(readFileSync(path), bytes);
    // The mode readLedger uses refuses every write.
    const ro = new DatabaseSync(path, { readOnly: true });
    assert.throws(() => ro.exec("DELETE FROM receipts"), /readonly/i);
    assert.throws(() => ro.prepare("INSERT INTO receipts VALUES(?,?,?,?,?,?,?)").run("r2", "X", "d2", "RC2", 1, "M", "p"), /readonly/i);
    ro.close();
    const shell = readFileSync("src/runs/recheck.ts", "utf8");
    assert.match(shell, /new DatabaseSync\(path, \{ readOnly: true \}\)/);
    assert.equal(shell.match(/new DatabaseSync\(/g)!.length, 1);
    for (const word of ["INSERT", "UPDATE ", "DELETE", ".exec(", "audit.ts"])
      assert.ok(!shell.includes(word), "src/runs/recheck.ts must not mention " + word);
    // No ledger file yet, or a private in-memory ledger: nothing to read, no file created.
    assert.deepEqual(readLedger(join(dir, "absent.db")), []);
    assert.deepEqual(readLedger(":memory:"), []);
    assert.deepEqual(readdirSync(dir), ["ledger.db"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/* ---------- upload envelope ---------- */

test("the upload envelope is strict and keeps each file's own checks", () => {
  const env = (v: unknown) => parseUpload(Buffer.from(JSON.stringify(v)));
  const text = JSON.stringify(template());
  const ok = env([{ name: "a.json", text }, { name: "b.json", text, invoice: "J-1" }]);
  assert.ok(Array.isArray(ok));
  assert.deepEqual(ok.map((f) => [f.name, f.for_invoice, f.loaded.invoice?.invoice]), [["a.json", null, "J-1"], ["b.json", "J-1", "J-1"]]);
  for (const [bad, pointer] of [
    [{}, ""],
    ["x", ""],
    [[1], "/0"],
    [[{ text }], "/0/name"],
    [[{ name: "", text }], "/0/name"],
    [[{ name: "a", text }, { name: "b" }], "/1/text"],
    [[{ name: "a", text: {} }], "/0/text"],
    [[{ name: "a", text, invoice: 7 }], "/0/invoice"],
    [[{ name: "a", text, extra: 1 }], "/0/extra"],
    [Array.from({ length: 65 }, () => ({ name: "a", text })), ""],
  ] as [unknown, string][])
    assert.deepEqual(env(bad), { pointer }, JSON.stringify(bad).slice(0, 60));
  assert.deepEqual(parseUpload(Buffer.from([0xff, 0xfe])), { pointer: "" });
  // The text is checked as bytes on disk would be: a duplicate key and a non-integer
  // number are FORMAT here too, and an oversized file is refused on its own.
  const inside = env([
    { name: "dup.json", text: text.replace('"rate":10', '"rate":10,"rate":10') },
    { name: "float.json", text: text.replace('"rate":10', '"rate":10.0') },
    { name: "big.json", text: text + " ".repeat(LIMIT) },
    { name: "fine.json", text },
  ]) as EvidenceFile[];
  assert.deepEqual(inside.map((f) => [f.name, f.loaded.error ?? "ok", f.loaded.invoice ? "" : f.loaded.pointer]), [
    ["dup.json", "FORMAT", "/rate"],
    ["float.json", "FORMAT", "/rate"],
    ["big.json", "FORMAT", ""],
    ["fine.json", "ok", ""],
  ]);
});

/* ---------- command line ---------- */

test("the CLI prints the markdown report for the fixture set without a server", async () => {
  const { execFileSync } = await import("node:child_process");
  const cli = (...args: string[]) =>
    execFileSync(process.execPath, ["qa/recheck.ts", ...args], { encoding: "utf8" });
  const out = cli("--runs", "qa/recheck/runs", "--evidence", "qa/recheck/evidence");
  assert.ok(out.startsWith("# Re-check against later evidence\n"));
  assert.ok(out.includes("| Clawback candidates, total | ₹5,000 |"));
  assert.ok(out.includes("| Top-up candidates, total | ₹7,500 |"));
  assert.equal(out, cli("--runs", "qa/recheck/runs", "--evidence", "qa/recheck/evidence"));
  const json = JSON.parse(cli("--runs", "qa/recheck/runs", "--evidence", "qa/recheck/evidence", "--json"));
  assert.deepEqual(json.report, recheck(worked().input));
  // A missing argument is a usage error, not a report.
  assert.throws(() => execFileSync(process.execPath, ["qa/recheck.ts", "--runs", "qa/recheck/runs"], { stdio: "pipe" }), /Usage/);
});

test("a folder of plain cases is in scope as audited-but-unpaid unless told otherwise", () => {
  const plain = gather({ runs: "eval/cases", evidence: "qa/recheck/evidence" });
  // eval/expected.json answers FORMAT for cases 32, 33, 34 and 41: left out, with a note each.
  assert.equal(plain.input.runs.length, 38);
  assert.equal(plain.notes.filter((n) => n.startsWith("Left out of scope")).length, 4);
  assert.ok(plain.notes.some((n) => /treated as audited but never paid/.test(n)));
  assert.deepEqual(plain.input.receipts, []);
  assert.ok(plain.input.runs.every((r) => r.decision === "none"));
  const paid = gather({ runs: "eval/cases", evidence: "qa/recheck/evidence", assumePaid: true });
  assert.ok(paid.notes.some((n) => n.startsWith("Assumption (--assume-paid)")));
  const reviews = paid.input.runs.filter((r) => r.result && "action" in r.result && r.result.action === "REVIEW");
  assert.equal(paid.input.receipts.length, reviews.length);
  assert.ok(reviews.every((r) => r.decision === "approved"));
  // Under that assumption the ledger ties out by construction, and no evidence matches.
  const report = recheck(paid.input);
  assert.deepEqual([report.tieout.ok, report.summary.rechecked, report.summary.in_scope], [true, 0, 38]);
});
