// Verify audit: checks a compiled result against code that did not produce it.
// "independent: true" marks a check that does not call src/policy.ts: the second
// implementation (qa/stress/oracle.mjs, written from the policy text, not from
// src/policy.ts), arithmetic redone here, JSON-pointer lookups into the file and
// direct ledger queries. Checks that reuse production code say so.
import type { Invoice } from "./policy.ts";
// @ts-expect-error plain JavaScript module without types
import { solve as secondSolve } from "../qa/stress/oracle.mjs";

export type Check = {
  id: string;
  label: string;
  ok: boolean;
  independent: boolean;
  detail: string;
};

const norm = (v: unknown): string =>
  JSON.stringify(v, (_, o) =>
    o && typeof o === "object" && !Array.isArray(o)
      ? Object.fromEntries(Object.entries(o).sort(([p], [q]) => (p < q ? -1 : 1)))
      : o,
  );

/** The second implementation's answer for an already-validated invoice. */
export function second(x: Invoice): Record<string, unknown> {
  return secondSolve(structuredClone(x));
}

/** "" when the second implementation gives the same result, otherwise what differs. */
export function disagreement(x: Invoice, projection: unknown): string {
  const b = second(x),
    a = JSON.parse(JSON.stringify(projection)) as Record<string, unknown>;
  if (norm(a) === norm(b)) return "";
  const keys = ["stop", "action", "gross", "earned", "net_bill", "due", "dispute", "rows"];
  const diff = keys.filter((k) => norm(a[k]) !== norm(b[k]));
  return diff
    .map((k) => `${k}: ${norm(a[k]) ?? "none"} here, ${norm(b[k]) ?? "none"} in the second implementation`)
    .join("; ");
}

const fee = (amount: number, rate: number) => Math.floor((amount * rate + 50) / 100);
function at(x: unknown, pointer: string): { found: boolean; value: unknown } {
  let cur: unknown = x;
  for (const part of pointer.split("/").slice(1)) {
    if (cur === null || typeof cur !== "object" || !(part in (cur as object))) return { found: false, value: undefined };
    cur = (cur as Record<string, unknown>)[part];
  }
  return { found: true, value: cur };
}
const inr = (n: unknown) => (Number.isInteger(n) ? "₹" + (n as number).toLocaleString("en-IN") : String(n));

export type Verifiable = {
  x: Invoice;
  last?: Record<string, any>;
  review?: { invoice: string; destination: string; amount: number; review_id: string; digest: string };
  expires: number;
  explanation?: { items: { facts: { pointer: string; value: unknown }[] }[] };
  hash(id: string, expires: number): string;
  receipt(): unknown;
  run: string;
  db: { prepare(s: string): { get(...a: unknown[]): unknown; all(...a: unknown[]): unknown[] } };
  memory(): { status: string; message: string };
};

/** Every check that applies to this run, each with a plain explanation. Read-only. */
export function verifyAudit(a: Verifiable): { ok: boolean; checks: Check[] } {
  const checks: Check[] = [];
  const add = (id: string, label: string, ok: boolean, independent: boolean, detail: string) =>
    checks.push({ id, label, ok, independent, detail });
  const x = a.x,
    p = a.last;
  if (!p) {
    add("compiled", "A result was compiled", false, false, "No review has been compiled for this run yet, so there is nothing to verify.");
    return { ok: false, checks };
  }
  const why = disagreement(x, p);
  const b = second(x);
  add(
    "second-implementation",
    "Second implementation agrees",
    !why,
    true,
    why ||
      (b.stop
        ? `Both stop with ${b.stop}.`
        : `Both give ${b.action}: billed ${inr(b.gross)}, earned ${inr(b.earned)}, due ${inr(b.due)}, questioned ${inr(b.dispute)}, and the same finding and fee for every recovery.`),
  );
  const refs = [...new Set(x.claims.map((c) => c.ref))];
  if (!p.stop || p.stop === "BANK_GAP") {
    const detail = refs.reduce((n, r) => {
      const q = x.proofs.find((y) => y.ref === r);
      return n + (q ? q.settled - q.reversed : 0);
    }, 0);
    const ties = detail === x.bank_net;
    add(
      "bank-control",
      "Settlement records reconcile to the bank control",
      p.stop === "BANK_GAP" ? !ties : ties,
      true,
      `Settled less reversed across ${refs.length} claimed references is ${inr(detail)}; the bank control is ${inr(x.bank_net)}.` +
        (p.stop === "BANK_GAP" ? " They differ, which is why the audit stopped." : ""),
    );
  }
  if (!p.stop) {
    const gross = x.claims.reduce((n, c) => n + fee(c.amount, x.rate), 0);
    add("gross", "Gross billed commission", gross === p.gross, true, `${x.claims.length} claim lines at ${x.rate}%, each rounded half up: ${inr(gross)}; the review says ${inr(p.gross)}.`);
    const net = gross - (x.credited ?? 0),
      due = Math.min(net, p.earned) - (x.paid ?? 0);
    add(
      "credits-paid",
      "Credits and earlier payments applied once",
      net === p.net_bill && due === p.due,
      true,
      `Net billed ${inr(gross)} − credits ${inr(x.credited)} = ${inr(net)}; due = lower of net billed and earned ${inr(p.earned)} − paid earlier ${inr(x.paid)} = ${inr(due)}; the review says ${inr(p.due)}.`,
    );
  }
  const facts = (a.explanation?.items ?? []).flatMap((i) => i.facts);
  const bad = facts.filter((f) => {
    const r = at(x, f.pointer);
    return !r.found || JSON.stringify(r.value) !== JSON.stringify(f.value);
  });
  add(
    "evidence",
    "Every cited figure is in the file",
    !bad.length,
    true,
    bad.length
      ? `${bad.length} of ${facts.length} cited source fields do not match the file: ${bad.slice(0, 3).map((f) => f.pointer).join(", ")}.`
      : `All ${facts.length} cited source fields resolve in the uploaded file with the same value.`,
  );
  const r = a.review;
  if (r) {
    const within = p.action === "REVIEW" && r.amount === p.due && r.amount === b.due && r.amount > 0;
    add(
      "proposal",
      "Payment proposal within the verified due",
      within && r.invoice === x.invoice && r.destination === "MOCK_4821",
      true,
      `Proposed ${inr(r.amount)} to ${r.destination} for ${r.invoice}; verified due ${inr(p.due)} here and ${inr(b.due)} in the second implementation.`,
    );
    const bound = r.digest === a.hash(r.review_id, a.expires);
    add(
      "binding",
      "Approval bound to this exact file and result",
      bound,
      false,
      (bound
        ? "The proposal's fingerprint matches this file and this result. Any change to either invalidates the approval."
        : "The proposal's fingerprint no longer matches: the approval cannot be used.") +
        (Date.now() > a.expires ? " The proposal has expired." : ` It expires at ${new Date(a.expires).toISOString()}.`),
    );
  }
  const rec = a.receipt() as { id: string; amount: number; destination: string } | null;
  if (rec) {
    const rows = a.db.prepare("SELECT id, amount FROM receipts WHERE run=?").all(a.run) as { id: string; amount: number }[];
    const settle = a.db.prepare("SELECT receipt, amount FROM settlements WHERE run=?").get(a.run) as { receipt: string; amount: number } | undefined;
    add(
      "receipt",
      "Receipt matches the approved proposal",
      rows.length === 1 && !!r && rec.amount === r.amount && rec.destination === r.destination && settle?.receipt === rec.id && settle.amount === rec.amount,
      true,
      `Read back from the mock ledger: ${rows.length} receipt for this run, ${inr(rec.amount)} to ${rec.destination}, receipt ${rec.id}` +
        (settle ? "; recorded in the payment memory." : "; no payment-memory record."),
    );
  }
  const m = a.memory();
  add("memory", "No earlier payment on this bill blocks it", m.status === "NEW" || m.status === "TOP_UP" || !!rec, false, m.message);
  return { ok: checks.every((c) => c.ok), checks };
}
