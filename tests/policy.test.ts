import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, solve, refsOf } from "../src/policy.ts";
import { Audit } from "../src/audit.ts";
const gold = JSON.parse(readFileSync("eval/expected.json", "utf8"));
for (const [f, want] of Object.entries(gold)) {
  test(f, () => {
    let got;
    try {
      got = solve(load("eval/cases/" + f));
    } catch (e) {
      if ((e as Error).name !== "ZodError" && (e as Error).message !== "FORMAT")
        throw e;
      got = { stop: "FORMAT" };
    }
    assert.deepEqual(JSON.parse(JSON.stringify(got)), want);
  });
}
test("incomplete evidence, tampering, replay, stale snapshot", () => {
  const a = new Audit(load("eval/cases/02-mixed.json"));
  assert.ok("needs_evidence" in a.compile());
  for (const t of [
    "read_invoice",
    "read_terms",
    "read_history",
    "read_bank_control",
  ])
    a.read(t);
  for (const t of ["get_assignments", "get_bank_summary"])
    a.read(t, refsOf(a.x));
  assert.ok("needs_evidence" in a.compile());
  a.read("inspect_adjustments", ["B", "D", "E"]);
  a.compile();
  const p = a.review!;
  assert.throws(() => a.post({ ...p, amount: 20 }), /BLOCKED/);
  a.x.rate = 15;
  assert.throws(() => a.post(p), /STALE/);
  assert.equal(a.receipt(), null);
  a.x.rate = 10;
  const first = a.post(p);
  assert.equal(first.receipt?.amount, 7500);
  assert.deepEqual(first, a.post(p));
  assert.equal(a.db.prepare("SELECT COUNT(*) n FROM receipts").get()?.n, 1);
  a.db.close();
});
