import { randomUUID } from "node:crypto";
import { Audit } from "../audit.ts";
import type { Explanation } from "../evidence.ts";
import type { Invoice } from "../policy.ts";
import { buildReview } from "../pack.ts";
import { PackJob, type Packer } from "../pack-job.ts";
import type {
  Metered,
  Projection,
  RunEvent,
  RunResult,
  Runner,
  Snapshot,
  State,
} from "./types.ts";
// Re-check against later evidence (additive): plain records of finished runs.
import { digestOf, type LedgerReceipt, type RunRecord } from "../recheck.ts";
import { readLedger, receiptsOf } from "./recheck.ts";
import { taxOn } from "../tax.ts";
import { verifyAudit } from "../verify.ts";

type Entry = {
  id: string;
  audit: Audit;
  sessionUrl: string | null;
  pending: boolean;
  choice: "" | "allow" | "deny";
  ended: boolean;
  failed: boolean;
  status: string;
  converted?: string;
  // Dispute pack prepared after the run ended (src/pack-job.ts). Absent until one is started.
  pack?: PackJob;
  // TrueForge's meter for the finished turn, as the runner returned it. Absent when none was reported.
  metered?: Metered;
};
/** A runner's meter is served only if every figure is a finite, non-negative number. */
function isMetered(m: unknown): m is Metered {
  if (!m || typeof m !== "object") return false;
  const v = m as Record<string, unknown>;
  const ok = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0;
  return (
    (v.costUsd === null || ok(v.costUsd)) &&
    ok(v.inputTokens) &&
    ok(v.outputTokens) &&
    ok(v.modelCalls) &&
    ok(v.activeMs)
  );
}
const MESSAGES = {
  fault: "Runtime fault before a verified result. Start a fresh upload.",
  repairs: "Evidence repair limit reached. No amount was proposed.",
  noReceipt:
    "Approval was recorded but no receipt exists. No debit is asserted.",
  noRequest: "A review was compiled but no payment request was completed.",
  stale: "The review expired or its evidence changed. A fresh run is required.",
  // Cross-run duplicate control (src/audit.ts paidElsewhere). Not a fault: do not upload again.
  duplicate: (id: string) =>
    `This invoice, identical in content, was already paid in an earlier run (receipt ${id}). No second payment was made.`,
};
const httpUrl = (s: unknown) => {
  try {
    const u = new URL(String(s));
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
};

// A served fact must have been returned to the investigator by a recorded
// read. Unseen proof fields never reach the desk, even on an early stop.
function seen(a: Audit, ptr: string): boolean {
  const o = a.observed,
    part = ptr.split("/");
  switch (part[1]) {
    case "invoice":
    case "claims":
      return o.has("read_invoice");
    case "rate":
    case "part":
    case "cutoff":
      return o.has("read_terms");
    case "credited":
    case "paid":
      return o.has("read_history");
    case "bank_net":
      return o.has("read_bank_control");
    case "proofs": {
      const p = a.x.proofs[Number(part[2])];
      if (!p) return false;
      const has = (t: string) => o.has(t + ":" + p.ref);
      switch (part[3]) {
        case "assigned":
          return has("get_assignments");
        case "received":
        case "settled":
          return has("get_bank_summary");
        case "pending":
        case "reversed":
          // A clean summary returns verified zeros for both fields.
          return (
            has("inspect_adjustments") ||
            (has("get_bank_summary") && !p.pending && !p.reversed)
          );
        case "ref":
          // read_invoice discloses the structural KEYS gate over proof refs.
          return (
            has("get_assignments") ||
            has("get_bank_summary") ||
            has("inspect_adjustments") ||
            a.last?.stop === "KEYS"
          );
      }
    }
  }
  return false;
}
function observedOnly(a: Audit, e: Explanation): Explanation {
  return {
    bankGap: e.bankGap,
    items: e.items.map((i) => ({
      ...i,
      facts: i.facts.filter((f) => seen(a, f.pointer)),
    })),
    draft: e.draft.map((d) => ({ ...d })),
    nextStep: e.nextStep,
  };
}

export class Runs {
  private entries = new Map<string, Entry>();
  private runner: Runner;
  private mode: "live" | "fixture";
  private ledger: string;
  private baseUrl?: string;
  private maxActive: number;
  private maxKept: number;
  private packer?: Packer;
  constructor(o: {
    runner: Runner;
    packer?: Packer;
    mode: "live" | "fixture";
    ledger?: string;
    baseUrl?: string;
    maxActive?: number;
    maxKept?: number;
  }) {
    this.runner = o.runner;
    this.packer = o.packer;
    this.mode = o.mode;
    this.ledger = o.ledger ?? ":memory:";
    this.baseUrl = o.baseUrl;
    this.maxActive = o.maxActive ?? 6;
    this.maxKept = o.maxKept ?? 48;
  }
  get active() {
    let n = 0;
    for (const e of this.entries.values()) if (!e.ended) n++;
    return n;
  }
  // Returns null when too many investigations are already in flight.
  // `converted` is the JSON text a CSV upload was converted to by code.
  start(x: Invoice, converted?: string): string | null {
    if (this.active >= this.maxActive) return null;
    this.evict();
    const entry: Entry = {
      id: randomUUID(),
      audit: new Audit(x, this.ledger),
      sessionUrl: null,
      pending: false,
      choice: "",
      ended: false,
      failed: false,
      status: "",
      converted,
    };
    // Cross-run duplicate control: the same invoice, identical in content, already paid here.
    const digest = digestOf(x);
    entry.audit.priorPayment = () => this.paidBefore(digest, entry.audit.run);
    this.entries.set(entry.id, entry);
    // Every callback closes over this entry alone, so a late event from an
    // older run can only ever reach its own record.
    const onEvent = (e: RunEvent) => this.apply(entry, e);
    Promise.resolve()
      .then(() => this.runner(entry.audit, onEvent))
      .then(
        (r) => this.finish(entry, r),
        (err) => {
          console.error("Run", entry.id, "failed:", String(err).slice(0, 300));
          // A fault after an observed terminal event cannot rewrite the outcome.
          if (!entry.ended) entry.failed = true;
          entry.ended = true;
        },
      );
    return entry.id;
  }
  private apply(entry: Entry, e: RunEvent) {
    if (entry.ended || !e || typeof e !== "object") return;
    if (e.kind === "session") entry.sessionUrl ??= httpUrl(e.url);
    else if (e.kind === "pending") entry.pending = true;
    else if (e.kind === "decision") {
      if (entry.choice || (e.choice !== "allow" && e.choice !== "deny")) return;
      entry.choice = e.choice;
      if (e.choice === "deny") entry.audit.denied = true;
    } else if (e.kind === "terminal") {
      entry.status = String(e.status);
      entry.ended = true;
    }
  }
  private finish(entry: Entry, r: RunResult) {
    if (!entry.ended) entry.status = String(r?.status ?? "");
    // Only an observed decision event counts as a human decision. The
    // returned choice may come from a runtime guard, so it never turns a
    // run into DENIED.
    if (!entry.sessionUrl && r?.session && this.baseUrl)
      entry.sessionUrl = httpUrl(
        this.baseUrl + "/sessions/" + encodeURIComponent(r.session),
      );
    if (isMetered(r?.metered)) {
      const { costUsd, inputTokens, outputTokens, modelCalls, activeMs } = r.metered;
      entry.metered = { costUsd, inputTokens, outputTokens, modelCalls, activeMs };
    }
    entry.ended = true;
  }
  /** A receipt held by another run on an invoice with this digest: open runs, then finished ones. */
  private paidBefore(digest: string, run: string): { run: string; id: string } | null {
    for (const e of this.entries.values()) {
      if (e.audit.run === run || digestOf(e.audit.x) !== digest) continue;
      const r = e.audit.receipt() as { id?: unknown } | null;
      if (r) return { run: e.audit.run, id: String(r.id) };
    }
    const runs = new Set<string>();
    for (const k of this.kept.values()) if (k.digest === digest && k.ledger !== run) runs.add(k.ledger);
    if (!runs.size) return null;
    const rows = this.ledger === ":memory:" ? this.keptReceipts : readLedger(this.ledger);
    const hit = rows.find((r) => runs.has(r.run));
    return hit ? { run: hit.run, id: hit.id } : null;
  }
  private evict() {
    if (this.entries.size < this.maxKept) return;
    for (const [id, e] of this.entries) {
      if (!e.ended || e.pack?.active) continue; // a pack in flight keeps its run
      this.keep(e); // re-check: the plain record outlives the entry
      e.audit.db.close();
      this.entries.delete(id);
      if (this.entries.size < this.maxKept) return;
    }
  }
  snapshot(id: string): Snapshot | null {
    const entry = this.entries.get(id);
    if (!entry) return null;
    const a = entry.audit;
    const row = a.receipt() as {
      id: string;
      amount: number;
      destination: string;
    } | null;
    // a.last is only ever written by an observed compile_review.
    const last = a.last
      ? (JSON.parse(JSON.stringify(a.last)) as Projection)
      : null;
    const action = last && "action" in last ? last.action : null;
    let state: State,
      error: string | null = null;
    if (row)
      state = "SUBMITTED"; // a stored receipt wins over any message
    else if (a.blocked)
      // The payment memory refused this bill: no review was offered, or the
      // write was refused inside the ledger lock.
      state = a.blocked.status as "DUPLICATE" | "RECONCILE";
    else if (!entry.ended) {
      if (entry.choice === "deny") state = "DENIED";
      else if (a.stale || (entry.pending && Date.now() > a.expires))
        state = "STALE";
      else state = entry.pending && !entry.choice ? "PENDING" : "RUNNING";
    } else if (entry.choice === "deny")
      // A recorded human refusal with no receipt is DENIED whatever status
      // the runtime ends with, including its own "DENIED" after a retry.
      state = "DENIED";
    else if (a.stale) state = "STALE";
    else if (entry.failed || entry.status !== "done" || !last) {
      state = "INCOMPLETE";
      error = a.incomplete ? MESSAGES.repairs : MESSAGES.fault;
    } else if (a.incomplete) {
      state = "INCOMPLETE";
      error = MESSAGES.repairs;
    } else if ("stop" in last) state = "STOP";
    else if (action !== "REVIEW") state = action!;
    else {
      state = "INCOMPLETE";
      error = entry.choice ? MESSAGES.noReceipt : MESSAGES.noRequest;
    }
    if (state === "STALE") error = MESSAGES.stale;
    if (state === "INCOMPLETE" && a.verifyFailed)
      error =
        "The independent check disagreed with the computed result, so no amount was proposed. " +
        a.verifyFailed;
    // An unpaid run on an invoice another run already paid says so, whatever the runtime ended with.
    const prior = !row && state !== "PENDING" && state !== "RUNNING" ? a.paidElsewhere() : null;
    if (prior && (state === "INCOMPLETE" || state === "STALE")) error = MESSAGES.duplicate(prior.id);
    const open = state === "RUNNING" || state === "PENDING";
    const history = a.observed.has("read_history");
    let evidence: Explanation | null = null;
    if (last && a.explanation) {
      evidence = observedOnly(a, a.explanation);
      if (row)
        evidence.items.push({
          ref: null,
          label: "Receipt",
          formula: `Posted ${row.amount} to ${row.destination} once. Receipt ${row.id}.`,
          facts: [],
        });
    }
    return {
      id: entry.id,
      invoice: a.x.invoice,
      mode: this.mode,
      state,
      sessionUrl: entry.sessionUrl,
      projection: last,
      credited: history ? a.x.credited : null,
      paid: history ? a.x.paid : null,
      ceiling: !last
        ? open
          ? null
          : 0
        : open && action === "REVIEW" && "due" in last
          ? last.due
          : 0,
      evidence,
      tools: a.log.map((l) => ({ tool: l.tool, refs: [...l.refs] })),
      ...(a.settlement &&
      (a.settlement.status !== "NEW" || a.settlement.related.length)
        ? { settlement: structuredClone(a.settlement) }
        : {}),
      receipt: row
        ? { id: row.id, amount: row.amount, destination: row.destination }
        : null,
      error,
      ...(last && "due" in last && last.due > 0
        ? { tax: taxOn(last.due, (history && a.x.paid) || 0) }
        : {}),
      ...(entry.converted === undefined
        ? {}
        : { source: "csv" as const, converted: entry.converted }),
      ...(entry.pack ? { pack: entry.pack.view() } : {}),
      ...(entry.metered ? { metered: { ...entry.metered } } : {}),
    };
  }
  /** Verify audit for one run: read-only checks (src/verify.ts). */
  verify(id: string) {
    const entry = this.entries.get(id);
    return entry ? verifyAudit(entry.audit as any) : null;
  }
  /* ---- dispute pack: starts only from a finished run that questions a fee ---- */
  startPack(
    id: string,
  ): { ok: true } | { ok: false; code: "NOT_FOUND" | "UNAVAILABLE" | "PACK_RUNNING" | "NOT_FINISHED" | "NOTHING_TO_DISPUTE"; message: string } {
    const entry = this.entries.get(id);
    const snap = this.snapshot(id);
    if (!entry || !snap) return { ok: false, code: "NOT_FOUND", message: "Unknown run." };
    if (!this.packer) return { ok: false, code: "UNAVAILABLE", message: "No dispute-pack agent is configured." };
    if (entry.pack?.active) return { ok: false, code: "PACK_RUNNING", message: "A dispute pack is already being prepared for this run." };
    // The pack gets a frozen copy of what the snapshot already serves, plus the invoice's
    // claim lines. It never receives the Audit, so it has no route to the ledger or to post().
    const review = buildReview({ runId: id, state: snap.state, projection: snap.projection, evidence: snap.evidence, x: entry.audit.x });
    if ("ok" in review) return review;
    const job = (entry.pack = new PackJob(review));
    const packer = this.packer;
    Promise.resolve()
      .then(() => packer(job))
      .then(
        () => job.end("FAILED", "The pack run ended without a result."),
        (err) => {
          console.error("Dispute pack for run", id, "failed:", String(err).slice(0, 300));
          job.end("FAILED", "Runtime fault while preparing the pack.");
        },
      );
    return { ok: true };
  }
  /** The controller's answer to the pack's open question. False when that question is not open. */
  answerPack(id: string, question: string, answer: string): boolean {
    return this.entries.get(id)?.pack?.answer(question, answer) ?? false;
  }
  // ---- Re-check against later evidence (additive) -------------------------------------
  // Detached, plain copies of what each finished run decided: validated input,
  // input digest, compiled result, the human decision and the receipt rows.
  // src/recheck.ts gets these and nothing else, so it cannot reach a ledger.
  private kept = new Map<string, RunRecord>();
  private keptReceipts: LedgerReceipt[] = [];
  private since = new Date().toISOString();
  private record(entry: Entry): RunRecord {
    const a = entry.audit;
    return {
      id: entry.id,
      ledger: a.run,
      input: structuredClone(a.x),
      digest: digestOf(a.x),
      // a.last is only ever written by an observed compile_review.
      result: a.last ? JSON.parse(JSON.stringify(a.last)) : null,
      decision:
        entry.choice === "allow"
          ? "approved"
          : entry.choice === "deny"
            ? "denied"
            : "none",
    };
  }
  private keep(entry: Entry) {
    this.kept.set(entry.id, this.record(entry));
    // A private in-memory ledger dies with its connection, so copy its rows.
    if (this.ledger === ":memory:")
      this.keptReceipts.push(...receiptsOf(entry.audit.db));
    // Bounded: the oldest plain records go first.
    for (const [id, old] of this.kept) {
      if (this.kept.size <= 2000) break;
      this.kept.delete(id);
      this.keptReceipts = this.keptReceipts.filter((r) => r.run !== old.ledger);
    }
  }
  // Every run that has finished or holds a receipt, as plain data, plus the
  // receipt rows read back from the ledger. `open` counts runs left out
  // because they are still in flight. `earlier` counts receipts a shared
  // ledger file holds from before this store existed: their runs are gone,
  // so they are outside the scope and are reported as a count, not hidden.
  recheckScope(): {
    runs: RunRecord[];
    receipts: LedgerReceipt[];
    open: number;
    earlier: number;
  } {
    const runs = [...this.kept.values()];
    const receipts = [...this.keptReceipts];
    let open = 0;
    for (const e of this.entries.values()) {
      const own = this.ledger === ":memory:" ? receiptsOf(e.audit.db) : [];
      if (!e.ended && !e.audit.receipt()) {
        open++;
        continue;
      }
      runs.push(this.record(e));
      receipts.push(...own);
    }
    // A shared ledger file is read once, through a read-only connection.
    let earlier = 0;
    if (this.ledger !== ":memory:")
      for (const r of readLedger(this.ledger))
        if (r.posted < this.since) earlier++;
        else receipts.push(r);
    return { runs, receipts, open, earlier };
  }
  // -------------------------------------------------------------------------
  close() {
    for (const e of this.entries.values()) e.pack?.end("FAILED", "The server stopped.");
    for (const e of this.entries.values()) e.audit.db.close();
    this.entries.clear();
  }
}
