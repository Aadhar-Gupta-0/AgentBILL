// Capture sanitized recorded runs from real TrueForge sessions.
//   node qa/record.ts [--decision allow|deny|mixed] [--parallel | --concurrency N] [--resume]
//                      [--max-usd X] [--lane adaptive|full|both] [--out <dir>] <suite> <case.json> [...]
// --lane full records the full-fetch baseline; both records each case in each lane (docs/BASELINE.md).
// --decision mixed approves even-numbered case names and denies odd ones. --resume skips
// cases already recorded in --out. --max-usd stops starting new runs once the recorded
// TrueForge cost estimates reach X. Each record is written as soon as its run ends.
//   node --env-file-if-exists=.env qa/record.ts --live ...      LEAD ONLY. SPENDS MODEL CREDITS.
// Default is the scripted protocol provider (mode "fixture"), which costs nothing and
// proves wiring only. --live uses MODEL_BASE_URL / MODEL_ID / MODEL_API_KEY exactly as
// npm run live:ui does, with no fallback. The key is never written to the record.
// --live refuses the finale gateway unless --organizer-credits is passed. With
// MODEL_PROVIDER=anthropic it uses TrueForge's built-in Anthropic provider instead
// (MODEL_ID and MODEL_API_KEY only) and labels each record "anthropic/<model id>".
// Decisions are sent through the SDK's native approval event (decisionSource "scripted").
// For the judged demo use the TrueForge UI instead and fill qa/live/TEMPLATE.json by hand.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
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
  parallel = flag("--parallel"),
  resume = flag("--resume");
const decision = (opt("--decision") ?? "deny") as "allow" | "deny" | "mixed";
const maxUsd = Number(opt("--max-usd") ?? Infinity);
const pool = Number(opt("--concurrency") ?? 0);
const laneArg = opt("--lane") ?? "adaptive";
const laneList: Lane[] =
  laneArg === "both" ? ["adaptive", "full-fetch"] : [parseLane(laneArg)];
const decide = (name: string): "allow" | "deny" =>
  decision !== "mixed"
    ? decision
    : Number(name.replace(/\D/g, "").slice(-1) || 1) % 2
      ? "deny"
      : "allow";
const out = opt("--out") ?? (live ? "qa/live/runs" : "qa/live/fixture-runs");
const [suiteDir, ...cases] = argv;
if (
  !suiteDir ||
  !cases.length ||
  !["allow", "deny", "mixed"].includes(decision) ||
  !(pool >= 0) ||
  !(maxUsd > 0)
)
  throw Error(
    "Usage: node qa/record.ts [--live] [--decision allow|deny|mixed] [--parallel | --concurrency N] [--resume] [--max-usd X] [--lane adaptive|full|both] [--out dir] <suite> <case.json> [...]",
  );
const organizerCredits = flag("--organizer-credits");
const {
  MODEL_PROVIDER: kind = "custom",
  MODEL_BASE_URL: url,
  MODEL_ID: id,
  MODEL_API_KEY: key,
  MODEL_PARAMS: rawParams,
} = process.env;
// The finale gateway's credit cannot be topped up, so a bulk run never spends it by accident.
const ORGANIZER_GATEWAY = "iitb-trueforge.truefoundry.cloud";
let params: Record<string, unknown> | undefined;
if (live) {
  if (kind !== "custom" && kind !== "anthropic")
    throw Error('MODEL_PROVIDER must be "custom" or "anthropic"');
  if (!id || !key || (kind === "custom" && !url))
    throw Error(
      "--live needs MODEL_ID and MODEL_API_KEY, plus MODEL_BASE_URL unless MODEL_PROVIDER=anthropic",
    );
  if (kind === "custom" && new URL(url!).protocol !== "https:")
    throw Error("Live provider must use HTTPS");
  if (
    kind === "custom" &&
    new URL(url!).hostname === ORGANIZER_GATEWAY &&
    !organizerCredits
  )
    throw Error(
      "Refusing to spend organizer gateway credits. Pass --organizer-credits to allow it (team lead only).",
    );
  if (rawParams) {
    params = JSON.parse(rawParams);
    if (!params || typeof params !== "object" || Array.isArray(params))
      throw Error("MODEL_PARAMS must be a JSON object");
  }
  console.log(
    kind === "anthropic"
      ? "LIVE MODEL RUN through TrueForge's Anthropic provider. This bills the owner of MODEL_API_KEY, not the organizer gateway."
      : "LIVE MODEL RUN. This spends competition credits. Only the team lead may run it.",
  );
}
const rt = await runtime(!live);
// One scripted provider per lane: each replays that lane's tool order (tests/provider.ts).
const fakes = new Map<
  Lane,
  { url: string; server: import("node:http").Server }
>();
if (!live) {
  const { provider } = await import("../tests/provider.ts");
  for (const l of laneList) fakes.set(l, await provider(l));
}
const modelFor = (lane: Lane) =>
  live
    ? {
        url: url ?? "",
        id: id!,
        key: key!,
        provider: kind as "custom" | "anthropic",
        params,
      }
    : { url: fakes.get(lane)!.url, id: "fixture", key: "fixture" };
// Records made off the organizer route say so in the model label.
const label = kind === "anthropic" ? "anthropic/" + id : id!;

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
    model: live ? label : "fixture (scripted provider, tests/provider.ts)",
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
      async () => decide(name),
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
      usage:
        r.usage.source === "none" ||
        r.usage.inputTokens + r.usage.outputTokens === 0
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
const fileOf = (name: string, lane: Lane) =>
  join(
    out,
    name.replace(/\.json$/, "") +
      "." +
      lane +
      "." +
      decide(name) +
      (parallel ? ".parallel" : "") +
      ".json",
  );
try {
  mkdirSync(out, { recursive: true });
  // Case by case, so paired runs sit next to each other in time. The lane that goes first
  // alternates per case: whichever runs first pays any warm-up, and neither lane always does.
  const jobs = cases.flatMap((c, i) =>
    (i % 2 ? [...laneList].reverse() : laneList).map((l) => [c, l] as const),
  );
  const todo = jobs.filter(([c, l]) => !(resume && existsSync(fileOf(c, l))));
  if (todo.length < jobs.length)
    console.log("Resuming:", jobs.length - todo.length, "already recorded");
  let spent = 0,
    next = 0;
  const worker = async () => {
    while (next < todo.length && spent < maxUsd) {
      const [c, l] = todo[next++];
      const rec = await one(c, l);
      spent += rec.cost?.usd ?? 0;
      writeFileSync(fileOf(c, l), JSON.stringify(rec, null, 2) + "\n");
      console.log(
        "Recorded",
        fileOf(c, l),
        rec.mode,
        rec.lane,
        rec.snapshot?.state ?? "REJECTED",
      );
    }
  };
  const width = Math.max(1, pool || (parallel ? todo.length : 1));
  await Promise.all(Array.from({ length: width }, worker));
  if (next < todo.length)
    console.log(
      `Stopped at the --max-usd limit: ${todo.length - next} cases not started.`,
    );
  if (live)
    console.log(`Recorded cost estimate this invocation: $${spent.toFixed(4)}`);
} finally {
  rt.close();
  for (const f of fakes.values()) {
    f.server.closeAllConnections();
    f.server.close();
  }
}
