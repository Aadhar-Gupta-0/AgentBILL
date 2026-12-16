// GST and TDS working (src/tax.ts): figures on the commission due, worked by hand here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { taxOn } from "../src/tax.ts";
import { load, solve } from "../src/policy.ts";

test("TDS 2% is withheld, GST 18% is on top under reverse charge", () => {
  // 7,500 × 2% = 150; 7,500 × 18% = 1,350.
  assert.deepEqual(taxOn(7500), {
    fee: 7500,
    tds_rate: 2,
    tds: 150,
    tds_below_threshold: true,
    gst_rate: 18,
    gst: 1350,
    to_agency: 7350,
    total_cost: 8850,
  });
});

test("tax is rounded half up to whole rupees and always adds back to the fee", () => {
  // 25 × 2% = 0.5 → 1; 25 × 18% = 4.5 → 5. 24 × 2% = 0.48 → 0.
  assert.deepEqual([taxOn(25).tds, taxOn(25).gst, taxOn(24).tds], [1, 5, 0]);
  for (const fee of [1, 49, 5000, 20001, 7500000]) {
    const t = taxOn(fee);
    assert.equal(t.to_agency + t.tds, fee);
    assert.equal(t.total_cost - t.gst, fee);
    assert.ok(Number.isSafeInteger(t.total_cost));
  }
});

test("the yearly ₹20,000 TDS threshold counts what was already paid on the invoice", () => {
  assert.equal(taxOn(20000).tds_below_threshold, true);
  assert.equal(taxOn(20001).tds_below_threshold, false);
  assert.equal(taxOn(15000, 5001).tds_below_threshold, false);
});

test("the working never changes the decision: it is derived from the due amount only", () => {
  const p = solve(load("eval/cases/02-mixed.json"));
  assert.ok("due" in p && p.due !== undefined);
  const before = JSON.stringify(p);
  const t = taxOn(p.due);
  assert.equal(t.fee, p.due);
  assert.equal(JSON.stringify(p), before);
});
