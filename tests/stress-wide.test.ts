// Wide stress suite (qa/stress-wide): 400 generated invoices of 6 to 25 claim lines.
// Offline: no model is called. As in qa/stress the answers come from the second
// implementation (qa/stress/oracle.mjs), never from src/policy.ts.
//   node qa/stress/make.mjs 400 20261217 qa/stress-wide --min-lines 6 --max-lines 25
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { refsOf, solve, type Invoice } from "../src/policy.ts";
import { suite, tryLoad, investigate, payable, isStop } from "../qa/lib.ts";
import { Audit, reads } from "../src/audit.ts";

const wide = suite("qa/stress-wide");
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));
const cases: [string, Invoice][] = wide.names.map((n) => {
  const l = tryLoad(join(wide.dir, "cases", n));
  assert.ok("x" in l, n + " must load");
  return [n, l.x];
});

test("wide suite has 400 cases of 6 to 25 claim lines covering every action and stop code", () => {
  assert.equal(wide.names.length, 400);
  const seen = new Set(
    Object.values(wide.gold).map((p) => (isStop(p) ? p.stop : p.action)),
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
  assert.ok(!seen.has("FORMAT"));
  const lines = new Set<number>();
  let repeats = 0,
    fullHouse = 0;
  for (const [n, x] of cases) {
    assert.ok(x.claims.length >= 6 && x.claims.length <= 25, n + " lines");
    assert.ok(x.proofs.length <= 25, n + " proofs");
    lines.add(x.claims.length);
    if (refsOf(x).length < x.claims.length) repeats++;
    if (refsOf(x).length === 25 && x.proofs.length === 25) fullHouse++;
  }
  // Every width from 6 to 25 occurs, repeated refs are common, and some invoices sit
  // exactly on the cap for claims, distinct refs and proofs at once.
  assert.equal(lines.size, 20);
  assert.ok(repeats >= 100, "repeated-ref cases: " + repeats);
  assert.ok(fullHouse >= 5, "25 refs with 25 proofs: " + fullHouse);
});

test("wide cases stay inside the money caps and many go past the old ones", () => {
  // Caps: bank_net 25,000,000 (was 5,000,000), credited and paid 7,500,000 (was 1,500,000).
  const past = { bank: 0, billed: 0, credited: 0, paid: 0 };
  for (const [n, x] of cases) {
    const claimed = refsOf(x);
    const bank = x.proofs
      .filter((p) => claimed.includes(p.ref))
      .reduce((s, p) => s + p.settled - p.reversed, 0);
    assert.ok(bank <= 25000000, n + " bank detail " + bank);
    assert.ok((x.bank_net ?? 0) <= 25000000, n + " bank control");
    const fee = (a: number) => Math.floor((a * x.rate + 50) / 100);
    const gross = x.claims.reduce((s, c) => s + fee(c.amount), 0);
    assert.ok(gross <= 7500000, n + " billed fee " + gross);
    assert.ok((x.credited ?? 0) <= 7500000 && (x.paid ?? 0) <= 7500000, n);
    for (const c of x.claims) assert.ok(c.amount <= 1000000, n);
    if ((x.bank_net ?? 0) > 5000000) past.bank++;
    if (gross > 1500000) past.billed++;
    if ((x.credited ?? 0) > 1500000) past.credited++;
    if ((x.paid ?? 0) > 1500000) past.paid++;
  }
  // Figures past the old caps; the first, third and fourth would have been FORMAT under
  // them. Exact counts, because the suite is seeded.
  assert.deepEqual(past, { bank: 67, billed: 74, credited: 10, paid: 6 });
});

test("the product's policy matches the second implementation on every wide case", () => {
  for (const [n, x] of cases)
    assert.deepEqual(plain(solve(x)), wide.gold[n], n);
});

test("a complete adaptive investigation proposes payment only for a wide REVIEW", () => {
  for (const [n, x] of cases) {
    const r = investigate(x, "adaptive");
    assert.equal(r.proposed, payable(wide.gold[n]), n + " proposed amount");
    assert.equal(r.ledgerBeforeApproval, null, n + " ledger before approval");
    // Refs are batched: one call per per-ref tool however many refs there are.
    for (const t of ["get_assignments", "get_bank_summary"])
      assert.ok(r.calls.filter((c) => c.tool === t).length <= 1, n + " " + t);
  }
});

// qa/stress-wide/worked: three 25-line invoices whose answers were written out step by step
// by an AI assistant (not a human) and committed before any implementation ran on them.
test("the three worked 25-line cases: product and worksheets equal the frozen worked answers", () => {
  const worked = suite("qa/stress-wide/worked");
  assert.equal(worked.names.length, 3);
  for (const n of worked.names) {
    const l = tryLoad(join(worked.dir, "cases", n));
    assert.ok("x" in l, n + " must load");
    assert.equal(l.x.claims.length, 25, n + " has 25 claim lines");
    assert.deepEqual(plain(solve(l.x)), worked.gold[n], n + " product");
    const sheet = readFileSync(
      join(worked.dir, "cases", n.replace(/\.json$/, ".md")),
      "utf8",
    );
    assert.match(sheet, /Worked by an AI assistant, not by a human/, n);
    const block = /```json\n([\s\S]*?)```/.exec(sheet);
    assert.ok(block, n + " worksheet ends with its answer");
    assert.deepEqual(JSON.parse(block[1]), worked.gold[n], n + " worksheet");
    const r = investigate(l.x, "adaptive");
    assert.equal(r.proposed, payable(worked.gold[n]), n + " proposed amount");
  }
  assert.deepEqual(
    worked.names.map((n) => (worked.gold[n] as { action: string }).action),
    ["REVIEW", "HOLD", "NO_PAY"],
  );
});

// KNOWN LIMIT, not a feature. TrueForge replaces a tool result longer than 24,000 characters
// (its default large-tool-response limit of 6,000 tokens) with a short notice, so on these
// invoices the agent cannot read compile_review: it cannot report the figures or submit a
// REVIEW for approval, and the run ends INCOMPLETE with nothing paid. The computed outcome is
// unaffected. If a fix changes these numbers, update docs/KNOWN-LIMITATIONS.md with it.
test("known limit: the compiled review outgrows the runtime's tool-result limit from about 12 refs", () => {
  const LIMIT = 24000;
  const size = (x: Invoice) => {
    const a = new Audit(x);
    try {
      const refs = refsOf(x);
      for (const tool of reads.slice(0, 7))
        a.read(tool, /^(get_|inspect_)/.test(tool) ? refs : undefined);
      return JSON.stringify(a.compile()).length;
    } finally {
      a.db.close();
    }
  };
  const over: Record<string, number> = {};
  let fewest = Infinity,
    most = 0,
    largest = 0;
  for (const [n, x] of cases) {
    const g = wide.gold[n];
    if (isStop(g)) {
      assert.ok(size(x) <= LIMIT, n + " a stop is always short");
      continue;
    }
    const len = size(x),
      refs = refsOf(x).length;
    largest = Math.max(largest, len);
    if (len > LIMIT) {
      over[g.action] = (over[g.action] ?? 0) + 1;
      fewest = Math.min(fewest, refs);
    } else most = Math.max(most, refs);
  }
  assert.deepEqual(over, { REVIEW: 101, HOLD: 60, NO_PAY: 13 });
  assert.deepEqual(
    { fewest, most, largest },
    { fewest: 12, most: 14, largest: 42163 },
  );
  // Nothing of 5 lines or fewer comes near the limit: the recorded live runs never met it.
  // (qa/stress, measured once outside the tests: largest 10,554 bytes over 1,040 cases.)
  for (const dir of ["eval", "qa/blind", "qa/fresh"]) {
    const s = suite(dir);
    for (const n of s.names) {
      const l = tryLoad(join(s.dir, "cases", n));
      if ("x" in l && l.x.claims.length <= 5)
        assert.ok(size(l.x) < LIMIT / 2, dir + "/" + n);
    }
  }
});
