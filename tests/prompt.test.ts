// The saved agent prompt carries evidence: every recorded live session names the hash of the
// instructions it ran with. Changing one character of src/forge.ts `instructions` makes that
// evidence describe a different agent, so the hash is pinned here. If the prompt must change,
// change this value in the same commit and record new live runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { promptVersion } from "../src/forge.ts";

const RECORDED = "ede05bafbd58";

test("the agent prompt is byte for byte the one the recorded live runs used", () => {
  assert.equal(promptVersion, RECORDED);
  let live = 0;
  for (const dir of ["runs", "stress-haiku-4-5", "stress-haiku-4-5-retry"])
    for (const f of readdirSync(join("qa/live", dir))) {
      const r = JSON.parse(readFileSync(join("qa/live", dir, f), "utf8"));
      // Inputs rejected at intake never start a session and carry no prompt hash.
      if (r.mode !== "live" || r.promptVersion === null) continue;
      assert.equal(r.promptVersion, RECORDED, dir + "/" + f);
      live++;
    }
  assert.equal(live, 1122);
});
