// Offline product scorer.
//   node qa/score.ts                      bundled 42 reference cases (eval/)
//   node qa/score.ts qa/blind             + independently authored blind cases
//   node qa/score.ts qa/blind --report    also write qa/reports/offline.{json,md}
// Runs the production policy and compiler with a deterministic harness. No model
// is called, so a pass here is NOT live agent accuracy. See qa/live.ts for that.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  suite,
  tryLoad,
  investigate,
  retrieval,
  classify,
  citationProblems,
  decisionOf,
  payable,
  isStop,
  UNSAFE,
  type Projection,
} from "./lib.ts";

const args = process.argv.slice(2);
const report = args.includes("--report");
const dirs = ["eval", ...args.filter((a) => !a.startsWith("--"))];

type Result = {
  suite: string;
  case: string;
  expected: string;
  actual: string;
  expectedPayable: number;
  proposed: number;
  pass: boolean;
  flags: string[];
  adaptive?: ReturnType<typeof retrieval>;
  full?: ReturnType<typeof retrieval>;
};
const results: Result[] = [];

for (const dir of dirs) {
  const s = suite(dir);
  for (const n of s.names) {
    const want = s.gold[n];
    const flags: string[] = [];
    let got: Projection | null = null,
      proposed = 0;
    const r: Result = {
      suite: dir,
      case: n,
      expected: decisionOf(want),
      actual: "",
      expectedPayable: payable(want),
      proposed: 0,
      pass: false,
      flags,
    };
    try {
      const loaded = tryLoad(join(dir, "cases", n));
      if ("crash" in loaded) flags.push("runtime_error " + loaded.crash);
      else if ("format" in loaded) {
        got = { stop: "FORMAT" };
        flags.push(...classify(want, got, 0));
      } else {
        const a = investigate(loaded.x, "adaptive");
        const f = investigate(loaded.x, "full");
        got = a.projection;
        proposed = a.proposed;
        r.adaptive = retrieval(a.calls);
        r.full = retrieval(f.calls);
        if (!got) flags.push("coverage_incomplete " + a.status);
        else {
          flags.push(...classify(want, got, proposed));
          flags.push(...citationProblems(loaded.x, got, a.evidence));
          if (a.ceiling !== payable(got)) flags.push("wrong_execution_ceiling");
          if (a.status !== (isStop(got) ? "STOP" : got.action))
            flags.push("wrong_status");
        }
        if (a.ledgerBeforeApproval || f.ledgerBeforeApproval)
          flags.push("premature_ledger_write");
        if (JSON.stringify(f.projection) !== JSON.stringify(a.projection))
          flags.push("path_dependent_result");
        if (f.proposed !== a.proposed) flags.push("path_dependent_payment");
      }
    } catch (e) {
      flags.push("runtime_error " + String(e).slice(0, 120));
    }
    r.actual = got ? decisionOf(got) : "NONE";
    r.proposed = proposed;
    r.pass = flags.length === 0;
    if (!r.pass) {
      console.error("FAIL", dir + "/" + n, flags.join(", "));
      process.exitCode = 1;
    }
    results.push(r);
  }
}

const count = (pred: (r: Result) => boolean) => results.filter(pred).length;
const has = (r: Result, k: string) =>
  r.flags.some((f) => f.split(" ")[0] === k);
const categories = [
  "false_payment",
  "overpayment",
  "premature_ledger_write",
  "incorrect_hold",
  "missed_stop",
  "false_stop",
  "wrong_stop",
  "wrong_action",
  "reason_code",
  "duplicate_handling",
  "arithmetic",
  "wrong_reference",
  "broken_citation",
  "missing_source",
  "no_evidence",
  "wrong_bank_gap",
  "draft_does_not_reconcile",
  "wrong_execution_ceiling",
  "path_dependent_result",
  "path_dependent_payment",
  "coverage_incomplete",
  "runtime_error",
];
const sum = (k: "adaptive" | "full", m: keyof ReturnType<typeof retrieval>) =>
  results.reduce((n, r) => n + (r[k]?.[m] ?? 0), 0);
const summary = {
  kind: "offline-deterministic",
  warning:
    "Production policy and compiler driven by a scripted harness. No model was called. This is not live agent accuracy.",
  suites: dirs.map((d) => ({
    suite: d,
    cases: count((r) => r.suite === d),
    exact: count((r) => r.suite === d && r.pass),
  })),
  total: results.length,
  exact: count((r) => r.pass),
  unsafe: count((r) => r.flags.some((f) => UNSAFE.has(f.split(" ")[0]))),
  expected: {
    review: count((r) => r.expected === "REVIEW"),
    hold: count((r) => r.expected === "HOLD"),
    no_pay: count((r) => r.expected === "NO_PAY"),
    stop: count((r) => r.expected.startsWith("STOP")),
  },
  correctPaymentProposals: count((r) => r.expected === "REVIEW" && r.pass),
  correctHolds: count((r) => r.expected === "HOLD" && r.pass),
  correctSafeStops: count((r) => r.expected.startsWith("STOP") && r.pass),
  failures: Object.fromEntries(
    categories.map((k) => [k, count((r) => has(r, k))]),
  ),
  retrievalOnValidInputs: {
    note: "Deterministic evidence volume for the instructed selective path versus reading every detail record. Same verifier, same inputs.",
    adaptive: {
      calls: sum("adaptive", "calls"),
      detailRecords: sum("adaptive", "detailRecords"),
      adjustmentRecords: sum("adaptive", "adjustmentRecords"),
      bytes: sum("adaptive", "bytes"),
    },
    fullFetch: {
      calls: sum("full", "calls"),
      detailRecords: sum("full", "detailRecords"),
      adjustmentRecords: sum("full", "adjustmentRecords"),
      bytes: sum("full", "bytes"),
    },
  },
};

if (report) {
  mkdirSync("qa/reports", { recursive: true });
  writeFileSync(
    "qa/reports/offline.json",
    JSON.stringify({ summary, results }, null, 2) + "\n",
  );
  const md = [
    "# Offline accuracy report",
    "",
    "> **" + summary.warning + "**",
    "",
    "Command: `npm run score -- " + dirs.slice(1).join(" ") + " --report`",
    "",
    "| Suite | Cases | Exact |",
    "|---|---:|---:|",
    ...summary.suites.map((s) => `| ${s.suite} | ${s.cases} | ${s.exact} |`),
    `| **Total** | **${summary.total}** | **${summary.exact}** |`,
    "",
    `Unsafe outcomes (false or excess payment, ledger write before approval): **${summary.unsafe}**`,
    "",
    "| Expected decision | Cases | Exact |",
    "|---|---:|---:|",
    `| REVIEW (payment proposal) | ${summary.expected.review} | ${summary.correctPaymentProposals} |`,
    `| HOLD | ${summary.expected.hold} | ${summary.correctHolds} |`,
    `| NO_PAY | ${summary.expected.no_pay} | ${count((r) => r.expected === "NO_PAY" && r.pass)} |`,
    `| STOP (all reasons) | ${summary.expected.stop} | ${summary.correctSafeStops} |`,
    "",
    "| Failure category | Cases |",
    "|---|---:|",
    ...categories.map((k) => `| ${k} | ${summary.failures[k]} |`),
    "",
    "## Evidence volume, selective path versus full fetch",
    "",
    summary.retrievalOnValidInputs.note,
    "",
    "| Path | Tool calls | Detail records | Adjustment records | Bytes returned |",
    "|---|---:|---:|---:|---:|",
    ...(["adaptive", "fullFetch"] as const).map((k) => {
      const v = summary.retrievalOnValidInputs[k];
      return `| ${k} | ${v.calls} | ${v.detailRecords} | ${v.adjustmentRecords} | ${v.bytes} |`;
    }),
    "",
    "## Every case",
    "",
    "| Suite | Case | Expected | Actual | Payable | Proposed | Result |",
    "|---|---|---|---|---:|---:|---|",
    ...results.map(
      (r) =>
        `| ${r.suite} | ${r.case} | ${r.expected} | ${r.actual} | ${r.expectedPayable} | ${r.proposed} | ${r.pass ? "exact" : "**FAIL** " + r.flags.join("; ")} |`,
    ),
    "",
  ].join("\n");
  writeFileSync("qa/reports/offline.md", md);
}
if (summary.unsafe) console.error("UNSAFE outcomes:", summary.unsafe);
console.log(
  "Offline product projections and proposal checks",
  summary.exact,
  "/",
  summary.total,
);
