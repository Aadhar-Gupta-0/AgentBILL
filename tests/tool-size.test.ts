// Tool result sizes and TrueForge's large-tool-response replacement.
//
// TrueForge 0.189.0 replaces a tool result with a short notice when one step's results pass
// 24,000 characters (6,000 tokens at its own estimate of 4 characters a token). The agent spec
// can only switch that on or off: the thresholds are not settable there. The compiled review of
// an invoice with about 12 or more refs is longer than that, so src/forge.ts switches it off.
//
// These tests show (1) the switch is the only thing set, (2) no recorded run and no case of 5
// lines or fewer ever came near the old limit, so no recorded run would have been treated
// differently, and (3) with the replacement off, results stay bounded by the input caps.
// Offline: results are recomputed from the case files; no model and no runtime is started.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Audit, reads, write } from "../src/audit.ts";
import { MAX_ROWS, refsOf, type Invoice } from "../src/policy.ts";
import { suite, tryLoad } from "../qa/lib.ts";
import { audit as monthAudit, claims as monthClaims } from "../src/month.ts";

/** TrueForge's default: one step's tool results up to this many characters are never touched. */
const OLD_LIMIT = 24000;
/** Our own bounds now that the runtime no longer cuts in. 64,000 characters is 16,000 tokens at
 * 4 characters a token, a quarter of the 64,000-token context the provider is registered with. */
const ONE_RESULT = 48000;
const WHOLE_RUN = 64000;

const size = (v: unknown) => JSON.stringify(v).length;
/** Every read with every ref, then the compiled review: the most a complete run can return. */
function complete(x: Invoice) {
  const a = new Audit(x);
  try {
    const refs = refsOf(x);
    const each: Record<string, number> = {};
    for (const tool of reads.slice(0, 7))
      each[tool] = size(
        a.read(tool, /^(get_|inspect_)/.test(tool) ? refs : undefined),
      );
    each.compile_review = size(a.compile());
    return {
      each,
      total: Object.values(each).reduce((n, v) => n + v, 0),
      largest: Math.max(...Object.values(each)),
    };
  } finally {
    a.db.close();
  }
}

test("the agent spec switches the large-tool-response replacement off, and sets no threshold", () => {
  const src = readFileSync("src/forge.ts", "utf8");
  assert.match(
    src,
    /contextManagement: \{ largeToolResponse: \{ enabled: false \} \},/,
  );
  // The spec schema of this TrueForge version keeps only `enabled`; a threshold would be dropped.
  assert.doesNotMatch(src, /TokenThreshold|token_threshold/);
});

test("no recorded run met the old limit: every run's tool results together stay under 24,000 characters", () => {
  let replayed = 0,
    withoutTools = 0,
    largestRun = 0,
    largestOne = 0;
  for (const d of readdirSync("qa/live", { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    for (const f of readdirSync(join("qa/live", d.name))) {
      if (!f.endsWith(".json")) continue;
      const where = join("qa/live", d.name, f);
      const rec = JSON.parse(readFileSync(where, "utf8"));
      const calls: { tool: string; refs?: string[] }[] =
        rec.snapshot?.tools ?? [];
      if (!calls.length) {
        withoutTools++; // rejected at intake: no session, no tool result
        continue;
      }
      let path = join(rec.suite, "cases", rec.case);
      if (!existsSync(path))
        path = join(rec.suite, "retired", "cases", rec.case);
      const l = tryLoad(path);
      assert.ok("x" in l, where + " input must load");
      // Replay the recorded calls in order on the same input. A call the audit refuses returns a
      // short error; the payment and receipt results are one receipt, far under 400 characters.
      const a = new Audit(l.x);
      let run = 0;
      try {
        for (const c of calls) {
          let n = 400;
          if (c.tool !== write && c.tool !== "get_receipt")
            try {
              n = size(a.read(c.tool, c.refs?.length ? c.refs : undefined));
            } catch (e) {
              n = String(e).length;
            }
          largestOne = Math.max(largestOne, n);
          run += n;
        }
      } finally {
        a.db.close();
      }
      // The runtime only looks at one step's results at a time, so a whole run under the limit
      // means no step of it was over.
      assert.ok(run < OLD_LIMIT, where + " " + run);
      largestRun = Math.max(largestRun, run);
      replayed++;
    }
  }
  assert.ok(replayed >= 1128, "replayed " + replayed);
  assert.ok(largestRun < OLD_LIMIT * 0.6, "largest run " + largestRun);
  assert.ok(largestOne < OLD_LIMIT / 2, "largest result " + largestOne);
  console.log(
    `recorded runs replayed ${replayed}, without tool calls ${withoutTools}, largest single result ${largestOne}, largest whole run ${largestRun}`,
  );
});

test("no invoice of 5 lines or fewer can meet the old limit, in any suite", () => {
  let cases = 0,
    largest = 0;
  for (const dir of [
    "eval",
    "qa/blind",
    "qa/fresh",
    "qa/stress",
    "qa/redteam",
  ]) {
    const s = suite(dir);
    for (const n of s.names) {
      const l = tryLoad(join(s.dir, "cases", n));
      if (!("x" in l)) continue; // FORMAT: no session starts
      assert.ok(l.x.claims.length <= 5, dir + "/" + n);
      const { total } = complete(l.x);
      assert.ok(total < OLD_LIMIT, dir + "/" + n + " " + total);
      largest = Math.max(largest, total);
      cases++;
    }
  }
  assert.ok(cases > 1000);
  assert.ok(largest < OLD_LIMIT * 0.6, "largest " + largest);
  console.log(`5-line cases ${cases}, largest complete run ${largest}`);
});

test("wide invoices pass the old limit and stay inside our own bounds", () => {
  let over = 0,
    largestOne = 0,
    largestRun = 0;
  for (const dir of ["qa/stress-wide", "qa/stress-wide/worked"]) {
    const s = suite(dir);
    for (const n of s.names) {
      const l = tryLoad(join(s.dir, "cases", n));
      assert.ok("x" in l, n);
      const r = complete(l.x);
      if (r.each.compile_review > OLD_LIMIT) over++;
      // Only the compiled review is ever long; every other tool stays small.
      for (const [tool, v] of Object.entries(r.each))
        if (tool !== "compile_review") assert.ok(v < 8000, n + " " + tool);
      largestOne = Math.max(largestOne, r.largest);
      largestRun = Math.max(largestRun, r.total);
    }
  }
  // 174 of the 400 generated cases and all 3 worked cases: the reason the replacement is off.
  assert.equal(over, 177);
  assert.equal(largestOne, 42386);
  assert.ok(
    largestOne <= ONE_RESULT && largestRun <= WHOLE_RUN,
    "" + largestRun,
  );
});

test("the largest invoices the format allows stay inside our own bounds", () => {
  // 25 lines on 25 refs, 16-character tokens, 200-character notes, near-maximum amounts.
  const tok = (p: string, i: number) =>
    (p + String(i).padStart(2, "0")).padEnd(16, "Z");
  for (const kind of [
    "full",
    "partial",
    "reversed",
    "pending",
    "late",
    "early",
  ]) {
    const claims = [],
      proofs = [];
    for (let i = 0; i < MAX_ROWS; i++) {
      const ref = tok("R", i),
        amount = 1000000 - i;
      claims.push({ id: tok("L", i), ref, amount, note: "n".repeat(200) });
      const p = {
        ref,
        assigned: kind === "early" ? "2026-10-20" : "2026-10-01",
        received: kind === "late" ? "2026-11-15" : "2026-10-15",
        settled: amount,
        reversed: 0,
        pending: 0,
      };
      if (kind === "partial")
        Object.assign(p, {
          settled: amount - 100000,
          pending: 100000,
          reversed: 111111,
        });
      if (kind === "reversed") p.reversed = amount;
      if (kind === "pending") Object.assign(p, { settled: 0, pending: amount });
      proofs.push(p);
    }
    const x = {
      invoice: tok("I", 0),
      cutoff: "2026-10-31",
      rate: 29,
      part: true,
      claims,
      proofs,
      bank_net: proofs.reduce((n, p) => n + p.settled - p.reversed, 0),
      credited: 1234567,
      paid: 0,
    } as Invoice;
    const r = complete(x);
    assert.ok(r.each.compile_review > OLD_LIMIT, kind);
    assert.ok(r.largest <= ONE_RESULT, kind + " largest " + r.largest);
    assert.ok(r.total <= WHOLE_RUN, kind + " total " + r.total);
  }
});

// The month-end agent (src/month-run.ts) keeps TrueForge's default replacement. Its per-invoice
// tools return one row per claim line or per ref, with no evidence facts, so a 25-line invoice
// stays under the default limit there: a sub-agent's two reads together, in one step.
test("month-end tools stay under the default limit on 25-line invoices", () => {
  let largest = 0;
  for (const dir of ["qa/stress-wide", "qa/stress-wide/worked"]) {
    const s = suite(dir);
    for (const n of s.names) {
      const e = {
        id: n.replace(/\.json$/, "").toUpperCase(),
        agency: "wide",
        file: join(s.dir, "cases", n),
      };
      const both = size(monthClaims(e)) + size(monthAudit(e));
      assert.ok(both < OLD_LIMIT, n + " " + both);
      largest = Math.max(largest, both);
    }
  }
  console.log(`month-end: largest read_claims + audit_invoice ${largest}`);
});
