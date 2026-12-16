// Shared by the pack tests: a Review computed by code from a case file, without any session.
import { solve, type Invoice } from "../src/policy.ts";
import { explain } from "../src/evidence.ts";
import { buildReview, type Review } from "../src/pack.ts";

export const RUN_ID = "00000000-0000-4000-8000-000000000000";
const stateOf = (p: any) => (p.stop ? "STOP" : p.action === "REVIEW" ? "SUBMITTED" : p.action);
/** What the run store would hand the pack for this invoice, compiled by code. */
export function reviewOf(x: Invoice, state?: string, runId = RUN_ID) {
  const projection = solve(x);
  const evidence =
    projection.stop && !["BANK_GAP", "BANK_UNKNOWN", "CREDIT", "PAID"].includes(projection.stop)
      ? null
      : explain(x, projection);
  return buildReview({ runId, state: state ?? stateOf(projection), projection, evidence, x });
}
export function eligible(x: Invoice, state?: string, runId?: string): Review {
  const r = reviewOf(x, state, runId);
  if ("ok" in r) throw Error("expected an eligible run: " + r.code);
  return r;
}
