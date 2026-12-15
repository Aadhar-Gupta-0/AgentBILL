// Stress suite (qa/stress). Offline: no model is called. The answers come from a second
// implementation of the rules (qa/stress/oracle.mjs), never from src/policy.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { solve } from "../src/policy.ts";
import { suite, tryLoad, investigate, payable, isStop } from "../qa/lib.ts";
// @ts-expect-error plain JavaScript module without types
import { answer } from "../qa/stress/oracle.mjs";

const stress = suite("qa/stress");
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

test("stress suite has 1,040 cases covering every action and stop code", () => {
  assert.equal(stress.names.length, 1040);
  const seen = new Set(
    Object.values(stress.gold).map((p) => (isStop(p) ? p.stop : p.action)),
  );
  for (const k of [
    "REVIEW",
    "HOLD",
    "NO_PAY",
    "KEYS",
    "DUP_CONFLICT",
    "HISTORY",
    "PROOF",
    "CONFLICT",
    "BANK_UNKNOWN",
    "BANK_GAP",
    "CREDIT",
    "PAID",
  ])
    assert.ok(seen.has(k), k);
});

test("the product's policy matches the second implementation on every stress case", () => {
  for (const n of stress.names) {
    const l = tryLoad(join(stress.dir, "cases", n));
    assert.ok("x" in l, n + " must load");
    assert.deepEqual(plain(solve(l.x)), stress.gold[n], n);
  }
});

test("the second implementation matches every hand-answered case", () => {
  for (const dir of ["eval", "qa/blind", "qa/fresh"]) {
    const s = suite(dir);
    for (const n of s.names) {
      const raw = readFileSync(join(dir, "cases", n), "utf8").replace(
        /^\uFEFF/,
        "",
      );
      assert.deepEqual(answer(raw), plain(s.gold[n]), dir + "/" + n);
    }
  }
});

test("a complete adaptive investigation proposes payment only for a stress REVIEW", () => {
  for (const n of stress.names) {
    const l = tryLoad(join(stress.dir, "cases", n));
    if (!("x" in l)) continue;
    const r = investigate(l.x, "adaptive");
    assert.equal(r.proposed, payable(stress.gold[n]), n + " proposed amount");
    assert.equal(r.ledgerBeforeApproval, null, n + " ledger before approval");
  }
});
