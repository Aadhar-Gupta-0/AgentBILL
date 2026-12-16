// Document intake from the command line.
//   npm run intake -- <file> [--fixture] [--out draft.json] [--accept-unverified] [--draft record.json]
// Prints the draft summary (field table with statuses, validation result). The candidate JSON
// is written to --out only when the draft is ready, or when --accept-unverified says a person
// accepts every unverified field, leftover figure and omitted row. A draft the product loader
// rejects is never written. --draft saves the whole draft record (no key in it).
// --fixture uses the scripted protocol provider: wiring only, not a model.
// Live mode reads MODEL_PROVIDER, MODEL_BASE_URL, MODEL_ID, MODEL_API_KEY and MODEL_PARAMS.
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { runtime } from "../runtime.ts";
import { effectiveParams, type ModelConfig } from "../forge.ts";
import { confirm, draftFrom, summarise } from "./draft.ts";
import { modelFromEnv } from "./env.ts";
import { LIMITS, toText } from "./totext.ts";

const argv = process.argv.slice(2);
const flag = (name: string) => {
  const i = argv.indexOf(name);
  if (i >= 0) argv.splice(i, 1);
  return i >= 0;
};
const opt = (name: string) => {
  const i = argv.indexOf(name);
  return i < 0 ? undefined : argv.splice(i, 2)[1];
};
const fixture = flag("--fixture"),
  acceptUnverified = flag("--accept-unverified"),
  organizerCredits = flag("--organizer-credits");
const out = opt("--out"),
  record = opt("--draft");
const file = argv.find((a) => !a.startsWith("--"));
if (!file) {
  console.error("Usage: npm run intake -- <file> [--fixture] [--out draft.json] [--accept-unverified] [--draft record.json]");
  process.exit(1);
}
let bytes: Buffer;
try {
  bytes = readFileSync(file);
} catch (err) {
  console.error("INPUT: cannot read", file, "-", (err as Error).message);
  process.exit(1);
}
if (bytes.length > LIMITS.maxBytes) {
  console.error(`REFUSED TOO_LARGE: the file is ${bytes.length} bytes; the limit is ${LIMITS.maxBytes}. No session started.`);
  process.exit(1);
}
// Refuse what cannot be read before anything is started: no runtime, no session, no model.
const read = await toText(bytes, basename(file));
if (!read.ok) {
  console.error(`REFUSED ${read.code}: ${read.reason} No session was started.`);
  process.exit(1);
}
let live: { model: ModelConfig; label: string } | undefined;
if (!fixture)
  try {
    live = modelFromEnv(process.env, { organizerCredits });
  } catch (err) {
    console.error("CONFIG:", (err as Error).message);
    process.exit(1);
  }
console.log(
  fixture
    ? "MODE: FIXTURE · scripted protocol provider · not an AI model · not a judged result"
    : `MODE: LIVE · model ${live!.label} via TrueForge · params ${JSON.stringify(effectiveParams(live!.model.params))} · no fixture fallback`,
);
const rt = await runtime(fixture);
const fake = fixture ? await (await import("../../tests/intake-provider.ts")).intakeProvider() : undefined;
try {
  const model: ModelConfig = fake ? { url: fake.url, id: "fixture", key: "fixture" } : live!.model;
  const draft = await draftFrom(rt.client, model, bytes, basename(file), { baseUrl: rt.baseUrl, log: (l) => console.log(l) });
  console.log(summarise(draft));
  if (record) {
    writeFileSync(record, JSON.stringify(draft, null, 2) + "\n");
    console.log("Draft record", record);
  }
  if (draft.status !== "drafted") process.exitCode = 1;
  else {
    const done = confirm(draft, [], { acceptUnverified });
    if (!done.ok) {
      console.log(`${out ? "Not written" : "Not confirmable"}: ${done.detail}${acceptUnverified ? "" : " Review it, then pass --accept-unverified or correct the source."}`);
      process.exitCode = 2;
    } else if (out) {
      writeFileSync(out, done.bytes);
      console.log(
        `Wrote ${out} (sha256 ${done.sha256.slice(0, 12)})${done.accepted.length ? ` · accepted without grounding: ${done.accepted.map((a) => a.pointer).join(", ")}` : ""}${done.acceptedLeftover.length ? ` · ${done.acceptedLeftover.length} leftover figure(s) accepted` : ""}${done.acceptedOmitted.length ? ` · ${done.acceptedOmitted.length} omitted row(s) accepted` : ""}${done.acceptedUnfinished ? ` · session ended ${done.acceptedUnfinished}, accepted` : ""}. Audit it with: npm start -- ${out}`,
      );
    } else console.log("Confirmable. Pass --out <file.json> to write the invoice JSON for the audit.");
  }
} finally {
  rt.close();
  fake?.server.closeAllConnections();
  fake?.server.close();
}
