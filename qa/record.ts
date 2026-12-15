// Capture sanitized recorded runs from real TrueForge sessions.
//   node qa/record.ts [--decision allow|deny] [--lane adaptive|full|both] [--parallel] [--out <dir>] <suite> <case.json> [...]
// --lane full records the full-fetch baseline; both records each case in each lane (docs/BASELINE.md).
//   node --env-file-if-exists=.env qa/record.ts --live ...      LEAD ONLY. SPENDS MODEL CREDITS.
// Default is the scripted protocol provider (mode "fixture"), which costs nothing and
// proves wiring only. --live uses MODEL_BASE_URL / MODEL_ID / MODEL_API_KEY exactly as
// npm run live:ui does, with no fallback. The key is never written to the record.
// Decisions are sent through the SDK's native approval event (decisionSource "scripted").
// For the judged demo use the TrueForge UI instead and fill qa/live/TEMPLATE.json by hand.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runtime } from "../src/runtime.ts";
import { run, parseLane, type Lane } from "../src/forge.ts";
import { Audit, write } from "../src/audit.ts";
import { safeLoad } from "../src/runs/intake.ts";
import { inputDigest, type RecordedRun } from "./live.ts";

const argv = process.argv.slice(2);
const opt = (name: string) => {
  const i = argv.indexOf(name);
  return i < 0 ? undefined : argv.splice(i, 2)[1];
};
const flag = (name: string) => {
  const i = argv.indexOf(name);
  if (i >= 0) argv.splice(i, 1);
  return i >= 0;
};
const live = flag("--live"),
  parallel = flag("--parallel");
const decision = (opt("--decision") ?? "deny") as "allow" | "deny";
const laneArg = opt("--lane") ?? "adaptive";
const laneList: Lane[] = laneArg === "both" ? ["adaptive", "full-fetch"] : [parseLane(laneArg)];
const out = opt("--out") ?? (live ? "qa/live/runs" : "qa/live/fixture-runs");
const [suiteDir, ...cases] = argv;
if (!suiteDir || !cases.length || !["allow", "deny"].includes(decision))
  throw Error(
    "Usage: node qa/record.ts [--live] [--decision allow|deny] [--lane adaptive|full|both] [--parallel] [--out dir] <suite> <case.json> [...]",
  );
const {
  MODEL_BASE_URL: url,
  MODEL_ID: id,
  MODEL_API_KEY: key,
  MODEL_PARAMS: rawParams,
} = process.env;
// Same MODEL_PARAMS handling as src/main.ts, so recorded runs use the parameters of npm start.
let params: Record<string, unknown> | undefined;
if (live && rawParams) {
  params = JSON.parse(rawParams);
  if (!params || typeof params !== "object" || Array.isArray(params))
    throw Error("MODEL_PARAMS must be a JSON object");
}
if (live) {
  if (!url || !id || !key)
    throw Error("--live needs MODEL_BASE_URL, MODEL_ID and MODEL_API_KEY");
  if (new URL(url).protocol !== "https:")
    throw Error("Live provider must use HTTPS");
  console.log(
    "LIVE MODEL RUN. This spends competition credits. Only the team lead may run it.",
  );
}
const rt = await runtime(!live);
// One scripted provider per lane: each replays that lane's tool order (tests/provider.ts).
const fakes = new Map<Lane, { url: string; server: import("node:http").Server }>();
if (!live) {
  const { provider } = await import("../tests/provider.ts");
  for (const l of laneList) fakes.set(l, await provider(l));
}
const modelFor = (lane: Lane) =>
  live
    ? { url: url!, id: id!, key: key!, params }
    : { url: fakes.get(lane)!.url, id: "fixture", key: "fixture" };

async function one(name: string, lane: Lane): Promise<RecordedRun> {
  const model = modelFor(lane);
  const path = join(suiteDir, "cases", name);
  const base = {
    schema: "agentbill.recorded-run.v1" as const,
    suite: suiteDir,
    case: name,
    inputSha256: inputDigest(path),
    mode: live ? ("live" as const) : ("fixture" as const),
    lane,
    model: live ? id! : "fixture (scripted provider, tests/provider.ts)",
    operatorInterventions: 0,
  };
  const loaded = safeLoad(path);
  if (loaded.error)
    return {
      ...base,
      promptVersion: null,
      sessionId: null,
      turnId: null,
      approvalRequests: 0,
      requestedAmount: null,
      decision: null,
      decisionSource: null,
      snapshot: null,
      rejected: { error: loaded.error, pointer: loaded.pointer },
      ledger: [],
      timing: null,
      usage: null,
      cost: null,
      notes:
        "Rejected by the product intake (src/runs/intake.ts safeLoad) before any session.",
    };
  const x = loaded.invoice;
  const audit = new Audit(x);
  const started = Date.now();
  try {
    const r = await run(
      rt.client,
      audit,
      model,
      async () => decision,
      undefined,
      undefined,
      lane,
    );
    const p = audit.last ? JSON.parse(JSON.stringify(audit.last)) : null;
    const ledger = (
      audit.db
        .prepare("SELECT id, amount, destination FROM receipts WHERE run=?")
        .all(audit.run) as any[]
    ).map((q) => ({
      id: String(q.id),
      amount: Number(q.amount),
      destination: String(q.destination),
    }));
    const requests = r.events.filter(
      (e) => e === "tool.approval_required",
    ).length;
    // The amount the model actually put in the native tool call, as TrueForge reported it.
    const asked = r.calls.find((c) => c.tool.endsWith(write))?.args as
      { amount?: unknown } | undefined;
    const state =
      r.status !== "done" || !p
        ? "INCOMPLETE"
        : p.stop
          ? "STOP"
          : p.action !== "REVIEW"
            ? p.action
            : ledger.length
              ? "SUBMITTED"
              : r.choice === "deny"
                ? "DENIED"
                : "INCOMPLETE";
    const review = started + (r.timing.toApprovalMs ?? r.timing.activeMs);
    return {
      ...base,
      promptVersion: r.promptVersion,
      sessionId: r.session,
      turnId: r.turn || null,
      approvalRequests: requests,
      requestedAmount: requests
        ? Number.isInteger(asked?.amount)
          ? (asked!.amount as number)
          : null
        : null,
      decision: requests
        ? r.choice === "allow" || r.choice === "deny"
          ? r.choice
          : null
        : null,
      decisionSource: requests ? "scripted" : null,
      snapshot: {
        id: r.session,
        invoice: x.invoice,
        mode: base.mode,
        state,
        sessionUrl: null,
        projection: p,
        credited: x.credited,
        paid: x.paid,
        ceiling: 0,
        evidence: audit.explanation ?? null,
        tools: audit.log,
        receipt: ledger[0] ?? null,
        error: r.error ? String(r.error).slice(0, 200) : null,
      },
      rejected: null,
      ledger,
      // Clock starts at turn start: provider, connector and agent setup (setupMs) is excluded.
      timing: {
        startedMs: started,
        reviewMs: review,
        decidedMs: requests ? review + r.timing.humanWaitMs : null,
        terminalMs: started + r.timing.totalMs - r.timing.setupMs,
      },
      // The scripted provider meters nothing and TrueForge then reports 0 tokens: that is
      // "not recorded", not zero. A real model call never uses 0 tokens.
      usage:
        r.usage.source === "none" || r.usage.inputTokens + r.usage.outputTokens === 0
          ? null
          : {
              inputTokens: r.usage.inputTokens,
              outputTokens: r.usage.outputTokens,
            },
      cost:
        r.usage.costUsd === null
          ? null
          : {
              usd: r.usage.costUsd,
              source: "TrueForge estimate via " + r.usage.source,
            },
      measured: {
        modelCalls: r.usage.modelCalls,
        toolCalls: r.calls.length,
        toolBytes: r.calls.some((c) => c.bytes === null)
          ? null
          : r.calls.reduce((n, c) => n + c.bytes!, 0),
        toApprovalMs: r.timing.toApprovalMs,
        activeMs: r.timing.activeMs,
      },
      notes: `From run(): ${r.usage.modelCalls} model calls, ${r.calls.length} observed tool calls, setup ${r.timing.setupMs} ms, ${r.reconnects} reconnects. requestedAmount is read from the observed native tool call.`,
    };
  } catch (e) {
    return {
      ...base,
      promptVersion: null,
      sessionId: null,
      turnId: null,
      approvalRequests: 0,
      requestedAmount: null,
      decision: null,
      decisionSource: null,
      snapshot: {
        id: "none",
        invoice: x.invoice,
        mode: base.mode,
        state: "INCOMPLETE",
        sessionUrl: null,
        projection: audit.last ? JSON.parse(JSON.stringify(audit.last)) : null,
        credited: x.credited,
        paid: x.paid,
        ceiling: 0,
        evidence: audit.explanation ?? null,
        tools: audit.log,
        receipt: null,
        error: String(e).slice(0, 200),
      },
      rejected: null,
      ledger: [],
      timing: null,
      usage: null,
      cost: null,
      notes: "Runtime fault. Raw sanitized error kept in snapshot.error.",
    };
  } finally {
    audit.db.close();
  }
}
try {
  mkdirSync(out, { recursive: true });
  // Case by case, so paired runs sit next to each other in time. The lane that goes first
  // alternates per case: whichever runs first pays any warm-up, and neither lane always does.
  const jobs = cases.flatMap((c, i) =>
    (i % 2 ? [...laneList].reverse() : laneList).map((l) => [c, l] as const),
  );
  const records = parallel ? await Promise.all(jobs.map(([c, l]) => one(c, l))) : [];
  if (!parallel) for (const [c, l] of jobs) records.push(await one(c, l));
  for (const rec of records) {
    const file = join(
      out,
      rec.case.replace(/\.json$/, "") +
        "." +
        rec.lane +
        "." +
        decision +
        (parallel ? ".parallel" : "") +
        ".json",
    );
    writeFileSync(file, JSON.stringify(rec, null, 2) + "\n");
    console.log("Recorded", file, rec.mode, rec.lane, rec.snapshot?.state ?? "REJECTED");
  }
} finally {
  rt.close();
  for (const f of fakes.values()) {
    f.server.closeAllConnections();
    f.server.close();
  }
}
