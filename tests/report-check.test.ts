// The model's written report is scored against code (qa/report-check.ts): the outcome word,
// every projection total, no money figure that no tool showed, and the payment outcome.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkReport, figuresOf } from "../qa/report-check.ts";
import { recordedRun, type RecordedRun } from "../qa/live.ts";

const input = JSON.parse(readFileSync("eval/cases/02-mixed.json", "utf8"));
const projection = {
  rows: {
    A: ["FULL", 50000, 5000, 0],
    B: ["REVERSED", 0, 0, 0],
    C: ["EARLY", 0, 0, 0],
    D: ["PARTIAL", 25000, 2500, 0],
    E: ["PENDING", 0, 0, 0],
  },
  gross: 15000,
  earned: 7500,
  net_bill: 15000,
  due: 7500,
  dispute: 7500,
  action: "REVIEW",
};
const receipt = {
  id: "b716417b-3b83-4dab-aba8-9b9c8b40d25d",
  amount: 7500,
  destination: "MOCK_4821",
};
const good = `**Decision: REVIEW.** Approved and paid: 7,500 to MOCK_4821.
gross: 15000 · earned: 7500 · net_bill: 15000 · due: 7500 · dispute: 7500
Ref B: REVERSED, 3000 questioned, /proofs/1. Ref D: PARTIAL, 1500 questioned, /proofs/3.
Bank control: "95000 − 95000 = 0" (/bank_net)
Payment outcome: Approved. Receipt ${receipt.id}, amount 7500, posted 2026-12-16T03:21:08.900Z.`;

const rec = (
  report: string | null,
  state = "SUBMITTED",
  ledger = [receipt],
): RecordedRun =>
  recordedRun.parse({
    schema: "agentbill.recorded-run.v1",
    suite: "eval",
    case: "02-mixed.json",
    inputSha256: "x",
    mode: "live",
    lane: "adaptive",
    model: "anthropic/claude-haiku-5-5",
    promptVersion: "ede05bafbd58",
    sessionId: "s",
    turnId: "t",
    operatorInterventions: 0,
    approvalRequests: 1,
    requestedAmount: 7500,
    decision: state === "DENIED" ? "deny" : "allow",
    decisionSource: "scripted",
    snapshot: {
      id: "s",
      invoice: "INV",
      mode: "live",
      state,
      sessionUrl: null,
      projection,
      credited: 0,
      paid: 0,
      ceiling: 0,
      // compile_review evidence, as a real run carries it: the questioned fees.
      evidence: { questioned: { B: 3000, D: 1500 } },
      tools: [],
      receipt: ledger[0] ?? null,
      error: null,
    },
    rejected: null,
    ledger,
    timing: null,
    usage: null,
    cost: null,
    report,
    notes: "",
  });

test("report figures: Indian and Western grouping, paths, dates and identifiers skipped", () => {
  assert.deepEqual(
    figuresOf(
      "₹1,50,000 and 150,000 and 7500 at /claims/0 on 2026-12-01 for A-1001, MOCK_4821, 18%",
    ),
    [150000, 150000, 7500],
  );
});

test("digits inside run and receipt IDs are not money", () => {
  assert.deepEqual(
    figuresOf(
      "Receipt 776a1fb8-7e43-4186-b654-66af14ffd2e4, amount 3500, run 7be4c2fc-0858-4bcd-8262-0505fe4f08fa.",
    ),
    [3500],
  );
});

test("a denial may be stated as no money moved or no payment made", () => {
  const denied = good
    .replace(/Approved and paid[^\n]*/, "Denied.")
    .replace(
      /Payment outcome:[^\n]*/,
      "Payment outcome: denied by the controller. No payment was made.",
    );
  assert.deepEqual(checkReport(rec(denied, "DENIED", []), input), []);
});

test("a faithful report has no flag", () => {
  assert.deepEqual(checkReport(rec(good), input), []);
});

test("a figure no tool showed is flagged, so is a wrong total", () => {
  assert.deepEqual(checkReport(rec(good + "\nExposure 123,457."), input), [
    "figure_not_from_tools:123457",
  ]);
  const wrong = checkReport(rec(good.replace("due: 7500", "due: 7600")), input);
  assert.ok(wrong.includes("figure_not_from_tools:7600"));
});

test("the outcome word must be compile_review's, verbatim", () => {
  assert.deepEqual(checkReport(rec(good.replace("REVIEW", "Review")), input), [
    "status_word_missing",
  ]);
});

test("the payment outcome must match the ledger", () => {
  assert.deepEqual(checkReport(rec(good.replace(receipt.id, "")), input), [
    "receipt_not_cited",
  ]);
  const denied = good
    .replace(/Approved and paid[^\n]*/, "Denied.")
    .replace(/Payment outcome:[^\n]*/, "Payment outcome: denied.");
  assert.deepEqual(checkReport(rec(denied, "DENIED", []), input), [
    "denial_not_stated",
  ]);
  assert.deepEqual(
    checkReport(rec(denied + " No money moved.", "DENIED", []), input),
    [],
  );
});

test("a run recorded without its report is never counted as a pass", () => {
  assert.deepEqual(checkReport(rec(null), input), ["report_missing"]);
});
