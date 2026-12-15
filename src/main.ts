import { runtime } from "./runtime.ts";
import { effectiveParams, run, takeLane, type ModelConfig, type RunEvent } from "./forge.ts";
import { load } from "./policy.ts";
import { Audit } from "./audit.ts";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename } from "node:path";
import { createInterface } from "node:readline/promises";
import { visit } from "jsonc-parser";
const argv = process.argv.slice(2);
// --lane full selects the full-fetch measurement baseline (docs/BASELINE.md). Default: adaptive.
const lane = takeLane(argv);
const fixture = argv.includes("--fixture");
const native = argv.includes("--ui");
const file = argv.find((a) => !a.startsWith("--")) ?? "eval/cases/02-mixed.json";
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
// MODEL_PARAMS (a JSON object) overrides or adds to forge.ts defaultParams(), which run() applies
// on every path (this CLI and the desk). A key set to null drops it, e.g. {"temperature":null}.
let extra: ModelConfig["params"];
if (rawParams) {
  extra = JSON.parse(rawParams);
  if (!extra || typeof extra !== "object" || Array.isArray(extra))
    throw Error("MODEL_PARAMS must be a JSON object");
}
console.log(
  fixture
    ? "MODE: FIXTURE · scripted protocol provider · not an AI model · not a judged result"
    : `MODE: LIVE · model ${id} via TrueForge · params ${JSON.stringify(effectiveParams(extra))} · no fixture fallback`,
);
if (lane !== "adaptive")
  console.log(
    "LANE: FULL-FETCH BASELINE · fixed read-everything instruction for measurement · not the product's adaptive agent",
  );
mkdirSync(".state/traces", { recursive: true });
let bytes: Buffer, invoice: ReturnType<typeof load>;
try {
  bytes = readFileSync(file);
} catch (err) {
  console.error("INPUT: cannot read", file, "-", (err as Error).message);
  process.exit(1);
}
try {
  invoice = load(file);
} catch (err) {
  // Interim until the shared safe-load helper lands: name the failed location, never crash.
  const { pointer, detail } = locate(bytes, err);
  console.error(`FORMAT ${pointer || "/"} · ${detail}. No session started, nothing paid.`);
  process.exit(1);
}
const audit = new Audit(invoice, ".state/mock-bank.db");
// Two terminals may share this mock ledger: wait for the SQLite lock instead of failing.
audit.db.exec("PRAGMA busy_timeout = 5000");
const rt = await runtime(fixture);
const fake = fixture
  ? await (await import("../tests/provider.ts")).provider(lane)
  : undefined;
// Created on first use so a piped decision (echo ALLOW | ...) is still buffered when asked.
let cli: ReturnType<typeof createInterface> | undefined;
const ask = (q: string) =>
  (cli ??= createInterface({ input: process.stdin, output: process.stdout })).question(q);
const observed: Array<RunEvent & { at: string }> = [];
try {
  const model: ModelConfig = fake
    ? { url: fake.url, id: "fixture", key: "fixture" }
    : { url: url!, id: id!, key: key!, params: extra };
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
          // The whole word, any case: "allow" approves, anything else (blank, "a", "yes") denies.
          return /^allow$/i.test(ans.trim()) ? "allow" : "deny";
        },
    rt.baseUrl,
    (e) => {
      observed.push({ ...e, at: new Date().toISOString() });
      if (e.kind !== "session") console.log("[run]", JSON.stringify(e));
    },
    lane,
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
    lane: r.lane,
    model: fixture ? "fixture" : id,
    params: r.params,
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
    output: r.output,
    report: citations(r.output, audit.last),
  };
  const out =
    ".state/traces/" +
    new Date().toISOString().replace(/[:.]/g, "-") +
    "-" +
    trace.mode +
    (r.lane === "adaptive" ? "" : "-" + r.lane) +
    "-" +
    basename(file, ".json") +
    ".json";
  writeFileSync(out, JSON.stringify(trace, null, 2));
  const u = r.usage;
  console.log(
    `Run record ${out}\n` +
      `  ${trace.mode.toUpperCase()} · lane ${r.lane} · ${r.calls.length} tool calls · ${u.modelCalls} model calls · ${u.inputTokens} in / ${u.outputTokens} out tokens · cost ${u.costUsd === null ? "not reported by provider" : "$" + u.costUsd.toFixed(4) + " (provider-reported via TrueForge)"}\n` +
      `  startup ${rt.startupMs} ms · setup ${r.timing.setupMs} ms · to approval ${r.timing.toApprovalMs ?? "-"} ms · active ${r.timing.activeMs} ms · human wait ${r.timing.humanWaitMs} ms`,
  );
  if (r.guarded.length)
    console.log("Guard denied", r.guarded.length, "payment call(s):", r.guarded);
  const c = trace.report;
  console.log(
    `  final report: ${c.pointers.length} JSON pointers cited${c.pointers.length ? " (" + c.pointers.slice(0, 6).join(" ") + ")" : ""} · compiled ${c.expected.map((e) => `${e.label} ${e.cited ? "cited" : "MISSING"}`).join(" · ") || "nothing compiled"}${c.ok ? "" : " · CITATION CHECK FAILED"}${fixture ? " (fixture text, not a model answer)" : ""}`,
  );
  const clean =
    r.status === "DENIED" ||
    (r.status === "done" &&
      !!audit.last &&
      (!audit.review || !!r.receipt || r.choice === "deny"));
  if (!clean) {
    console.error(`INCOMPLETE (${r.status}): Check the native turn and ledger.`);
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

/** JSON pointer and reason for a load() failure (duplicate key, decimal, schema, syntax, size, UTF-8). */
function locate(buf: Buffer, err: unknown): { pointer: string; detail: string } {
  const ptr = (path: (string | number)[]) =>
    path.map((k) => "/" + String(k).replace(/~/g, "~0").replace(/\//g, "~1")).join("");
  if (buf.length > 32768) return { pointer: "", detail: `file is ${buf.length} bytes; limit 32768` };
  let text: string;
  try {
    text = new TextDecoder("utf8", { fatal: true }).decode(buf);
  } catch {
    return { pointer: "", detail: "file is not valid UTF-8" };
  }
  const issues = (err as { issues?: { path: (string | number)[]; message: string }[] }).issues;
  if (issues?.length) return { pointer: ptr(issues[0].path), detail: issues[0].message };
  if (err instanceof SyntaxError) return { pointer: "", detail: "invalid JSON: " + err.message };
  let found: { pointer: string; detail: string } | undefined;
  const seen = new Map<string, Set<string>>();
  try {
    visit(text, {
      onObjectProperty: (k, _o, _l, _sl, _sc, path) => {
        if (found) return;
        const at = JSON.stringify(path());
        const keys = seen.get(at) ?? new Set();
        if (keys.has(k)) found = { pointer: ptr([...path(), k]), detail: "duplicate key " + JSON.stringify(k) };
        keys.add(k);
        seen.set(at, keys);
      },
      onLiteralValue: (v, o, l, _sl, _sc, path) => {
        if (!found && typeof v === "number" && !/^-?\d+$/.test(text.slice(o, o + l)))
          found = { pointer: ptr(path()), detail: "amounts must be whole numbers" };
      },
    });
  } catch (e) {
    // A file nested deeply enough to exhaust the stack is malformed, not a crash.
    if (!(e instanceof RangeError)) throw e;
    return { pointer: "", detail: "nesting is too deep" };
  }
  return found ?? { pointer: "", detail: (err as Error).message || "invalid input" };
}

/** Does the final assistant text cite JSON pointers and the compiled amounts (or the stop code)? */
function citations(text: string | null, last: Audit["last"]) {
  const t = text ?? "";
  const pointers = [
    ...new Set(
      t.match(/\/(?:invoice|cutoff|rate|part|claims|proofs|bank_net|credited|paid)(?:\/[\w-]+)*/g) ?? [],
    ),
  ];
  const plain = t.replace(/(\d),(?=\d)/g, "$1");
  const has = (n: number) => new RegExp("(^|[^\\d])" + n + "([^\\d]|$)").test(plain);
  const expected: { label: string; cited: boolean }[] = !last
    ? []
    : "stop" in last && last.stop
      ? [{ label: "stop " + last.stop, cited: t.includes(String(last.stop)) }]
      : [
          { label: "due " + last.due, cited: has(last.due!) },
          { label: "dispute " + last.dispute, cited: has(last.dispute!) },
          { label: "earned " + last.earned, cited: has(last.earned!) },
        ];
  return {
    chars: t.length,
    pointers,
    expected,
    ok: pointers.length > 0 && expected.every((e) => e.cited),
  };
}
