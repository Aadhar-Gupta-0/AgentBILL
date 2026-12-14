// Capture sanitized recorded runs from real TrueForge sessions.
//   node qa/record.ts [--decision allow|deny] [--parallel] [--out <dir>] <suite> <case.json> [...]
//   node --env-file-if-exists=.env qa/record.ts --live ...      LEAD ONLY. SPENDS MODEL CREDITS.
// Default is the scripted protocol provider (mode "fixture"), which costs nothing and
// proves wiring only. --live uses MODEL_BASE_URL / MODEL_ID / MODEL_API_KEY exactly as
// npm run live:ui does, with no fallback. The key is never written to the record.
// Decisions are sent through the SDK's native approval event (decisionSource "scripted").
// For the judged demo use the TrueForge UI instead and fill qa/live/TEMPLATE.json by hand.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runtime } from "../src/runtime.ts";
import { run, instruction, instructions } from "../src/forge.ts";
import { Audit } from "../src/audit.ts";
import { load } from "../src/policy.ts";
import { createHash } from "node:crypto";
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
const out = opt("--out") ?? (live ? "qa/live/runs" : "qa/live/fixture-runs");
const [suiteDir, ...cases] = argv;
if (!suiteDir || !cases.length || !["allow", "deny"].includes(decision))
  throw Error(
    "Usage: node qa/record.ts [--live] [--decision allow|deny] [--parallel] [--out dir] <suite> <case.json> [...]",
  );
const { MODEL_BASE_URL: url, MODEL_ID: id, MODEL_API_KEY: key } = process.env;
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
const fake = live
  ? undefined
  : await (await import("../tests/provider.ts")).provider();
const model = fake
  ? { url: fake.url, id: "fixture", key: "fixture" }
  : { url: url!, id: id!, key: key! };
const promptVersion = createHash("sha256")
  .update(instruction + "\n" + instructions)
  .digest("hex")
  .slice(0, 12);

async function one(name: string): Promise<RecordedRun> {
  const path = join(suiteDir, "cases", name);
  const base = {
    schema: "agentbill.recorded-run.v1" as const,
    suite: suiteDir,
    case: name,
    inputSha256: inputDigest(path),
    mode: live ? ("live" as const) : ("fixture" as const),
    lane: "adaptive" as const,
    model: live ? id! : "fixture (scripted provider, tests/provider.ts)",
    promptVersion,
    turnId: null,
    operatorInterventions: 0,
    usage: null, // not exposed by src/forge.ts run(); lead fills from the provider dashboard
    cost: null,
  };
  let x;
  try {
    x = load(path);
  } catch (e) {
    // The CLI has no structured rejection yet (defect D1/D3), so no pointer is available.
    return {
      ...base,
      sessionId: null,
      approvalRequests: 0,
      requestedAmount: null,
      decision: null,
      decisionSource: null,
      snapshot: null,
      rejected: { error: "FORMAT", pointer: null },
      ledger: [],
      timing: null,
      notes:
        "Rejected by the product loader before any session: " +
        (e as Error).name,
    };
  }
  const audit = new Audit(x);
  const timing = {
    startedMs: Date.now(),
    reviewMs: null as number | null,
    decidedMs: null as number | null,
    terminalMs: null as number | null,
  };
  let asked = 0;
  try {
    const r = await run(rt.client, audit, model, async () => {
      asked++;
      timing.reviewMs ??= Date.now();
      timing.decidedMs = Date.now();
      return decision;
    });
    timing.terminalMs = Date.now();
    timing.reviewMs ??= timing.terminalMs;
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
    return {
      ...base,
      sessionId: r.session,
      approvalRequests: requests,
      requestedAmount: requests ? (audit.review?.amount ?? null) : null,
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
        error: r.status === "done" ? null : "turn " + r.status,
      },
      rejected: null,
      ledger,
      timing,
      notes:
        "requestedAmount is the compiled review amount held by the runtime; confirm the native payload in the TrueForge UI. startedMs includes provider, connector and agent registration. Approval prompts counted from stream events: " +
        asked +
        " decide callbacks.",
    };
  } catch (e) {
    timing.terminalMs = Date.now();
    return {
      ...base,
      sessionId: null,
      approvalRequests: asked,
      requestedAmount: audit.review?.amount ?? null,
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
      timing,
      notes: "Runtime fault. Raw sanitized error kept in snapshot.error.",
    };
  } finally {
    audit.db.close();
  }
}
try {
  mkdirSync(out, { recursive: true });
  const records = parallel ? await Promise.all(cases.map(one)) : [];
  if (!parallel) for (const c of cases) records.push(await one(c));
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
    console.log("Recorded", file, rec.snapshot?.state ?? "REJECTED");
  }
} finally {
  rt.close();
  fake?.server.closeAllConnections();
  fake?.server.close();
}
