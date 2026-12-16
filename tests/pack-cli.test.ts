// qa/pack-run.ts and the shared live-model guard (qa/model-env.ts). Nothing here starts a
// TrueForge runtime or calls a model: every case ends before one would start.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { ORGANIZER_GATEWAY, liveModel } from "../qa/model-env.ts";

const KEY = "placeholder-not-a-credential";
const cli = (args: string[], env: Record<string, string> = {}) => {
  // Start from an environment without any MODEL_* value of the machine running the tests.
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("MODEL_")));
  const r = spawnSync(process.execPath, ["qa/pack-run.ts", ...args], { env: { ...base, ...env }, encoding: "utf8", timeout: 180_000 });
  return { status: r.status, text: r.stdout + r.stderr };
};

test("the live-model guard refuses the organizer gateway unless credits are allowed", () => {
  const gateway = { MODEL_BASE_URL: `https://${ORGANIZER_GATEWAY}/api/llm`, MODEL_ID: "m", MODEL_API_KEY: KEY };
  assert.throws(() => liveModel(gateway, { organizerCredits: false }), /Refusing to spend organizer gateway credits/);
  assert.equal(liveModel(gateway, { organizerCredits: true }).kind, "custom");
  assert.throws(() => liveModel({ ...gateway, MODEL_BASE_URL: "http://example.test/v1" }, { organizerCredits: false }), /HTTPS/);
  assert.throws(() => liveModel({ MODEL_ID: "m", MODEL_API_KEY: KEY }, { organizerCredits: false }), /MODEL_BASE_URL/);
  assert.throws(() => liveModel({ ...gateway, MODEL_PROVIDER: "other" }, { organizerCredits: true }), /MODEL_PROVIDER/);
  assert.throws(() => liveModel({ ...gateway, MODEL_PARAMS: "[1]" }, { organizerCredits: true }), /MODEL_PARAMS/);
  const anthropic = liveModel({ MODEL_PROVIDER: "anthropic", MODEL_ID: "m", MODEL_API_KEY: KEY, MODEL_PARAMS: '{"temperature":null,"maxTokens":2048}' }, { organizerCredits: false });
  assert.deepEqual([anthropic.kind, anthropic.url, anthropic.params], ["anthropic", undefined, { temperature: null, maxTokens: 2048 }]);
});

test("qa/pack-run.ts --live refuses the organizer gateway before anything starts", () => {
  const r = cli(["--live", "eval/cases/02-mixed.json"], { MODEL_BASE_URL: `https://${ORGANIZER_GATEWAY}/api/llm`, MODEL_ID: "m", MODEL_API_KEY: KEY });
  assert.notEqual(r.status, 0);
  assert.match(r.text, /Refusing to spend organizer gateway credits\. Pass --organizer-credits/);
  assert.ok(!r.text.includes("TRUEFORGE /"), "no runtime was started");
  assert.ok(!r.text.includes(KEY), "the key is not echoed");
  const missing = cli(["--live", "eval/cases/02-mixed.json"]);
  assert.match(missing.text, /--live needs MODEL_ID and MODEL_API_KEY/);
});

test("qa/pack-run.ts refuses a run with nothing to dispute before any session", () => {
  for (const file of ["eval/cases/01-clean.json"]) {
    const r = cli([file]);
    assert.equal(r.status, 1, file);
    assert.match(r.text, /NOTHING_TO_DISPUTE: Nothing to dispute/, file);
    assert.ok(!r.text.includes("TRUEFORGE /") && !r.text.includes("Dispute pack session"), file);
  }
  assert.match(cli([]).text, /Usage: node qa\/pack-run\.ts/);
});
