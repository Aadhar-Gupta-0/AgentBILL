import { runtime } from "./runtime.ts";
import { run, type ModelConfig, type RunEvent } from "./forge.ts";
import { load } from "./policy.ts";
import { Audit } from "./audit.ts";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename } from "node:path";
import { createInterface } from "node:readline/promises";
const fixture = process.argv.includes("--fixture");
const native = process.argv.includes("--ui");
const file =
  process.argv.slice(2).find((a) => !a.startsWith("--")) ??
  "eval/cases/02-mixed.json";
const {
  MODEL_BASE_URL: url,
  MODEL_ID: id,
  MODEL_API_KEY: key,
  MODEL_PARAMS: rawParams,
} = process.env;
if (!fixture && (!url || !id || !key))
  throw Error(
    "Set MODEL_BASE_URL, MODEL_ID and MODEL_API_KEY in .env for live mode. npm run demo uses a deterministic test provider.",
  );
if (!fixture && new URL(url!).protocol !== "https:")
  throw Error("Live provider must use HTTPS");
// Optional provider parameters forwarded by TrueForge, e.g. {"maxTokens":2048,"temperature":0}.
let params: ModelConfig["params"];
if (rawParams) {
  params = JSON.parse(rawParams);
  if (!params || typeof params !== "object" || Array.isArray(params))
    throw Error("MODEL_PARAMS must be a JSON object");
}
console.log(
  fixture
    ? "MODE: FIXTURE · scripted protocol provider · not an AI model · not a judged result"
    : `MODE: LIVE · model ${id} via TrueForge · no fixture fallback`,
);
mkdirSync(".state/traces", { recursive: true });
const bytes = readFileSync(file);
const audit = new Audit(load(file), ".state/mock-bank.db");
const rt = await runtime(fixture);
const fake = fixture
  ? await (await import("../tests/provider.ts")).provider()
  : undefined;
// Created on first use so a piped decision (echo ALLOW | ...) is still buffered when asked.
let cli: ReturnType<typeof createInterface> | undefined;
const ask = (q: string) =>
  (cli ??= createInterface({ input: process.stdin, output: process.stdout })).question(q);
const observed: Array<RunEvent & { at: string }> = [];
try {
  const model: ModelConfig = fake
    ? { url: fake.url, id: "fixture", key: "fixture" }
    : { url: url!, id: id!, key: key!, params };
  const r = await run(
    rt.client,
    audit,
    model,
    native
      ? null
      : async () => {
          const ans = await ask(
            "Simulated payment only. Enter ALLOW to approve this TrueForge request, anything else to deny: ",
          );
          return ans.trim() === "ALLOW" ? "allow" : "deny";
        },
    rt.baseUrl,
    (e) => {
      observed.push({ ...e, at: new Date().toISOString() });
      if (e.kind !== "session") console.log("[run]", JSON.stringify(e));
    },
  );
  console.log(
    "Session result",
    r.status,
    "Decision",
    r.choice,
    "Compiled",
    audit.last,
    "Mock receipt",
    r.receipt,
  );
  // Sanitized run record (reporting contract). No credentials, provider URL or expected answers.
  const trace = {
    mode: fixture ? "fixture" : "live",
    model: fixture ? "fixture" : id,
    params: params ?? null,
    promptVersion: r.promptVersion,
    case: basename(file),
    caseSha256: createHash("sha256").update(bytes).digest("hex"),
    invoice: audit.x.invoice,
    session: r.session,
    turn: r.turn,
    url: r.url,
    startupMs: rt.startupMs,
    status: r.status,
    events: observed,
    calls: r.calls.map((c) => ({
      id: c.id,
      tool: c.tool,
      refs: (c.args as { refs?: string[] } | null)?.refs ?? [],
      ms: c.ms,
      bytes: c.bytes,
    })),
    toolLog: audit.log,
    guarded: r.guarded,
    reconnects: r.reconnects,
    sessionGrant: r.sessionGrant,
    decision: audit.last ?? null,
    proposal: audit.review?.amount ?? null,
    choice: r.choice || null,
    receipt: r.receipt,
    usage: r.usage,
    timing: r.timing,
    error: r.error,
  };
  const out =
    ".state/traces/" +
    new Date().toISOString().replace(/[:.]/g, "-") +
    "-" +
    trace.mode +
    "-" +
    basename(file, ".json") +
    ".json";
  writeFileSync(out, JSON.stringify(trace, null, 2));
  const u = r.usage;
  console.log(
    `Run record ${out}\n` +
      `  ${trace.mode.toUpperCase()} · ${r.calls.length} tool calls · ${u.modelCalls} model calls · ${u.inputTokens} in / ${u.outputTokens} out tokens · cost ${u.costUsd === null ? "not reported by provider" : "$" + u.costUsd.toFixed(4) + " (provider-reported via TrueForge)"}\n` +
      `  startup ${rt.startupMs} ms · setup ${r.timing.setupMs} ms · to approval ${r.timing.toApprovalMs ?? "-"} ms · active ${r.timing.activeMs} ms · human wait ${r.timing.humanWaitMs} ms`,
  );
  if (r.guarded.length)
    console.log("Guard denied", r.guarded.length, "payment call(s):", r.guarded);
  if (
    r.status !== "done" ||
    !audit.last ||
    (audit.review && !r.receipt && r.choice !== "deny")
  ) {
    console.error("INCOMPLETE: Check the native turn and ledger.");
    process.exitCode = 1;
  }
  if (process.stdin.isTTY)
    await ask("Press Enter to close the temporary TrueForge server.");
} finally {
  cli?.close();
  rt.close();
  fake?.server.closeAllConnections();
  fake?.server.close();
  audit.db.close();
}
