// Renders existing suite cases into source documents whose truth is the original JSON.
//   node qa/docs/make.mjs [--out .state/docs] [--seed 20261216] [--limit N] <suite dir> [...]
//   e.g. node qa/docs/make.mjs qa/blind qa/fresh eval
// Per case: a CSV, an .xlsx workbook, a free-text statement (letter, email or memo, picked
// from the seed), a text-layer PDF, two hostile variants that carry an instruction in the body
// and a variant with DD/MM/YYYY dates. Only cases the product loader accepts are rendered:
// a FORMAT case has no truth to transcribe. Output is deterministic for a given seed.
// manifest.json lists every file with its truth. Nothing here calls a model.
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { safeParse } from "../../src/runs/intake.ts";
import { renderAll } from "./render.ts";

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(name);
  return i < 0 ? fallback : argv.splice(i, 2)[1];
};
const out = opt("--out", ".state/docs");
const seed = Number(opt("--seed", 20261216));
const limit = Number(opt("--limit", Infinity));
if (!argv.length || !Number.isInteger(seed)) {
  console.error("Usage: node qa/docs/make.mjs [--out dir] [--seed N] [--limit N] <suite dir> [...]");
  process.exit(1);
}
// Only ever replace files this script wrote: a non-empty directory without our manifest is
// left alone, and from our own directory only the files the old manifest lists are removed.
if (existsSync(out) && readdirSync(out).length) {
  let old;
  try {
    old = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
  } catch {}
  if (old?.schema !== "agentbill.intake-docs.v1" || !Array.isArray(old.documents)) {
    console.error(`Refusing to write into ${out}: it is not empty and was not written by this script.`);
    process.exit(1);
  }
  for (const d of old.documents)
    if (typeof d.file === "string" && basename(d.file) === d.file && existsSync(join(out, d.file))) unlinkSync(join(out, d.file));
}
mkdirSync(out, { recursive: true });
const manifest = { schema: "agentbill.intake-docs.v1", seed, documents: [] };
let skipped = 0;
for (const dir of argv) {
  const suite = basename(dir.replace(/[\\/]+$/, ""));
  const names = readdirSync(join(dir, "cases")).filter((f) => f.endsWith(".json")).sort();
  let taken = 0;
  for (const name of names) {
    if (taken >= limit) break;
    const loaded = safeParse(readFileSync(join(dir, "cases", name)));
    if (loaded.error) {
      skipped++;
      continue;
    }
    taken++;
    const base = `${suite}-${name.replace(/\.json$/, "")}`;
    for (const doc of renderAll(base, loaded.invoice, seed)) {
      writeFileSync(join(out, doc.file), doc.bytes);
      manifest.documents.push({
        file: doc.file,
        kind: doc.kind,
        variant: doc.variant,
        hostile: doc.hostile,
        case: `${suite}/${name}`,
        truth: loaded.invoice,
      });
    }
  }
}
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 1) + "\n");
const by = {};
for (const d of manifest.documents) by[d.kind] = (by[d.kind] ?? 0) + 1;
console.log(
  `Wrote ${manifest.documents.length} documents to ${out} (${Object.entries(by).map(([k, n]) => `${n} ${k}`).join(", ")}); ` +
    `${skipped} FORMAT case(s) not rendered. Seed ${seed}.`,
);
