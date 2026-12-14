import { test } from "node:test";
import assert from "node:assert/strict";
import { load, refsOf } from "../src/policy.ts";
import { Audit } from "../src/audit.ts";
import { expose } from "../src/mcp.ts";
function complete(a: Audit) {
  const refs = refsOf(a.x);
  for (const t of [
    "read_invoice",
    "read_terms",
    "read_history",
    "read_bank_control",
  ])
    a.read(t);
  for (const t of ["get_assignments", "get_bank_summary"]) a.read(t, refs);
  const flags = a.x.proofs
    .filter((p) => p.pending || p.reversed)
    .map((p) => p.ref);
  if (flags.length) a.read("inspect_adjustments", flags);
  return a.compile();
}
const sample = (file = "02-mixed") =>
  new Audit(load("eval/cases/" + file + ".json"));
test("two repairs then terminal incomplete", () => {
  const a = sample();
  for (let i = 0; i < 2; i++)
    assert.equal(a.compile().status, "NEEDS_EVIDENCE");
  assert.equal(a.compile().status, "INCOMPLETE");
  assert.equal(complete(a).status, "INCOMPLETE");
  assert.equal(a.review, undefined);
  a.db.close();
});
test("original pointers survive reordered proofs and unsent draft reconciles", () => {
  const a = sample("42-credit-and-paid");
  a.x.proofs.reverse();
  complete(a);
  const e = a.explanation!;
  assert.equal(e.bankGap, 0);
  assert.equal(
    e.draft.reduce((n, d) => n + d.questioned, 0) - a.x.credited!,
    5500,
  );
  assert.equal(a.review?.amount, 6500);
  assert.ok(
    e.items
      .find((i) => i.ref === "D")!
      .facts.some(
        (f) => f.pointer === "/proofs/1/settled" && f.value === 25000,
      ),
  );
  a.db.close();
});
test("bank gap suppresses fees, and a held invoice has no executable amount", () => {
  for (const [file, gap] of [
    ["37-bank-short", 50],
    ["38-bank-over", -1],
    ["40-no-split-mixed", 0],
  ] as const) {
    const a = sample(file);
    const res = complete(a);
    assert.equal(res.execution_ceiling, 0);
    assert.equal(a.explanation?.bankGap, gap);
    if (gap) assert.equal(a.explanation?.draft.length, 0);
    assert.equal(a.review, undefined);
    a.db.close();
  }
});
test("same invoice in two runs cannot reuse proposals or expired digests", () => {
  const a = sample(),
    b = sample();
  complete(a);
  complete(b);
  assert.throws(() => b.post(a.review!), /BLOCKED/);
  const real = Date.now;
  try {
    Date.now = () => a.expires + 1;
    assert.throws(() => a.post(a.review!), /STALE/);
  } finally {
    Date.now = real;
  }
  assert.equal(a.receipt(), null);
  assert.equal(b.receipt(), null);
  a.db.close();
  b.db.close();
});
test("connector tokens are restricted to their own route and run", async () => {
  const a = sample(),
    b = sample();
  const one = await expose(a),
    two = await expose(b);
  try {
    const [read, bank] = one.connectors;
    for (const auth of [read.auth, two.connectors[1].auth]) {
      const res = await fetch(bank.url, {
        method: "POST",
        headers: auth.headers,
        body: "{}",
      });
      assert.equal(res.status, 403);
    }
    assert.equal(a.receipt(), null);
  } finally {
    for (const x of [one, two]) {
      x.http.close();
      x.http.closeAllConnections();
    }
    a.db.close();
    b.db.close();
  }
});
test("insert failure rolls back and a subsequent approved attempt can succeed", () => {
  const a = sample();
  complete(a);
  a.db.exec(
    "CREATE TRIGGER fail AFTER INSERT ON receipts BEGIN SELECT RAISE(ABORT, 'test fault'); END",
  );
  assert.throws(() => a.post(a.review!), /test fault/);
  assert.equal(a.receipt(), null);
  a.db.exec("DROP TRIGGER fail");
  assert.equal(a.post(a.review!).receipt?.amount, 7500);
  a.db.close();
});
