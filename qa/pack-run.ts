// Prepare one dispute pack without the desk, from a case file or a recorded run.
//   node qa/pack-run.ts [--state SUBMITTED|DENIED] [--answer "<text>"]... [--out <file.json>]
//                       [--letter <file.md>] <case.json>
//   node qa/pack-run.ts --record <recorded-run.json> [--answer ...] [--out ...] [--letter ...]
//   node --env-file-if-exists=.env qa/pack-run.ts --live [--organizer-credits] ...
//                                                           LEAD ONLY. SPENDS MODEL CREDITS.
// (Unrelated to qa/pack.mjs, which archives the submission.)
// Input: with a case file the review is compiled by code (solve + explain), the same result an
// audit run compiles; --state says how a REVIEW run ended (default SUBMITTED). With --record the
// finished run's own snapshot is used, after checking it against the code's result for the same
// input bytes. A run with nothing to dispute is refused before any TrueForge session.
// Model: default is the scripted protocol provider (tests/pack-provider.ts), which costs nothing
// and proves wiring only. --live reads MODEL_PROVIDER / MODEL_BASE_URL / MODEL_ID /
// MODEL_API_KEY / MODEL_PARAMS exactly as qa/record.ts --live does, through the same guard: it
// refuses the finale gateway unless --organizer-credits is passed. The key is never written.
// Answers: each --answer answers the agent's next question, in order. Without one, the first
// option the agent offered is chosen. Exit 0 only when the pack ended READY.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import { runtime } from "../src/runtime.ts";
import { solve } from "../src/policy.ts";
import { explain, type Explanation } from "../src/evidence.ts";
import { safeLoad } from "../src/runs/intake.ts";
import { buildReview } from "../src/pack.ts";
import { PackJob } from "../src/pack-job.ts";
import { runPack } from "../src/pack-forge.ts";
import { inputDigest, recordedRun } from "./live.ts";
import { liveModel } from "./model-env.ts";

const argv = process.argv.slice(2);
const flag = (name: string) => {
  const i = argv.indexOf(name);
  if (i >= 0) argv.splice(i, 1);
  return i >= 0;
};
const opts = (name: string) => {
  const out: string[] = [];
  for (let i = argv.indexOf(name); i >= 0; i = argv.indexOf(name)) out.push(argv.splice(i, 2)[1]);
  return out;
};
const live = flag("--live"),
  organizerCredits = flag("--organizer-credits");
const answers = opts("--answer");
const [record] = opts("--record"),
  [out] = opts("--out"),
  [letterFile] = opts("--letter"),
  [stateArg] = opts("--state");
const [casePath, ...rest] = argv;
const USAGE =
  'Usage: node qa/pack-run.ts [--live [--organizer-credits]] [--state SUBMITTED|DENIED] [--answer "<text>"]... [--out file.json] [--letter file.md] (<case.json> | --record <recorded-run.json>)';
if (rest.length || !!record === !!casePath || answers.some((a) => typeof a !== "string") || (stateArg && !["SUBMITTED", "DENIED"].includes(stateArg)))
  throw Error(USAGE);

// Settings are checked before anything starts, so a refused gateway costs nothing.
const env = live ? liveModel(process.env, { organizerCredits }) : null;

/* ---- the finished run this pack is for ---- */
let path = casePath,
  runId: string | undefined,
  source: string,
  state: string,
  projection: unknown,
  evidence: Explanation | null;
if (record) {
  const rec = recordedRun.parse(JSON.parse(readFileSync(record, "utf8")));
  if (!rec.snapshot) throw Error("That record holds no run snapshot (the input was rejected at intake).");
  path = join(rec.suite, "cases", rec.case);
  if (inputDigest(path) !== rec.inputSha256)
    throw Error("The case file no longer matches the bytes this run was recorded from: " + path);
  source = `recorded run ${record} (${rec.mode}, ${rec.model})`;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(rec.snapshot.id)) throw Error("That record's run id is not a plain identifier.");
  runId = rec.snapshot.id;
  state = rec.snapshot.state;
  projection = rec.snapshot.projection;
  evidence = rec.snapshot.evidence as Explanation | null;
} else source = "case file " + casePath + " (review compiled by code, no audit session)";
const loaded = safeLoad(path);
if (loaded.error) throw Error(`Input rejected at intake: ${loaded.error} ${loaded.pointer ?? ""}`);
const x = loaded.invoice;
const code = solve(x);
if (record) {
  // A pack is only ever built on figures the code stands behind today.
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(code)), projection))
    throw Error("The recorded projection differs from what the code computes for this input. No pack.");
} else {
  projection = code;
  evidence = code.stop && !["BANK_GAP", "BANK_UNKNOWN", "CREDIT", "PAID"].includes(code.stop) ? null : explain(x, code);
  state = code.stop ? "STOP" : code.action === "REVIEW" ? (stateArg ?? "SUBMITTED") : code.action!;
}
// A case file has no audit run behind it: its id is the input digest, visibly not a session id.
runId ??= "code-" + inputDigest(path).slice(0, 12);
const review = buildReview({ runId, state: state!, projection, evidence: evidence!, x });
if ("ok" in review) {
  console.log(`${review.code}: ${review.message} (${source})`);
  process.exit(1);
}

/* ---- run it ---- */
if (env)
  console.log(
    env.kind === "anthropic"
      ? "LIVE MODEL RUN through TrueForge's Anthropic provider. This bills the owner of MODEL_API_KEY, not the organizer gateway."
      : "LIVE MODEL RUN. This spends competition credits. Only the team lead may run it.",
  );
const rt = await runtime(!live);
const fake = env ? undefined : await (await import("../tests/pack-provider.ts")).packProvider();
const model = env
  ? { url: env.url ?? "", id: env.id, key: env.key, provider: env.kind, params: env.params }
  : { url: fake!.url, id: "fixture", key: "fixture" };
const label = env ? (env.kind === "anthropic" ? "anthropic/" + env.id : env.id) : "fixture (scripted provider, tests/pack-provider.ts)";
let code_ = 1;
try {
  const job = new PackJob(review);
  const queue = [...answers];
  const pump = (async () => {
    while (job.active) {
      const q = job.view().question;
      if (q) {
        const a = queue.shift() ?? q.options[0] ?? "No preference.";
        console.log("Question:", q.question, "\n  options:", q.options.join(" | ") || "(none)", "\n  answer :", a);
        job.answer(q.id, a);
      }
      await wait(50);
    }
  })();
  // Wall time of the pack session alone: runtime start-up is excluded, answer waits included.
  const startedMs = Date.now();
  const r = await runPack(rt.client, job, model, live ? { baseUrl: rt.baseUrl } : { baseUrl: rt.baseUrl, questionTimeoutMs: 60_000 }).catch((e) => {
    console.log("Pack run failed:", String(e).slice(0, 300));
    return null;
  });
  await pump;
  const packMs = Date.now() - startedMs;
  const pack = job.view();
  console.log(`\nPack ${pack.state} for invoice ${review.invoice} · ${source}`);
  if (pack.letter) console.log("\n" + pack.letter);
  else console.log("No letter.", pack.error ?? "", JSON.stringify(pack.rejections));
  console.log("Features exercised:", JSON.stringify(pack.features), "· warnings:", JSON.stringify(pack.warnings));
  if (letterFile && pack.letter) writeFileSync(letterFile, pack.letter);
  if (out)
    writeFileSync(
      out,
      JSON.stringify(
        {
          schema: "agentbill.pack-run.v1",
          mode: live ? "live" : "fixture",
          model: label,
          source,
          input: path,
          inputSha256: inputDigest(path),
          runState: review.state,
          dispute: review.projection.dispute,
          status: r?.status ?? null,
          observedCalls: r?.calls.map((c) => ({ tool: c.tool, server: c.server })) ?? [],
          timing: { packMs },
          pack,
        },
        null,
        2,
      ) + "\n",
    );
  code_ = pack.state === "READY" ? 0 : 1;
} finally {
  rt.close();
  fake?.server.closeAllConnections();
  fake?.server.close();
}
process.exit(code_);
