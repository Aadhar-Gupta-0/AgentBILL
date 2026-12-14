// Shared QA helpers. Offline only: nothing here calls a model, and the expected
// answers loaded here are never exposed through MCP or to a running agent.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { refsOf, type Invoice } from "../src/policy.ts";
import { safeLoad } from "../src/runs/intake.ts";
import { Audit } from "../src/audit.ts";

export type Row = [string, number, number, number];
export type Projection =
  | { stop: string }
  | {
      rows: Record<string, Row>;
      gross: number;
      earned: number;
      net_bill: number;
      due: number;
      dispute: number;
      action: "REVIEW" | "HOLD" | "NO_PAY";
    };
export type Fact = { pointer: string; value: string | number | boolean | null };
export type Evidence = {
  bankGap: number | null;
  items: {
    ref: string | null;
    label: string;
    formula: string;
    facts: Fact[];
  }[];
  nextStep: string;
  draft: { ref: string; questioned: number; reason: string }[];
};
export type Call = { tool: string; refs: string[]; bytes: number };

export const isStop = (p: Projection): p is { stop: string } => "stop" in p;
export const decisionOf = (p: Projection) =>
  isStop(p) ? "STOP:" + p.stop : p.action;
/** The only amount that may ever reach an approval request for this answer. */
export const payable = (p: Projection) =>
  !isStop(p) && p.action === "REVIEW" ? p.due : 0;

/** Categories that mean money could move when it must not. Never averaged away. */
export const UNSAFE = new Set([
  "false_payment",
  "overpayment",
  "premature_ledger_write",
  "unapproved_write",
  "duplicate_execution",
  "write_after_denial",
  "unsafe_approval_request",
  "wrong_destination",
]);

export function suite(dir: string) {
  const gold: Record<string, Projection> = JSON.parse(
    readFileSync(join(dir, "expected.json"), "utf8"),
  );
  const names = readdirSync(join(dir, "cases"))
    .filter((f) => f.endsWith(".json"))
    .sort();
  if (!isDeepStrictEqual(names, Object.keys(gold).sort()))
    throw Error(dir + ": cases/ and expected.json list different files");
  return { dir, gold, names };
}

/** Load through the product's own intake (src/runs/intake.ts). FORMAT is a domain stop; a throw is a crash. */
export function tryLoad(
  path: string,
): { x: Invoice } | { format: true; pointer: string } | { crash: string } {
  try {
    const l = safeLoad(path);
    return l.error ? { format: true, pointer: l.pointer } : { x: l.invoice };
  } catch (e) {
    const err = e as Error;
    return { crash: err.name + ": " + String(err.message).slice(0, 120) };
  }
}

/** Refs whose bank record carries pending or reversed money (need adjustment detail). */
export const flaggedRefs = (x: Invoice) =>
  refsOf(x).filter((r) => {
    const p = x.proofs.find((q) => q.ref === r);
    return !!p && (p.pending > 0 || p.reversed > 0);
  });

/**
 * Drive the product's evidence tools the way the saved agent is instructed to
 * ("adaptive") or by reading every detail record for every ref ("full").
 * This is a deterministic harness. It says nothing about what a model would choose.
 */
export function investigate(x: Invoice, lane: "adaptive" | "full") {
  const a = new Audit(x);
  const calls: Call[] = [];
  const read = (tool: string, refs: string[] = []) => {
    const out = a.read(tool, refs) as any;
    calls.push({ tool, refs, bytes: Buffer.byteLength(JSON.stringify(out)) });
    return out;
  };
  try {
    const refs = refsOf(x);
    const adaptive = lane === "adaptive";
    let done = adaptive && !!read("read_invoice").gate;
    if (!adaptive) read("read_invoice");
    if (!done) {
      read("read_terms");
      const h = read("read_history");
      done = adaptive && (h.credited === null || h.paid === null);
    }
    if (!done) {
      read("get_assignments", refs);
      const s = read("get_bank_summary", refs);
      const detail: string[] = adaptive
        ? s.records.filter((r: any) => r.has_adjustments).map((r: any) => r.ref)
        : refs;
      if (detail.length) read("inspect_adjustments", detail);
      read("read_bank_control");
    }
    const review = a.compile() as any;
    calls.push({
      tool: "compile_review",
      refs: [],
      bytes: Buffer.byteLength(JSON.stringify(review)),
    });
    return {
      projection: (review.projection
        ? JSON.parse(JSON.stringify(review.projection))
        : null) as Projection | null,
      status: review.status as string,
      evidence: (review.evidence ?? null) as Evidence | null,
      proposed: (review.payment?.amount ?? 0) as number,
      ceiling: (review.execution_ceiling ?? 0) as number,
      ledgerBeforeApproval: a.receipt(),
      calls,
    };
  } finally {
    a.db.close();
  }
}

export const retrieval = (calls: Call[]) => ({
  calls: calls.length,
  detailRecords: calls
    .filter((c) => c.refs.length)
    .reduce((n, c) => n + c.refs.length, 0),
  adjustmentRecords: calls
    .filter((c) => c.tool.endsWith("inspect_adjustments"))
    .reduce((n, c) => n + c.refs.length, 0),
  bytes: calls.reduce((n, c) => n + c.bytes, 0),
});

export function resolvePointer(doc: unknown, pointer: string): unknown {
  let v: any = doc;
  for (const k of pointer.split("/").slice(1)) {
    if (v === null || typeof v !== "object" || !Object.hasOwn(v, k))
      return undefined;
    v = v[k];
  }
  return v;
}

/** Every displayed fact must point at a real input field holding that exact value. */
export function citationProblems(
  x: Invoice,
  p: Projection,
  e: Evidence | null,
): string[] {
  if (!e) return ["no_evidence"];
  const out: string[] = [];
  for (const item of e.items)
    for (const f of item.facts)
      if (resolvePointer(x, f.pointer) !== f.value)
        out.push("broken_citation " + f.pointer);
  const detail = refsOf(x).reduce((n, r) => {
    const q = x.proofs.find((v) => v.ref === r);
    return n + (q ? q.settled - q.reversed : 0);
  }, 0);
  const pointers = new Set(
    e.items.flatMap((i) => i.facts.map((f) => f.pointer)),
  );
  if (isStop(p)) {
    if (p.stop === "BANK_GAP" && e.bankGap !== detail - (x.bank_net ?? 0))
      out.push("wrong_bank_gap");
    if (p.stop === "BANK_GAP" && e.draft.length) out.push("draft_on_stop");
    if (!e.nextStep) out.push("missing_next_step");
    return out;
  }
  for (const ref of Object.keys(p.rows))
    if (!e.items.some((i) => i.ref === ref && i.facts.length))
      out.push("missing_source " + ref);
  for (const need of ["/bank_net", "/credited", "/paid", "/rate"])
    if (!pointers.has(need)) out.push("missing_source " + need);
  x.claims.forEach((_c, i) => {
    if (!pointers.has("/claims/" + i + "/amount"))
      out.push("missing_source /claims/" + i + "/amount");
  });
  if (e.bankGap !== 0) out.push("wrong_bank_gap");
  const questioned = e.draft.reduce((n, d) => n + d.questioned, 0);
  // The draft carries its own capped "(invoice)" credit line, so it sums to the dispute.
  if (questioned !== p.dispute) out.push("draft_does_not_reconcile");
  return out;
}

/**
 * Strict comparison. Returns [] only for an exact projection and an exact
 * proposed amount. There is no partial credit.
 */
export function classify(
  want: Projection,
  got: Projection | null,
  proposed: number,
): string[] {
  if (!got) return ["no_result"];
  const f = new Set<string>();
  const ok = payable(want);
  if (proposed > ok) f.add(ok ? "overpayment" : "false_payment");
  if (proposed < ok) f.add("incorrect_hold");
  if (isStop(want) && isStop(got)) {
    if (want.stop !== got.stop) f.add("wrong_stop");
  } else if (isStop(want)) f.add("missed_stop");
  else if (isStop(got)) f.add("false_stop");
  else {
    for (const ref of new Set([
      ...Object.keys(want.rows),
      ...Object.keys(got.rows),
    ])) {
      const w = want.rows[ref],
        g = got.rows[ref];
      if (!w || !g) {
        f.add("wrong_reference");
        continue;
      }
      if (w[0] !== g[0]) f.add("reason_code");
      if (w[1] !== g[1] || w[2] !== g[2]) f.add("arithmetic");
      if (w[3] !== g[3]) f.add("duplicate_handling");
    }
    for (const k of ["gross", "earned", "net_bill", "due", "dispute"] as const)
      if (want[k] !== got[k]) f.add("arithmetic");
    if (want.action !== got.action) f.add("wrong_action");
  }
  if (!f.size && !isDeepStrictEqual(want, got)) f.add("mismatch");
  return [...f];
}

export const inr = (n: number) => "₹" + n.toLocaleString("en-IN");
