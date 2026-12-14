// Evidence panel. renderPanel(root, snapshot, ref) draws the evidence for one recovery
// reference, or the invoice totals when ref is null. It reads only the snapshot it is given:
// no requests, no money decisions. Every served string reaches the page as a text node.
//
// Events (bubbling CustomEvents on root):
//   ab:pointer {pointer, value}  a source pointer was activated
//   ab:select  {ref}             the reader asked for another reference (null = totals)
import { h, icon, inr, num, signed, regroup, day, reasonOf, sourceOf, factAt, STOPS, BLANK } from "./kit.js";

const MONEY = /\/(amount|settled|reversed|pending|bank_net|credited|paid)$/;
const DATE = /\/(assigned|received|cutoff)$/;

function show(fact) {
  const { pointer: p, value: v } = fact;
  if (v === null) return "null · not supplied";
  if (typeof v === "boolean") return p === "/part" ? (v ? "true · part payment allowed" : "false · no part payment") : String(v);
  if (typeof v === "number") return MONEY.test(p) ? inr(v) : p === "/rate" ? v + "%" : num(v);
  return DATE.test(p) ? day(v) : String(v);
}

const emit = (root, type, detail) =>
  root.dispatchEvent(new CustomEvent(type, { detail, bubbles: true }));

const section = (title, ...kids) =>
  h("section.ab-sec", null, h("h3.ab-sec-title", null, title), ...kids);

function chip(code) {
  const r = reasonOf(code);
  return h("span.ab-chip", { "data-tone": r.tone }, icon(r.icon), r.text);
}

// Served formula, one step per sentence, digits regrouped for reading.
function formula(text) {
  const steps = String(text ?? "").split(/(?<=\.)\s+/).filter(Boolean);
  return h("ol.ab-formula", { "aria-label": "Calculation" },
    steps.map((s) => h("li", null, regroup(s.replace(/\.$/, "")))));
}

const FIELD = { amount: "Claimed", ref: "Reference", id: "Line ID", note: "Vendor note", assigned: "Assigned on", received: "Bank attempt", settled: "Settled", reversed: "Reversed", pending: "Pending", cutoff: "Cutoff", rate: "Fee rate", part: "Part payment", credited: "Posted credit", paid: "Already paid", bank_net: "Batch control" };
const recordName = (rec) => {
  const m = /^\/(claims|proofs)\/(\d+)$/.exec(rec);
  return !m ? (rec === "/" ? "Invoice level" : rec) : (m[1] === "claims" ? "Invoice line " : "Bank and assignment record ") + (Number(m[2]) + 1);
};
// Source fields grouped by the record they came from, each with its JSON pointer.
function sources(root, facts, folded) {
  if (!facts?.length) return h("p.ab-missing", null, "No source fields were served with this figure.");
  if (folded)
    return h("details.ab-fold", null, h("summary", null, `Source fields · ${facts.length}`), sources(root, facts));
  const groups = new Map();
  for (const f of facts) {
    const cut = String(f.pointer).lastIndexOf("/");
    const rec = cut > 0 ? f.pointer.slice(0, cut) : "/";
    if (!groups.has(rec)) groups.set(rec, []);
    groups.get(rec).push(f);
  }
  return h("div.ab-sources", null, [...groups].map(([rec, list]) =>
    h("div.ab-record", null,
      h("div.ab-record-head", null, recordName(rec)),
      h("ul.ab-facts", null, list.map((f) => {
        const key = String(f.pointer).split("/").pop();
        const untrusted = key === "note";
        return h("li.ab-fact", { "data-null": f.value === null },
          h("span.ab-fact-key", null, FIELD[key] ?? key),
          h(untrusted ? "q.ab-fact-val.ab-untrusted" : "span.ab-fact-val", null, show(f)),
          h("span.ab-fact-src", null, untrusted ? "Vendor text · untrusted" : sourceOf(f.pointer)),
          h("button.ab-ptr", {
            type: "button",
            title: "Locate " + f.pointer + " in the uploaded file",
            "aria-label": "Source pointer " + f.pointer,
            onclick: (e) => {
              for (const b of root.querySelectorAll?.(".ab-ptr[aria-pressed]") ?? []) b.removeAttribute("aria-pressed");
              e.currentTarget.setAttribute("aria-pressed", "true");
              emit(root, "ab:pointer", { pointer: f.pointer, value: f.value });
            },
          }, f.pointer));
      })))));
}

// Where the claimed money sits at the bank: settled, reversed out of settled, pending.
function cashBar(facts) {
  const s = factAt(facts, /\/settled$/)?.value, r = factAt(facts, /\/reversed$/)?.value, p = factAt(facts, /\/pending$/)?.value;
  if (![s, r, p].every(Number.isInteger) || s + p <= 0) return null;
  const seg = (cls, n, of) => n > 0 && h("span.ab-seg." + cls, { style: { "flex-grow": String(n / of) } });
  const key = (cls, label, n) => h("li", null, h("i.ab-swatch." + cls), label, h("b", null, inr(n)));
  return h("figure.ab-cash", null,
    h("div.ab-bar", { role: "img", "aria-label": `Settled ${inr(s)}, of which reversed ${inr(r)}. Pending ${inr(p)}.` },
      s > 0 && h("span.ab-seg.settled", { style: { "flex-grow": String(s / (s + p)) } },
        r > 0 && h("span.ab-seg.reversed", { style: { width: Math.min(100, (r / s) * 100) + "%" } })),
      seg("pending", p, s + p)),
    h("ul.ab-legend", null, key("settled", "Settled", s), key("reversed", "Reversed", r), key("pending", "Pending", p)));
}

// Assignment, bank attempt and cutoff in calendar order. Order only: the verdict is the served reason.
function timing(facts, reason) {
  const marks = [
    ["Assigned", factAt(facts, /\/assigned$/), "Assignment register"],
    ["Bank attempt", factAt(facts, /\/received$/), "Bank"],
    ["Cutoff", factAt(facts, /^\/cutoff$/), "Contract"],
  ].filter(([, f]) => typeof f?.value === "string");
  if (marks.length < 2) return null;
  marks.sort((a, b) => (a[1].value < b[1].value ? -1 : a[1].value > b[1].value ? 1 : 0));
  const out = reason === "EARLY" || reason === "LATE";
  return h("ol.ab-timing", { "aria-label": "Dates in calendar order" }, marks.map(([label, f]) =>
    h("li", { "data-kind": label === "Bank attempt" ? (out ? "out" : "in") : "edge" },
      h("span.ab-timing-label", null, label), h("time", { datetime: f.value }, day(f.value)))));
}

function draftTable(root, snapshot, only) {
  const rows = (snapshot.evidence?.draft ?? []).filter((d) => only == null || d.ref === only);
  if (!rows.length) return null;
  return h("div.ab-draft", null,
    h("div.ab-draft-head", null,
      h("span.ab-stamp", null, "UNSENT"),
      h("span", null, "Discrepancy draft · read-only. Nothing is sent to the vendor.")),
    h("table", null,
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Ref"), h("th", { scope: "col" }, "Why"), h("th.ab-n", { scope: "col" }, "Fee questioned"))),
      h("tbody", null, rows.map((d) =>
        h("tr", null,
          h("td", null, only == null
            ? h("button.ab-link", { type: "button", onclick: () => emit(root, "ab:select", { ref: d.ref }) }, d.ref)
            : d.ref),
          h("td", null, String(d.reason).split(" + ").map((c) => (c === "REPEAT" ? h("span.ab-chip", { "data-tone": "warn" }, icon("copy"), "Repeat") : chip(c)))),
          h("td.ab-n", null, inr(d.questioned)))))));
}

function refView(root, snapshot, ref) {
  const ev = snapshot.evidence, row = snapshot.projection?.rows?.[ref];
  const item = ev?.items?.find((i) => i.ref === ref);
  const reason = row?.[0] ?? (item && STOPS[item.label] ? item.label : null);
  const meta = reasonOf(reason);
  const claims = (item?.facts ?? []).filter((f) => /^\/claims\/\d+\/amount$/.test(f.pointer));
  const out = [
    h("header.ab-head", null,
      h("p.ab-eyebrow", null, "Recovery reference"),
      h("h2.ab-title", { tabindex: "-1" }, ref),
      reason && chip(reason),
      row?.[3] > 0 && h("span.ab-chip", { "data-tone": "warn" }, icon("copy"), `Repeat · billed on ${row[3] + 1} lines`)),
  ];
  if (row)
    out.push(h("div.ab-flow", { "aria-label": "From claim to earned commission" },
      h("div", null, h("span", null, "Vendor claim"), h("b", null, claims.length ? inr(claims[0].value) : BLANK)),
      h("div", null, h("span", null, "Eligible recovery"), h("b", null, inr(row[1]))),
      h("div.ab-flow-end", null, h("span", null, "Commission earned"), h("b", null, inr(row[2])))));
  if (meta.why) out.push(h("p.ab-why", null, meta.why));
  if (row?.[3] > 0)
    out.push(h("p.ab-why", null, `The vendor billed this recovery on ${row[3] + 1} lines. Every line counts toward the billed fee, but one recovery earns commission once.`));
  if (!item) {
    out.push(h("p.ab-missing", { role: "note" }, icon("question"),
      ev ? `No evidence item was served for ${ref}. The figures above come from the compiled projection; the source fields cannot be shown.`
         : emptyReason(snapshot)));
    return out;
  }
  const bar = cashBar(item.facts), when = timing(item.facts, reason);
  if (bar) out.push(section("Bank position at cutoff", bar));
  if (when) out.push(section("Timing", when));
  out.push(section("Calculation", formula(item.formula)));
  out.push(section("Source fields", sources(root, item.facts)));
  const draft = draftTable(root, snapshot, ref);
  if (draft) out.push(section("Fee questioned", draft));
  return out;
}

const emptyReason = (s) =>
  s.error ? "No evidence: " + s.error
  : s.state === "RUNNING" ? "Evidence appears here once the review has been compiled from observed records."
  : "The API served no evidence for this run, so nothing is shown rather than guessed.";

function totalsView(root, snapshot) {
  const ev = snapshot.evidence, p = snapshot.projection;
  const out = [h("header.ab-head", null,
    h("p.ab-eyebrow", null, "Invoice " + (snapshot.invoice ?? "")),
    h("h2.ab-title", { tabindex: "-1" }, "Totals and controls"))];
  if (!ev) {
    out.push(h("p.ab-missing", { role: "note" }, icon("question"), emptyReason(snapshot)));
    return out;
  }
  const find = (label) => ev.items.find((i) => i.ref === null && i.label === label);
  const bank = find("Bank control"), bal = find("Invoice balance");

  // Bank control: detail minus the separately supplied control, sign kept.
  const gap = ev.bankGap;
  const bankSec = section("Bank control",
    h("div.ab-gap", { "data-tone": gap === 0 ? "ok" : gap === null ? "warn" : "block" },
      h("span.ab-gap-label", null, "Detail − control"),
      h("b.ab-gap-value", null, gap === null ? "Unknown" : signed(gap)),
      h("span.ab-gap-note", null, gap === 0 ? "Bank detail ties to the batch control." : gap === null ? "No signed gap was served." : "Unreconciled. Fee totals and payment are withheld.")),
    bank ? [formula(bank.formula), sources(root, bank.facts, !p?.stop)] : h("p.ab-missing", null, "No bank control evidence was served."));
  if (p?.stop) out.push(bankSec);

  if (p?.stop)
    out.push(section("Stopped: " + p.stop,
      h("p.ab-why", null, (STOPS[p.stop] ?? "A prerequisite failed") + ". A stop never means zero earned: totals stay blank until it is resolved."),
      ev.items.filter((i) => i.ref === null && i.label === p.stop).map((i) => [formula(i.formula), sources(root, i.facts)]),
      ev.items.filter((i) => i.ref !== null).map((i) =>
        h("button.ab-link", { type: "button", onclick: () => emit(root, "ab:select", { ref: i.ref }) }, `Open ${i.ref} · ${reasonOf(i.label).text}`))));

  if (p && !p.stop) {
    const line = (label, value, cls) => h("tr" + (cls ? "." + cls : ""), null, h("th", { scope: "row" }, label), h("td.ab-n", null, value));
    out.push(section("Invoice balance",
      h("table.ab-ledger", null, h("tbody", null,
        line("Commission billed, every line", inr(p.gross)),
        line("Posted credit, invoice level", Number.isInteger(snapshot.credited) ? "− " + inr(snapshot.credited) : BLANK),
        line("Net billed", inr(p.net_bill), "ab-sum"),
        line("Commission earned, once per reference", inr(p.earned)),
        line("Already paid", inr(snapshot.paid)),
        line("Due now", inr(p.due), "ab-sum"),
        line("Disputed", inr(p.dispute), "ab-total"))),
      h("p.ab-why", null, "A posted credit lowers the invoice. An earlier payment lowers only the cash still due; it does not erase the discrepancy."),
      bal ? [formula(bal.formula), sources(root, bal.facts, true)] : h("p.ab-missing", null, "No balance evidence was served.")));
  }

  const draft = draftTable(root, snapshot, null);
  if (draft)
    out.push(section("Discrepancy schedule", draft,
      p && !p.stop && h("table.ab-ledger", null, h("tbody", null,
        h("tr", null, h("th", { scope: "row" }, "Less posted credit, not allocated to any row"), h("td.ab-n", null, Number.isInteger(snapshot.credited) ? "− " + inr(snapshot.credited) : BLANK)),
        h("tr.ab-total", null, h("th", { scope: "row" }, "Disputed after credit"), h("td.ab-n", null, inr(p.dispute)))))));

  if (!p?.stop) out.push(bankSec);
  const rest = ev.items.filter((i) => i.ref === null && ![bank, bal].includes(i) && i.label !== p?.stop);
  for (const i of rest) out.push(section(i.label, formula(i.formula), sources(root, i.facts)));
  if (ev.nextStep) out.push(section("Next step", h("p.ab-next", null, ev.nextStep)));
  return out;
}

export function renderPanel(root, snapshot, ref) {
  root.classList.add("ab-panel");
  root.replaceChildren(
    ...(!snapshot
      ? [h("p.ab-missing", { role: "note" }, icon("doc"), "No case is open. Start an investigation to see its evidence here.")]
      : ref == null ? totalsView(root, snapshot) : refView(root, snapshot, String(ref))
    ).flat(Infinity).filter(Boolean));
}
