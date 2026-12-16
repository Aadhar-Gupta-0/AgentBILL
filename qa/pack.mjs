// Pack a directory of recorded runs into one .jsonl.gz archive: one record per line, in
// file name order. qa/live.ts reads the archive the same way it reads the directory.
//   node qa/pack.mjs <record dir> <archive.jsonl.gz>
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const [from, to] = process.argv.slice(2);
if (!from || !to?.endsWith(".jsonl.gz"))
  throw Error("Usage: node qa/pack.mjs <record dir> <archive.jsonl.gz>");
const files = readdirSync(from)
  .filter((n) => n.endsWith(".json"))
  .sort();
const body = files
  .map((f) => JSON.stringify(JSON.parse(readFileSync(join(from, f), "utf8"))))
  .join("\n");
const gz = gzipSync(body + "\n", { level: 9 });
writeFileSync(to, gz);
console.log(
  `packed ${files.length} records, ${(gz.length / 1e6).toFixed(2)} MB -> ${to}`,
);
