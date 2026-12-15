// Re-check against later evidence. Pure, deterministic code over plain data: no model, no
// file or network access, and no ledger handle. The callers (src/runs/recheck.ts,
// src/server.ts, qa/recheck.ts) gather run records, read-only receipt rows and
// later evidence files that already went through safeParse, and pass them in.
//
// Nothing here pays or recovers money. Every amount is a report line for a
// person to review. The rules below are the ones the brief left open; each is
// justified from eval/INPUT-AND-POLICY.md and docs/JUDGE-RUBRIC.md.
//
// WHAT LATER EVIDENCE MAY CHANGE (anything else is "evidence does not match")
//   proofs[].settled, .pending  "Recheck the next statement" / "Defer the fee":
//                               pending money is expected to clear or fail later.
//   proofs[].reversed           a payment can bounce after the fee was approved;
//                               "the bank snapshot may include later activity".
//   proofs[].received           "the bank's attempt date, even when pending": a
//                               failed attempt replaced by a new one carries a new
//                               date ("a later attempt is outside the window"), and
//                               a missing date (null) can be supplied later.
//   proofs[].assigned           only from null to a date. null means "the proof is
//                               missing" and PROOF's remedy is to request it. A
//                               recorded assignment date is a register fact that
//                               decides EARLY, so it may not move.
//   bank_net                    must be restated whenever settled or reversed move
//                               (rubric rule 3), otherwise the answer is BANK_GAP.
//   credited                    "posted commission credits": a credit note can be
//                               posted after the audit.
//   paid                        "commission cash already paid": AP history can be
//                               confirmed or corrected (null means unknown).
//   proofs for refs no claim uses are ignored, as the policy ignores them.
// WHAT MAY NOT CHANGE
//   invoice, cutoff, rate, part (the contract and the assessment date) and the
//   claim lines themselves (id, ref, amount, note). Array order has no meaning,
//   so claims are matched as a set and proofs by ref.
//
// CASH RULES (per run; all figures whole rupees)
//   posted    = sum of the ledger receipts filed under this run (0 if none).
//   proposed  = the original due if the original action was REVIEW, else 0.
//   baseline  = posted if a receipt exists, else proposed.
//   later due = due from solve() on the later evidence.
//   clawback  = max(0, posted − later due). Only cash that was posted can be
//               clawed back, so a denied or never-requested payment gives 0.
//   top-up    = max(0, later due − baseline), and only when the later action is
//               REVIEW. A HOLD or NO_PAY original has baseline 0, so a HOLD that
//               now clears offers its whole later due. A denied or unrequested
//               REVIEW keeps its refused amount out: only the rise is offered,
//               because "Deny writes nothing and is not retried".
//   held      = the same difference when the later action is HOLD: due, shown,
//               not payable. It is a position, so an unchanged HOLD still shows it.
//   A later STOP reports the stop code and no amount: "a stop never means zero
//   earned".
//   `paid` in the later file must be on the same basis as the original file:
//   commission cash paid other than this run's own receipt. The receipt is taken
//   from the ledger, so a later file that already folds it into `paid` would
//   count it twice; that case is flagged on the line.
//
// REFS are compared exactly. The schema only admits A–Z 0–9 - _ (a lower-case
// letter is FORMAT) and the policy compares refs with ===, so a case-insensitive
// comparison could never match anything an exact one does not.
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { refsOf, solve, type Invoice } from "./policy.ts";

export type Row = [reason: string, base: number, fee: number, extra: number];
export type Outcome =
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
export type Decision = "approved" | "denied" | "none";
export type RunRecord = {
  /** Run id shown to people (the desk's run id). */
  id: string;
  /** Key the ledger files this run's receipts under. */
  ledger: string;
  /** The validated input the run audited. */
  input: Invoice;
  digest: string;
  /** solve() output the run compiled, or null if it ended without one. */
  result: Outcome | null;
  decision: Decision;
};
export type LedgerReceipt = {
  run: string;
  invoice: string;
  id: string;
  amount: number;
  destination: string;
  posted: string;
};
export type Loaded =
  | { invoice: Invoice; error?: undefined }
  | { error: "FORMAT"; pointer: string; invoice?: undefined };
export type EvidenceFile = {
  name: string;
  /** Invoice the uploader says the file is for. Default: the file's own id. */
  for_invoice?: string | null;
  /** Result of safeParse on the file's bytes. */
  loaded: Loaded;
};
export type RecheckInput = {
  runs: readonly RunRecord[];
  receipts: readonly LedgerReceipt[];
  evidence: readonly EvidenceFile[];
};

export type Status = "UNCHANGED" | "CHANGED" | "NOT_RECHECKED" | "MISMATCHED";
export type Reason =
  | "NO_EVIDENCE"
  | "NO_RESULT"
  | "FORMAT"
  | "WRONG_INVOICE"
  | "IMMUTABLE_CHANGED"
  | "AMBIGUOUS";
export type RowChange = {
  ref: string;
  old: { reason: string; base: number; fee: number } | null;
  new: { reason: string; base: number; fee: number };
  /** new fee − old fee, or null when the original had no row (it was a STOP). */
  fee_delta: number | null;
};
export type FieldChange = {
  /** Pointer into the later evidence file. */
  pointer: string;
  ref: string | null;
  field: string;
  old: string | number | null;
  new: string | number | null;
};
export type Line = {
  invoice: string;
  run: string;
  digest: string;
  decision: Decision;
  status: Status;
  /** Why the invoice was not compared. Absent when it was re-checked. */
  reason: Reason | null;
  /** First differing JSON pointer in the later file, for MISMATCHED. */
  pointer: string | null;
  evidence: { file: string; digest: string | null; identical: boolean } | null;
  original: Outcome | null;
  /** false when the stored result is not what solve() gives for the stored input. */
  reproduces: boolean | null;
  history: { credited: number | null; paid: number | null };
  later: Outcome | null;
  later_history: { credited: number | null; paid: number | null } | null;
  now_stop: string | null;
  receipts: { id: string; amount: number; posted: string }[];
  posted: number;
  proposed: number;
  baseline: number;
  /** null: no amount is reported (not re-checked, mismatched, or now a STOP). */
  clawback: number | null;
  topup: number | null;
  held: number | null;
  rows: RowChange[];
  fields: FieldChange[];
  flags: string[];
  working: string[];
};
export type EvidenceProblem = {
  file: string;
  code: Exclude<Reason, "NO_EVIDENCE" | "NO_RESULT"> | "UNKNOWN_INVOICE";
  pointer: string;
  invoice: string | null;
  run: string | null;
};
export type DuplicateRef = {
  ref: string;
  invoices: string[];
  occurrences: {
    invoice: string;
    run: string;
    lines: { id: string; amount: number }[];
    /** Reason and fee the original result gave this ref, or null for a STOP. */
    reason: string | null;
    fee: number | null;
    receipt: { id: string; amount: number; posted: string } | null;
  }[];
  paid_first: { invoice: string; run: string; posted: string } | null;
};
export type RepeatInvoice = {
  invoice: string;
  same_input: boolean;
  runs: {
    run: string;
    digest: string;
    decision: Decision;
    receipts: { id: string; amount: number; posted: string }[];
  }[];
  receipts: number;
  posted: number;
  paid_first: { run: string; posted: string } | null;
};
export type FindingCode =
  | "COUNT_MISMATCH"
  | "APPROVED_NO_RECEIPT"
  | "DUPLICATE_RECEIPT"
  | "AMOUNT_MISMATCH"
  | "DENIED_HAS_RECEIPT"
  | "RECEIPT_WITHOUT_APPROVAL"
  | "INVOICE_MISMATCH"
  | "UNKNOWN_RUN";
export type Finding = {
  code: FindingCode;
  run: string | null;
  invoice: string | null;
  receipts: string[];
  expected: number | null;
  actual: number | null;
  detail: string;
};
export type TieOut = {
  ok: boolean;
  receipts: number;
  approvals: number;
  findings: Finding[];
};
export type Report = {
  version: 1;
  summary: {
    in_scope: number;
    rechecked: number;
    unchanged: number;
    changed: number;
    now_stopped: number;
    not_rechecked: number;
    mismatched: number;
    evidence_files: number;
    evidence_problems: number;
    clawback_total: number;
    topup_total: number;
    held_total: number;
    duplicates: number;
    repeat_invoices: number;
    tieout: "PASS" | "FAIL";
    tieout_findings: number;
  };
  invoices: Line[];
  evidence_problems: EvidenceProblem[];
  duplicates: DuplicateRef[];
  repeats: RepeatInvoice[];
  tieout: TieOut;
};

/** Fields a later evidence file may change, and the ones it may not. */
export const MAY_CHANGE = [
  "proofs[].settled",
  "proofs[].pending",
  "proofs[].reversed",
  "proofs[].received",
  "proofs[].assigned (only from null to a date)",
  "bank_net",
  "credited",
  "paid",
] as const;
export const MAY_NOT_CHANGE = [
  "invoice",
  "cutoff",
  "rate",
  "part",
  "claims[] (id, ref, amount, note)",
  "proofs[].assigned once recorded",
] as const;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const plain = <T>(v: unknown): T => JSON.parse(JSON.stringify(v)) as T;
const stopped = (o: Outcome): o is { stop: string } => "stop" in o;

/** solve() as plain data, comparable with a stored result. */
export const outcomeOf = (x: Invoice): Outcome => plain<Outcome>(solve(x));

/** SHA-256 of the input in the schema's key order, so key order in a file never matters. */
export function digestOf(x: Invoice): string {
  const canonical = {
    invoice: x.invoice,
    cutoff: x.cutoff,
    rate: x.rate,
    part: x.part,
    credited: x.credited,
    paid: x.paid,
    bank_net: x.bank_net,
    claims: x.claims.map((c) => ({
      id: c.id,
      ref: c.ref,
      amount: c.amount,
      note: c.note,
    })),
    proofs: x.proofs.map((p) => ({
      ref: p.ref,
      assigned: p.assigned,
      received: p.received,
      settled: p.settled,
      reversed: p.reversed,
      pending: p.pending,
    })),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/**
 * First JSON pointer (into the later file) at which the later evidence changes
 * something that cannot change after the fact, or null if it matches.
 */
export function mismatch(original: Invoice, later: Invoice): string | null {
  for (const k of ["invoice", "cutoff", "rate", "part"] as const)
    if (original[k] !== later[k]) return "/" + k;
  if (original.claims.length !== later.claims.length) return "/claims";
  const left = original.claims.map((c) => ({ ...c }));
  for (let i = 0; i < later.claims.length; i++) {
    const c = later.claims[i];
    const same = left.findIndex(
      (o) =>
        o.id === c.id &&
        o.ref === c.ref &&
        o.amount === c.amount &&
        o.note === c.note,
    );
    if (same >= 0) {
      left.splice(same, 1);
      continue;
    }
    const twin = left.find((o) => o.id === c.id);
    if (!twin) return `/claims/${i}/id`;
    for (const k of ["ref", "amount", "note"] as const)
      if (twin[k] !== c[k]) return `/claims/${i}/${k}`;
  }
  for (const ref of refsOf(original)) {
    const was = original.proofs.find((p) => p.ref === ref);
    if (!was || was.assigned === null) continue;
    const j = later.proofs.findIndex((p) => p.ref === ref);
    if (j < 0) return "/proofs";
    if (later.proofs[j].assigned !== was.assigned)
      return `/proofs/${j}/assigned`;
  }
  return null;
}

function fieldChanges(original: Invoice, later: Invoice): FieldChange[] {
  const out: FieldChange[] = [];
  for (const ref of refsOf(original)) {
    const was = original.proofs.find((p) => p.ref === ref);
    const j = later.proofs.findIndex((p) => p.ref === ref);
    const now = later.proofs[j];
    for (const k of [
      "assigned",
      "received",
      "settled",
      "reversed",
      "pending",
    ] as const) {
      const a = was ? was[k] : null,
        b = now ? now[k] : null;
      if (a !== b)
        out.push({
          pointer: now ? `/proofs/${j}/${k}` : "/proofs",
          ref,
          field: k,
          old: a,
          new: b,
        });
    }
  }
  for (const k of ["bank_net", "credited", "paid"] as const)
    if (original[k] !== later[k])
      out.push({
        pointer: "/" + k,
        ref: null,
        field: k,
        old: original[k],
        new: later[k],
      });
  return out;
}

function rowChanges(original: Outcome, later: Outcome): RowChange[] {
  if (stopped(later)) return [];
  const old = stopped(original) ? null : original.rows;
  const out: RowChange[] = [];
  for (const ref of Object.keys(later.rows).sort(cmp)) {
    const n = later.rows[ref],
      o = old?.[ref] ?? null;
    if (o && o[0] === n[0] && o[1] === n[1] && o[2] === n[2]) continue;
    out.push({
      ref,
      old: o ? { reason: o[0], base: o[1], fee: o[2] } : null,
      new: { reason: n[0], base: n[1], fee: n[2] },
      fee_delta: o ? n[2] - o[2] : null,
    });
  }
  return out;
}

/** ₹ with Indian digit grouping, e.g. ₹1,50,000. */
export function inr(n: number): string {
  const s = String(Math.abs(n));
  const head =
    s.length > 3
      ? s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + ","
      : "";
  return (n < 0 ? "−" : "") + "₹" + head + s.slice(-3);
}

function describe(
  o: Outcome,
  h: { credited: number | null; paid: number | null },
): string {
  if (stopped(o)) return `STOP ${o.stop}. No totals are shown for a stop.`;
  return (
    `gross ${inr(o.gross)} − credited ${inr(h.credited ?? 0)} = net bill ${inr(o.net_bill)}; ` +
    `earned ${inr(o.earned)}; due = min(${inr(o.net_bill)}, ${inr(o.earned)}) − paid earlier ${inr(h.paid ?? 0)} = ${inr(o.due)}; ` +
    `dispute ${inr(o.dispute)}; ${o.action}`
  );
}

const short = (o: Outcome | null) =>
  !o
    ? "no result"
    : stopped(o)
      ? "STOP " + o.stop
      : `${o.action} · due ${inr(o.due)}`;

/** Receipts written against approvals given. Every failure is a named finding. */
export function tieOut(
  runs: readonly RunRecord[],
  receipts: readonly LedgerReceipt[],
): TieOut {
  const findings: Finding[] = [];
  const sorted = [...receipts].sort(
    (a, b) => cmp(a.posted, b.posted) || cmp(a.id, b.id),
  );
  const approvals = runs.filter((r) => r.decision === "approved").length;
  if (approvals !== sorted.length)
    findings.push({
      code: "COUNT_MISMATCH",
      run: null,
      invoice: null,
      receipts: [],
      expected: approvals,
      actual: sorted.length,
      detail: `${sorted.length} receipt(s) written against ${approvals} approval(s) given.`,
    });
  const known = new Set<string>();
  for (const run of [...runs].sort(
    (a, b) => cmp(a.input.invoice, b.input.invoice) || cmp(a.id, b.id),
  )) {
    known.add(run.ledger);
    const mine = sorted.filter((r) => r.run === run.ledger);
    const ids = mine.map((r) => r.id);
    const at = { run: run.id, invoice: run.input.invoice };
    const due =
      run.result && !stopped(run.result) && run.result.action === "REVIEW"
        ? run.result.due
        : null;
    if (run.decision === "approved" && !mine.length)
      findings.push({
        ...at,
        code: "APPROVED_NO_RECEIPT",
        receipts: [],
        expected: due,
        actual: null,
        detail: "The payment was approved but the ledger holds no receipt.",
      });
    if (mine.length > 1)
      findings.push({
        ...at,
        code: "DUPLICATE_RECEIPT",
        receipts: ids,
        expected: 1,
        actual: mine.length,
        detail: `${mine.length} receipts are filed under one run, totalling ${inr(mine.reduce((n, r) => n + r.amount, 0))}.`,
      });
    if (run.decision === "denied" && mine.length)
      findings.push({
        ...at,
        code: "DENIED_HAS_RECEIPT",
        receipts: ids,
        expected: 0,
        actual: mine.reduce((n, r) => n + r.amount, 0),
        detail: "The payment was denied but the ledger holds a receipt.",
      });
    if (run.decision === "none" && mine.length)
      findings.push({
        ...at,
        code: "RECEIPT_WITHOUT_APPROVAL",
        receipts: ids,
        expected: 0,
        actual: mine.reduce((n, r) => n + r.amount, 0),
        detail: "A receipt exists although no approval was recorded.",
      });
    for (const r of mine) {
      if (run.decision === "approved" && r.amount !== due)
        findings.push({
          ...at,
          code: "AMOUNT_MISMATCH",
          receipts: [r.id],
          expected: due,
          actual: r.amount,
          detail:
            due === null
              ? `Receipt for ${inr(r.amount)} but the run's result approved no payment.`
              : `Receipt for ${inr(r.amount)} but the approved due was ${inr(due)}.`,
        });
      if (r.invoice !== run.input.invoice)
        findings.push({
          ...at,
          code: "INVOICE_MISMATCH",
          receipts: [r.id],
          expected: null,
          actual: null,
          detail: `Receipt names invoice ${r.invoice}; the run audited ${run.input.invoice}.`,
        });
    }
  }
  for (const r of sorted)
    if (!known.has(r.run))
      findings.push({
        code: "UNKNOWN_RUN",
        run: null,
        invoice: r.invoice,
        receipts: [r.id],
        expected: null,
        actual: r.amount,
        detail: `Receipt for ${inr(r.amount)} is filed under a run that is not in scope.`,
      });
  return {
    ok: !findings.length,
    receipts: sorted.length,
    approvals,
    findings,
  };
}

const firstReceipt = (
  receipts: readonly LedgerReceipt[],
  ledger: string,
): { id: string; amount: number; posted: string } | null => {
  const mine = receipts
    .filter((r) => r.run === ledger)
    .sort((a, b) => cmp(a.posted, b.posted) || cmp(a.id, b.id));
  return mine.length
    ? { id: mine[0].id, amount: mine[0].amount, posted: mine[0].posted }
    : null;
};

/**
 * Recovery references billed on two or more different invoices. A ref repeated
 * inside one invoice is the per-invoice duplicate rule and is not reported here.
 */
export function crossInvoiceDuplicates(
  runs: readonly RunRecord[],
  receipts: readonly LedgerReceipt[],
): DuplicateRef[] {
  const byRef = new Map<string, RunRecord[]>();
  for (const run of runs)
    for (const ref of refsOf(run.input))
      byRef.set(ref, [...(byRef.get(ref) ?? []), run]);
  const out: DuplicateRef[] = [];
  for (const ref of [...byRef.keys()].sort(cmp)) {
    const users = byRef.get(ref)!;
    const invoices = [...new Set(users.map((r) => r.input.invoice))].sort(cmp);
    if (invoices.length < 2) continue;
    const occurrences = users
      .map((run) => {
        const row =
          run.result && !stopped(run.result) ? run.result.rows[ref] : null;
        return {
          invoice: run.input.invoice,
          run: run.id,
          lines: run.input.claims
            .filter((c) => c.ref === ref)
            .map((c) => ({ id: c.id, amount: c.amount })),
          reason: row ? row[0] : null,
          fee: row ? row[2] : null,
          receipt: firstReceipt(receipts, run.ledger),
        };
      })
      .sort((a, b) => cmp(a.invoice, b.invoice) || cmp(a.run, b.run));
    const paid = occurrences
      .filter((o) => o.receipt)
      .sort(
        (a, b) =>
          cmp(a.receipt!.posted, b.receipt!.posted) ||
          cmp(a.invoice, b.invoice) ||
          cmp(a.run, b.run),
      )[0];
    out.push({
      ref,
      invoices,
      occurrences,
      paid_first: paid
        ? { invoice: paid.invoice, run: paid.run, posted: paid.receipt!.posted }
        : null,
    });
  }
  return out;
}

/** The same invoice id audited in more than one run. */
export function repeatInvoices(
  runs: readonly RunRecord[],
  receipts: readonly LedgerReceipt[],
): RepeatInvoice[] {
  const by = new Map<string, RunRecord[]>();
  for (const run of runs)
    by.set(run.input.invoice, [...(by.get(run.input.invoice) ?? []), run]);
  const out: RepeatInvoice[] = [];
  for (const invoice of [...by.keys()].sort(cmp)) {
    const group = by.get(invoice)!.sort((a, b) => cmp(a.id, b.id));
    if (group.length < 2) continue;
    const rows = group.map((run) => ({
      run: run.id,
      digest: run.digest,
      decision: run.decision,
      receipts: receipts
        .filter((r) => r.run === run.ledger)
        .sort((a, b) => cmp(a.posted, b.posted) || cmp(a.id, b.id))
        .map((r) => ({ id: r.id, amount: r.amount, posted: r.posted })),
    }));
    const all = rows
      .flatMap((r) => r.receipts.map((x) => ({ run: r.run, ...x })))
      .sort((a, b) => cmp(a.posted, b.posted) || cmp(a.run, b.run));
    out.push({
      invoice,
      same_input: new Set(group.map((r) => r.digest)).size === 1,
      runs: rows,
      receipts: all.length,
      posted: all.reduce((n, r) => n + r.amount, 0),
      paid_first: all.length
        ? { run: all[0].run, posted: all[0].posted }
        : null,
    });
  }
  return out;
}

/** The whole re-check. */
export function recheck(input: RecheckInput): Report {
  const runs = [...input.runs].sort(
    (a, b) => cmp(a.input.invoice, b.input.invoice) || cmp(a.id, b.id),
  );
  const receipts = [...input.receipts].sort(
    (a, b) => cmp(a.posted, b.posted) || cmp(a.id, b.id),
  );
  const inScope = new Set(runs.map((r) => r.input.invoice));
  const problems: EvidenceProblem[] = [];
  const files = new Map<string, EvidenceFile[]>();
  const ordered = input.evidence
    .map((e, i) => ({ e, i }))
    .sort((a, b) => cmp(a.e.name, b.e.name) || a.i - b.i)
    .map((x) => x.e);
  for (const e of ordered) {
    const own = e.loaded.invoice ? e.loaded.invoice.invoice : null;
    const target = e.for_invoice ?? own;
    if (target === null) {
      problems.push({
        file: e.name,
        code: "FORMAT",
        pointer: e.loaded.error ? e.loaded.pointer : "",
        invoice: null,
        run: null,
      });
      continue;
    }
    if (!inScope.has(target)) {
      problems.push({
        file: e.name,
        code: "UNKNOWN_INVOICE",
        pointer: "/invoice",
        invoice: target,
        run: null,
      });
      continue;
    }
    files.set(target, [...(files.get(target) ?? []), e]);
  }

  const invoices: Line[] = [];
  for (const run of runs) {
    const x = run.input;
    const mine = receipts.filter((r) => r.run === run.ledger);
    const posted = mine.reduce((n, r) => n + r.amount, 0);
    const proposed =
      run.result && !stopped(run.result) && run.result.action === "REVIEW"
        ? run.result.due
        : 0;
    const line: Line = {
      invoice: x.invoice,
      run: run.id,
      digest: run.digest,
      decision: run.decision,
      status: "NOT_RECHECKED",
      reason: "NO_EVIDENCE",
      pointer: null,
      evidence: null,
      original: run.result,
      reproduces: run.result
        ? isDeepStrictEqual(outcomeOf(x), plain<Outcome>(run.result))
        : null,
      history: { credited: x.credited, paid: x.paid },
      later: null,
      later_history: null,
      now_stop: null,
      receipts: mine.map((r) => ({
        id: r.id,
        amount: r.amount,
        posted: r.posted,
      })),
      posted,
      proposed,
      baseline: mine.length ? posted : proposed,
      clawback: null,
      topup: null,
      held: null,
      rows: [],
      fields: [],
      flags: [],
      working: [],
    };
    invoices.push(line);
    if (line.reproduces === false) line.flags.push("RESULT_NOT_REPRODUCED");
    const reject = (
      e: EvidenceFile,
      code: EvidenceProblem["code"] & Reason,
      pointer: string,
    ) => {
      line.status = "MISMATCHED";
      line.reason = code;
      line.pointer = pointer;
      line.evidence ??= {
        file: e.name,
        digest: e.loaded.invoice ? digestOf(e.loaded.invoice) : null,
        identical: false,
      };
      problems.push({
        file: e.name,
        code,
        pointer,
        invoice: x.invoice,
        run: run.id,
      });
    };
    const offered = files.get(x.invoice) ?? [];
    if (!offered.length) continue;
    if (offered.length > 1) {
      for (const e of offered) reject(e, "AMBIGUOUS", "");
      continue;
    }
    const e = offered[0];
    if (!e.loaded.invoice) {
      reject(e, "FORMAT", e.loaded.pointer);
      continue;
    }
    const later = e.loaded.invoice;
    if (later.invoice !== x.invoice) {
      reject(e, "WRONG_INVOICE", "/invoice");
      continue;
    }
    const at = mismatch(x, later);
    if (at !== null) {
      reject(e, "IMMUTABLE_CHANGED", at);
      continue;
    }
    const digest = digestOf(later);
    line.evidence = { file: e.name, digest, identical: digest === run.digest };
    if (!run.result) {
      line.reason = "NO_RESULT";
      continue;
    }
    const before = plain<Outcome>(run.result),
      after = outcomeOf(later);
    line.reason = null;
    line.later = after;
    line.later_history = { credited: later.credited, paid: later.paid };
    line.status = isDeepStrictEqual(before, after) ? "UNCHANGED" : "CHANGED";
    line.fields = fieldChanges(x, later);
    line.rows = rowChanges(before, after);
    line.working.push(
      "Original: " + describe(before, line.history),
      "Later: " + describe(after, line.later_history),
      mine.length
        ? `Posted by this run: ${inr(posted)} (${mine.map((r) => "receipt " + r.id + " for " + inr(r.amount)).join(", ")}).`
        : run.decision === "denied"
          ? `Posted by this run: ${inr(0)}. The proposed ${inr(proposed)} was denied and is not offered again.`
          : proposed
            ? `Posted by this run: ${inr(0)}. The proposed ${inr(proposed)} was never paid by this run and is not offered again here.`
            : `Posted by this run: ${inr(0)}. Nothing was payable under the original result.`,
    );
    if (stopped(after)) {
      line.now_stop = after.stop;
      line.working.push(
        `The later evidence ends in STOP ${after.stop}, so no clawback or top-up amount is reported. A stop never means zero earned.` +
          (posted
            ? ` ${inr(posted)} was posted by this run and needs manual review.`
            : ""),
      );
      continue;
    }
    line.clawback = Math.max(0, posted - after.due);
    const rise = Math.max(0, after.due - line.baseline);
    line.topup = after.action === "REVIEW" ? rise : 0;
    line.held = after.action === "HOLD" ? rise : 0;
    line.working.push(
      `Clawback candidate = max(0, posted ${inr(posted)} − later due ${inr(after.due)}) = ${inr(line.clawback)}.`,
      after.action === "REVIEW"
        ? `Top-up candidate = max(0, later due ${inr(after.due)} − baseline ${inr(line.baseline)}) = ${inr(line.topup)}.`
        : after.action === "HOLD"
          ? `Top-up candidate = ${inr(0)}: the later result is HOLD, so ${inr(rise)} above the baseline ${inr(line.baseline)} is shown but not payable while ${inr(after.dispute)} is disputed.`
          : `Top-up candidate = ${inr(0)}: nothing is due under the later evidence.`,
    );
    if (
      posted > 0 &&
      x.paid !== null &&
      later.paid !== null &&
      later.paid - x.paid === posted
    ) {
      line.flags.push("PAID_ROSE_BY_RECEIPT");
      line.working.push(
        `Check: paid rose by exactly the ${inr(posted)} this run posted. If the later file already counts this run's receipt in paid, the receipt is counted twice here.`,
      );
    }
  }

  const tieout = tieOut(runs, receipts);
  const flagged = new Set(tieout.findings.map((f) => f.run));
  for (const line of invoices)
    if (flagged.has(line.run)) line.flags.push("LEDGER_EXCEPTION");
  const duplicates = crossInvoiceDuplicates(runs, receipts);
  const repeats = repeatInvoices(runs, receipts);
  const count = (s: Status) => invoices.filter((l) => l.status === s).length;
  const total = (k: "clawback" | "topup" | "held") =>
    invoices.reduce((n, l) => n + (l[k] ?? 0), 0);
  const unchanged = count("UNCHANGED"),
    changed = count("CHANGED");
  return {
    version: 1,
    summary: {
      in_scope: invoices.length,
      rechecked: unchanged + changed,
      unchanged,
      changed,
      now_stopped: invoices.filter(
        (l) => l.status === "CHANGED" && l.now_stop !== null,
      ).length,
      not_rechecked: count("NOT_RECHECKED"),
      mismatched: count("MISMATCHED"),
      evidence_files: input.evidence.length,
      evidence_problems: problems.length,
      clawback_total: total("clawback"),
      topup_total: total("topup"),
      held_total: total("held"),
      duplicates: duplicates.length,
      repeat_invoices: repeats.length,
      tieout: tieout.ok ? "PASS" : "FAIL",
      tieout_findings: tieout.findings.length,
    },
    invoices,
    evidence_problems: problems,
    duplicates,
    repeats,
    tieout,
  };
}

const REASON_TEXT: Record<Reason, string> = {
  NO_EVIDENCE: "No later evidence was supplied. Not assumed unchanged.",
  NO_RESULT:
    "The run ended without a compiled result, so there is nothing to compare.",
  FORMAT: "The later file is not a valid input",
  WRONG_INVOICE: "The later file names a different invoice",
  IMMUTABLE_CHANGED:
    "The later file changes a field that cannot change after the fact",
  AMBIGUOUS: "More than one later file names this invoice",
};
// File names come from uploads. Keep them on one table row and out of markup.
const safe = (s: string, max = 120) =>
  [...String(s)]
    .map((c) => (c < " " || c === "\u007f" ? " " : c))
    .join("")
    .replace(/[|`<>\\]/g, "_")
    .slice(0, max);
const amount = (n: number | null) => (n === null ? "—" : inr(n));
const value = (v: string | number | null) =>
  v === null ? "null" : typeof v === "number" ? String(v) : v;

export function noteOf(l: Line): string {
  const parts: string[] = [];
  if (l.status === "NOT_RECHECKED") parts.push(REASON_TEXT[l.reason!]);
  else if (l.status === "MISMATCHED")
    parts.push(
      "Evidence does not match the invoice: " +
        REASON_TEXT[l.reason!].replace(/^The later file /, "it ") +
        (l.pointer ? ` at ${l.pointer}` : "") +
        ".",
    );
  else if (l.status === "UNCHANGED") parts.push("Same result.");
  else if (l.now_stop)
    parts.push(`Now STOP ${l.now_stop}: no amount reported.`);
  else if (l.original && l.later && !stopped(l.original) && !stopped(l.later))
    parts.push(
      l.original.earned === l.later.earned
        ? `Earned ${inr(l.later.earned)}, unchanged.`
        : `Earned ${inr(l.original.earned)} → ${inr(l.later.earned)}.`,
    );
  else if (l.original && stopped(l.original))
    parts.push(`Was STOP ${l.original.stop}.`);
  if (l.later && l.decision === "denied" && !l.posted)
    parts.push("Denied: nothing was paid, so nothing to claw back.");
  if (l.held) parts.push(`${inr(l.held)} is due but held (HOLD).`);
  if (l.flags.includes("LEDGER_EXCEPTION")) parts.push("See ledger tie-out.");
  if (l.flags.includes("PAID_ROSE_BY_RECEIPT"))
    parts.push("Check paid is not counting this receipt.");
  if (l.flags.includes("RESULT_NOT_REPRODUCED"))
    parts.push("Stored result does not reproduce from the stored input.");
  return parts.join(" ");
}

/**
 * The report as markdown. Same report in, same text out. `notes` are scope
 * statements from the caller (which runs were in scope, what was assumed).
 */
export function renderMarkdown(
  r: Report,
  notes: readonly string[] = [],
): string {
  const s = r.summary;
  const out: string[] = [
    "# Re-check against later evidence",
    "",
    "Deterministic re-audit of processed invoices against later evidence. No model was used. Nothing in this report is paid or recovered: every amount is a candidate for a person to review. All data is synthetic and all payments are mock.",
    "",
    ...(notes.length ? [...notes.map((n) => "- " + n), ""] : []),
    "## Summary",
    "",
    "| Measure | Value |",
    "|---|---:|",
    `| Invoices in scope | ${s.in_scope} |`,
    `| Re-checked | ${s.rechecked} |`,
    `| Unchanged | ${s.unchanged} |`,
    `| Changed | ${s.changed} |`,
    `| Changed and now a STOP (no amount) | ${s.now_stopped} |`,
    `| Not re-checked | ${s.not_rechecked} |`,
    `| Evidence does not match the invoice | ${s.mismatched} |`,
    `| Later evidence files received | ${s.evidence_files} |`,
    `| Evidence problems | ${s.evidence_problems} |`,
    `| Clawback candidates, total | ${inr(s.clawback_total)} |`,
    `| Top-up candidates, total | ${inr(s.topup_total)} |`,
    `| Due but held, total | ${inr(s.held_total)} |`,
    `| Refs billed on more than one invoice | ${s.duplicates} |`,
    `| Invoices audited in more than one run | ${s.repeat_invoices} |`,
    `| Ledger tie-out | ${s.tieout}${s.tieout_findings ? ` (${s.tieout_findings} finding${s.tieout_findings === 1 ? "" : "s"})` : ""} |`,
    "",
    "## Per invoice",
    "",
    "| Invoice | Run | Decision | Posted by run | Original | Later | Status | Clawback | Top-up | Note |",
    "|---|---|---|---:|---|---|---|---:|---:|---|",
  ];
  for (const l of r.invoices)
    out.push(
      `| ${l.invoice} | ${safe(l.run)} | ${l.decision} | ${inr(l.posted)} | ${short(l.original)} | ${l.later ? short(l.later) : "—"} | ${l.status} | ${amount(l.clawback)} | ${amount(l.topup)} | ${noteOf(l)} |`,
    );
  out.push(
    "",
    `Clawback total ${inr(s.clawback_total)} = ${
      r.invoices
        .filter((l) => l.clawback)
        .map((l) => `${l.invoice} ${inr(l.clawback!)}`)
        .join(" + ") || "no lines"
    }. Top-up total ${inr(s.topup_total)} = ${
      r.invoices
        .filter((l) => l.topup)
        .map((l) => `${l.invoice} ${inr(l.topup!)}`)
        .join(" + ") || "no lines"
    }.`,
  );
  const worked = r.invoices.filter((l) => l.working.length);
  if (worked.length) out.push("", "## Working, per re-checked invoice");
  for (const l of worked) {
    out.push(
      "",
      `### ${l.invoice} · run ${safe(l.run)} · ${l.status}`,
      "",
      `- Later evidence file: ${safe(l.evidence!.file)}${l.evidence!.identical ? " (identical to the original input)" : ""}`,
      ...l.working.map((w) => "- " + w),
    );
    if (l.rows.length)
      out.push(
        "",
        "| Ref | Old reason | Old fee | New reason | New fee | Fee change |",
        "|---|---|---:|---|---:|---:|",
        ...l.rows.map(
          (c) =>
            `| ${c.ref} | ${c.old ? c.old.reason : "—"} | ${c.old ? inr(c.old.fee) : "—"} | ${c.new.reason} | ${inr(c.new.fee)} | ${c.fee_delta === null ? "—" : c.fee_delta > 0 ? "+" + inr(c.fee_delta) : inr(c.fee_delta)} |`,
        ),
      );
    if (l.fields.length)
      out.push(
        "",
        "| Changed field | Ref | Was | Now |",
        "|---|---|---:|---:|",
        ...l.fields.map(
          (f) =>
            `| ${f.pointer} | ${f.ref ?? "—"} | ${value(f.old)} | ${value(f.new)} |`,
        ),
      );
  }
  out.push("", "## Evidence that could not be used", "");
  if (!r.evidence_problems.length) out.push("None.");
  else
    out.push(
      "| File | Problem | Pointer | Invoice | Run |",
      "|---|---|---|---|---|",
      ...r.evidence_problems.map(
        (p) =>
          `| ${safe(p.file)} | ${p.code} | ${p.pointer || "—"} | ${p.invoice ?? "—"} | ${p.run ? safe(p.run) : "—"} |`,
      ),
    );
  out.push("", "## Refs billed on more than one invoice", "");
  if (!r.duplicates.length) out.push("None.");
  for (const d of r.duplicates) {
    out.push(
      `**${d.ref}** is billed on ${d.invoices.length} invoices (${d.invoices.join(", ")}). ` +
        (d.paid_first
          ? `Paid first: ${d.paid_first.invoice} (run ${safe(d.paid_first.run)}, posted ${safe(d.paid_first.posted)}).`
          : "None of them has a receipt."),
      "",
      "| Invoice | Run | Line | Amount | Original reason | Fee earned | Receipt |",
      "|---|---|---|---:|---|---:|---|",
      ...d.occurrences.flatMap((o) =>
        o.lines.map(
          (c) =>
            `| ${o.invoice} | ${safe(o.run)} | ${c.id} | ${inr(c.amount)} | ${o.reason ?? "—"} | ${o.fee === null ? "—" : inr(o.fee)} | ${o.receipt ? `${inr(o.receipt.amount)} posted ${safe(o.receipt.posted)}` : "none"} |`,
        ),
      ),
      "",
    );
  }
  if (r.duplicates.length) out.pop();
  out.push("", "## Invoices audited in more than one run", "");
  if (!r.repeats.length) out.push("None.");
  for (const p of r.repeats)
    out.push(
      `- **${p.invoice}**: ${p.runs.length} runs (${p.same_input ? "identical input" : "different inputs"}), ${p.receipts} receipt(s) totalling ${inr(p.posted)}. ` +
        p.runs
          .map(
            (x) =>
              `Run ${safe(x.run)}: ${x.decision}, ${x.receipts.length ? x.receipts.map((y) => inr(y.amount) + " posted " + safe(y.posted)).join(" and ") : "no receipt"}.`,
          )
          .join(" ") +
        " Clawback and top-up lines above are per run and must be read together for this invoice.",
    );
  out.push(
    "",
    "## Ledger tie-out",
    "",
    `${r.tieout.ok ? "PASS" : "FAIL"}. Receipts written: ${r.tieout.receipts}. Approvals given: ${r.tieout.approvals}.`,
  );
  if (r.tieout.findings.length)
    out.push(
      "",
      "| Finding | Invoice | Run | Receipts | Expected | Actual | Detail |",
      "|---|---|---|---|---:|---:|---|",
      ...r.tieout.findings.map(
        (f) =>
          `| ${f.code} | ${f.invoice ?? "—"} | ${f.run ? safe(f.run) : "—"} | ${f.receipts.map(safe).join(", ") || "—"} | ${f.expected ?? "—"} | ${f.actual ?? "—"} | ${safe(f.detail, 300)} |`,
      ),
    );
  out.push(
    "",
    "## How the figures are built",
    "",
    "- posted = sum of the ledger receipts filed under the run. proposed = the original due if the original action was REVIEW, else 0. baseline = posted if a receipt exists, else proposed.",
    "- clawback = max(0, posted − later due). top-up = max(0, later due − baseline), only when the later action is REVIEW. A later STOP reports its code and no amount.",
    "- Each total is the sum of the per-invoice column above. Tie-out findings carry their own figures and are not added to either total.",
    "- A later file may change: " + MAY_CHANGE.join(", ") + ".",
    "- A later file may not change: " + MAY_NOT_CHANGE.join(", ") + ".",
    "- Pointers address the later evidence file. Refs are compared exactly.",
    "",
  );
  return out.join("\n");
}
