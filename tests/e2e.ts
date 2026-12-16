import { runtime } from "../src/runtime.ts";
import { run } from "../src/forge.ts";
import { Audit } from "../src/audit.ts";
import { load } from "../src/policy.ts";
import { provider } from "./provider.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const golds: Record<string, Record<string, { due?: number }>> = {};
const goldOf = (dir: string) =>
  (golds[dir] ??= JSON.parse(readFileSync(dir + "/expected.json", "utf8")));
const rt = await runtime(true);
const fake = await provider();
try {
  for (const [dir, file, decision] of [
    ["eval", "02-mixed", "allow"],
    ["eval", "01-clean", "deny"],
    ["eval", "40-no-split-mixed", "none"],
    ["eval", "37-bank-short", "none"],
    // 25 lines on 25 refs: the compiled review is about 42,000 characters, past TrueForge's
    // default 24,000-character tool-result limit. It only reaches approval because the agent
    // spec switches that replacement off.
    ["qa/stress-wide", "w0034", "allow"],
  ] as const) {
    const gold = goldOf(dir);
    const audit = new Audit(load(dir + "/cases/" + file + ".json"));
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
    const due = gold[file + ".json"].due;
    if (file === "02-mixed") assert.equal(due, 7500);
    if (file === "w0034") assert.equal(due, 1499482);
    assert.equal(r.receipt?.amount ?? 0, decision === "allow" ? due : 0);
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
