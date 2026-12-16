// Persistent payment memory: a paid bill cannot be paid again from a new
// session, a restart, a reordered file or a race; a legitimate top-up can.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { load, solve, refsOf, type Invoice } from "../src/policy.ts";
import { Audit, obligationOf, fingerprintOf } from "../src/audit.ts";

const mixed = () => load("eval/cases/02-mixed.json");
function complete(a: Audit) {
  for (const t of [
    "read_invoice",
    "read_terms",
    "read_history",
    "read_bank_control",
  ])
    a.read(t);
  for (const t of [
    "get_assignments",
    "get_bank_summary",
    "inspect_adjustments",
  ])
    a.read(t, refsOf(a.x));
  return a.compile() as any;
}
function ledger(fn: (db: string, open: (x: Invoice) => Audit) => void) {
  const dir = mkdtempSync(join(tmpdir(), "agentbill-memory-"));
  const opened: Audit[] = [];
  try {
    fn(join(dir, "ledger.db"), (x) => {
      const a = new Audit(x, join(dir, "ledger.db"));
      opened.push(a);
      return a;
    });
  } finally {
    for (const a of opened) if (a.db.isOpen) a.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
const count = (a: Audit, t: string) =>
  (a.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as any).n;
const pay = (a: Audit) => a.post(complete(a).payment).receipt as any;

test("identical replay in a new session is refused before any approval, with the earlier receipt", () =>
  ledger((_, open) => {
    const first = pay(open(mixed()));
    assert.equal(first.amount, 7500);
    const b = open(mixed());
    const r = complete(b);
    assert.equal(r.status, "DUPLICATE");
    assert.equal(r.payment, undefined);
    assert.equal(r.execution_ceiling, 0);
    assert.equal(r.settlement.settled, 7500);
    assert.equal(r.settlement.prior[0].receipt, first.id);
    assert.equal(r.settlement.prior[0].posted, first.posted);
    assert.match(b.memoryBlock(), /Duplicate payment prevented/);
    assert.throws(
      () => b.post({ ...first, review_id: "x", digest: "x" } as any),
      /BLOCKED/,
    );
    assert.equal(count(b, "receipts"), 1);
    assert.equal(count(b, "settlements"), 1);
  }));

test("reordered JSON fields and reordered rows are the same bill", () =>
  ledger((_, open) => {
    pay(open(mixed()));
    const x = mixed();
    const fields = Object.fromEntries(Object.entries(x).reverse()) as Invoice;
    const rowsFlipped = structuredClone(x);
    rowsFlipped.claims.reverse();
    rowsFlipped.proofs.reverse();
    for (const y of [fields, rowsFlipped]) {
      assert.equal(fingerprintOf(y), fingerprintOf(x));
      assert.equal(complete(open(y)).status, "DUPLICATE");
    }
  }));

test("the same bill with an edited note or conflicting evidence needs reconciliation, not a second payment", () =>
  ledger((_, open) => {
    pay(open(mixed()));
    const noted = mixed();
    noted.claims[0]!.note = "please pay again";
    noted.claims[0]!.id = "L9";
    assert.equal(obligationOf(noted), obligationOf(mixed()));
    const conflicting = mixed();
    conflicting.proofs.find((p) => p.ref === "D")!.pending = 0;
    conflicting.proofs.find((p) => p.ref === "D")!.settled = 40000;
    conflicting.bank_net = 110000;
    for (const y of [noted, conflicting]) {
      const a = open(y);
      const r = complete(a);
      assert.equal(r.status, "RECONCILE", JSON.stringify(r.settlement));
      assert.equal(r.payment, undefined);
      assert.match(a.memoryBlock(), /history/);
    }
    assert.equal(count(open(mixed()), "receipts"), 1);
  }));

test("a legitimate top-up proposes only the verified remaining due, through a fresh approval, once", () =>
  ledger((_, open) => {
    pay(open(mixed()));
    // D's pending 15,000 later cleared; the new file records the 7,500 already paid.
    const later = mixed();
    later.proofs.find((p) => p.ref === "D")!.pending = 0;
    later.proofs.find((p) => p.ref === "D")!.settled = 40000;
    later.bank_net = 110000;
    later.paid = 7500;
    const want = solve(later) as any;
    assert.equal(want.action, "REVIEW");
    const a = open(later);
    const r = complete(a);
    assert.equal(r.status, "REVIEW");
    assert.equal(r.settlement.status, "TOP_UP");
    assert.equal(r.payment.amount, want.due); // already net of the 7,500: no double subtraction
    assert.equal((a.post(r.payment).receipt as any).amount, want.due);
    assert.equal(complete(open(structuredClone(later))).status, "DUPLICATE");
    assert.equal(count(a, "settlements"), 2);
  }));

test("concurrent sessions: the second writer is refused inside the ledger lock", () =>
  ledger((_, open) => {
    const a = open(mixed()),
      b = open(mixed());
    const pa = complete(a).payment,
      pb = complete(b).payment;
    assert.ok(pa && pb, "both compiled before either paid");
    assert.equal(b.memoryBlock(), "");
    a.post(pa);
    assert.match(b.memoryBlock(), /Duplicate/); // the approval guard now refuses b's request
    assert.throws(() => b.post(pb), /DUPLICATE/);
    assert.equal(b.blocked?.status, "DUPLICATE");
    assert.equal(b.receipt(), null);
    assert.equal(count(a, "receipts"), 1);
  }));

test("payment memory survives a restart", () =>
  ledger((db, open) => {
    const a = open(mixed());
    pay(a);
    a.db.close();
    const again = new Audit(mixed(), db);
    try {
      assert.equal(complete(again).status, "DUPLICATE");
    } finally {
      again.db.close();
    }
  }));

test("denied, expired and tampered requests never become settlements or block a fresh run", () =>
  ledger((_, open) => {
    const denied = open(mixed());
    const p1 = complete(denied).payment;
    denied.denied = true;
    assert.throws(() => denied.post(p1), /BLOCKED/);
    const expired = open(mixed());
    const p2 = complete(expired).payment;
    expired.expires = 0;
    assert.throws(() => expired.post(p2), /STALE/);
    const tampered = open(mixed());
    const p3 = complete(tampered).payment;
    assert.throws(
      () => tampered.post({ ...p3, amount: p3.amount + 1 }),
      /BLOCKED/,
    );
    assert.equal(count(tampered, "settlements"), 0);
    const fresh = open(mixed());
    const r = complete(fresh);
    assert.equal(r.status, "REVIEW");
    assert.equal(r.settlement, undefined);
  }));

test("replaying an approved request in the same run returns the same receipt, one settlement", () =>
  ledger((_, open) => {
    const a = open(mixed());
    const p = complete(a).payment;
    const first = a.post(p);
    assert.deepEqual(a.post(p), first);
    assert.equal(count(a, "settlements"), 1);
  }));

test("distinct bills sharing invoice number INV1 do not block each other", () =>
  ledger((_, open) => {
    pay(open(mixed()));
    const other = mixed();
    other.claims[0]!.amount = 60000;
    other.proofs.find((p) => p.ref === "A")!.settled = 60000;
    other.bank_net = 105000;
    const r = complete(open(other));
    assert.equal(r.status, "REVIEW");
    assert.equal(r.settlement.status, "NEW");
    assert.equal(r.settlement.related.length, 1); // advisory only: same number and refs, other amounts
    const twinA = load("qa/blind/cases/b41-twin-a.json");
    assert.notEqual(complete(open(twinA)).status, "DUPLICATE");
  }));

test("an in-memory ledger (scoring) never remembers another run", () => {
  const a = new Audit(mixed());
  pay(a);
  const b = new Audit(mixed());
  assert.equal(complete(b).status, "REVIEW");
  a.db.close();
  b.db.close();
});
