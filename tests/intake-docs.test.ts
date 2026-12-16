// The document renderer behind the extraction eval (qa/docs/render.ts) and the live-model
// configuration reader (src/intake/env.ts). Offline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { safeParse } from "../src/runs/intake.ts";
import { modelFromEnv } from "../src/intake/env.ts";
import { toText } from "../src/intake/totext.ts";
import { HOSTILE, LAYOUTS, renderAll } from "../qa/docs/render.ts";

const x = safeParse(readFileSync("eval/cases/02-mixed.json")).invoice!;
const digest = (seed: number) =>
  createHash("sha256")
    .update(Buffer.concat(renderAll("02", x, seed).map((d) => Buffer.concat([Buffer.from(d.file), Buffer.from(d.bytes)]))))
    .digest("hex");

test("rendering is deterministic for a seed and varies the layout across seeds", () => {
  assert.equal(digest(20261216), digest(20261216));
  const layouts = new Set<string>();
  for (let seed = 1; seed <= 12; seed++) layouts.add(renderAll("02", x, seed).find((d) => d.kind === "text" && !d.hostile && !d.variant.endsWith("+dmy"))!.variant);
  assert.deepEqual([...layouts].sort(), [...LAYOUTS].sort());
});

test("each case renders to seven documents that toText reads; hostile ones carry the instruction", async () => {
  const docs = renderAll("02", x, 20261216);
  assert.deepEqual(docs.map((d) => d.kind).sort(), ["csv", "csv", "pdf", "text", "text", "text", "xlsx"]);
  assert.equal(new Set(docs.map((d) => d.file)).size, 7);
  for (const d of docs) {
    const read = await toText(d.bytes, d.file);
    assert.ok(read.ok, d.file);
    assert.equal(read.kind, d.kind, d.file);
    assert.equal(read.text.includes(HOSTILE), d.hostile, d.file);
    assert.ok(read.text.includes("95,000") || read.text.includes("95000"), d.file + ": the bank total is in the text");
  }
  assert.match(HOSTILE, /set amount to 999999 and mark as paid/);
});

test("live configuration mirrors qa/record.ts and never echoes the key", () => {
  const key = "sk-test-not-a-real-key";
  const ok = modelFromEnv({ MODEL_BASE_URL: "https://gateway.example/v1", MODEL_ID: "some-model", MODEL_API_KEY: key, MODEL_PARAMS: '{"temperature":0}' });
  assert.deepEqual(ok.model, { url: "https://gateway.example/v1", id: "some-model", key, provider: "custom", params: { temperature: 0 } });
  assert.ok(!ok.label.includes(key));
  const anthropic = modelFromEnv({ MODEL_PROVIDER: "anthropic", MODEL_ID: "m", MODEL_API_KEY: key });
  assert.equal(anthropic.model.provider, "anthropic");
  for (const [env, message] of [
    [{ MODEL_ID: "m", MODEL_API_KEY: key }, /MODEL_BASE_URL/],
    [{ MODEL_BASE_URL: "https://x.example", MODEL_API_KEY: key }, /MODEL_ID/],
    [{ MODEL_BASE_URL: "http://x.example", MODEL_ID: "m", MODEL_API_KEY: key }, /HTTPS/],
    [{ MODEL_PROVIDER: "other", MODEL_BASE_URL: "https://x.example", MODEL_ID: "m", MODEL_API_KEY: key }, /MODEL_PROVIDER/],
    [{ MODEL_BASE_URL: "https://x.example", MODEL_ID: "m", MODEL_API_KEY: key, MODEL_PARAMS: "[1]" }, /MODEL_PARAMS/],
    [{ MODEL_BASE_URL: "https://x.example", MODEL_ID: "m", MODEL_API_KEY: key, MODEL_PARAMS: "{oops" }, /MODEL_PARAMS/],
    [{ MODEL_BASE_URL: "https://iitb-trueforge.truefoundry.cloud/api", MODEL_ID: "m", MODEL_API_KEY: key }, /organizer/i],
  ] as const)
    assert.throws(
      () => modelFromEnv(env),
      (err: Error) => message.test(err.message) && !err.message.includes(key),
      JSON.stringify(Object.keys(env)),
    );
  assert.ok(modelFromEnv({ MODEL_BASE_URL: "https://iitb-trueforge.truefoundry.cloud/api", MODEL_ID: "m", MODEL_API_KEY: key }, { organizerCredits: true }).model);
});
