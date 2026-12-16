// Run the planned live dispute packs: one qa/pack-run.ts process per pack, a few at a time.
//   node qa/pack-live-run.mjs --env-file <model env file> [--concurrency 3] [--only p01,p02]
//                             [--out qa/live/pack-haiku-5-5] <plan.json>
// LEAD ONLY with a live env file: every pack is a live model session. The env file is handed to
// each child as `node --env-file`; this script never opens it. Each plan entry names a finished
// recorded run (a record file, or a line of a .jsonl.gz archive, which is written to
// .state/pack-src first) and the controller's answers in order. A pack whose <id>.pack.json
// already exists in --out is skipped, so a stopped run resumes. Summary: qa/pack-live.mjs.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(name);
  return i < 0 ? fallback : argv.splice(i, 2)[1];
};
const envFile = opt("--env-file");
const width = Math.max(1, Number(opt("--concurrency", 3)));
const only = opt("--only")?.split(",");
const out = opt("--out", "qa/live/pack-haiku-5-5");
const [planFile] = argv;
if (!envFile || !planFile) throw Error("Usage: node qa/pack-live-run.mjs --env-file <file> [--concurrency N] [--only ids] [--out dir] <plan.json>");
const plan = JSON.parse(readFileSync(planFile, "utf8")).filter((p) => !only || only.includes(p.id));
mkdirSync(out, { recursive: true });
mkdirSync(".state/pack-src", { recursive: true });
mkdirSync(".state/pack-logs", { recursive: true });

const archives = new Map();
function recordFile(p) {
  if (!p.source.endsWith(".jsonl.gz")) return join(p.source, p.entry);
  if (!archives.has(p.source))
    archives.set(p.source, gunzipSync(readFileSync(p.source)).toString("utf8").split("\n").filter(Boolean));
  const line = archives.get(p.source)[Number(p.entry) - 1];
  const file = join(".state/pack-src", p.source.replace(/^.*\//, "").replace(/\.jsonl\.gz$/, "") + "-" + p.entry + ".json");
  writeFileSync(file, JSON.stringify(JSON.parse(line), null, 2) + "\n");
  return file;
}
const todo = plan.filter((p) => !existsSync(join(out, p.id + ".pack.json")));
console.log(`${plan.length} planned, ${plan.length - todo.length} already recorded, ${todo.length} to run`);
let next = 0;
const one = (p) =>
  new Promise((resolve) => {
    const args = [
      "--env-file=" + envFile,
      "qa/pack-run.ts",
      "--live",
      "--record",
      recordFile(p),
      ...p.answers.flatMap((a) => ["--answer", a]),
      "--out",
      join(out, p.id + ".pack.json"),
      "--letter",
      join(out, p.id + ".letter.md"),
    ];
    const log = [];
    const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (d) => log.push(d));
    child.stderr.on("data", (d) => log.push(d));
    child.on("close", (code) => {
      writeFileSync(join(".state/pack-logs", p.id + ".log"), Buffer.concat(log));
      const text = Buffer.concat(log).toString("utf8");
      const state = /\nPack (\w+) for invoice/.exec(text)?.[1] ?? "NO PACK";
      console.log(p.id, p.state, p.answerKind, "->", state, "exit", code);
      // Every attempt, including those that never produced a pack (e.g. a local start-up fault).
      const why = state === "NO PACK" ? (/^(?:Error|Pack run failed):.*$/m.exec(text)?.[0] ?? "no pack written").slice(0, 200) : null;
      appendFileSync(join(out, "attempts.jsonl"), JSON.stringify({ id: p.id, at: new Date().toISOString(), exit: code, state, why }) + "\n");
      resolve();
    });
  });
await Promise.all(
  Array.from({ length: width }, async () => {
    while (next < todo.length) await one(todo[next++]);
  }),
);
