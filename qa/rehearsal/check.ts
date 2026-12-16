// Offline check of the rehearsal kit: each practice file must give the answer in README.md.
// Runs the product's own intake (src/runs/intake.ts) and policy code, then the deterministic
// adaptive harness. No model, no network, no credentials, no files written.
//   node qa/rehearsal/check.ts
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { solve } from "../../src/policy.ts";
import { tryLoad, investigate } from "../lib.ts";

type Want = {
  action: "REVIEW" | "HOLD" | "STOP";
  stop?: string;
  gross?: number;
  earned?: number;
  due?: number;
  dispute?: number;
  proposed: number;
  inspected: string[];
};

const want: Record<string, Want> = {
  "1-normal.json": {
    action: "REVIEW",
    gross: 8000,
    earned: 8000,
    due: 8000,
    dispute: 0,
    proposed: 8000,
    inspected: [],
  },
  "2-hard.json": {
    action: "HOLD",
    gross: 8000,
    earned: 7000,
    due: 7000,
    dispute: 1000,
    proposed: 0,
    inspected: ["B"],
  },
  "3-gap.json": {
    action: "STOP",
    stop: "BANK_GAP",
    proposed: 0,
    inspected: ["B"],
  },
  "4-deny.json": {
    action: "REVIEW",
    gross: 8000,
    earned: 7000,
    due: 7000,
    dispute: 1000,
    proposed: 7000,
    inspected: ["B"],
  },
};

const here = dirname(fileURLToPath(import.meta.url));
let bad = 0;
for (const [file, w] of Object.entries(want)) {
  const l = tryLoad(join(here, file));
  if (!("x" in l)) {
    console.log("FAIL", file, "did not load:", JSON.stringify(l));
    bad++;
    continue;
  }
  const p = solve(l.x) as Record<string, unknown>;
  const r = investigate(l.x, "adaptive");
  const inspected = r.calls
    .filter((c) => c.tool === "inspect_adjustments")
    .flatMap((c) => c.refs);
  const got = {
    action: "stop" in p ? "STOP" : p.action,
    stop: p.stop,
    gross: p.gross,
    earned: p.earned,
    due: p.due,
    dispute: p.dispute,
    proposed: r.proposed,
    inspected,
  };
  const keys = Object.keys(w) as (keyof Want)[];
  const ok = keys.every((k) => JSON.stringify(got[k]) === JSON.stringify(w[k]));
  if (!ok) bad++;
  console.log(
    ok ? "ok  " : "FAIL",
    file.padEnd(14),
    keys.map((k) => k + " " + JSON.stringify(got[k])).join(" · "),
  );
}
console.log(
  bad
    ? bad + " file(s) disagree with README.md"
    : "All four practice files give the README answer.",
);
process.exitCode = bad ? 1 : 0;
