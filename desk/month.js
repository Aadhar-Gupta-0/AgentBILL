// Month overview page. Reads GET /api/month, which computes every figure in code
// (src/month-view.ts over src/month.ts). This page only arranges those figures:
// it adds no amounts of its own, and it has no route that can pay.
// Drill-down: agency → invoice → recovery reference → calculation → source record.
import { h, icon, inr, reasonOf, STOPS } from "./kit.js";

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
let data = null, error = null, openAgency = null, openInvoice = null;

const FLAGS = { CLEAN: "Clean", WATCH: "Watch", ESCALATE: "Escalate" };
const STATUS = { REVIEW: "Payable on approval", HOLD: "Held", NO_PAY: "Nothing to pay", STOP: "Blocked" };
const pctOf = (s) => s + "%";

function kpi(label, value, note, tone) {
  return h("div.mo-kpi", { "data-tone": tone ?? "" }, h("span.mo-kpi-label", null, label), h("b.mo-kpi-value", null, value), h("span.mo-kpi-note", null, note));
}

function totals(t) {
  return h("section.mo-kpis", { "aria-label": "Month totals" },
    kpi("Commission billed", inr(t.billed), `${t.verified} verified invoices`),
    kpi("Verified commission earned", inr(t.earned), "counted by code from bank records"),
    kpi("Questioned commission", inr(t.questioned), `${pctOf(t.questioned_pct)} of billed · not savings, not recovered`, "warn"),
    kpi("Credited earlier", inr(t.credited), "credit notes on these invoices"),
    kpi("Paid earlier", inr(t.paid), "already paid on these invoices"),
    kpi("Due now", inr(t.due), "earned, less credits and earlier payments"),
    kpi("Eligible for release", inr(t.releasable), "REVIEW invoices only · each needs its own TrueForge approval", "ok"),
    kpi("Blocked invoices", String(t.blocked.length), t.blocked.map((b) => `${b.id} · ${STOPS[b.stop] ?? b.stop}`).join(", ") || "none", t.blocked.length ? "bad" : ""),
    kpi("Agencies needing attention", `${t.attention} of ${data.agencies.length}`, "WATCH or ESCALATE", t.attention ? "warn" : ""));
}

function recordRows(inv) {
  return inv.accounts.map((a) => {
    const rec = inv.records.find((r) => r.ref === a.ref);
    const p = rec?.proof;
    const claimed = (rec?.claims ?? []).reduce((n, c) => n + c.amount, 0);
    const calc = p
      ? `Claimed ${inr(claimed)} · bank settled ${inr(p.settled)}, reversed ${inr(p.reversed)}, pending ${inr(p.pending)} · assigned ${p.assigned ?? "—"}, received ${p.received ?? "—"} · rate ${inv.rate}%`
      : "No bank record for this reference.";
    return h("tr", null,
      h("th", { scope: "row" }, a.ref),
      h("td.mo-why", { title: reasonOf(a.reason).why }, reasonOf(a.reason).plain),
      h("td.num", null, inr(a.fee_earned)),
      h("td.num", { "data-q": a.fee_questioned > 0 }, inr(a.fee_questioned)),
      h("td.mo-calc", null, calc),
      h("td.mo-src", null, h("code", null, a.source)));
  });
}

function invoiceDetail(inv) {
  if (!inv.projection)
    return h("div.mo-detail", null, h("p.mo-block", null, icon("stop"), `Blocked: ${STOPS[inv.stop] ?? inv.stop}. No totals are shown and nothing can be paid. ${inv.next_step}`), h("p.mo-src-line", null, "Source ", h("code", null, inv.source)));
  const p = inv.projection;
  return h("div.mo-detail", null,
    h("p.mo-formula", null, `Billed ${inr(p.gross)} − credits ${inr(inv.credited)} = net ${inr(p.net_bill)} · earned ${inr(p.earned)} · paid earlier ${inr(inv.paid)} · due now ${inr(p.due)} · questioned ${inr(p.dispute)}`),
    h("table.grid.mo-grid", null,
      h("thead", null, h("tr", null, ["Recovery", "Finding", "Fee earned", "Fee questioned", "Calculation from the bank record", "Source"].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", null, recordRows(inv))),
    h("p.mo-next", null, h("b", null, "Next step: "), inv.next_step));
}

function invoicesOf(agency) {
  const list = data.invoices.filter((v) => v.agency === agency);
  return h("div.mo-invoices", null,
    h("table.grid.mo-grid", null,
      h("thead", null, h("tr", null, ["Invoice", "Status", "Billed", "Earned", "Questioned", "Due now", ""].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", null, list.flatMap((v) => {
        const open = openInvoice === v.id, p = v.projection;
        const row = h("tr.mo-row", { "data-open": open, tabindex: 0, role: "button", "aria-expanded": String(open), "data-k": "inv-" + v.id,
          onclick: () => { openInvoice = open ? null : v.id; paint(); },
          onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openInvoice = open ? null : v.id; paint(); } } },
          h("th", { scope: "row" }, v.id),
          h("td", null, h("span.mo-status", { "data-status": v.status }, STATUS[v.status] ?? v.status)),
          h("td.num", null, p ? inr(p.gross) : "—"),
          h("td.num", null, p ? inr(p.earned) : "—"),
          h("td.num", { "data-q": p?.dispute > 0 }, p ? inr(p.dispute) : "—"),
          h("td.num", null, p ? inr(p.due) : "—"),
          h("td.mo-chev", null, icon(open ? "minus" : "plus")));
        return open ? [row, h("tr.mo-sub", null, h("td", { colspan: 7 }, invoiceDetail(v)))] : [row];
      }))));
}

function agencies() {
  return h("section.mo-section", { "aria-label": "Agency performance" },
    h("h2.mo-h", null, "Agency performance"),
    h("p.mo-rule", null, data.rule),
    h("table.grid.mo-grid.mo-agencies", null,
      h("thead", null, h("tr", null, ["Agency", "Invoices", "Billed", "Earned", "Questioned", "Questioned %", "Due now", "Risk", "Recommended next action", ""].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", null, data.agencies.flatMap((a) => {
        const open = openAgency === a.agency;
        const row = h("tr.mo-row", { "data-open": open, tabindex: 0, role: "button", "aria-expanded": String(open), "data-k": "agency-" + a.agency,
          onclick: () => { openAgency = open ? null : a.agency; openInvoice = null; paint(); },
          onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openAgency = open ? null : a.agency; openInvoice = null; paint(); } } },
          h("th", { scope: "row" }, a.agency),
          h("td.num", null, a.blocked.length ? `${a.invoices} (${a.blocked.length} blocked)` : String(a.invoices)),
          h("td.num", null, inr(a.billed)),
          h("td.num", null, inr(a.earned)),
          h("td.num", { "data-q": a.questioned > 0 }, inr(a.questioned)),
          h("td.num", null, pctOf(a.questioned_pct)),
          h("td.num", null, inr(a.due)),
          h("td", null, h("span.mo-flag", { "data-flag": a.flag }, FLAGS[a.flag] ?? a.flag)),
          h("td.mo-next-cell", null, a.next),
          h("td.mo-chev", null, icon(open ? "minus" : "plus")));
        return open ? [row, h("tr.mo-sub", null, h("td", { colspan: 10 }, invoicesOf(a.agency)))] : [row];
      }))));
}

function live(l) {
  if (!l) return h("p.mo-live", null, "No recorded live month-end run was found.");
  return h("section.mo-section", { "aria-label": "Recorded live run" },
    h("h2.mo-h", null, "Recorded live month-end run"),
    h("p.mo-live", null,
      `${l.model} through TrueForge · ${l.subAgents} read-only sub-agents · ${l.audited} of ${data.total.invoices} invoices audited · `,
      `${l.tokens?.toLocaleString("en-IN") ?? "—"} tokens · ${l.totalMs ? (l.totalMs / 1000).toFixed(1) + " s" : "—"} · cost ${l.costUsd === null ? "not reported by the provider" : "$" + l.costUsd}`,
      l.schedule ? ` · TrueForge schedule ${l.schedule.cron} (${l.schedule.timezone})` : "",
      ` · playbook Skill ${l.skill.attached ? "attached" : "not attached: " + l.skill.reason}`),
    h("p.mo-live", null, "Record: ", h("code", null, l.file), ". The figures above are recomputed by code now; the run's agent only delegated, quoted and explained them."));
}

function paint() {
  const el = $("mo-root");
  el.replaceChildren();
  if (error) { el.append(h("p.lane-error", { role: "alert" }, icon("alert"), error)); return; }
  if (!data) { el.append(h("p.mo-state", null, "Loading the month…")); return; }
  $("mo-meta").textContent = `${data.month} · ${data.total.invoices} invoices · every figure computed by code from the files. Read-only: nothing here can pay.`;
  el.append(totals(data.total), agencies(), live(data.live));
}

async function load() {
  try {
    const r = await fetch("/api/month");
    if (!r.ok) throw Error(`The server answered ${r.status}.`);
    data = await r.json();
  } catch (e) {
    error = "The month could not be loaded. " + (e?.message ?? "") + " Check that the desk server is running.";
  }
  paint();
}

$("theme").setAttribute("aria-checked", String(root.dataset.theme === "paper"));
$("theme").addEventListener("click", () => {
  const paper = root.dataset.theme !== "paper";
  if (paper) root.dataset.theme = "paper"; else delete root.dataset.theme;
  $("theme").setAttribute("aria-checked", String(paper));
  try { localStorage.setItem("agentbill.theme", paper ? "paper" : "carbon"); } catch {}
});
paint();
load();
