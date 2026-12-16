import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { solve, refsOf, early, distinct, type Invoice } from "./policy.ts";
import { explain, type Explanation } from "./evidence.ts";
import { z } from "zod";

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
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS receipts(run TEXT PRIMARY KEY, invoice TEXT, digest TEXT UNIQUE, id TEXT UNIQUE, amount INTEGER, destination TEXT, posted TEXT)",
    );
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
          solve(this.x),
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
    const projection = solve(x);
    this.last = projection;
    this.explanation = explain(x, projection);
    const gap =
      projection.stop === "BANK_GAP"
        ? refsOf(x).reduce((n, r) => {
            const p = x.proofs.find((a) => a.ref === r)!;
            return n + p.settled - p.reversed;
          }, 0) - x.bank_net!
        : undefined;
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
        const result = solve(this.x);
        if (
          Date.now() > this.expires ||
          args.digest !== this.hash(args.review_id, this.expires) ||
          result.action !== "REVIEW" ||
          result.due !== args.amount
        ) {
          this.stale = true;
          throw Error("STALE");
        }
        this.db
          .prepare("INSERT INTO receipts VALUES(?,?,?,?,?,?,?)")
          .run(
            this.run,
            args.invoice,
            args.digest,
            randomUUID(),
            args.amount,
            args.destination,
            new Date().toISOString(),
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
