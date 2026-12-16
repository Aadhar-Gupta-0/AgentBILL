import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { solve, refsOf, early, distinct, type Invoice } from "./policy.ts";
import { explain, type Explanation } from "./evidence.ts";
import { z } from "zod";
import { disagreement } from "./verify.ts";

export const payment = z.strictObject({
  invoice: z.string(),
  vendor: z.literal("COLLECT_DEMO"),
  destination: z.literal("MOCK_4821"),
  currency: z.literal("INR"),
  amount: z.int().positive(),
  review_id: z.string(),
  digest: z.string(),
});
type Payment = z.infer<typeof payment>;
export const reads = [
  "read_invoice",
  "read_terms",
  "read_history",
  "get_assignments",
  "get_bank_summary",
  "inspect_adjustments",
  "read_bank_control",
  "compile_review",
  "get_receipt",
];
export const write = "submit_mock_commission";

// ---- Persistent payment memory (cross-session duplicate-payment prevention) ----
// A settlement row is written in the same transaction as the receipt it records,
// so the ledger file remembers every paid obligation across runs and restarts.
// Keys are computed by code from the uploaded file, never from model arguments.
const sortKeys = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sortKeys)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v as object)
            .sort()
            .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
        )
      : v;
const canon = (v: unknown) => JSON.stringify(sortKeys(v));
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const rows = (a: unknown[]) => a.map(canon).sort();
/**
 * The business obligation: this vendor billing this invoice number for these
 * claimed recoveries (reference and amount) under this cutoff. Row order and
 * field order do not change it; a different claimed amount is a different bill.
 */
export function obligationOf(x: Invoice) {
  return sha(
    canon([
      "obligation-v1",
      "COLLECT_DEMO",
      "MOCK_4821",
      x.invoice,
      x.cutoff,
      // Reference and amount only: an edited note or renumbered line is the same bill.
      rows(x.claims.map((c) => ({ ref: c.ref, amount: c.amount }))),
    ]),
  );
}
/** The same invoice number and claimed references, whatever the amounts. */
export function scopeOf(x: Invoice) {
  return sha(
    canon([
      "scope-v1",
      "COLLECT_DEMO",
      x.invoice,
      x.cutoff,
      [...new Set(x.claims.map((c) => c.ref))].sort(),
    ]),
  );
}
/** Canonical content of the whole file: equal for reordered rows and fields. */
export function fingerprintOf(x: Invoice) {
  const y = sortKeys(x) as Record<string, unknown>;
  y.claims = rows(x.claims);
  y.proofs = rows(x.proofs);
  return sha(canon(["content-v1", y]));
}
export type Prior = {
  receipt: string;
  amount: number;
  posted: string;
  run: string;
};
export type Settlement = {
  /**
   * NEW: no earlier payment on this obligation. DUPLICATE: this exact bill was
   * paid before; nothing more may be paid. TOP_UP: paid before, and this file's
   * own payment history already records it, so only the remaining due can be
   * proposed. RECONCILE: paid before, but this file's history does not record
   * that payment; nothing may be paid until the two agree.
   */
  status: "NEW" | "DUPLICATE" | "TOP_UP" | "RECONCILE";
  settled: number; // sum of earlier receipts on this obligation
  prior: Prior[];
  related: Prior[]; // earlier payments on the same invoice number and refs with other amounts
  message: string;
};
const SETTLEMENT_DDL =
  "CREATE TABLE IF NOT EXISTS settlements(obligation TEXT NOT NULL, fingerprint TEXT NOT NULL, scope TEXT NOT NULL, run TEXT NOT NULL UNIQUE, receipt TEXT NOT NULL UNIQUE, amount INTEGER NOT NULL, paid_before INTEGER, posted TEXT NOT NULL, UNIQUE(obligation, fingerprint))";
export class Audit {
  x: Invoice;
  db: DatabaseSync;
  run = randomUUID();
  observed = new Set<string>();
  log: { tool: string; refs: string[] }[] = [];
  review?: Payment;
  last?: ReturnType<typeof solve>;
  expires = 0;
  explanation?: Explanation;
  repairs = 0;
  incomplete = false;
  // Set by the run owner when the human refuses. No later call may debit.
  denied = false;
  // Records that a write was refused because the review no longer holds.
  stale = false;
  // The rules that compute every figure. Replaceable only in tests, to prove the
  // independent check below catches a wrong figure.
  solver: (x: Invoice) => ReturnType<typeof solve> = solve;
  // Set when the second implementation disagreed with a payable result.
  verifyFailed = "";
  // Set when the payment memory refused this bill (DUPLICATE or RECONCILE).
  blocked?: Settlement;
  // The memory's answer at the last compile or post, for the desk.
  settlement?: Settlement;
  // Set by the run owner (the desk, src/runs/store.ts): the receipt of another run that paid this
  // same invoice, identical in content. Absent for a single run with nothing to compare against.
  priorPayment?: () => { run: string; id: string } | null;
  /** Another run's receipt for this exact invoice, or null. */
  paidElsewhere(): { run: string; id: string } | null {
    return this.priorPayment?.() ?? null;
  }
  constructor(x: Invoice, path = ":memory:") {
    this.x = structuredClone(x);
    this.db = new DatabaseSync(path);
    // Several runs share one ledger file: wait for the write lock instead of failing.
    if (path !== ":memory:") this.db.exec("PRAGMA busy_timeout = 5000");
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS receipts(run TEXT PRIMARY KEY, invoice TEXT, digest TEXT UNIQUE, id TEXT UNIQUE, amount INTEGER, destination TEXT, posted TEXT)",
    );
    this.db.exec(SETTLEMENT_DDL);
  }
  /** What the ledger already knows about this bill. Read-only. */
  memory(): Settlement {
    const x = this.x,
      ob = obligationOf(x),
      fp = fingerprintOf(x);
    const pick =
      "SELECT s.receipt, s.amount, s.posted, s.run, s.fingerprint FROM settlements s WHERE ";
    const prior = (
      this.db
        .prepare(pick + "s.obligation=? AND s.run<>? ORDER BY s.posted")
        .all(ob, this.run) as (Prior & { fingerprint: string })[]
    ).map((r) => ({ ...r }));
    const related = (
      this.db
        .prepare(pick + "s.scope=? AND s.obligation<>? ORDER BY s.posted")
        .all(scopeOf(x), ob) as (Prior & { fingerprint: string })[]
    ).map(({ fingerprint: _, ...r }) => ({ ...r }));
    const settled = prior.reduce((n, r) => n + r.amount, 0);
    const out = (
      status: Settlement["status"],
      message: string,
    ): Settlement => ({
      status,
      settled,
      prior: prior.map(({ fingerprint: _, ...r }) => r),
      related,
      message,
    });
    if (!prior.length)
      return out(
        "NEW",
        related.length
          ? "No earlier payment on this exact bill. The ledger holds an earlier payment on the same invoice number and references with different amounts: check it is not the same bill."
          : "No earlier payment on this bill.",
      );
    const last = prior[prior.length - 1]!;
    if (prior.some((r) => r.fingerprint === fp))
      return out(
        "DUPLICATE",
        `Duplicate payment prevented. This bill was already paid: ${settled} INR, receipt ${last.receipt} at ${last.posted}. Additional payment permitted: 0.`,
      );
    if (x.paid !== null && x.paid >= settled)
      return out(
        "TOP_UP",
        `Earlier payments on this bill total ${settled} INR and this file's history records ${x.paid} paid, so only the remaining due can be proposed, through a fresh approval.`,
      );
    return out(
      "RECONCILE",
      `The ledger shows ${settled} INR already paid on this bill (receipt ${last.receipt}), but this file's history shows ${x.paid ?? "unknown"} paid. Nothing can be paid until the history and the ledger agree.`,
    );
  }
  /** "" when the memory allows a payment, otherwise the reason it refuses. */
  memoryBlock(): string {
    if (this.receipt()) return "";
    const m = this.memory();
    return m.status === "DUPLICATE" || m.status === "RECONCILE"
      ? m.message
      : "";
  }
  receipt() {
    return (
      this.db.prepare("SELECT * FROM receipts WHERE run=?").get(this.run) ??
      null
    );
  }
  hash(id: string, expires: number) {
    return createHash("sha256")
      .update(
        JSON.stringify([
          this.run,
          id,
          expires,
          this.x,
          "v2",
          "COLLECT_DEMO",
          "MOCK_4821",
          this.solver(this.x),
        ]),
      )
      .digest("hex");
  }
  read(tool: string, refs: string[] = []) {
    const x = this.x,
      all = refsOf(x);
    if (
      !reads.includes(tool) ||
      !distinct(refs) ||
      refs.some((r) => !all.includes(r))
    )
      throw Error("Invalid selection");
    this.log.push({ tool, refs });
    for (const k of refs.length ? refs.map((r) => tool + ":" + r) : [tool])
      this.observed.add(k);
    switch (tool) {
      case "read_invoice":
        return {
          invoice: x.invoice,
          claims: x.claims,
          gate: early(x),
          paths: ["/invoice", "/claims"],
        };
      case "read_terms":
        return {
          rate: x.rate,
          part: x.part,
          cutoff: x.cutoff,
          paths: ["/rate", "/part", "/cutoff"],
        };
      case "read_bank_control":
        return { bank_net: x.bank_net, path: "/bank_net" };
      case "read_history":
        return {
          credited: x.credited,
          paid: x.paid,
          paths: ["/credited", "/paid"],
        };
      case "get_receipt":
        return { receipt: this.receipt() };
      case "compile_review":
        return this.compile();
      default:
        return {
          records: refs.map((ref) => {
            const i = x.proofs.findIndex((p) => p.ref === ref),
              p = x.proofs[i];
            if (!p) return { ref, missing: true, path: "/proofs" };
            const path = "/proofs/" + i;
            if (tool === "get_assignments")
              return { ref, assigned: p.assigned, path };
            if (tool === "inspect_adjustments")
              return { ref, pending: p.pending, reversed: p.reversed, path };
            return {
              ref,
              received: p.received,
              settled: p.settled,
              has_adjustments: !!(p.pending || p.reversed),
              path,
            };
          }),
        };
    }
  }
  compile() {
    if (this.incomplete) return { status: "INCOMPLETE", execution_ceiling: 0 };
    const x = this.x,
      need = (...keys: string[]) => keys.filter((k) => !this.observed.has(k));
    const missing = (keys: string[]) => {
      if (++this.repairs > 2) {
        this.incomplete = true;
        return { status: "INCOMPLETE", execution_ceiling: 0 };
      }
      return { status: "NEEDS_EVIDENCE", needs_evidence: keys };
    };
    if (need("read_invoice").length) return missing(["read_invoice"]);
    if (!early(x)) {
      // Name every read that is still missing in one response, so a single
      // repair round can supply them all. Proof facts are consulted only for
      // refs whose own reads were observed.
      const keys = need("read_history", "read_terms");
      const unknownHistory =
        this.observed.has("read_history") &&
        (x.paid === null || x.credited === null);
      if (!unknownHistory) {
        let invalid = false;
        for (const r of refsOf(x)) {
          const p = x.proofs.find((q) => q.ref === r);
          const basic = need("get_assignments:" + r, "get_bank_summary:" + r);
          if (basic.length) {
            keys.push(...basic);
            continue;
          }
          // A proven PROOF or CONFLICT ref ends the walk: nothing after it
          // in gate order can matter.
          if (!p?.assigned || !p.received) {
            invalid = true;
            break;
          }
          if (
            (p.pending || p.reversed) &&
            need("inspect_adjustments:" + r).length
          ) {
            keys.push("inspect_adjustments:" + r);
            continue;
          }
          if (
            p.reversed > p.settled ||
            p.settled + p.pending !== x.claims.find((c) => c.ref === r)!.amount
          ) {
            invalid = true;
            break;
          }
        }
        if (!invalid) keys.push(...need("read_bank_control"));
      }
      if (keys.length) return missing(keys);
    }
    const projection = this.solver(x);
    // A payable result must be reproduced by the second implementation, written
    // separately from the policy text. If it is not, no amount is proposed.
    if (projection.action === "REVIEW" && !this.review) {
      const why = disagreement(x, projection);
      if (why) {
        this.verifyFailed = why;
        this.incomplete = true;
        return { status: "INCOMPLETE", execution_ceiling: 0 };
      }
    }
    this.last = projection;
    this.explanation = explain(x, projection);
    const gap =
      projection.stop === "BANK_GAP"
        ? refsOf(x).reduce((n, r) => {
            const p = x.proofs.find((a) => a.ref === r)!;
            return n + p.settled - p.reversed;
          }, 0) - x.bank_net!
        : undefined;
    let settlement: Settlement | undefined;
    if (projection.action === "REVIEW" && !this.receipt()) {
      settlement = this.settlement = this.memory();
      if (
        settlement.status === "DUPLICATE" ||
        settlement.status === "RECONCILE"
      ) {
        this.blocked = settlement;
        return {
          projection,
          gap,
          status: settlement.status,
          execution_ceiling: 0,
          evidence: this.explanation,
          settlement,
        };
      }
    }
    if (projection.action === "REVIEW" && !this.review) {
      const id = randomUUID();
      this.expires = Date.now() + 900000;
      this.review = Object.freeze({
        invoice: x.invoice,
        vendor: "COLLECT_DEMO",
        destination: "MOCK_4821",
        currency: "INR",
        amount: projection.due!,
        review_id: id,
        digest: this.hash(id, this.expires),
      });
    }
    return {
      projection,
      gap,
      status: projection.stop ? "STOP" : projection.action,
      execution_ceiling: projection.action === "REVIEW" ? projection.due : 0,
      evidence: this.explanation,
      payment: projection.action === "REVIEW" ? this.review : undefined,
      // Only shown when the ledger holds an earlier payment that matters here.
      ...(settlement &&
      (settlement.status !== "NEW" || settlement.related.length)
        ? { settlement }
        : {}),
    };
  }
  post(args: Payment) {
    if (
      !this.review ||
      this.incomplete ||
      !isDeepStrictEqual(this.review, args)
    )
      throw Error("BLOCKED");
    this.log.push({ tool: write, refs: [] });
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const existing = this.receipt();
      if (!existing) {
        if (this.denied) throw Error("BLOCKED");
        // Cross-run duplicate control: an invoice another run already paid is never paid again.
        if (this.paidElsewhere()) throw Error("BLOCKED");
        const result = this.solver(this.x);
        if (
          Date.now() > this.expires ||
          args.digest !== this.hash(args.review_id, this.expires) ||
          result.action !== "REVIEW" ||
          result.due !== args.amount ||
          disagreement(this.x, result)
        ) {
          this.stale = true;
          throw Error("STALE");
        }
        // Checked again inside the write lock: another session may have paid
        // this bill since the review was compiled.
        const m = this.memory();
        if (m.status === "DUPLICATE" || m.status === "RECONCILE") {
          this.settlement = this.blocked = m;
          throw Error(m.status);
        }
        const id = randomUUID(),
          posted = new Date().toISOString();
        this.db
          .prepare("INSERT INTO receipts VALUES(?,?,?,?,?,?,?)")
          .run(
            this.run,
            args.invoice,
            args.digest,
            id,
            args.amount,
            args.destination,
            posted,
          );
        // UNIQUE(obligation, fingerprint) is the last line: the same bill can
        // never hold two settlements, even if two writers raced past the check.
        this.db
          .prepare("INSERT INTO settlements VALUES(?,?,?,?,?,?,?,?)")
          .run(
            obligationOf(this.x),
            fingerprintOf(this.x),
            scopeOf(this.x),
            this.run,
            id,
            args.amount,
            this.x.paid,
            posted,
          );
      }
      const receipt = this.receipt();
      this.db.exec("COMMIT");
      return { receipt };
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }
}
