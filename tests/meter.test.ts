// TrueForge's own meter for a finished run: the runner keeps it (src/runs/forge-runner.ts) and the
// desk shows it beside the session link (desk/meter.js). Every figure is TrueForge's; none is worked
// here, and a provider that reports no price shows as "cost not reported", never as $0.
import { test } from "node:test";
import assert from "node:assert/strict";
import { meteredOf } from "../src/runs/forge-runner.ts";
// @ts-expect-error plain JavaScript module without types
import { meterLine } from "../desk/meter.js";

class El {
  kids: (El | string)[] = [];
  attrs: Record<string, string> = {};
  className = "";
  style = { setProperty() {} };
  tag: string;
  constructor(tag: string) {
    this.tag = tag;
  }
  append(...k: (El | string)[]) {
    this.kids.push(...k);
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
  }
  addEventListener() {}
  get text(): string {
    return this.kids.map((k) => (typeof k === "string" ? k : k.text)).join(" ").replace(/\s+/g, " ").trim();
  }
}
(globalThis as any).document = {
  createElement: (t: string) => new El(t),
  createElementNS: (_: string, t: string) => new El(t),
};

const usage = {
  modelCalls: 5,
  inputTokens: 18_000,
  outputTokens: 1_200,
  reasoningTokens: null,
  cacheReadTokens: 0,
  costUsd: 0.0227,
  source: "turn.metrics" as const,
};
const timing = { setupMs: 900, toApprovalMs: 8_000, humanWaitMs: 4_000, activeMs: 13_240, totalMs: 17_240 };

test("the runner keeps TrueForge's cost, tokens, model calls and active time", () => {
  assert.deepEqual(meteredOf({ usage, timing }), {
    costUsd: 0.0227,
    inputTokens: 18_000,
    outputTokens: 1_200,
    modelCalls: 5,
    activeMs: 13_240,
  });
  assert.equal(meteredOf({ usage: { ...usage, costUsd: null }, timing })?.costUsd, null);
  // A run that ended before TrueForge measured anything reports no meter at all.
  assert.equal(meteredOf({}), undefined);
  assert.equal(meteredOf({ usage, timing: undefined }), undefined);
  assert.equal(meteredOf({ usage: { ...usage, source: "none" }, timing }), undefined);
});

test("the desk shows the meter with TrueForge's own cost", () => {
  const line = meterLine({ metered: meteredOf({ usage, timing }) }) as unknown as El;
  assert.equal(line.attrs["data-k"], "metered");
  assert.equal(line.text, "Metered by TrueForge: $0.0227 · 19,200 tokens · 13.2 s active · 5 model calls");
});

test("a provider with no price reads as not reported, never as $0", () => {
  const line = meterLine({ metered: meteredOf({ usage: { ...usage, costUsd: null }, timing }) }) as unknown as El;
  assert.match(line.text, /^Metered by TrueForge: cost not reported by the model provider · 19,200 tokens/);
  assert.doesNotMatch(line.text, /\$0/);
});

test("no meter, no line", () => {
  assert.equal(meterLine({}), null);
  assert.equal(meterLine({ metered: null }), null);
});
