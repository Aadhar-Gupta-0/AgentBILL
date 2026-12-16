// Read-only analysis for AgentBill. Run from the repository root with Node 24.
// No packages, model calls, credentials or file writes required.
import { readFileSync as read, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { strict as assert } from "node:assert";
const dir = "qa/live/runs/";
const sonnet = readdirSync(dir)
  .filter((p) => p.endsWith(".json"))
  .map((p) => JSON.parse(read(dir + p)));
const xl = gunzipSync(read("qa/live/xl-haiku-5-5.jsonl.gz"))
  .toString()
  .trim()
  .split(/\r?\n/)
  .map((l) => JSON.parse(l));
function evaluate(rows) {
  const ids = new Set(),
    states = {};
  let n = 0,
    requested = 0,
    all = 0,
    matched = 0,
    skipCases = 0,
    verified = 0,
    redo = 0;
  for (const r of rows) {
    assert(r.mode === "live" && r.lane === "adaptive");
    const state = r.snapshot?.state ?? "PREFLIGHT";
    states[state] = (states[state] || 0) + 1;
    if (
      !r.sessionId ||
      !["DENIED", "HOLD", "NO_PAY", "SUBMITTED"].includes(state)
    )
      continue;
    assert(!ids.has(r.sessionId));
    ids.add(r.sessionId);
    assert(["eval", "qa/blind", "qa/fresh", "qa/stress-xl"].includes(r.suite));
    assert.match(r.case, /^[a-zA-Z0-9_.-]+\.json$/);
    const buf = read(r.suite + "/cases/" + r.case);
    const hash = (x) => createHash("sha256").update(x).digest("hex");
    if (hash(buf) !== r.inputSha256) {
      assert.equal(
        hash(buf.toString().replaceAll("\r\n", "\n")),
        r.inputSha256,
      );
      redo++;
    }
    verified++;
    const x = JSON.parse(buf);
    const refs = new Set(x.claims.map((l) => l.ref));
    const flagged = new Set(
      x.proofs
        .filter((p) => refs.has(p.ref) && (p.pending || p.reversed))
        .map((p) => p.ref),
    );
    const got = r.snapshot.tools
      .filter((t) => t.tool === "inspect_adjustments")
      .flatMap((t) => t.refs);
    n++;
    all += refs.size;
    requested += got.length;
    if (got.length < refs.size) skipCases++;
    if (
      got.length === flagged.size &&
      new Set(got).size === flagged.size &&
      got.every((v) => flagged.has(v))
    )
      matched++;
  }
  console.log({
    source: rows[0].model,
    records: rows.length,
    states,
    included: n,
    verifiedInputs: verified,
    normalizedLineEndings: redo,
    exactAdjustmentSelection: matched,
    fullReadReferenceCount: all,
    observedAdjustmentReferences: requested,
    fewerReadsOn: skipCases,
    reductionPercent: ((1 - requested / all) * 100).toFixed(2),
  });
}
evaluate(sonnet);
evaluate(xl);
console.log(
  "Scope: recorded first attempts with a computed decision. Excludes stops, preflight rejects and incomplete sessions. Compares requested adjustment references with one detail read per distinct claimed reference. Does not measure savings in model cost, time or tool calls.",
);
