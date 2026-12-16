// Verify audit: a wrong figure is caught by code that did not compute it,
// and a payable result the second implementation does not reproduce is never proposed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, solve, refsOf } from "../src/policy.ts";
import { Audit } from "../src/audit.ts";
import { verifyAudit, disagreement } from "../src/verify.ts";

const file = (n: string) => load("eval/cases/" + n + ".json");
function complete(a: Audit) {
  for (const t of ["read_invoice", "read_terms", "read_history", "read_bank_control"]) a.read(t);
  for (const t of ["get_assignments", "get_bank_summary", "inspect_adjustments"]) a.read(t, refsOf(a.x));
  return a.compile() as any;
}
const failed = (r: ReturnType<typeof verifyAudit>) => r.checks.filter((c) => !c.ok).map((c) => c.id);

test("a correct run passes every check, before and after the receipt", () => {
  const a = new Audit(file("02-mixed"));
  const r = complete(a);
  const before = verifyAudit(a as any);
  assert.deepEqual(failed(before), []);
  assert.ok(before.checks.some((c) => c.id === "second-implementation" && c.independent));
  a.post(r.payment);
  const after = verifyAudit(a as any);
  assert.deepEqual(failed(after), []);
  assert.ok(after.checks.some((c) => c.id === "receipt"));
  a.db.close();
});

test("an inflated due is caught: no amount is proposed and no receipt can be written", () => {
  const a = new Audit(file("02-mixed"));
  a.solver = (x) => {
    const p = solve(x) as any;
    return p.action === "REVIEW" ? { ...p, due: p.due + 500 } : p;
  };
  const r = complete(a);
  assert.equal(r.status, "INCOMPLETE");
  assert.equal(r.payment, undefined);
  assert.match(a.verifyFailed, /due: 8000 here, 7500 in the second implementation/);
  assert.equal(a.review, undefined);
  assert.equal(a.receipt(), null);
  a.db.close();
});

test("altered figures on a non-payable result are flagged by name", () => {
  for (const [name, edit] of [
    ["gross", (p: any) => ({ ...p, gross: p.gross + 1 })],
    ["earned", (p: any) => ({ ...p, earned: p.earned - 100 })],
    ["dispute", (p: any) => ({ ...p, dispute: p.dispute + 100 })],
  ] as const) {
    const x = file("40-no-split-mixed");
    const p = edit(solve(x));
    assert.match(disagreement(x, p), new RegExp(name + ":"));
  }
  // A reason changed on one recovery is caught too.
  const x = file("02-mixed");
  const p = JSON.parse(JSON.stringify(solve(x)));
  const ref = Object.keys(p.rows)[1]!;
  p.rows[ref][0] = "FULL";
  assert.match(disagreement(x, p), /rows:/);
});

test("a cited figure that is not in the file fails the evidence check", () => {
  const a = new Audit(file("02-mixed"));
  complete(a);
  const fact = a.explanation!.items.flatMap((i) => i.facts).find((f) => typeof f.value === "number")!;
  (fact as any).value = (fact.value as number) + 1;
  assert.deepEqual(failed(verifyAudit(a as any)), ["evidence"]);
  a.db.close();
});

test("changing the file after the proposal breaks the binding and the totals checks", () => {
  const a = new Audit(file("02-mixed"));
  complete(a);
  a.x.claims[0]!.amount += 1000;
  const f = failed(verifyAudit(a as any));
  assert.ok(f.includes("binding"), f.join());
  assert.ok(f.includes("second-implementation"), f.join());
  a.db.close();
});
