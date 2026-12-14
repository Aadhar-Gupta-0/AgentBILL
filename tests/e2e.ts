import { runtime } from "../src/runtime.ts";
import { run } from "../src/forge.ts";
import { Audit } from "../src/audit.ts";
import { load } from "../src/policy.ts";
import { provider } from "./provider.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const gold = JSON.parse(readFileSync("eval/expected.json", "utf8"));
const rt = await runtime(true);
const fake = await provider();
try {
  for (const [file, decision] of [
    ["02-mixed", "allow"],
    ["01-clean", "deny"],
    ["40-no-split-mixed", "none"],
    ["37-bank-short", "none"],
  ] as const) {
    const audit = new Audit(load("eval/cases/" + file + ".json"));
    const r = await run(
      rt.client,
      audit,
      { url: fake.url, key: "fixture", id: "fixture" },
      async () => {
        assert.equal(audit.receipt(), null);
        if (decision === "none") throw Error("Unexpected approval");
        return decision;
      },
    );
    console.log(file, r.choice, r.receipt?.amount);
    assert.equal(r.status, "done");
    assert.equal(r.choice, decision === "none" ? "" : decision);
    assert.equal(r.receipt?.amount ?? 0, decision === "allow" ? 7500 : 0);
    assert.ok(audit.observed.has("compile_review"));
    assert.deepEqual(
      JSON.parse(JSON.stringify(audit.last)),
      gold[file + ".json"],
    );
    if (decision !== "none") {
      assert.ok(r.events.includes("tool.approval_required"));
      assert.ok(r.events.includes("user.tool_approval"));
      assert.ok(audit.observed.has("get_receipt"));
    } else assert.ok(!r.pending);
    if (file === "02-mixed")
      assert.deepEqual(
        audit.log.find((c) => c.tool === "inspect_adjustments")?.refs,
        ["B", "D", "E"],
      );
    if (file === "01-clean")
      assert.ok(!audit.log.some((c) => c.tool === "inspect_adjustments"));
    audit.db.close();
  }
} finally {
  rt.close();
  fake.server.closeAllConnections();
  fake.server.close();
}
