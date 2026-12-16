// Month overview for the desk: per-agency scorecards and per-invoice drill-down,
// computed by the same deterministic code the month-end agent's tools use
// (src/month.ts). Read-only: no run, approval or ledger is touched, and no
// figure comes from a model. The recorded live month-end run is attached as
// metadata only (who ran it, how many sub-agents, tokens, time).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "./policy.ts";
import { scan, audit, summarize, type Flag } from "./month.ts";

export const MONTH_DIR = "eval/month/2026-12";
const LIVE_DIR = "qa/live/month-haiku-5-5";

/** What the controller should do next, by flag. Wording only; no figure. */
export const NEXT: Record<Flag, string> = {
  CLEAN: "Release each verified due through its own TrueForge approval.",
  WATCH: "Send the discrepancy schedule; release only the verified due.",
  ESCALATE: "Hold releases for this agency until its blocked invoices are resolved.",
};

function liveRecord() {
  try {
    const file = readdirSync(LIVE_DIR).filter((f) => f.endsWith(".json")).sort().pop();
    if (!file) return null;
    const r = JSON.parse(readFileSync(join(LIVE_DIR, file), "utf8"));
    return {
      file: LIVE_DIR + "/" + file,
      model: String(r.model ?? ""),
      status: String(r.status ?? ""),
      subAgents: Array.isArray(r.subAgents) ? r.subAgents.length : null,
      audited: Array.isArray(r.audited) ? r.audited.length : null,
      tokens: Number.isInteger(r.tokens) ? r.tokens : null,
      totalMs: Number.isInteger(r.totalMs) ? r.totalMs : null,
      costUsd: typeof r.costUsd === "number" ? r.costUsd : null,
      schedule: r.schedule?.cron ? { cron: String(r.schedule.cron), timezone: String(r.schedule.timezone ?? "") } : null,
      skill: { attached: !!r.skill?.attached, reason: String(r.skill?.reason ?? "") },
    };
  } catch {
    return null;
  }
}

export function monthOverview(dir = MONTH_DIR) {
  const entries = scan(dir);
  const findings = entries.map(audit);
  const { agencies, total, rule } = summarize(findings);
  const invoices = entries.map((e, i) => {
    const f = findings[i]!;
    let x: ReturnType<typeof load> | null = null;
    try {
      x = load(e.file);
    } catch {
      x = null;
    }
    return {
      ...f,
      credited: x?.credited ?? null,
      paid: x?.paid ?? null,
      rate: x?.rate ?? null,
      // Each recovery's claim line and bank record, exactly as in the file.
      records: f.accounts.map((a) => {
        const proof = x?.proofs.find((p) => p.ref === a.ref) ?? null;
        const claims = x?.claims.filter((c) => c.ref === a.ref) ?? [];
        return { ref: a.ref, claims, proof };
      }),
    };
  });
  const sum = (k: "credited" | "paid") =>
    invoices.reduce((n, v) => n + (v.projection && Number.isInteger(v[k]) ? (v[k] as number) : 0), 0);
  return {
    month: dir,
    rule,
    total: {
      ...total,
      credited: sum("credited"),
      paid: sum("paid"),
      // Only REVIEW invoices can be paid, each through its own native approval.
      releasable: invoices.reduce((n, v) => n + (v.status === "REVIEW" && v.projection ? v.projection.due : 0), 0),
      attention: agencies.filter((a) => a.flag !== "CLEAN").length,
    },
    agencies: agencies.map((a) => ({ ...a, next: NEXT[a.flag] })),
    invoices,
    live: liveRecord(),
  };
}
