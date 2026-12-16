// AgentBill controller desk. Two independent case lanes over the shared interface v1:
//   POST /api/runs (raw invoice JSON, or the CSV template) → 202 {id}      GET /api/runs/:id → Snapshot
// The desk only reads. Approval happens in the native TrueForge session; every amount on
// screen is a value the API served, never one computed here.
import { h, icon, inr, num, signed, regroup, day, reasonOf, factAt, STOPS, BLANK } from "./kit.js";
import { renderPanel } from "./panel.js";
import { looksCsv, peekView } from "./peek.js";
import { packSection } from "./pack.js"; // dispute pack for a finished run (desk/pack.js)
import { meterLine } from "./meter.js"; // TrueForge's own cost, tokens and time for a finished run
import { openForm } from "./form.js";

const POLL_MS = 750;
const MAX_BYTES = 32768;
const LIVE = new Set(["RUNNING", "PENDING"]);
const KEYS = ["invoice", "cutoff", "rate", "part", "claims", "proofs", "bank_net", "credited", "paid"];
const STATES = {
  RUNNING: { text: "Investigating", icon: "dot" },
  PENDING: { text: "Awaiting approval", icon: "clock" },
  SUBMITTED: { text: "Posted", icon: "receipt" },
  DENIED: { text: "Denied", icon: "x" },
  HOLD: { text: "Held", icon: "lock" },
  NO_PAY: { text: "Nothing to pay", icon: "minus" },
  STOP: { text: "Stopped", icon: "stop" },
  INCOMPLETE: { text: "Incomplete", icon: "alert" },
  STALE: { text: "Stale", icon: "clock" },
  DUPLICATE: { text: "Duplicate prevented", icon: "stop" },
  RECONCILE: { text: "Reconcile first", icon: "alert" },
};
const stateOf = (s) => STATES[s] ?? { text: String(s ?? "Unknown"), icon: "question" };

const lane = (key, label, hint) => ({
  key, label, hint, file: null, runId: null, snap: null, phase: "empty", error: null,
  lost: null, seq: 0, ref: null, sort: false, source: null, bytes: null, csv: false, peek: null, arm: false,
  pack: null, // dispute-pack request state for this lane's run (desk/pack.js)
});
const lanes = { a: lane("a", "Normal case", "A routine invoice"), b: lane("b", "Hard case", "An adjustment or a contradiction") };
let active = "a";
let drawer = false; // only matters on narrow screens, where the evidence panel is a sheet
let server = null; // null = not contacted, true = last request answered, false = unreachable

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const clock = () => new Date().toLocaleTimeString("en-IN", { hour12: false });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- persistence: run IDs live in the URL hash, mirrored to localStorage ---------- */
function save() {
  const q = new URLSearchParams();
  for (const l of Object.values(lanes)) if (l.runId) q.set(l.key, l.runId);
  q.set("tab", active);
  const text = q.toString();
  history.replaceState(null, "", "#" + text);
  try { localStorage.setItem("agentbill.desk", text); } catch {}
}
function restore() {
  let text = location.hash.slice(1);
  if (!/(^|&)[ab]=/.test(text)) try { text = localStorage.getItem("agentbill.desk") ?? ""; } catch {}
  const q = new URLSearchParams(text);
  if (q.get("tab") === "b") active = "b";
  for (const l of Object.values(lanes)) {
    const id = q.get(l.key);
    if (!id) continue;
    l.runId = id;
    l.phase = "polling";
    try { l.source = sessionStorage.getItem("agentbill.src." + id); } catch {}
    poll(l, ++l.seq);
  }
}

/* ---------- file intake ---------- */
async function take(l, file) {
  if (!file) return;
  const check = { name: file.name, size: file.size, ok: false, notes: [] };
  l.file = check; l.error = null; l.source = null; l.bytes = null; l.csv = false;
  if (file.size > MAX_BYTES) check.notes.push(["bad", `FORMAT · ${num(file.size)} bytes. The limit is ${num(MAX_BYTES)}.`]);
  else {
    // The server validates the exact bytes on disk, so the same bytes are posted. Decoding here is
    // only for the preview, and is strict so a file the server would reject is not shown as valid.
    const bytes = new Uint8Array(await file.arrayBuffer());
    let text = null;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { check.notes.push(["bad", "FORMAT · the file is not valid UTF-8. Save it as UTF-8 and choose it again."]); }
    // The CSV template is not parsed here. The server converts it to JSON by code and validates it.
    if (text !== null && looksCsv(text)) {
      check.ok = true; l.source = text; l.bytes = bytes; l.csv = true;
      check.notes.push(["ok", `CSV template · ${num(file.size)} bytes`], ["ok", "The server converts it to JSON by code. No model reads it."]);
    } else if (text !== null && /\.(csv|tsv)$/i.test(file.name)) check.notes.push(["bad", "FORMAT · the file does not start with the [invoice] block of the CSV template."]);
    else if (text !== null) try {
      const x = JSON.parse(text);
      if (!x || typeof x !== "object" || Array.isArray(x)) check.notes.push(["bad", "FORMAT · the file must be one JSON object."]);
      else {
        check.ok = true; l.source = text; l.bytes = bytes;
        check.notes.push(["ok", `Valid JSON · ${num(file.size)} bytes`]);
        const missing = KEYS.filter((k) => !(k in x));
        if (missing.length) check.notes.push(["warn", "Missing keys: " + missing.join(", ") + ". The server will reject this."]);
        else {
          check.notes.push(["ok", `${x.claims?.length ?? 0} claim line(s) · ${x.proofs?.length ?? 0} proof bundle(s)`]);
          // What the file says, shown so the right invoice is in the right lane. Not a result.
          if (Array.isArray(x.claims)) check.sheet = { invoice: String(x.invoice), rate: x.rate, cutoff: x.cutoff,
            lines: x.claims.map((c) => ({ ref: String(c?.ref ?? ""), amount: c?.amount })) };
        }
      }
    } catch (e) { check.notes.push(["bad", "FORMAT · not valid JSON: " + e.message]); }
  }
  l.phase = check.ok ? "ready" : "empty";
  paint();
}

/* ---------- launch and poll ---------- */
async function launch(l) {
  if (l.phase !== "ready" || !l.source) return;
  const token = ++l.seq;
  l.phase = "posting"; l.error = null; l.snap = null;
  paint();
  let res;
  try {
    res = await fetch("/api/runs", { method: "POST", headers: { "content-type": l.csv ? "text/csv" : "application/json" }, body: l.bytes ?? l.source });
    server = true;
  } catch {
    server = false;
    if (l.seq !== token) return;
    l.phase = "ready"; l.error = "Could not reach the AgentBill server. The case was not started.";
    return paint();
  }
  if (l.seq !== token) return;
  const body = await res.json().catch(() => null);
  if (l.seq !== token) return;
  if (res.status === 400) {
    l.phase = "ready";
    l.error = `The server rejected this file: ${body?.error ?? "FORMAT"}${body?.pointer ? " at " + body.pointer : ""}. Fix the file and choose it again.`;
    return paint();
  }
  if (!res.ok || typeof body?.id !== "string") {
    l.phase = "ready"; l.error = `The server answered ${res.status} without a run ID. The case was not started.`;
    return paint();
  }
  l.runId = body.id; l.phase = "polling"; l.ref = null; l.peek = null;
  // A CSV upload is peeked through the converted JSON the server serves, not through this tab's copy.
  if (!l.csv) try { sessionStorage.setItem("agentbill.src." + l.runId, l.source); } catch {}
  save(); paint();
  poll(l, token);
}

async function poll(l, token) {
  let wait = POLL_MS;
  const id = l.runId;
  while (l.seq === token) {
    try {
      const res = await fetch("/api/runs/" + encodeURIComponent(id), { cache: "no-store" });
      server = true;
      if (l.seq !== token) return; // a newer case took this lane while we waited
      if (res.status === 404) {
        l.phase = "lost"; l.error = "The server no longer knows this run. It may have restarted; run records do not survive that.";
        return paint();
      }
      if (!res.ok) throw Error("HTTP " + res.status);
      const snap = await res.json();
      if (l.seq !== token) return;
      if (snap?.id !== id) throw Error("Snapshot is for another run");
      l.snap = snap; l.lost = null; wait = POLL_MS;
      if (!LIVE.has(snap.state)) { l.phase = "done"; return paint(); }
    } catch (e) {
      if (l.seq !== token) return;
      if (e instanceof TypeError) server = false;
      l.lost ??= clock(); // keep the last verified snapshot and say since when it is unconfirmed
      wait = Math.min(wait * 2, 3000);
    }
    paint();
    await sleep(wait);
  }
}

function detach(l) {
  if (!l.arm) { l.arm = true; paint(); return setTimeout(() => { l.arm = false; paint(); }, 3000); }
  Object.assign(l, lane(l.key, l.label, l.hint), { seq: l.seq + 1 });
  save(); paint();
}

function select(l, ref, opener) {
  l.ref = ref; l.peek = null; drawer = true;
  paint();
  if (opener) $("panel").querySelector(".ab-title")?.focus({ preventScroll: true });
}

/* ---------- small view parts ---------- */
const factIn = (s, pointer) => {
  for (const i of s?.evidence?.items ?? []) for (const f of i.facts ?? []) if (f.pointer === pointer) return f;
};
const safeUrl = (u) => { try { return ["http:", "https:"].includes(new URL(u).protocol) ? u : null; } catch { return null; } };

function modeBadge(s) {
  if (!s) return null;
  return s.mode === "live"
    ? h("span.mode", { "data-mode": "live", title: "Model inference routed through TrueForge" }, "Live model")
    : h("span.mode", { "data-mode": "fixture", title: "Scripted provider. Not model reasoning and not a judge result." }, "Fixture, scripted");
}
function statePill(s) {
  const m = stateOf(s.state);
  return h("span.state", { "data-state": s.state }, icon(m.icon), m.text);
}
function sessionLink(s) {
  const url = safeUrl(s.sessionUrl);
  if (!url)
    return h("span.btn.session", { role: "link", "aria-disabled": "true", title: "The API served no session link for this run" },
      icon("out"), "No session link");
  return h("a.btn.session", { href: url, target: "_blank", rel: "noopener noreferrer", "data-primary": s.state === "PENDING", "data-k": "session" },
    icon("out"), s.state === "PENDING" ? "Decide in TrueForge" : "Open TrueForge session");
}

function laneCard(l) {
  const busy = l.phase === "posting";
  const input = h("input.visually-hidden", { type: "file", accept: ".json,application/json,.csv,text/csv,.tsv,text/tab-separated-values", id: "file-" + l.key, "data-k": "file-" + l.key,
    onchange: (e) => take(l, e.target.files[0]) });
  const sh = l.file?.sheet;
  const zone = h("label.drop", { for: "file-" + l.key, "data-filled": !!l.file, "data-sheet": !!sh },
    sh
      ? h("span.sheet", null,
          h("span.sheet-head", null, h("b", { title: sh.invoice }, sh.invoice), h("small", null, l.file.name)),
          h("span.sheet-lines", null, sh.lines.map((c) => h("span.sheet-line", null, h("code", null, c.ref), h("i"), h("span", null, inr(c.amount))))),
          h("span.sheet-foot", null, `Claimed by the vendor · rate ${sh.rate}% · cutoff ${day(sh.cutoff)}`))
      : [icon(l.file ? "doc" : "upload"),
         h("span.drop-name", { title: l.file?.name }, l.file ? l.file.name : "Drop the invoice JSON or CSV here"),
         h("span.drop-sub", null, l.file ? "Choose another file" : "or choose a file · one object, up to 32,768 bytes")]);
  for (const type of ["dragenter", "dragover"]) zone.addEventListener(type, (e) => { e.preventDefault(); zone.dataset.over = "1"; });
  for (const type of ["dragleave", "drop"]) zone.addEventListener(type, (e) => { e.preventDefault(); delete zone.dataset.over; });
  zone.addEventListener("drop", (e) => take(l, e.dataTransfer?.files?.[0]));
  return h("section.lane-card", { "aria-labelledby": "lane-" + l.key },
    h("header.lane-head", null,
      h("span.letter", null, l.key.toUpperCase()),
      h("div", null, h("h2", { id: "lane-" + l.key }, l.label), h("p", null, l.hint))),
    input, zone,
    h("button.form-link", { type: "button", "data-k": "form-" + l.key, onclick: () => openForm(l, (file) => take(l, file)) }, "No file? Enter the invoice by hand"),
    l.file && h("ul.checks", null, l.file.notes.map(([tone, text]) =>
      h("li", { "data-tone": tone }, icon(tone === "ok" ? "check" : "alert"), text))),
    l.error && h("p.lane-error", { role: "alert" }, icon("alert"), l.error),
    h("button.btn", { type: "button", "data-k": "start-" + l.key, disabled: l.phase !== "ready", onclick: () => launch(l) },
      busy ? "Starting…" : "Start investigation " + l.key.toUpperCase()));
}

/* ---------- launcher ---------- */
// The worked example from the README input card. Shown as an illustration of what an audit
// finds; it is labelled as an example and is never a result.
const EXAMPLE = [
  ["Vendor says recovered", 150000, null],
  ["Bank actually received", 95000, null],
  ["Counts for commission", 75000, null],
  ["Commission earned at 10%", 7500, "ok"],
];
const CHECKS = ["Assignment dates", "Bank settlements", "Reversals", "Pending money", "Repeat claims", "Batch control total", "Posted credits", "Earlier payments", "Contract terms", "Part-payment rule"];
function launcher() {
  const ready = Object.values(lanes).filter((l) => l.phase === "ready");
  const how = (n, glyph, title, text) =>
    h("li.how", null, h("span.how-dot", null, icon(glyph)), h("b", null, n + " · " + title), h("span", null, text));
  const ticks = () => CHECKS.map((c) => h("span.tick", null, icon("check"), c));
  return h("div.launcher", null,
    h("span.launch-glyph", { "aria-hidden": "true" }, "₹"),
    h("h1.launch-title", null, h("span.h1-line", null, "Did the collections provider "), h("span.h1-line", null, h("span.mark", null, "earn its fee?"))),
    h("header.launch-head", null,
      h("div.launch-copy", null,
        h("p.launch-lede", null, "Load one success-fee invoice per lane. AgentBill checks every claimed recovery against the assignment register, bank settlements and payment history, then brings any payable amount to you for approval in TrueForge. Payments here are mock only."),
        h("ol.hows", { "aria-label": "How an audit runs" },
          how(1, "doc", "It investigates", "The agent picks which records to read."),
          how(2, "sort", "Code calculates", "Every rupee comes from typed rules."),
          how(3, "lock", "You approve", "Nothing is paid without you."))),
      h("figure.example", { "aria-label": "Illustrative example of what an audit finds" },
        h("figcaption", null, h("b", null, "What an audit finds"), h("span.example-tag", null, "Example, not a result")),
        EXAMPLE.map(([label, value, tone], i) =>
          h("div.ex-row", { "data-tone": tone, style: { "--i": String(i) } },
            h("span.ex-label", null, label),
            h("b.ex-value", { "data-count": value }, inr(value)),
            h("span.ex-bar", null, h("i", { style: { width: (value / EXAMPLE[0][1]) * 100 + "%" } })))),
        h("p.example-note", null, "Of ₹1,50,000 claimed, ₹20,000 came in before assignment, ₹30,000 was reversed and ₹25,000 is still pending."))),
    h("div.ticker", { role: "group", "aria-label": "What every audit checks" },
      h("div.ticker-track", null, ticks(), h("span.ticker-copy", { "aria-hidden": "true" }, ticks()))),
    h("div.lanes", null, laneCard(lanes.a), laneCard(lanes.b)),
    h("footer.launch-foot", null,
      h("button.btn", { type: "button", "data-primary": true, "data-k": "start-both", disabled: !ready.length, onclick: () => ready.forEach(launch) },
        ready.length === 2 ? "Start both investigations" : ready.length === 1 ? `Start investigation ${ready[0].key.toUpperCase()}` : "Start investigations"),
      h("p", null, "Both cases run in separate sessions with the same fixed instruction. Whether a run is a live model or a scripted fixture is reported by the server and shown on the case.")));
}

// Opening: a full-screen highlighter sheet with the mark drawn on it, which then collapses
// into the highlight behind "earn its fee?". It lasts under a second (OPEN_HOLD + OPEN_FOLD),
// any click or key skips it, and it removes itself even if frames stop.
// It runs only on the empty homepage: it must never sit in front of a case's decision figures.
const OPEN_HOLD = 340, OPEN_FOLD = 460;
function intro() {
  const mark = $("view").querySelector(".launch-title .mark");
  if (!mark || document.body.dataset.screen !== "launch" || matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg"), box = document.createElementNS(NS, "rect"), tick = document.createElementNS(NS, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  for (const [k, v] of [["width", "24"], ["height", "24"], ["rx", "5"]]) box.setAttribute(k, v);
  tick.setAttribute("d", "M6.5 12.5l3.8 3.8L17.5 8.5"); tick.setAttribute("pathLength", "1");
  svg.append(box, tick);
  const sheet = h("div.intro", { "aria-hidden": "true" }, svg, h("span", null, "AgentBill"));
  const done = () => { sheet.remove(); removeEventListener("keydown", skip); };
  const skip = () => { done(); $("view").classList.add("now"); };
  sheet.addEventListener("click", skip);
  addEventListener("keydown", skip);
  document.body.append(sheet);
  setTimeout(() => {
    if (!sheet.isConnected) return;
    const r = mark.getBoundingClientRect();
    sheet.classList.add("out");
    sheet.animate(
      [{ clipPath: "inset(0px 0px 0px 0px round 0px)" },
       { clipPath: `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px round 6px)` }],
      { duration: OPEN_FOLD, easing: "cubic-bezier(0.76, 0, 0.24, 1)", fill: "forwards" }).onfinish = done;
  }, OPEN_HOLD);
  setTimeout(done, OPEN_HOLD + OPEN_FOLD + 250);
  return OPEN_HOLD;
}

/* ---------- workspace ---------- */
function hero(s) {
  const p = s.projection, due = p?.due, r = s.receipt;
  const posted = s.state === "SUBMITTED" && r;
  // The verdict is one sentence with the amount highlighted, then the reasoning in plain words.
  const amt = (n) => h("b.mark", { "data-count": n }, inr(n));
  let line, sub = s.evidence?.nextStep ?? null;
  const base = p && !p.stop
    ? `The vendor billed ${inr(p.gross)}` + (s.credited > 0 ? `, less ${inr(s.credited)} credit` : "") + `. ${inr(p.earned)} was earned` +
      (p.dispute > 0 ? `, so ${inr(p.dispute)} is disputed.` : ".") + (s.paid > 0 ? ` ${inr(s.paid)} was paid earlier.` : "")
    : null;
  switch (s.state) {
    case "RUNNING": line = ["Investigating. No amount has been proposed yet."]; sub = "Figures appear only after the review is compiled from observed records."; break;
    case "PENDING": line = [amt(due), " is ready for your decision in TrueForge."]; sub = base + " Nothing is paid yet."; break;
    case "SUBMITTED": line = r ? [amt(r.amount), " has been paid to " + r.destination + "."] : ["Marked paid, but no receipt has been served."];
      sub = base + (r ? ` Receipt ${r.id} is on file.` : " Treat this payment as unconfirmed."); break;
    case "DENIED": line = ["You denied the ", amt(due), " payment. Nothing was paid."]; sub = base + " The proposal is kept for the record and is not requested again."; break;
    case "HOLD": line = [amt(due), " is owed, but nothing can be paid yet."]; sub = base + " The contract forbids part-paying a disputed invoice."; break;
    case "NO_PAY": line = ["Nothing is owed on this invoice."]; sub = base; break;
    case "STOP": line = ["Stopped: ", h("b.mark", null, (STOPS[p?.stop] ?? "a prerequisite failed").toLowerCase()), "."];
      sub = `${s.evidence?.nextStep ?? ""} No totals are shown and nothing can be paid while the stop is open.`.trim(); break;
    case "INCOMPLETE": line = ["The run did not finish. No payment can follow from it."]; sub = s.error ?? "A tool or the runtime failed before a result. This is not a verified stop."; break;
    case "STALE": line = ["This review is out of date. A new decision is needed."]; sub = s.error ?? sub; break;
    case "DUPLICATE": {
      const m = s.settlement, last = m?.prior?.[m.prior.length - 1];
      line = ["Duplicate payment prevented. ", amt(m?.settled ?? 0), " was already paid on this bill."];
      sub = `Previously settled: ${inr(m?.settled ?? 0)}. Additional payment permitted: ${inr(0)}.` +
        (last ? ` Previous receipt ${last.receipt}, posted ${new Date(last.posted).toLocaleString("en-IN")}.` : "") +
        " No approval was requested."; break;
    }
    case "RECONCILE": line = ["Reconcile first: the ledger already shows ", amt(s.settlement?.settled ?? 0), " paid on this bill."];
      sub = (s.settlement?.message ?? "") + " No approval was requested."; break;
    default: line = ["The server reported a state this desk does not know: " + s.state];
  }
  // How far the money got: verified → approval gate → executed.
  // Earlier payments on this bill that the ledger remembers, shown beside a new proposal.
  if (s.settlement && !["DUPLICATE", "RECONCILE"].includes(s.state)) sub = [sub, s.settlement.message].filter(Boolean).join(" ");
  const reach = { NO_PAY: 1, HOLD: 1, DUPLICATE: 1, RECONCILE: 1, PENDING: 2, DENIED: 2, SUBMITTED: r ? 3 : 2 }[s.state] ?? 0;
  const settled = ["DENIED", "HOLD", "NO_PAY", "STOP", "DUPLICATE", "RECONCILE"].includes(s.state);
  const node = (i, label, value, note, mark) =>
    h("li.node", { "data-on": i < reach, "data-mark": mark, "data-wait": s.state === "PENDING" && i === 2 },
      h("span.node-dot", null, icon(mark === "lock" ? "lock" : mark === "x" ? "x" : i < reach ? "check" : "dot")),
      h("span.node-label", null, label),
      Number.isInteger(value) ? h("b.node-value", { "data-count": value }, inr(value)) : h("b.node-value", null, value),
      h("span.node-note", null, note));
  return h("section.hero", { "data-state": s.state, "aria-label": "Decision" },
    h("div.hero-main", null,
      h("h2.hero-line", null, line),
      sub && h("p.hero-sub", null, sub),
      s.error && !["INCOMPLETE", "STALE"].includes(s.state) && h("p.hero-sub", null, "Reported error: " + s.error)),
    h("ol.pipe", { "aria-label": "How far the money got" },
      node(0, "1 · Owed", Number.isInteger(due) ? due : BLANK, Number.isInteger(due) ? "verified due" : "not worked out", s.state === "STOP" ? "x" : null),
      node(1, "2 · Payable", Number.isInteger(s.ceiling) ? s.ceiling : BLANK,
        s.ceiling === null ? "not known yet" : s.ceiling > 0 ? "if you approve" : posted ? "nothing further" : s.state === "DENIED" ? "you denied" : "locked at zero", s.state === "HOLD" ? "lock" : s.state === "DENIED" ? "x" : null),
      node(2, "3 · Paid", posted ? r.amount : settled ? 0 : BLANK,
        posted ? "receipt on file" : settled ? "no receipt" : s.state === "SUBMITTED" ? "receipt not confirmed" : s.state === "PENDING" ? "waiting for you" : "nothing yet")));
}

// Where each claimed rupee ended up, per recovery. Widths and the three row sums are display
// arithmetic over served facts; every fee figure is the server's own.
function breakdown(s) {
  const rows = s.projection?.rows;
  if (!rows) return null;
  const out = [];
  for (const [ref, [reason, base]] of Object.entries(rows)) {
    const facts = s.evidence?.items?.find((i) => i.ref === ref)?.facts;
    const amount = factAt(facts, /^\/claims\/\d+\/amount$/)?.value, st = factAt(facts, /\/settled$/)?.value,
      rv = factAt(facts, /\/reversed$/)?.value, pd = factAt(facts, /\/pending$/)?.value;
    if (![amount, st, rv, pd].every(Number.isInteger)) return null;
    const timing = reason === "EARLY" || reason === "LATE" ? st - rv : 0;
    out.push({ ref, reason, amount, net: st - rv, base,
      parts: [["eligible", base, "eligible"], ["timing", timing, reasonOf(reason).text.toLowerCase()], ["reversed", rv, "reversed"], ["pending", pd, "pending"]].filter((x) => x[1] > 0) });
  }
  return out;
}
function flow(l, s) {
  const p = s.projection, ev = s.evidence;
  if (!p || p.stop) {
    const bank = ev?.items?.find((i) => i.ref === null && i.label === "Bank control");
    return h("section.flow", { "aria-label": "Recoveries" },
      p?.stop && ev && Number.isInteger(ev.bankGap) && ev.bankGap !== 0
        ? h("button.gapcard", { type: "button", "data-k": "gap", onclick: () => select(l, null, true) },
            h("span.gap-eq", null, h("small", null, "Bank detail − batch control"), h("code", null, regroup(bank?.formula ?? ""))),
            h("b", null, signed(ev.bankGap)),
            h("span.gap-note", null, "The signed gap is evidence. No balancing entry is made, and fee totals stay blank."))
        : h("p.flow-blank", null, p?.stop ? "Fee totals are withheld while the stop is open. A stop is not a zero." : "The claim breakdown appears when the review is compiled."));
  }
  const b = breakdown(s), sum = (k) => b.reduce((n, x) => n + x[k], 0);
  const rate = factIn(s, "/rate")?.value;
  const step = (label, value, note, tone, of) =>
    h("div.step", { "data-tone": tone },
      h("span.step-label", null, label),
      h("b", { "data-count": value }, inr(value)),
      of > 0 && h("span.meter", { "aria-hidden": "true" }, h("i", { style: { width: Math.max(1.5, (value / of) * 100) + "%" } })),
      h("small", null, note));
  if (!b)
    return h("section.flow", { "aria-label": "Recoveries" },
      h("div.steps", null, step("Commission billed", p.gross, "every invoice line"), step("Commission earned", p.earned, "once per recovery", "ok")),
      h("p.flow-blank", null, "Source fields were not served for every recovery, so the claim breakdown cannot be drawn."));
  const total = sum("amount");
  return h("section.flow", { "aria-label": "Recoveries" },
    h("div.steps", null,
      step("Vendor says recovered", total, b.length === 1 ? "across 1 recovery" : `across ${b.length} recoveries`, null, total),
      step("Bank actually received", sum("net"), "after reversals", null, total),
      step("Counts for commission", sum("base"), "received on valid dates", null, total),
      step("Commission earned", p.earned, Number.isInteger(rate) ? `${rate}% of what counts` : "of what counts", "ok", total)),
    h("div.split", { role: "group", "aria-label": "Where the claim went, by recovery", "data-dense": b.length > 5 }, b.map((x) =>
      h("button.block", { type: "button", "data-k": "blk-" + x.ref, "aria-pressed": String(l.ref === x.ref), style: { "flex-grow": String(x.amount / total) },
        "aria-label": `${x.ref}: ${inr(x.amount)} claimed. ` + x.parts.map(([, n, t]) => `${inr(n)} ${t}`).join(", "),
        title: `${x.ref} · ${inr(x.amount)} claimed · ` + x.parts.map(([, n, t]) => `${inr(n)} ${t}`).join(" · "),
        onclick: () => select(l, x.ref, true) },
        h("span.block-bar", null, x.parts.map(([cls, n]) => h("i." + cls, { style: { "flex-grow": String(n) } }))),
        h("span.block-ref", null, x.ref)))),
    h("ul.split-key", null,
      h("li.split-title", null, "Where the claim went"),
      h("li", null, h("i.eligible"), "Counts"), h("li", null, h("i.reversed"), "Bank took it back"),
      h("li", null, h("i.pending"), "Not settled yet"), h("li", null, h("i.timing"), "Wrong dates"),
      h("li.split-src", null, "Click a block for its evidence")));
}

function ledger(l, s) {
  const p = s.projection, ev = s.evidence;
  if (!p || p.stop) return null;
  const open = (k) => ({ type: "button", "data-k": k, title: "Show the calculation and sources", onclick: () => select(l, null, true) });
  const cell = (k, label, value, tone) => h("button.cell", { ...open(k), "data-tone": tone }, h("span", null, label), h("b", null, value));
  return h("section.ledger", { "aria-label": "Commission" },
    cell("c-gross", "Billed", inr(p.gross)),
    cell("c-credit", "Credit given", Number.isInteger(s.credited) ? (s.credited ? "− " : "") + inr(s.credited) : BLANK),
    cell("c-net", "Net billed", inr(p.net_bill)),
    cell("c-paid", "Paid earlier", inr(s.paid)),
    cell("c-due", "Due now", inr(p.due), "ok"),
    cell("c-dispute", "Disputed", inr(p.dispute), p.dispute > 0 ? "warn" : null),
    ev && cell("c-bank", "Bank check", ev.bankGap === null ? "Unknown" : ev.bankGap === 0 ? "Matches" : signed(ev.bankGap), ev.bankGap === 0 ? "ok" : "block"));
}

// GST and TDS on the fee due. Every figure is served in s.tax (src/tax.ts); nothing is worked here.
function taxes(s) {
  const t = s.tax;
  if (!t) return null;
  const cell = (k, label, value, tone) => h("div.cell", { "data-k": k, "data-tone": tone }, h("span", null, label), h("b", null, value));
  return h("section.tax", { "aria-labelledby": "tax-title" },
    h("div.sec-head", null, h("h2", { id: "tax-title" }, "GST and TDS on this fee")),
    h("div.ledger", null,
      cell("t-fee", "Fee due", inr(t.fee)),
      cell("t-tds", `TDS withheld · ${t.tds_rate}%`, (t.tds ? "− " : "") + inr(t.tds)),
      cell("t-agency", "Agency receives", inr(t.to_agency), "ok"),
      cell("t-gst", `GST you pay · ${t.gst_rate}%`, (t.gst ? "+ " : "") + inr(t.gst)),
      cell("t-total", "Total cost to you", inr(t.total_cost))),
    h("p.tax-note", null,
      `TDS is ${t.tds_rate}% on commission and goes to the government in the agency's name. `,
      t.tds_below_threshold && "It applies only once this year's payments to the agency pass ₹20,000, which this invoice alone does not. ",
      `GST is ${t.gst_rate}% under reverse charge: a bank, financial institution or NBFC pays it to the government itself, not to the agency. `,
      "The mock payment and its approval stay at the fee before tax. A working on fixed rates, not tax advice."));
}

function table(l, s) {
  const p = s.projection, items = s.evidence?.items ?? [];
  let refs = p?.rows ? Object.keys(p.rows) : [...new Set(items.filter((i) => i.ref !== null).map((i) => i.ref))];
  if (l.sort && p?.rows) refs = [...refs].sort((x, y) => (p.rows[x][0] === "FULL") - (p.rows[y][0] === "FULL"));
  const head = h("div.sec-head", null,
    h("h2", null, "Each recovery, checked"),
    p?.rows && h("button.ghost", { type: "button", "aria-pressed": String(l.sort), "data-k": "sort", onclick: () => { l.sort = !l.sort; paint(); } },
      icon("sort"), "Exceptions first"));
  if (!refs.length)
    return h("section.recon", null, head,
      h("p.empty", null, s.state === "RUNNING" ? "Rows appear when the review is compiled." : p?.stop ? "No per-recovery rows were served for this stop. The failed check is in the evidence panel." : "The API served no recovery rows."));
  const fact = (ref, re) => items.find((i) => i.ref === ref)?.facts?.filter((f) => re.test(f.pointer)) ?? [];
  return h("section.recon", null, head,
    h("div.table-wrap", null, h("table.grid", null,
      h("thead", null, h("tr", null,
        h("th", { scope: "col" }, "Recovery"), h("th.n", { scope: "col" }, "Vendor claims"), h("th.n", { scope: "col" }, "Bank received"),
        h("th.n", { scope: "col" }, "Counts"), h("th.n", { scope: "col" }, "Fee earned"), h("th", { scope: "col" }, "What happened"),
        h("th", { scope: "col" }, h("span.visually-hidden", null, "Evidence")))),
      h("tbody", null, refs.map((ref) => {
        const row = p?.rows?.[ref], item = items.find((i) => i.ref === ref);
        const code = row?.[0] ?? item?.label, m = reasonOf(code);
        const claims = fact(ref, /^\/claims\/\d+\/amount$/);
        const settled = fact(ref, /\/settled$/)[0]?.value, reversed = fact(ref, /\/reversed$/)[0]?.value, pending = fact(ref, /\/pending$/)[0]?.value;
        return h("tr", { "aria-current": l.ref === ref ? "true" : null, "data-zero": row && row[2] === 0, onclick: (e) => { if (!e.target.closest("button")) select(l, ref, false); } },
          h("th.ref", { scope: "row", title: ref }, ref),
          h("td.n", null, h("span.claim", { "data-struck": row && row[1] === 0 }, claims.length ? inr(claims[0].value) : BLANK), claims.length > 1 && h("small", null, `× ${claims.length} lines`)),
          h("td.n", null, inr(settled), miniBar(settled, reversed, pending)),
          h("td.n", null, row ? inr(row[1]) : BLANK),
          h("td.n.fee", null, row ? inr(row[2]) : BLANK),
          h("td", null,
            h("span.chip", { "data-tone": m.tone, title: m.text }, icon(m.icon), m.plain),
            row?.[3] > 0 && h("span.chip", { "data-tone": "warn", title: `Billed on ${row[3] + 1} lines, earned once` }, icon("copy"), "Duplicate")),
          h("td.go", null, h("button.ghost", { type: "button", "data-k": "row-" + ref, "aria-label": `Evidence for ${ref}`, "aria-pressed": String(l.ref === ref), onclick: () => select(l, ref, true) },
            icon("chevron"))));
      })))));
}

// Row-level bank position: settled (solid), reversed out of it (hatched), pending (dotted).
function miniBar(s, r, p) {
  if (![s, r, p].every(Number.isInteger) || s + p <= 0) return null;
  const label = `Settled ${inr(s)}` + (r > 0 ? `, reversed ${inr(r)}` : "") + (p > 0 ? `, pending ${inr(p)}` : "");
  return h("span.mini", { role: "img", "aria-label": label, title: label },
    s > r && h("i.eligible", { style: { "flex-grow": String(s - r) } }),
    r > 0 && h("i.reversed", { style: { "flex-grow": String(r) } }),
    p > 0 && h("i.pending", { style: { "flex-grow": String(p) } }));
}

// What each observed tool call means to a controller. The raw tool name stays in the tooltip.
const STEPS = {
  read_invoice: ["doc", "Read the invoice"],
  read_terms: ["receipt", "Checked the contract terms"],
  get_assignments: ["before", "Looked up assignment dates"],
  get_bank_summary: ["sort", "Pulled bank settlements"],
  inspect_adjustments: ["undo", "Inspected reversals and pending money"],
  read_bank_control: ["differ", "Checked the bank batch total"],
  read_history: ["clock", "Checked credits and past payments"],
  compile_review: ["check", "Compiled the review"],
  submit_mock_commission: ["out", "Requested the mock payment"],
  get_receipt: ["receipt", "Read the receipt"],
};
function trail(s) {
  const tools = s.tools ?? [];
  return h("section.trail", { "aria-label": "Investigation steps" },
    h("div.sec-head", null,
      h("h2", null, "How it was investigated", tools.length ? h("span.count", null, tools.length === 1 ? "1 step" : tools.length + " steps") : null),
      s.mode !== "live" && h("span.trail-note", null, "Scripted fixture steps, not model reasoning")),
    tools.length
      ? h("ol.route", null, tools.map((t) => {
          const [glyph, text] = STEPS[t.tool] ?? ["dot", String(t.tool).replace(/_/g, " ")];
          return h("li.stop", { title: "Tool call: " + t.tool },
            h("span.stop-dot", null, icon(glyph)),
            h("span.stop-text", null, text),
            t.refs?.length ? h("span.stop-refs", { "aria-label": "for " + t.refs.join(", ") }, t.refs.map((r) => h("span.ref-tag", null, r))) : null);
        }))
      : h("p.empty", null, s.state === "RUNNING" ? "Waiting for the first step." : "The API reported no tool calls for this run."));
}

// Verify audit: re-checks this run with code that did not compute it (GET /api/runs/:id/verify).
// Read-only; the desk only lists what the server returns.
async function runVerify(l) {
  const id = l.runId;
  l.verify = { busy: true, data: null, error: null, for: id };
  paint();
  try {
    const r = await fetch("/api/runs/" + encodeURIComponent(id) + "/verify");
    if (!r.ok) throw Error("The server answered " + r.status + ".");
    const data = await r.json();
    if (l.runId === id) l.verify = { busy: false, data, error: null, for: id };
  } catch (e) {
    if (l.runId === id) l.verify = { busy: false, data: null, error: "Verification could not run. " + (e?.message ?? ""), for: id };
  }
  paint();
}
function verifySection(l, s) {
  if (!s.projection) return null; // nothing compiled yet
  const v = l.verify?.for === l.runId ? l.verify : null, d = v?.data;
  return h("section.verify", { "aria-label": "Verify audit" },
    h("div.sec-head", null,
      h("h2", null, "Verify audit", d ? h("span.count", { "data-ok": d.ok }, d.ok ? `${d.checks.length} of ${d.checks.length} checks pass` : `${d.checks.filter((c) => !c.ok).length} check(s) failed`) : null),
      h("button.btn", { type: "button", "data-k": "verify", disabled: v?.busy, onclick: () => runVerify(l) }, v?.busy ? "Verifying…" : d ? "Verify again" : "Verify audit")),
    !d && !v?.error && h("p.verify-intro", null, "Re-checks this result with a second implementation written from the policy text, arithmetic redone separately, every cited field looked up in the file and the receipt read back from the ledger. Read-only."),
    v?.error && h("p.lane-error", { role: "alert" }, icon("alert"), v.error),
    d && h("ul.verify-list", null, d.checks.map((c) =>
      h("li.verify-item", { "data-ok": c.ok },
        h("span.verify-mark", null, icon(c.ok ? "check" : "x")),
        h("div", null,
          h("b", null, c.label), " ", h("span.verify-tag", null, c.independent ? "independent" : "production code"),
          h("p", null, c.detail))))));
}

function caseView(l) {
  const s = l.snap;
  if (!l.runId) return h("div.single", null, laneCard(l));
  const detachBtn = h("button.ghost", { type: "button", "data-k": "detach", "aria-label": "New case in this lane", title: "New case in this lane", onclick: () => detach(l) }, icon("plus"), l.arm ? "Click again to replace this run" : null);
  if (!s)
    return h("div.waiting", { role: "status" },
      l.phase === "lost" ? [h("p.lane-error", { role: "alert" }, icon("alert"), l.error), detachBtn]
      : [h("span.spinner"), h("p", null, l.lost ? `No answer from the server since ${l.lost}. Still trying.` : "Connecting to run " + l.runId + "…"), detachBtn]);
  const cutoff = factIn(s, "/cutoff");
  return [
    h("header.case-head", null,
      h("h1", { title: s.invoice }, s.invoice),
      h("p.case-meta", { title: "Run " + s.id }, cutoff ? "As of " + day(cutoff.value) : ""),
      statePill(s), modeBadge(s), sessionLink(s), detachBtn),
    l.lost && h("p.banner", { role: "status" }, icon("alert"), `Connection lost at ${l.lost}. This is the last verified state and may be out of date. Retrying.`),
    l.phase === "lost" && h("p.banner", { role: "alert", "data-tone": "block" }, icon("alert"), l.error),
    meterLine(s), // present only once the run has ended and TrueForge reported usage
    hero(s), verifySection(l, s), flow(l, s), ledger(l, s), taxes(s), table(l, s), trail(s),
    packSection(l, paint), // only on a finished run that questions a fee
  ];
}

function tabs() {
  return Object.values(lanes).map((l) => {
    const s = l.snap, live = l.phase === "posting" || (l.phase === "polling" && (!s || s.state === "RUNNING"));
    const m = s ? stateOf(s.state) : null;
    return h("button.tab", {
      type: "button", role: "tab", id: "tab-" + l.key, "aria-selected": String(active === l.key), "aria-controls": "view",
      tabindex: active === l.key ? "0" : "-1", "data-k": "tab-" + l.key, "data-live": live, "data-state": s?.state,
      onclick: () => { active = l.key; drawer = false; save(); paint(); },
    },
      h("span.letter", null, l.key.toUpperCase()),
      h("span.tab-text", null,
        h("b", null, s ? s.invoice : l.label),
        h("small", null, m ? [icon(m.icon), m.text] : l.phase === "posting" ? "Starting" : l.runId ? (l.phase === "lost" ? "Run not found" : "Connecting") : l.file ? "File ready" : "No case loaded")),
      s && h("span.tab-kind", null, l.label));
  });
}

// Figures count up once when a result lands. The count is visual only: the element's text is
// always the served value, and the moving digits are drawn by CSS from data-show (desk.css),
// so neither the page text nor the accessible name ever holds a half-counted amount.
// The verdict headline is excluded: it shows its final amount from the first frame.
function countUp(scope, delay = 0) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const start = performance.now() + delay, dur = delay ? 1100 : 650;
  const els = [...scope.querySelectorAll("[data-count]")].filter((el) => !el.closest(".hero-line"))
    .map((el) => [el, Number(el.dataset.count)]).filter(([, n]) => n > 0);
  for (const [el] of els) el.dataset.show = inr(0);
  (function tick(now) {
    const t = Math.min(1, Math.max(0, now - start) / dur), k = 1 - Math.pow(1 - t, 4);
    for (const [el, n] of els) if (t === 1) delete el.dataset.show; else el.dataset.show = inr(Math.round(n * k));
    if (t < 1) requestAnimationFrame(tick);
  })(start);
  // Belt and braces: if frames stop (hidden tab), the overlay still goes away.
  setTimeout(() => { for (const [el] of els) delete el.dataset.show; }, delay + dur + 400);
}

/* ---------- paint: each region rebuilds only when its own inputs changed ---------- */
let lastRail = "", lastView = "", lastFresh = "", opening = 0, lastScreen = null;
// Moving between the homepage and a running case is a view transition: the top bar folds
// into the side rail and the workspace rises in. Every other repaint is immediate.
function paint() {
  const home = !Object.values(lanes).some((x) => x.runId || x.phase === "posting");
  const moved = lastScreen !== null && lastScreen !== home;
  lastScreen = home;
  if (!moved || !document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return render();
  root.classList.add("docking");
  document.startViewTransition(render).finished.finally(() => root.classList.remove("docking"));
}
function render() {
  const keep = document.activeElement?.dataset?.k;
  const all = Object.values(lanes), l = lanes[active], started = all.some((x) => x.runId || x.phase === "posting");
  const showPanel = started && !!l.snap;
  document.body.dataset.screen = started ? (showPanel ? "desk" : "wait") : "launch";
  document.body.dataset.drawer = drawer ? "open" : "closed";

  const rail = JSON.stringify([active, server, started, all.map((x) => [x.runId, x.phase, x.snap?.state, x.snap?.invoice, !!x.file])]);
  if (rail !== lastRail) {
    lastRail = rail;
    $("tabs").replaceChildren(...(started ? tabs() : []));
    $("conn").replaceChildren(h("i", { "data-on": String(server) }), server === null ? "Server not contacted" : server ? "Server reachable" : "Server unreachable");
  }
  const view = JSON.stringify([active, started, (started ? [l] : all).map((x) => ({ ...x, source: !!x.source, bytes: !!x.bytes }))]);
  if (view !== lastView) {
    lastView = view;
    // Entry motion belongs to a new state landing, not to selecting a row or a poll tick.
    const fresh = started ? [l.key, l.runId, l.snap?.state].join() : "launch";
    $("view").toggleAttribute("data-fresh", fresh !== lastFresh);
    lastFresh = fresh;
    $("view").replaceChildren(...[started ? caseView(l) : launcher()].flat(Infinity).filter(Boolean));
    if ($("view").hasAttribute("data-fresh")) countUp($("view"), started ? 0 : opening);
  }
  $("drawer").hidden = !showPanel;
  if (showPanel) {
    const sig = JSON.stringify([l.snap, l.ref]);
    if ($("panel").dataset.sig !== sig) { renderPanel($("panel"), l.snap, l.ref); $("panel").dataset.sig = sig; $("panel").scrollTop = 0; }
    $("drawer-title").textContent = l.ref == null ? "Evidence · totals" : "Evidence · " + l.ref;
    $("to-totals").hidden = l.ref == null;
    const peek = JSON.stringify([l.peek, l.key]);
    if ($("peek").dataset.sig !== peek) { $("peek").dataset.sig = peek; $("peek").replaceChildren(...[peekView(l, () => { l.peek = null; paint(); })].filter(Boolean)); }
  }
  if (keep && document.activeElement?.dataset?.k !== keep) document.querySelector(`[data-k="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true });
}

/* ---------- wiring ---------- */
$("panel").addEventListener("ab:pointer", (e) => { lanes[active].peek = e.detail; paint(); });
$("panel").addEventListener("ab:select", (e) => select(lanes[active], e.detail.ref, true));
$("to-totals").addEventListener("click", () => select(lanes[active], null, true));
$("drawer-close").addEventListener("click", () => { drawer = false; paint(); });
$("theme").setAttribute("aria-checked", String(root.dataset.theme === "paper"));
$("theme").addEventListener("click", (e) => {
  const paper = root.dataset.theme !== "paper";
  const apply = () => {
    if (paper) root.dataset.theme = "paper"; else delete root.dataset.theme;
    $("theme").setAttribute("aria-checked", String(paper));
  };
  try { localStorage.setItem("agentbill.theme", paper ? "paper" : "carbon"); } catch {}
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
  // The new theme wipes outward from the switch that asked for it.
  const box = e.currentTarget.getBoundingClientRect();
  root.style.setProperty("--vx", box.left + box.width / 2 + "px");
  root.style.setProperty("--vy", box.top + box.height / 2 + "px");
  root.classList.add("wiping");
  document.startViewTransition(apply).finished.finally(() => root.classList.remove("wiping"));
});
$("tabs").addEventListener("keydown", (e) => {
  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
  e.preventDefault();
  active = active === "a" ? "b" : "a"; save(); paint();
  $("tab-" + active)?.focus();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const l = lanes[active];
  if (l.peek) l.peek = null;
  else if (drawer) drawer = false;
  else if (l.ref != null) { const back = "row-" + l.ref; l.ref = null; paint(); return document.querySelector(`[data-k="${CSS.escape(back)}"]`)?.focus(); }
  paint();
});
// A file dropped outside a lane must not navigate the tab away from a running demo.
for (const type of ["dragover", "drop"]) window.addEventListener(type, (e) => e.preventDefault());

restore();
// The opening plays only on a cold start with no case to restore.
if (!Object.values(lanes).some((l) => l.runId) && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  opening = OPEN_HOLD + 120;
  document.body.classList.add("opening");
  setTimeout(() => document.body.classList.remove("opening"), 2500);
}
// The backdrop rupee sign drifts a few pixels against the pointer.
$("view").addEventListener("pointermove", (e) => {
  const g = $("view").querySelector(".launch-glyph");
  if (g) g.style.transform = `translate(${(0.5 - e.clientX / innerWidth) * 26}px, ${(0.5 - e.clientY / innerHeight) * 18}px)`;
});
paint();
if (opening) intro();
