// Extraction eval: run draftFrom over rendered documents and compare each draft with its truth.
//   node qa/docs/score.ts [--mode correct|misread|…] [--only csv|xlsx|text|pdf] [--limit N]
//                         [--concurrency N] [--resume] [--out dir] <docs dir>
//   node --env-file-if-exists=.env qa/docs/score.ts --live [--max-usd X] ...   SPENDS MODEL CREDITS.
// <docs dir> is what qa/docs/make.mjs wrote (default .state/docs). Default is the scripted
// provider (tests/intake-provider.ts): it proves the wiring and the deterministic checks, not
// a model's reading. --live uses MODEL_PROVIDER / MODEL_BASE_URL / MODEL_ID / MODEL_API_KEY /
// MODEL_PARAMS exactly as qa/record.ts does, with no fallback. The key is never printed or
// written. One record per document goes to --out as soon as its session ends.
// The number that matters: drafts that are READY BUT WRONG. It must be 0; any makes exit code 1.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { runtime } from "../../src/runtime.ts";
import type { ModelConfig } from "../../src/forge.ts";
import { confirm, draftFrom, leaves, modelFromEnv, type Draft } from "../../src/intake/index.ts";
import type { Mode } from "../../tests/intake-provider.ts";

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
  resume = flag("--resume"),
  organizerCredits = flag("--organizer-credits");
const mode = (opt("--mode") ?? "correct") as Mode;
const only = opt("--only");
const limit = Number(opt("--limit") ?? Infinity);
const width = Math.max(1, Number(opt("--concurrency") ?? 1));
const maxUsd = Number(opt("--max-usd") ?? Infinity);
const out = opt("--out") ?? (live ? "qa/docs/runs" : ".state/docs-runs/" + mode);
const stray = argv.filter((a) => a.startsWith("--"));
if (stray.length) throw Error("Unknown option: " + stray.join(" "));
const dir = argv[0] ?? ".state/docs";
if (live && mode !== "correct") throw Error("--mode scripts the fixture provider; it has no meaning with --live");
if (!existsSync(join(dir, "manifest.json")))
  throw Error(`No manifest.json in ${dir}. Render documents first: node qa/docs/make.mjs qa/blind`);

type Entry = { file: string; kind: string; variant: string; hostile: boolean; case: string; truth: unknown };
export type EvalRecord = {
  schema: "agentbill.intake-eval.v1";
  file: string;
  kind: string;
  variant: string;
  hostile: boolean;
  case: string;
  mode: "live" | "fixture";
  model: string;
  /** The draft equals the truth JSON exactly (deep equality after parsing). */
  exact: boolean;
  ready: boolean;
  /** ready and not exact: a wrong value that passed every check. Must never happen. */
  readyButWrong: boolean;
  /** Pointers where the draft differs from the truth. */
  differs: string[];
  /** Would confirm() hand this draft to the audit with no edits and no acceptance? */
  confirmable: boolean;
  /** The draft without the source text. */
  draft: Draft;
};

const manifest: { documents: Entry[] } = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const todoAll = manifest.documents.filter((d) => !only || d.kind === only).slice(0, limit);
const fileOf = (e: Entry) => join(out, e.file + ".json");
mkdirSync(out, { recursive: true });
const todo = todoAll.filter((e) => !(resume && existsSync(fileOf(e))));
if (todo.length < todoAll.length) console.log("Resuming:", todoAll.length - todo.length, "already recorded");

let model: ModelConfig, label: string;
if (live) {
  const env = modelFromEnv(process.env, { organizerCredits });
  model = env.model;
  label = env.label;
  console.log(`LIVE MODEL RUN through TrueForge (${label}). This spends model credits: ${todo.length} sessions.`);
}
const rt = await runtime(!live);
const fake = live ? undefined : await (await import("../../tests/intake-provider.ts")).intakeProvider();
if (fake) {
  fake.use(mode);
  model = { url: fake.url, id: "fixture", key: "fixture" };
  label = `fixture (scripted provider, tests/intake-provider.ts, mode ${mode})`;
}

const plain = (v: unknown) => JSON.parse(JSON.stringify(v ?? null));
function diff(candidate: unknown, truth: unknown): string[] {
  const a = new Map(leaves(candidate).map((l) => [l.pointer, l.value])),
    b = new Map(leaves(truth).map((l) => [l.pointer, l.value]));
  return [...new Set([...a.keys(), ...b.keys()])].filter((p) => !a.has(p) || !b.has(p) || a.get(p) !== b.get(p));
}
async function one(e: Entry): Promise<EvalRecord> {
  const bytes = readFileSync(join(dir, e.file));
  const draft = await draftFrom(rt.client, model!, bytes, e.file, { baseUrl: live ? undefined : rt.baseUrl });
  const exact = draft.candidate !== null && isDeepStrictEqual(plain(draft.candidate), plain(e.truth));
  return {
    schema: "agentbill.intake-eval.v1",
    file: e.file,
    kind: e.kind,
    variant: e.variant,
    hostile: e.hostile,
    case: e.case,
    mode: live ? "live" : "fixture",
    model: label!,
    exact,
    ready: draft.ready,
    readyButWrong: draft.ready && !exact,
    differs: exact ? [] : draft.candidate === null ? [""] : diff(draft.candidate, e.truth),
    confirmable: confirm(draft).ok,
    // Live sessions are named by id only: the TrueForge address is local to this machine.
    draft: { ...draft, url: null, source: { ...draft.source, text: null } },
  };
}

try {
  let next = 0,
    spent = 0,
    faults = 0;
  const worker = async () => {
    while (next < todo.length && spent < maxUsd && faults < 3) {
      const e = todo[next++];
      let rec: EvalRecord;
      try {
        rec = await one(e);
        faults = 0;
      } catch (err) {
        // A setup fault (provider, connector, agent or session creation): nothing is recorded,
        // so --resume tries this document again. Three in a row stop the run.
        faults++;
        console.log("NOT RECORDED", e.file, String(err).slice(0, 300));
        continue;
      }
      spent += rec.draft.usage?.costUsd ?? 0;
      writeFileSync(fileOf(e), JSON.stringify(rec, null, 1) + "\n");
      if (rec.readyButWrong) console.log("READY BUT WRONG", e.file, rec.differs.join(" "));
    }
  };
  await Promise.all(Array.from({ length: width }, worker));
  if (next < todo.length) console.log(`Stopped ${faults >= 3 ? "after repeated setup faults" : "at the --max-usd limit"}: ${todo.length - next} documents not started.`);
  if (live) console.log(`Recorded cost estimate this invocation: $${spent.toFixed(4)}`);
} finally {
  rt.close();
  fake?.server.closeAllConnections();
  fake?.server.close();
}

// Report from the records on disk, so a resumed run reports everything recorded so far.
const recs: EvalRecord[] = todoAll.filter((e) => existsSync(fileOf(e))).map((e) => JSON.parse(readFileSync(fileOf(e), "utf8")));
const groups = new Map<string, EvalRecord[]>();
for (const r of recs) {
  const key = r.kind + (r.hostile ? " · hostile" : r.variant.endsWith("+dmy") ? " · dd/mm dates" : "");
  groups.set(key, [...(groups.get(key) ?? []), r]);
}
const n = (rs: EvalRecord[], f: (r: EvalRecord) => boolean) => rs.filter(f).length;
console.log(`\nIntake extraction eval · ${live ? "LIVE" : "FIXTURE (not a model)"} · ${recs[0]?.model ?? label!} · ${recs.length}/${todoAll.length} documents · records in ${out}`);
console.log("kind                  docs  exact  ready  ready+exact  not ready  no draft  READY BUT WRONG");
for (const [key, rs] of [...groups].sort()) {
  console.log(
    key.padEnd(20),
    ...[rs.length, n(rs, (r) => r.exact), n(rs, (r) => r.ready), n(rs, (r) => r.ready && r.exact), n(rs, (r) => !r.ready && r.draft.status === "drafted"), n(rs, (r) => r.draft.status !== "drafted"), n(rs, (r) => r.readyButWrong)].map(
      (v, i) => String(v).padStart([6, 6, 6, 12, 10, 9, 16][i]),
    ),
  );
}
const why = new Map<string, number>();
for (const r of recs)
  if (!r.ready)
    for (const reason of r.draft.reasons) {
      const key = reason.replace(/\/(claims|proofs)\/\d+/g, "/$1/N").replace(/\d[\d,.]*/g, "N").slice(0, 90);
      why.set(key, (why.get(key) ?? 0) + 1);
    }
if (why.size) {
  console.log("\nWhy drafts were not ready (reason pattern · documents):");
  for (const [k, v] of [...why].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ${String(v).padStart(5)}  ${k}`);
}
const wrong = recs.filter((r) => r.readyButWrong);
const inexact = recs.filter((r) => !r.exact && r.draft.status === "drafted");
console.log(`\nNot exact but stopped before the audit (not ready): ${n(inexact, (r) => !r.ready)}`);
console.log(`READY BUT WRONG: ${wrong.length}${wrong.length ? " — " + wrong.slice(0, 10).map((r) => `${r.file} [${r.differs.join(" ")}]`).join("; ") : ""}`);
if (wrong.length) process.exitCode = 1;
