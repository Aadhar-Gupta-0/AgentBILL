// Record one live month-end close into the repository, on any provider qa/model-env.ts accepts
// (MODEL_PROVIDER=anthropic included), where `npm run month` writes to the git-ignored .state.
// Same closeMonth() as `npm run month`; nothing in src/ changes. Every tool is read-only.
//   node --env-file=<file> qa/month-live.ts [book] [--out qa/live/month-haiku-5-5] [--no-skill]
// The key is passed to TrueForge only; the record holds the model id, never the key.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runtime } from "../src/runtime.ts";
import { Month, summarize, audit } from "../src/month.ts";
import {
  closeMonth,
  skillSource,
  quotedFlags,
  table,
} from "../src/month-run.ts";
import { liveModel } from "./model-env.ts";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const dir =
  args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--out") ??
  "eval/month/2026-12";
const outDir = flag("--out") ?? "qa/live/month-haiku-5-5";
const env = liveModel(process.env, {
  organizerCredits: args.includes("--organizer-credits"),
});

const m = new Month(dir);
m.onCall = (tool, invoice) => console.log("[tool]", tool, invoice ?? "");
const expected = summarize(m.entries.map(audit));
console.log(
  `MONTH-END · ${m.entries.length} invoices from ${expected.agencies.length} agencies · model ${env.id} · read-only`,
);
const rt = await runtime(false);
let code = 0;
try {
  const src = args.includes("--no-skill") ? null : skillSource();
  const r = await closeMonth(
    rt.client,
    m,
    {
      url: env.url ?? "",
      id: env.id,
      key: env.key,
      params: env.params as never,
      provider: env.kind,
    },
    rt.baseUrl,
    src,
  );
  const summarized =
    m.calls.some((c) => c.tool === "month_summary") &&
    m.audited.size === m.entries.length;
  const advice = r.skill.attached
    ? quotedFlags(r.output, expected.agencies)
    : null;
  console.log("\n" + (r.output || "(no report text)") + "\n");
  console.log(table(expected.agencies, expected.total));
  console.log(
    `\nTurn ${r.status} · ${r.subAgents.length} sub-agents · ${m.audited.size}/${m.entries.length} invoices audited · scorecard ${summarized ? "compiled" : "NOT compiled"} · ${Math.round(r.totalMs / 1000)} s`,
  );
  mkdirSync(outDir, { recursive: true });
  const out = join(
    outDir,
    new Date().toISOString().replace(/[:.]/g, "-") + ".json",
  );
  writeFileSync(
    out,
    JSON.stringify(
      {
        schema: "agentbill.month-run.v1",
        month: dir,
        provider: env.kind,
        model: env.id,
        status: r.status,
        error: r.error ?? null,
        schedule: r.schedule,
        agent: r.agent,
        skill: { ...r.skill, ...(advice ? { actionsQuoted: advice } : {}) },
        subAgents: r.subAgents,
        audited: [...m.audited.keys()],
        summarized,
        calls: m.calls,
        scorecard: expected,
        report: r.output,
        costUsd: "costUsd" in r ? r.costUsd : null,
        tokens: "tokens" in r ? r.tokens : null,
        totalMs: r.totalMs,
      },
      null,
      2,
    ) + "\n",
  );
  console.log("Run record", out);
  if (r.status !== "done" || !summarized) code = 1;
} finally {
  rt.close();
}
process.exit(code);
