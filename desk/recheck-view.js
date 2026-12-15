// Re-check against later evidence view. renderRecheck(root, data) draws one report exactly as the API
// served it (GET /api/recheck/:id). It makes no requests and computes no money: every
// figure on screen is a value from the report. Every served string reaches the page as a
// text node, including uploaded file names.
import { h, icon, inr, BLANK } from "./kit.js";

const STATUS = {
  UNCHANGED: { text: "Unchanged", tone: "ok", icon: "check" },
  CHANGED: { text: "Changed", tone: "warn", icon: "differ" },
  NOT_RECHECKED: { text: "Not re-checked", tone: "mute", icon: "minus" },
  MISMATCHED: { text: "Evidence does not match", tone: "block", icon: "alert" },
};
const WHY = {
  NO_EVIDENCE: "No later evidence was supplied. Not assumed unchanged.",
  NO_RESULT: "The run ended without a compiled result, so there is nothing to compare.",
  FORMAT: "The later file is not a valid input",
  WRONG_INVOICE: "The later file names a different invoice",
  IMMUTABLE_CHANGED: "The later file changes a field that cannot change after the fact",
  AMBIGUOUS: "More than one later file names this invoice",
  UNKNOWN_INVOICE: "The later file names an invoice that is not in scope",
};
const outcome = (o) => (!o ? BLANK : o.stop ? "Stop: " + o.stop : `${o.action} · due ${inr(o.due)}`);
const money = (n) => (n === null || n === undefined ? BLANK : inr(n));
const delta = (n) => (n === null ? BLANK : n > 0 ? "+" + inr(n) : n < 0 ? "−" + inr(-n) : inr(0));
const raw = (v) => (v === null || v === undefined ? "null" : String(v));

function note(l) {
  if (l.status === "NOT_RECHECKED") return WHY[l.reason] ?? String(l.reason);
  if (l.status === "MISMATCHED") return (WHY[l.reason] ?? String(l.reason)) + (l.pointer ? " at " + l.pointer : "") + ".";
  const out = [];
  if (l.status === "UNCHANGED") out.push("Same result.");
  else if (l.now_stop) out.push(`Now a stop (${l.now_stop}). No amount is reported.`);
  if (l.decision === "denied" && !l.posted) out.push("Denied: nothing was paid, so nothing to claw back.");
  if (l.held) out.push(`${inr(l.held)} is due but held.`);
  if ((l.flags ?? []).includes("LEDGER_EXCEPTION")) out.push("See ledger tie-out.");
  if ((l.flags ?? []).includes("PAID_ROSE_BY_RECEIPT")) out.push("Check that paid is not counting this receipt.");
  if ((l.flags ?? []).includes("RESULT_NOT_REPRODUCED")) out.push("Stored result does not reproduce from the stored input.");
  return out.join(" ");
}

const tile = (label, value, sub, tone) =>
  h("div.step", { "data-tone": tone }, h("span.step-label", null, label), h("b", null, value), h("small", null, sub));
const table = (cls, head, rows) =>
  h("div.table-wrap", null, h("table.grid.rc-grid" + (cls ? "." + cls : ""), null,
    h("thead", null, h("tr", null, head.map(([t, n]) => h(n ? "th.n" : "th", { scope: "col" }, t)))),
    h("tbody", null, rows)));
const sec = (cls, title, count, ...kids) =>
  h("section.recon." + cls, null, h("div.sec-head", null, h("h2", null, title, count != null ? h("span.count", null, String(count)) : null)), ...kids);

function working(l) {
  return h("details.rc-work", null,
    h("summary", null, h("b", null, l.invoice), " · ", STATUS[l.status]?.text ?? l.status, l.evidence ? [" · ", h("code", null, l.evidence.file)] : null),
    h("ol.rc-steps", null, l.working.map((w) => h("li", null, w))),
    l.rows.length ? table("rc-rows", [["Ref"], ["Old reason"], ["Old fee", 1], ["New reason"], ["New fee", 1], ["Fee change", 1]],
      l.rows.map((c) => h("tr", null,
        h("th.ref", { scope: "row" }, c.ref), h("td", null, c.old ? c.old.reason : BLANK), h("td.n", null, c.old ? inr(c.old.fee) : BLANK),
        h("td", null, c.new.reason), h("td.n", null, inr(c.new.fee)), h("td.n", null, delta(c.fee_delta))))) : null,
    l.fields.length ? table("rc-fields", [["Changed field"], ["Ref"], ["Was", 1], ["Now", 1]],
      l.fields.map((f) => h("tr", null,
        h("th", { scope: "row" }, h("code", null, f.pointer)), h("td", null, f.ref ?? BLANK), h("td.n", null, raw(f.old)), h("td.n", null, raw(f.new))))) : null);
}

export function renderRecheck(root, data) {
  const r = data?.report;
  if (!r?.summary || !Array.isArray(r.invoices)) {
    root.replaceChildren(h("p.empty.rc-empty", null, "No report yet. Choose the later evidence files and run the re-check."));
    return;
  }
  const s = r.summary, t = r.tieout ?? { ok: true, findings: [], receipts: 0, approvals: 0 };
  const kids = [
    h("section.flow.rc-totals", { "aria-label": "Totals" },
      h("div.steps", null,
        tile("Invoices in scope", String(s.in_scope), `${s.rechecked} re-checked · ${s.not_rechecked} not re-checked · ${s.mismatched} mismatched`),
        tile("Re-checked", String(s.rechecked), `${s.unchanged} unchanged · ${s.changed} changed` + (s.now_stopped ? ` · ${s.now_stopped} now a stop` : "")),
        tile("Clawback candidates", inr(s.clawback_total), "paid for more than is now earned", s.clawback_total ? "block" : null),
        tile("Top-up candidates", inr(s.topup_total), "payable on the next invoice", s.topup_total ? "ok" : null)),
      h("p.rc-scope", null,
        `Refs billed on more than one invoice: ${s.duplicates}. Invoices audited in more than one run: ${s.repeat_invoices}. Ledger tie-out: ${s.tieout}` +
        (s.tieout_findings ? ` (${s.tieout_findings} finding${s.tieout_findings === 1 ? "" : "s"})` : "") + ". " +
        (s.held_total ? `Due but held: ${inr(s.held_total)}. ` : "") +
        `Runs still in flight and left out: ${Number(data.open_runs) || 0}. Receipts from before this server started and left out: ${Number(data.earlier_receipts) || 0}.`),
      h("p.rc-scope", null, "Candidates only. Nothing here is paid or recovered, and no model was used.")),
    sec("rc-invoices", "Each invoice, re-checked", r.invoices.length,
      r.invoices.length
        ? table(null, [["Invoice"], ["Decision"], ["Posted", 1], ["Original"], ["Later"], ["Status"], ["Clawback", 1], ["Top-up", 1], ["Note"]],
            r.invoices.map((l) => {
              const m = STATUS[l.status] ?? { text: String(l.status), tone: "mute", icon: "dot" };
              return h("tr", { "data-status": l.status, title: "Run " + l.run },
                h("th.ref", { scope: "row" }, l.invoice),
                h("td", null, l.decision), h("td.n", null, inr(l.posted)),
                h("td", null, outcome(l.original)), h("td", null, outcome(l.later)),
                h("td", null, h("span.chip", { "data-tone": m.tone }, icon(m.icon), m.text)),
                h("td.n.rc-claw", { "data-on": l.clawback > 0 }, money(l.clawback)),
                h("td.n.rc-top", { "data-on": l.topup > 0 }, money(l.topup)),
                h("td.rc-note", null, note(l)));
            }))
        : h("p.empty", null, "The server holds no finished runs, so there is nothing to re-check.")),
  ];
  const worked = r.invoices.filter((l) => l.working?.length);
  if (worked.length) kids.push(sec("rc-working", "Working", worked.length, worked.map(working)));
  kids.push(sec("rc-problems", "Evidence that could not be used", r.evidence_problems.length,
    r.evidence_problems.length
      ? table(null, [["File"], ["Problem"], ["Pointer"], ["Invoice"]],
          r.evidence_problems.map((p) => h("tr", null,
            h("th", { scope: "row" }, p.file), h("td", null, WHY[p.code] ?? String(p.code)), h("td", null, p.pointer ? h("code", null, p.pointer) : BLANK), h("td", null, p.invoice ?? BLANK))))
      : h("p.empty", null, "Every later file matched an invoice in scope.")));
  kids.push(sec("rc-dups", "Refs billed on more than one invoice", r.duplicates.length,
    r.duplicates.length
      ? r.duplicates.map((d) => [
          h("p.rc-dup", null, h("b", null, d.ref), ` is billed on ${d.invoices.length} invoices. `,
            d.paid_first ? `Paid first: ${d.paid_first.invoice}, posted ${d.paid_first.posted}.` : "None of them has a receipt."),
          table(null, [["Invoice"], ["Line"], ["Amount", 1], ["Original reason"], ["Fee earned", 1], ["Receipt"]],
            d.occurrences.flatMap((o) => o.lines.map((c) => h("tr", { title: "Run " + o.run },
              h("th.ref", { scope: "row" }, o.invoice), h("td", null, c.id), h("td.n", null, inr(c.amount)),
              h("td", null, o.reason ?? BLANK), h("td.n", null, money(o.fee)),
              h("td", null, o.receipt ? `${inr(o.receipt.amount)} posted ${o.receipt.posted}` : "none")))))])
      : h("p.empty", null, "No recovery reference appears on two different invoices.")));
  if (r.repeats.length)
    kids.push(sec("rc-repeats", "Invoices audited in more than one run", r.repeats.length,
      h("ul.rc-list", null, r.repeats.map((p) => h("li", null,
        h("b", null, p.invoice), `: ${p.runs.length} runs (${p.same_input ? "identical input" : "different inputs"}), ${p.receipts} receipt(s) totalling ${inr(p.posted)}. Read its lines together.`)))));
  kids.push(sec("rc-tieout", "Ledger tie-out", null,
    h("p.rc-tie", { "data-ok": String(!!t.ok) }, icon(t.ok ? "check" : "alert"),
      `${t.ok ? "Ties out" : "Does not tie out"}. Receipts written: ${t.receipts}. Approvals given: ${t.approvals}.`),
    t.findings.length
      ? table(null, [["Finding"], ["Invoice"], ["Expected", 1], ["Actual", 1], ["Detail"]],
          t.findings.map((f) => h("tr", { title: f.run ? "Run " + f.run : null },
            h("th", { scope: "row" }, f.code), h("td", null, f.invoice ?? BLANK), h("td.n", null, raw(f.expected ?? BLANK)), h("td.n", null, raw(f.actual ?? BLANK)), h("td.rc-note", null, f.detail))))
      : null));
  root.replaceChildren(...kids.flat(Infinity).filter(Boolean));
}
