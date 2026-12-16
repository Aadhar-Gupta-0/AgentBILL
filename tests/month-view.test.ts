// The month overview is computed by code from the month folder, never stored.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monthOverview, MONTH_DIR, NEXT } from "../src/month-view.ts";
import { scan, audit, summarize } from "../src/month.ts";

test("month totals and agency flags equal the month-end tools' own summary", () => {
  const o = monthOverview();
  const s = summarize(scan(MONTH_DIR).map(audit));
  assert.deepEqual(
    o.agencies.map(({ next: _, ...a }) => a),
    s.agencies,
  );
  for (const k of ["billed", "earned", "questioned", "due", "invoices", "verified"] as const)
    assert.equal(o.total[k], s.total[k]);
  for (const a of o.agencies) assert.equal(a.next, NEXT[a.flag]);
  // Releasable is only REVIEW invoices' due, never HOLD or blocked ones.
  assert.equal(
    o.total.releasable,
    o.invoices.filter((v) => v.status === "REVIEW").reduce((n, v) => n + v.projection!.due, 0),
  );
  assert.equal(o.total.blocked.length, o.invoices.filter((v) => v.status === "STOP").length);
});

test("every recovery row carries its own source record from the file", () => {
  for (const v of monthOverview().invoices)
    for (const a of v.accounts) {
      const r = v.records.find((x) => x.ref === a.ref)!;
      assert.ok(r.proof, v.id + " " + a.ref);
      const i = Number(a.source.split("/proofs/")[1]);
      const file = JSON.parse(readFileSync(join(MONTH_DIR, v.agency, v.id + ".json"), "utf8"));
      assert.deepEqual(r.proof, file.proofs[i]);
    }
});

test("changing a source file changes the overview: nothing is hardcoded", () => {
  const dir = mkdtempSync(join(tmpdir(), "agentbill-month-"));
  try {
    cpSync(MONTH_DIR, dir, { recursive: true });
    const before = monthOverview(dir).total;
    const f = join(dir, "agency-a", "A-1101.json");
    const x = JSON.parse(readFileSync(f, "utf8"));
    const p = x.proofs[0];
    p.reversed = p.settled; // the bank takes the first recovery back
    x.bank_net -= p.settled;
    writeFileSync(f, JSON.stringify(x));
    const after = monthOverview(dir).total;
    assert.ok(after.earned < before.earned, `${after.earned} < ${before.earned}`);
    assert.ok(after.questioned > before.questioned);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
