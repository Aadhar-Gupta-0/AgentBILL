import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { deepStrictEqual } from "node:assert/strict";
import { load } from "../src/policy.ts";
import { Audit } from "../src/audit.ts";
import { refsOf } from "../src/policy.ts";
import { ZodError } from "zod";
let total = 0,
  passed = 0;
for (const dir of ["eval", ...process.argv.slice(2)]) {
  const gold = JSON.parse(readFileSync(join(dir, "expected.json"), "utf8"));
  const names = readdirSync(join(dir, "cases"))
    .filter((f) => f.endsWith(".json"))
    .sort();
  deepStrictEqual(names, Object.keys(gold).sort());
  for (const n of names) {
    total++;
    let audit: Audit | undefined;
    try {
      let x;
      try {
        x = load(join(dir, "cases", n));
      } catch (e) {
        if (
          !(e instanceof ZodError) &&
          !(e instanceof SyntaxError) &&
          (e as Error).message !== "FORMAT"
        )
          throw e;
      }
      if (!x) deepStrictEqual(gold[n], { stop: "FORMAT" });
      else {
        const a: Audit = new Audit(x);
        audit = a;
        const refs = refsOf(x);
        a.read("read_invoice");
        for (const tool of ["read_history", "read_terms", "read_bank_control"])
          a.read(tool);
        a.read("get_assignments", refs);
        const flagged = x.proofs
          .filter((p) => refs.includes(p.ref) && (p.pending || p.reversed))
          .map((p) => p.ref);
        a.read("get_bank_summary", refs);
        if (flagged.length)
          a.read("inspect_adjustments", [...new Set(flagged)]);
        const review = a.compile();
        if (!("projection" in review)) throw Error("Coverage incomplete");
        deepStrictEqual(JSON.parse(JSON.stringify(review.projection)), gold[n]);
        deepStrictEqual(
          review.payment?.amount ?? 0,
          gold[n].action === "REVIEW" ? gold[n].due : 0,
        );
        deepStrictEqual(a.receipt(), null);
      }
      passed++;
    } catch (e) {
      console.error("FAIL", n, String(e));
      process.exitCode = 1;
    } finally {
      audit?.db.close();
    }
  }
}
console.log(
  "Offline product projections and proposal checks",
  passed,
  "/",
  total,
);
