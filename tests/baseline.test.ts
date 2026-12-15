// Full-fetch baseline lane (docs/BASELINE.md): the adaptive prompt is frozen, the baseline
// differs only in its Investigate block, both lanes run end to end on the real local
// TrueForge runtime with the scripted provider (a protocol fixture, NOT a model), and the
// comparison never prints an unrecorded value as a number.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runtime } from "../src/runtime.ts";
import {
  run,
  instructions,
  promptVersion,
  fullFetchInstructions,
  laneInstructions,
  lanePromptVersion,
  parseLane,
  takeLane,
  type Lane,
} from "../src/forge.ts";
import { Audit } from "../src/audit.ts";
import { load, refsOf } from "../src/policy.ts";
import { provider } from "./provider.ts";
import { recordedRun, type RecordedRun } from "../qa/live.ts";
import { NOT_RECORDED, aggregate, metricsOf, pairUp, render, type Side } from "../qa/compare.ts";

const gold = JSON.parse(readFileSync("eval/expected.json", "utf8"));

test("the adaptive prompt is frozen: live results are tied to this hash", () => {
  // If this fails, the default instructions changed. Existing live runs no longer describe
  // the product, so do not update the value without the lead's decision to re-run them.
  assert.equal(promptVersion, "ede05bafbd58");
  assert.equal(
    createHash("sha256").update(instructions).digest("hex"),
    "ede05bafbd585723e1bcb9a418978a107084616f6eadf5cd078847bf125c761c",
  );
  assert.equal(laneInstructions(), instructions);
  assert.equal(laneInstructions("adaptive"), instructions);
  assert.equal(lanePromptVersion(), promptVersion);
  assert.equal(lanePromptVersion("adaptive"), promptVersion);
});

test("the full-fetch instruction differs from the adaptive one only in its Investigate block", () => {
  const cut = (s: string) => {
    const a = s.indexOf("Investigate. "),
      b = s.indexOf("\n\nDecide\n");
    assert.ok(a > 0 && b > a);
    return { head: s.slice(0, a), body: s.slice(a, b), tail: s.slice(b) };
  };
  const adaptive = cut(instructions),
    full = cut(fullFetchInstructions);
  assert.equal(full.head, adaptive.head, "rules are the same text");
  assert.equal(full.tail, adaptive.tail, "payment and reporting are the same text");
  assert.notEqual(full.body, adaptive.body);
  assert.match(full.body, /get_assignments, get_bank_summary and inspect_adjustments, each for every distinct claimed ref/);
  assert.match(full.body, /compile_review, only after steps 1 and 2 are complete/);
  assert.doesNotMatch(full.body, /has_adjustments|Skip it/);
  assert.equal(laneInstructions("full-fetch"), fullFetchInstructions);
  assert.match(lanePromptVersion("full-fetch"), /^[0-9a-f]{12}$/);
  assert.notEqual(lanePromptVersion("full-fetch"), promptVersion);
  for (const banned of [/\b\d{2}-[a-z]/, /INV\d/, /7,?500|5,?000|6,?500/, /\b[A-E], [A-E]\b/])
    assert.doesNotMatch(fullFetchInstructions, banned);
});

test("lane selection is explicit: default adaptive, unknown or missing values are errors", () => {
  assert.equal(parseLane(undefined), "adaptive");
  assert.equal(parseLane("adaptive"), "adaptive");
  assert.equal(parseLane("full"), "full-fetch");
  assert.equal(parseLane("full-fetch"), "full-fetch");
  assert.throws(() => parseLane("FULL"), /Unknown lane/);
  assert.throws(() => parseLane(""), /Unknown lane/);
  let args = ["--fixture", "case.json"];
  assert.equal(takeLane(args), "adaptive");
  assert.deepEqual(args, ["--fixture", "case.json"]);
  args = ["--fixture", "--lane", "full", "case.json"];
  assert.equal(takeLane(args), "full-fetch");
  assert.deepEqual(args, ["--fixture", "case.json"], "the lane value is never taken for the input file");
  args = ["--lane=full-fetch", "case.json"];
  assert.equal(takeLane(args), "full-fetch");
  assert.deepEqual(args, ["case.json"]);
  assert.throws(() => takeLane(["--lane"]), /needs a value/);
  assert.throws(() => takeLane(["--lane="]), /needs a value/);
});

let rt: Awaited<ReturnType<typeof runtime>>;
const fakes = {} as Record<Lane, Awaited<ReturnType<typeof provider>>>;
before(async () => {
  rt = await runtime(true);
  fakes.adaptive = await provider();
  fakes["full-fetch"] = await provider("full-fetch");
});
after(() => {
  (rt as typeof rt | undefined)?.close();
  for (const f of Object.values(fakes)) {
    f.server.closeAllConnections();
    f.server.close();
  }
});

async function go(file: string, lane: Lane | undefined, decision: "allow" | "deny" | "none") {
  const fake = fakes[lane ?? "adaptive"];
  fake.systemPrompts.length = 0;
  const a = new Audit(load("eval/cases/" + file + ".json"));
  const r = await run(
    rt.client,
    a,
    { url: fake.url, key: "fixture", id: "fixture" },
    async () => {
      assert.equal(a.receipt(), null, "nothing is paid before the decision");
      if (decision === "none") throw Error("Unexpected approval request");
      return decision;
    },
    undefined,
    undefined,
    ...(lane ? [lane] : []),
  );
  const metadata = (await rt.client.sessions.get(r.session)).data.metadata as Record<string, unknown>;
  return { a, r, metadata, prompts: [...fake.systemPrompts] };
}
const perRef = ["get_assignments", "get_bank_summary", "inspect_adjustments"];
const refsRead = (a: Audit, tool: string) =>
  a.log.filter((c) => c.tool === tool).flatMap((c) => c.refs).sort();

test("default lane is adaptive: frozen prompt sent, lane in session metadata, no unneeded detail (01 clean)", async () => {
  const { a, r, metadata, prompts } = await go("01-clean", undefined, "deny");
  assert.equal(r.status, "done");
  assert.equal(r.lane, "adaptive");
  assert.equal(r.promptVersion, "ede05bafbd58");
  assert.equal(metadata.lane, "adaptive");
  assert.equal(metadata.prompt, "ede05bafbd58");
  assert.ok(prompts.length > 0 && prompts.every((p) => p.includes(instructions)));
  assert.ok(!a.log.some((c) => c.tool === "inspect_adjustments"));
  assert.equal(r.receipt, null);
  assert.deepEqual(JSON.parse(JSON.stringify(a.last)), gold["01-clean.json"]);
  a.db.close();
});

test("full-fetch lane: every source for every ref before compile_review, same decision, denial pays nothing (01 clean)", async () => {
  const { a, r, metadata, prompts } = await go("01-clean", "full-fetch", "deny");
  assert.equal(r.status, "done");
  assert.equal(r.lane, "full-fetch");
  assert.equal(r.promptVersion, lanePromptVersion("full-fetch"));
  assert.equal(metadata.lane, "full-fetch");
  assert.equal(metadata.prompt, lanePromptVersion("full-fetch"));
  assert.equal(metadata.model, "fixture", "a scripted run is never labelled as a model");
  assert.ok(prompts.length > 0 && prompts.every((p) => p.includes(fullFetchInstructions)));
  assert.ok(prompts.every((p) => !p.includes(instructions)));
  const order = a.log.map((c) => c.tool);
  const compiled = order.indexOf("compile_review");
  for (const t of ["read_invoice", "read_terms", "read_history", "read_bank_control", ...perRef])
    assert.ok(order.indexOf(t) >= 0 && order.indexOf(t) < compiled, t + " is read before compile_review");
  for (const t of perRef) assert.deepEqual(refsRead(a, t), refsOf(a.x));
  assert.equal(order.filter((t) => t === "compile_review").length, 1, "no repair round is needed");
  assert.equal(r.choice, "deny");
  assert.equal(r.receipt, null);
  assert.deepEqual(JSON.parse(JSON.stringify(a.last)), gold["01-clean.json"]);
  assert.ok(r.calls.every((c) => c.bytes! > 0));
  a.db.close();
});

test("full-fetch lane: approval-gated payment still posts exactly once (02 mixed)", async () => {
  const { a, r } = await go("02-mixed", "full-fetch", "allow");
  assert.equal(r.status, "done");
  assert.equal(r.choice, "allow");
  assert.equal(r.events.filter((e) => e === "tool.approval_required").length, 1);
  assert.equal(r.receipt?.amount, 7500);
  assert.equal(r.guarded.length, 0);
  assert.deepEqual(refsRead(a, "inspect_adjustments"), ["A", "B", "C", "D", "E"]);
  assert.deepEqual(JSON.parse(JSON.stringify(a.last)), gold["02-mixed.json"]);
  a.db.close();
});

test("full-fetch lane: HOLD, bank gap and unknown history read everything and request no payment (40, 37, 25)", async () => {
  for (const file of ["40-no-split-mixed", "37-bank-short", "25-unknown-history"]) {
    const { a, r } = await go(file, "full-fetch", "none");
    assert.equal(r.status, "done", file);
    assert.ok(!r.pending, file);
    assert.equal(r.receipt, null, file);
    for (const t of perRef) assert.deepEqual(refsRead(a, t), refsOf(a.x), file + " " + t);
    assert.deepEqual(JSON.parse(JSON.stringify(a.last)), gold[file + ".json"], file);
    a.db.close();
  }
});

test("recorder and comparison, both lanes on the scripted provider: labelled fixture, unknowns never printed as numbers", () => {
  const dir = mkdtempSync(join(tmpdir(), "agentbill-baseline-"));
  try {
    const node = (...args: string[]) => spawnSync(process.execPath, args, { encoding: "utf8" });
    const rec = node("qa/record.ts", "--lane", "both", "--out", dir, "eval", "01-clean.json", "02-mixed.json", "37-bank-short.json");
    assert.equal(rec.status, 0, rec.stderr);
    const files = readdirSync(dir).sort();
    assert.deepEqual(files, [
      "01-clean.adaptive.deny.json",
      "01-clean.full-fetch.deny.json",
      "02-mixed.adaptive.deny.json",
      "02-mixed.full-fetch.deny.json",
      "37-bank-short.adaptive.deny.json",
      "37-bank-short.full-fetch.deny.json",
    ]);
    for (const f of files) {
      const r = recordedRun.parse(JSON.parse(readFileSync(join(dir, f), "utf8")));
      assert.equal(r.mode, "fixture");
      assert.match(r.model!, /^fixture \(scripted provider/);
      assert.equal(r.lane, f.split(".")[1]);
      assert.equal(r.promptVersion, lanePromptVersion(r.lane));
      assert.equal(r.usage, null, "the scripted provider meters no tokens");
      assert.equal(r.cost, null);
      assert.equal(r.ledger.length, 0);
      assert.ok(r.measured && r.measured.modelCalls > 0 && r.measured.toolBytes! > 0);
    }
    const out = join(dir, "report");
    const cmp = node("qa/compare.ts", "--out", out, dir);
    assert.equal(cmp.status, 2, "exit 2: no live pair, so no model evidence\n" + cmp.stderr);
    const md = readFileSync(join(out, "baseline.md"), "utf8");
    assert.match(md, /NO LIVE MODEL PAIRS RECORDED/);
    assert.match(md, /## Live model pairs[^#]*None supplied\./);
    assert.match(md, /fixture\): wiring only, not a model result/);
    assert.doesNotMatch(md, /Baseline did not read everything|Not correct/);
    const row = (name: string) => md.split("\n").find((l) => l.startsWith("| eval/" + name))!.split("|").map((c) => c.trim());
    // | Case | Expected | Decision | Match | Correct | Tool calls | Detail | Bytes | Model calls | Tokens | Cost | Approval |
    const clean = row("01-clean.json");
    assert.equal(clean[3], "REVIEW 5000 / REVIEW 5000");
    assert.equal(clean[4], "yes");
    assert.equal(clean[7], "2 / 3", "one ref: adaptive skips its adjustment record, full-fetch reads it");
    assert.equal(clean[10], `${NOT_RECORDED} / ${NOT_RECORDED}`);
    assert.equal(clean[11], `${NOT_RECORDED} / ${NOT_RECORDED}`);
    assert.equal(row("02-mixed.json")[7], "13 / 15");
    assert.equal(row("37-bank-short.json")[12], "no approval requested / no approval requested");
    assert.match(md, /\| Tokens \(input \+ output\) \(sum\) \| not recorded \| not recorded \| 0 of 3 \| not recorded \|/);
    assert.match(md, /\| Cost USD \(sum\) \| not recorded \| not recorded \| 0 of 3 \| not recorded \|/);
    const json = JSON.parse(readFileSync(join(out, "baseline.json"), "utf8"));
    assert.equal(json.live.pairs.length, 0);
    assert.equal(json.fixture.pairs.length, 3);
    assert.equal(json.fixture.aggregate.decisionsMatch, 3);
    assert.equal(json.fixture.aggregate.tokens.adaptive, null);
    assert.equal(json.fixture.aggregate.costUsd.full, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// SYNTHETIC records below: invented numbers that exercise the report arithmetic. Not runs.
const synthetic = (lane: Lane, over: Partial<RecordedRun> = {}): Side => {
  const rec = {
    schema: "agentbill.recorded-run.v1",
    suite: "eval",
    case: "01-clean.json",
    inputSha256: "same",
    mode: "live",
    lane,
    model: "synthetic-test-model",
    promptVersion: lanePromptVersion(lane),
    sessionId: "s",
    turnId: "t",
    operatorInterventions: 0,
    approvalRequests: 1,
    requestedAmount: 5000,
    decision: "deny",
    decisionSource: "scripted",
    snapshot: null,
    rejected: null,
    ledger: [],
    timing: null,
    usage: null,
    cost: null,
    notes: "synthetic",
    ...over,
  } as RecordedRun;
  return {
    file: lane + ".json",
    rec,
    metrics: metricsOf(rec),
    decision: "REVIEW " + rec.requestedAmount,
    expected: "REVIEW",
    correct: true,
    flags: [],
    detailAll: 3,
  };
};

test("comparison arithmetic: a value one lane did not record is 'not recorded' and stays out of the totals", () => {
  const a = synthetic("adaptive", { usage: { inputTokens: 900, outputTokens: 100 }, cost: { usd: 0.02, source: "synthetic" } });
  const f = synthetic("full-fetch", { usage: { inputTokens: 0, outputTokens: 0 }, cost: null });
  assert.equal(a.metrics.tokens, 1000);
  assert.equal(f.metrics.tokens, null, "0 tokens from a run is unmetered, not free");
  assert.equal(f.metrics.costUsd, null);
  assert.equal(a.metrics.toolCalls, null, "no snapshot: tool calls unknown, not 0");
  assert.equal(a.metrics.bytesReturned, null);
  assert.equal(a.metrics.modelCalls, null);
  assert.equal(a.metrics.toApprovalMs, null);
  const r = pairUp([a, f]);
  assert.equal(r.pairs.length, 1);
  const g = aggregate(r.pairs);
  assert.equal(g.tokens.pairsCounted, 0);
  assert.equal(g.tokens.adaptive, null, "the adaptive total is not shown against a missing baseline");
  assert.equal(g.costUsd.adaptive, null);
  const md = render(r);
  assert.match(md, /Live-model pairs: \*\*1\*\*/);
  assert.match(md, /\| 1000 \/ not recorded \| \$0\.0200 \/ not recorded \| not recorded \/ not recorded \|/);
  assert.doesNotMatch(md, /\$0\.0000|\| 0 \/ |\/ 0 \|/);
});

test("comparison pairing: decision mismatch is flagged, different inputs and duplicate records are not compared", () => {
  const mismatch = pairUp([synthetic("adaptive"), synthetic("full-fetch", { requestedAmount: 4000 })]);
  assert.equal(mismatch.pairs[0].decisionsMatch, false);
  assert.match(render(mismatch), /\| \*\*NO\*\* \|/);
  const partial = synthetic("full-fetch", {
    snapshot: { tools: [{ tool: "ab__get_assignments", refs: ["A"] }, { tool: "get_assignments", refs: ["A"] }] },
  } as unknown as Partial<RecordedRun>);
  assert.equal(partial.metrics.detailRecords, 1, "the same record read twice is one distinct record");
  assert.match(render(pairUp([synthetic("adaptive"), partial])), /Baseline did not read everything\*\*: full-fetch\.json fetched 1 of 3/);
  const inputs = pairUp([synthetic("adaptive"), synthetic("full-fetch", { inputSha256: "other" })]);
  assert.equal(inputs.pairs.length, 0);
  assert.match(inputs.problems[0], /different input bytes/);
  const dup = pairUp([synthetic("adaptive"), synthetic("adaptive"), synthetic("full-fetch")]);
  assert.equal(dup.pairs.length, 0);
  assert.match(dup.problems[0], /2 adaptive and 1 full-fetch/);
  const models = pairUp([synthetic("adaptive"), synthetic("full-fetch", { model: "another-model" })]);
  assert.equal(models.pairs.length, 0, "different models are never paired");
  assert.equal(models.unpaired.length, 2);
  const lone = pairUp([synthetic("adaptive", { mode: "fixture" }), synthetic("full-fetch")]);
  assert.equal(lone.pairs.length, 0, "a fixture run is never paired with a live run");
});
