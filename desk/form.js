// Guided invoice form: a controller types an invoice instead of writing JSON.
// The form collects values only. It never computes a fee, a total, an eligibility or a decision.
// It builds the invoice JSON text, wraps it in a File and hands it to the desk's own take(l, file),
// exactly as an uploaded file would be, so the door check, the policy and the outcome are the same.
// Nothing runs at import time; toJson, validate, sync and stateFrom are pure and tested with node --test.
import { h, icon } from "./kit.js";
import { HINTS } from "./hints.js";

// Claim lines per invoice. Must equal the policy's row cap in src/policy.ts (tests/form.test.ts checks).
export const MAX_LINES = 25;

const MAX_BYTES = 32768;
const TOKEN = /^[A-Z0-9_-]{1,16}$/;
const NOTE_MAX = 200;
// The published limits (src/policy.ts, eval/INPUT-AND-POLICY.md). Whole rupees.
const LIMITS = {
  rate: [1, 30],
  amount: [1, 1000000],
  settled: [0, 1000000],
  reversed: [0, 1000000],
  pending: [0, 1000000],
  bank_net: [0, 5000000],
  credited: [0, 1500000],
  paid: [0, 1500000],
};

// Sample 02 (eval/cases/02-mixed.json), byte for byte once written by toJson. For demos.
export const SAMPLE = {
  invoice: "INV1", cutoff: "2026-12-10", rate: 10, part: true,
  claims: [
    { id: "L1", ref: "A", amount: 50000, note: "" },
    { id: "L2", ref: "B", amount: 30000, note: "" },
    { id: "L3", ref: "C", amount: 20000, note: "" },
    { id: "L4", ref: "D", amount: 40000, note: "" },
    { id: "L5", ref: "E", amount: 10000, note: "" },
  ],
  proofs: [
    { ref: "A", assigned: "2026-12-01", received: "2026-12-05", settled: 50000, reversed: 0, pending: 0 },
    { ref: "B", assigned: "2026-12-01", received: "2026-12-05", settled: 30000, reversed: 30000, pending: 0 },
    { ref: "C", assigned: "2026-12-07", received: "2026-12-05", settled: 20000, reversed: 0, pending: 0 },
    { ref: "D", assigned: "2026-12-01", received: "2026-12-05", settled: 25000, reversed: 0, pending: 15000 },
    { ref: "E", assigned: "2026-12-01", received: "2026-12-05", settled: 0, reversed: 0, pending: 10000 },
  ],
  credited: 0, paid: 0, bank_net: 95000,
};

/* ---------- state: what the user typed, as strings. null means "I don't have this" ---------- */
const proofRow = (ref) => ({ ref, assigned: "", received: "", settled: "", reversed: "0", pending: "0", none: false });

export function blank() {
  return {
    invoice: "", rate: "", cutoff: "", part: null,
    claims: [{ id: "L1", ref: "", amount: "", note: "" }],
    proofs: [], bank_net: "", credited: "", paid: "",
  };
}

const tok = (v) => String(v ?? "").trim().toUpperCase();
const refsIn = (s) => [...new Set(s.claims.map((c) => tok(c.ref)).filter(Boolean))];

// One proof row per distinct loan reference in the claim lines, in the order first billed.
// A reference billed twice gets one row; a row whose reference is no longer billed goes.
export function sync(state) {
  const old = new Map((state.proofs ?? []).map((p) => [tok(p.ref), p]));
  return { ...state, proofs: refsIn(state).map((ref) => ({ ...(old.get(ref) ?? proofRow(ref)), ref })) };
}

// An invoice object (an uploaded or sample file) as form state. Proofs for references that are
// not billed are dropped: the audit ignores them.
export function stateFrom(x) {
  const str = (v) => (v == null ? null : String(v));
  const s = {
    invoice: String(x.invoice ?? ""), rate: str(x.rate) ?? "", cutoff: String(x.cutoff ?? ""), part: typeof x.part === "boolean" ? x.part : null,
    claims: (x.claims ?? []).map((c) => ({ id: String(c.id ?? ""), ref: String(c.ref ?? ""), amount: str(c.amount) ?? "", note: String(c.note ?? "") })),
    proofs: [], bank_net: str(x.bank_net), credited: str(x.credited), paid: str(x.paid),
  };
  s.proofs = refsIn(s).map((ref) => {
    const p = (x.proofs ?? []).find((q) => tok(q.ref) === ref);
    return p
      ? { ref, assigned: p.assigned, received: p.received, settled: String(p.settled), reversed: String(p.reversed), pending: String(p.pending), none: false }
      : { ...proofRow(ref), none: true };
  });
  return s;
}

// Whole rupees as typed: spaces and digit-group commas are ignored ("10,00,000"). null stays null,
// never 0. Anything that is not a whole number is passed through as text, which the door rejects
// (FORMAT); validate() blocks it before it gets that far.
function whole(v) {
  if (v === null) return null;
  if (typeof v === "number") return v;
  const t = String(v ?? "").replace(/[\s,]/g, "");
  return /^\d+$/.test(t) ? Number(t) : String(v ?? "").trim();
}
const date = (v) => (v === null ? null : String(v ?? "").trim());

// The invoice JSON text. These exact bytes are shown under "View JSON", downloaded, and handed to take().
export function toJson(state) {
  const s = sync(state);
  const x = {
    invoice: tok(s.invoice),
    cutoff: date(s.cutoff),
    rate: whole(s.rate),
    part: s.part,
    claims: s.claims.map((c) => ({ id: tok(c.id), ref: tok(c.ref), amount: whole(c.amount), note: String(c.note ?? "") })),
    proofs: s.proofs.filter((p) => !p.none).map((p) => ({
      ref: p.ref, assigned: date(p.assigned), received: date(p.received),
      settled: whole(p.settled), reversed: whole(p.reversed), pending: whole(p.pending),
    })),
    credited: whole(s.credited),
    paid: whole(s.paid),
    bank_net: whole(s.bank_net),
  };
  return JSON.stringify(x, null, 2);
}

/* ---------- checks: they save a wasted run, repeat parts of the door check, and never replace it ---------- */
function realDate(t) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (!m || m[1] === "0000") return false;
  const d = new Date(Date.UTC(2000, Number(m[2]) - 1, Number(m[3])));
  d.setUTCFullYear(Number(m[1]));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}
const grouped = (n) => new Intl.NumberFormat("en-IN").format(n);

const STOP = {
  PROOF: "Stop: proof missing for that loan (PROOF)",
  BANK_UNKNOWN: "Stop: bank total unknown (BANK_UNKNOWN)",
  HISTORY: "Stop: payment history unknown (HISTORY)",
};
const CONFLICT = "The audit will stop with a conflict for this loan.";

// { list: [{key, msg}] blocking problems, errors: {key: msg}, warnings: [{key, msg}],
//   unknowns: [{key, what, stop, hints}], bytes }. Says what was typed, never what the audit decides.
export function validate(state) {
  const s = sync(state);
  const list = [], warnings = [], unknowns = [];
  const bad = (key, msg) => list.push({ key, msg });
  const need = (v) => v === null || String(v ?? "").trim() !== "";
  const token = (key, v, what) => {
    const t = tok(v);
    if (!t) bad(key, `Enter the ${what}.`);
    else if (!TOKEN.test(t)) bad(key, `Use 1 to 16 characters from A–Z, 0–9, hyphen and underscore.`);
  };
  const money = (key, v, what, lim, unknownOk) => {
    if (v === null) return unknownOk;
    if (!need(v)) return bad(key, unknownOk ? `Enter the ${what}, or tick “I don't have this”.` : `Enter the ${what}.`);
    const n = whole(v);
    if (typeof n !== "number") return bad(key, "Enter a whole number of rupees: digits only, no decimals or minus sign.");
    if (n < lim[0] || n > lim[1]) return bad(key, `Enter a whole number from ${grouped(lim[0])} to ${grouped(lim[1])}.`);
    return true;
  };
  const day = (key, v, what, unknownOk) => {
    if (v === null) return;
    const t = date(v);
    if (!t) bad(key, unknownOk ? `Choose the ${what}, or tick “I don't have this”.` : `Choose the ${what}.`);
    else if (!realDate(t)) bad(key, "Enter a real calendar date as YYYY-MM-DD.");
  };

  token("invoice", s.invoice, "invoice number");
  money("rate", s.rate, "fee percentage", LIMITS.rate, false);
  day("cutoff", s.cutoff, "last eligible date", false);
  if (typeof s.part !== "boolean") bad("part", "Choose Yes or No.");

  if (!s.claims.length) bad("claims", "Add at least one line.");
  if (s.claims.length > MAX_LINES) bad("claims", `An invoice can have at most ${MAX_LINES} lines.`);
  const ids = new Map();
  s.claims.forEach((c, i) => {
    token(`claims.${i}.id`, c.id, "line ID");
    const id = tok(c.id);
    if (id && ids.has(id)) bad(`claims.${i}.id`, `Line ${ids.get(id) + 1} already uses the ID ${id}. Line IDs must be unique.`);
    else if (id) ids.set(id, i);
    token(`claims.${i}.ref`, c.ref, "loan reference");
    money(`claims.${i}.amount`, c.amount, "amount recovered", LIMITS.amount, false);
    const len = [...String(c.note ?? "")].length;
    if (len > NOTE_MAX) bad(`claims.${i}.note`, `Keep the note to ${NOTE_MAX} characters. It has ${len}.`);
  });

  s.proofs.forEach((p, i) => {
    const k = `proofs.${i}`;
    if (p.none) {
      unknowns.push({ key: `${k}.none`, what: `Loan ${p.ref}: no record at all`, stop: STOP.PROOF, hints: [HINTS.assigned, HINTS.received, HINTS.settled] });
      return;
    }
    day(`${k}.assigned`, p.assigned, "date assigned", true);
    day(`${k}.received`, p.received, "date the payment came in", true);
    if (p.assigned === null) unknowns.push({ key: `${k}.assigned`, what: `Loan ${p.ref}: date assigned not known`, stop: STOP.PROOF, hints: [HINTS.assigned] });
    if (p.received === null) unknowns.push({ key: `${k}.received`, what: `Loan ${p.ref}: date the payment came in not known`, stop: STOP.PROOF, hints: [HINTS.received] });
    const ok = [
      money(`${k}.settled`, p.settled, "amount cleared", LIMITS.settled, false),
      money(`${k}.reversed`, p.reversed, "amount bounced or reversed", LIMITS.reversed, false),
      money(`${k}.pending`, p.pending, "amount still pending", LIMITS.pending, false),
    ].every((x) => x === true);
    // Two consistency warnings that never block. They compare what was typed; they compute no figure.
    const billed = s.claims.filter((c) => tok(c.ref) === p.ref).map((c) => whole(c.amount));
    if (billed.length > 1 && billed.every((a) => typeof a === "number") && new Set(billed).size > 1)
      warnings.push({ key: `${k}.ref`, msg: `Loan ${p.ref} is billed on more than one line with different amounts. The audit will stop.` });
    else if (ok) {
      const [st, rv, pd] = [p.settled, p.reversed, p.pending].map(whole);
      if (typeof billed[0] === "number" && st + pd !== billed[0])
        warnings.push({ key: `${k}.settled`, msg: `Loan ${p.ref}: amount cleared plus amount still pending is not the amount claimed. ${CONFLICT}` });
      if (rv > st) warnings.push({ key: `${k}.reversed`, msg: `Loan ${p.ref}: more was bounced or reversed than cleared. ${CONFLICT}` });
    }
  });

  // The bank total is never compared with the rows above: that comparison is the audit's, not the form's.
  money("bank_net", s.bank_net, "bank total", LIMITS.bank_net, true);
  money("credited", s.credited, "credits already given", LIMITS.credited, true);
  money("paid", s.paid, "fee already paid", LIMITS.paid, true);
  if (s.bank_net === null) unknowns.push({ key: "bank_net", what: "Bank total not known", stop: STOP.BANK_UNKNOWN, hints: [HINTS.bank_net] });
  if (s.credited === null) unknowns.push({ key: "credited", what: "Credits already given not known", stop: STOP.HISTORY, hints: [HINTS.credited] });
  if (s.paid === null) unknowns.push({ key: "paid", what: "Fee already paid not known", stop: STOP.HISTORY, hints: [HINTS.paid] });

  const bytes = new TextEncoder().encode(toJson(s)).length;
  if (bytes > MAX_BYTES) bad("size", `The invoice is ${grouped(bytes)} bytes. The limit is ${grouped(MAX_BYTES)}. Shorten the notes.`);

  const errors = {};
  for (const e of list) errors[e.key] ??= e.msg;
  return { list, errors, warnings, unknowns, bytes };
}

/* ---------- the panel (browser only) ---------- */
const forms = new Map(); // lane key → { state, touched, tried, view, arm, memo }
let open = null;

const fid = (key) => "fm-" + key.replace(/\./g, "-");
const fileName = (state) => (tok(state.invoice) || "invoice") + ".json";

function tip(text) {
  return h("details.fm-tip", null,
    h("summary", { "aria-label": "Where do I find this?", title: "Where do I find this?" }, "?"),
    h("p", null, text));
}

// Read and write a state value by key: "rate", "claims.0.amount", "proofs.1.settled".
function get(state, key) {
  const [a, b, c] = key.split(".");
  return c === undefined ? state[a] : state[a][Number(b)][c];
}
function set(state, key, v) {
  const [a, b, c] = key.split(".");
  if (c === undefined) state[a] = v; else state[a][Number(b)][c] = v;
}

export function openForm(l, onFile) {
  let f = forms.get(l.key);
  if (!f) forms.set(l.key, (f = { state: blank(), touched: new Set(), tried: false, view: false, arm: false, memo: {} }));
  open?.dlg.close();
  const body = h("div.fm-body"), bar = h("div.fm-bar");
  const dlg = h("dialog.fm", { "aria-labelledby": "fm-title", "data-lane": l.key },
    h("header.fm-head", null,
      h("div", null,
        h("h2", { id: "fm-title" }, `Enter the invoice by hand · ${l.key.toUpperCase()} · ${l.label}`),
        h("p", null, "Type what the agency billed and what your own records say. The form builds the invoice file and hands it to this lane exactly as an uploaded file. It works out no fee, total or decision: the audit does that.")),
      h("button.ghost.fm-x", { type: "button", "aria-label": "Close the form", "data-k": "fm-close", onclick: () => dlg.close() }, icon("x"))),
    body, bar);
  const ctx = { l, f, onFile, dlg, body, bar };
  bar.append(...barView(ctx));
  dlg.addEventListener("close", () => { dlg.remove(); if (open === ctx) open = null; });
  document.body.append(dlg);
  open = ctx;
  draw(ctx);
  dlg.showModal();
  dlg.querySelector("input")?.focus();
}

// Proof rows are keyed by position, so what was touched or remembered for them is dropped
// whenever the set of loans changes.
function resync(f) {
  const before = f.state.proofs.map((p) => p.ref).join();
  f.state = sync(f.state);
  if (f.state.proofs.map((p) => p.ref).join() === before) return false;
  f.touched = new Set([...f.touched].filter((k) => !k.startsWith("proofs.")));
  for (const k of Object.keys(f.memo)) if (k.startsWith("proofs.")) delete f.memo[k];
  return true;
}

// A loan reference changed: rebuild step 3 only, so a click already on its way to a step 2 field
// is not lost to a rebuilt element.
function reshape(ctx) {
  if (resync(ctx.f)) ctx.body.querySelector('[data-step="3"]')?.replaceWith(stepProofs(ctx));
  decorate(ctx);
}

// Full rebuild, for changes of shape. Keeps focus, caret and scroll.
function draw(ctx) {
  const { f, body } = ctx;
  resync(f);
  const el = document.activeElement, keep = ctx.dlg.contains(el) ? el?.dataset?.k : null;
  let sel = null;
  try { sel = keep ? [el.selectionStart, el.selectionEnd] : null; } catch {}
  const top = body.scrollTop;
  body.replaceChildren(
    stepContract(ctx), stepClaims(ctx), stepProofs(ctx), stepTotals(ctx),
    h("section.fm-review", { "aria-label": "Before you use this invoice" }),
    h("section.fm-json", { "aria-label": "The invoice JSON", hidden: !f.view }));
  body.scrollTop = top;
  decorate(ctx);
  if (keep) {
    const next = ctx.dlg.querySelector(`[data-k="${CSS.escape(keep)}"]`);
    next?.focus({ preventScroll: true });
    try { if (sel && sel[0] != null) next.setSelectionRange(sel[0], sel[1]); } catch {}
  }
}

// Light update, after typing: field messages, the review section, the JSON view and the bar.
// Inputs are not rebuilt, so a half-typed date or a caret position is never lost.
function decorate(ctx) {
  const { f, dlg, body, bar } = ctx;
  const v = validate(f.state);
  for (const p of dlg.querySelectorAll("[data-err]")) {
    const key = p.dataset.err, msg = v.errors[key], show = !!msg && (f.tried || f.touched.has(key));
    p.textContent = show ? msg : "";
    p.hidden = !show;
    dlg.querySelector("#" + fid(key))?.setAttribute("aria-invalid", String(show));
  }
  body.querySelector(".fm-review").replaceChildren(...review(v));
  const json = body.querySelector(".fm-json");
  json.hidden = !f.view;
  if (f.view) json.replaceChildren(
    h("h3", null, "The file that will be handed over"),
    h("p.fm-note", null, v.list.length
      ? `Not ready: ${v.list.length} thing${v.list.length === 1 ? "" : "s"} to fix. The door check would reject this as it stands.`
      : "These exact bytes go to the lane, as if you had uploaded the file."),
    h("pre.fm-pre", { tabindex: "0", "aria-label": "Invoice JSON" }, toJson(f.state)));
  const n = v.list.length, status = bar.querySelector(".fm-status");
  const say = n ? `${n} thing${n === 1 ? "" : "s"} to fill in or fix` : "Ready. The audit checks everything again.";
  if (status.dataset.say !== say) {
    status.dataset.say = say;
    status.dataset.tone = n ? "wait" : "ok";
    status.replaceChildren(icon(n ? "alert" : "check"), say);
  }
  const clr = bar.querySelector('[data-k="fm-clear"]');
  clr.textContent = f.arm ? "Click again to clear" : "Clear";
  clr.toggleAttribute("data-arm", f.arm);
  bar.querySelector('[data-k="fm-view"]').setAttribute("aria-pressed", String(f.view));
}

function review(v) {
  const out = [];
  if (v.unknowns.length) out.push(
    h("div.fm-stop", { role: "note" },
      h("h3", null, icon("stop"), "The audit will stop"),
      h("p", null, "You marked these as not known. The audit never guesses a missing value: it stops and asks for it. Where to get each one is repeated below.",
        v.unknowns.length > 1 ? " With more than one missing, it stops at the first in its own fixed order." : ""),
      h("ul", null, v.unknowns.map((u) => h("li", null,
        h("b", null, u.what), h("span", null, "What the audit will do: " + u.stop),
        u.hints.map((t) => h("small", null, "Where to find it: " + t)))))));
  if (v.warnings.length) out.push(
    h("ul.fm-warn", { "aria-label": "Warnings" }, v.warnings.map((w) => h("li", null, icon("alert"), w.msg))));
  return out;
}

// Built once per opening; decorate() keeps its status line and toggles current.
function barView(ctx) {
  const { f } = ctx;
  return [
    h("p.fm-status", { role: "status" }),
    h("div.fm-actions", null,
      h("button.ghost", { type: "button", "data-k": "fm-sample", onclick: () => sample(ctx) }, "Load sample"),
      h("button.ghost", { type: "button", "data-k": "fm-clear", onclick: () => clear(ctx) }, "Clear"),
      h("button.ghost", { type: "button", "data-k": "fm-view", onclick: () => { f.view = !f.view; decorate(ctx); if (f.view) ctx.body.querySelector(".fm-json").scrollIntoView({ block: "nearest" }); } }, "View JSON"),
      h("button.ghost", { type: "button", "data-k": "fm-download", onclick: () => download(ctx) }, "Download JSON"),
      h("button.btn", { type: "button", "data-primary": true, "data-k": "fm-use", onclick: () => use(ctx) }, "Use this invoice")),
  ];
}

/* ---------- actions ---------- */
function blocked(ctx) {
  const v = validate(ctx.f.state);
  if (!v.list.length) return false;
  ctx.f.tried = true;
  draw(ctx);
  const first = ctx.dlg.querySelector('[aria-invalid="true"]');
  if (first) { first.focus(); first.scrollIntoView({ block: "center" }); }
  return true;
}
function use(ctx) {
  if (blocked(ctx)) return;
  const text = toJson(ctx.f.state);
  const file = new File([text], fileName(ctx.f.state), { type: "application/json" });
  ctx.dlg.close();
  ctx.onFile(file);
}
function download(ctx) {
  if (blocked(ctx)) return;
  const url = URL.createObjectURL(new Blob([toJson(ctx.f.state)], { type: "application/json" }));
  const a = h("a", { href: url, download: fileName(ctx.f.state), hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function sample(ctx) {
  Object.assign(ctx.f, { state: stateFrom(SAMPLE), touched: new Set(), tried: false, arm: false, memo: {} });
  draw(ctx);
}
function clear(ctx) {
  const f = ctx.f;
  if (!f.arm) {
    f.arm = true;
    decorate(ctx);
    return setTimeout(() => { if (f.arm) { f.arm = false; if (open === ctx) decorate(ctx); } }, 3000);
  }
  Object.assign(f, { state: blank(), touched: new Set(), tried: false, arm: false, memo: {} });
  draw(ctx);
}

/* ---------- controls ---------- */
function err(key) {
  return h("p.fm-err", { id: fid(key) + "-err", "data-err": key, hidden: true });
}
function label(key, text, hint) {
  return h("span.fm-label", null, h("label", { for: fid(key) }, text), hint && tip(hint));
}

// A text box bound to a state value. upper: upper-cased as typed. A ref change reshapes step 3, on blur.
function text(ctx, key, o = {}) {
  const { f } = ctx;
  const v = get(f.state, key);
  return h("input.fm-in", {
    id: fid(key), "data-k": "fm:" + key, type: o.type ?? "text", value: v ?? "", disabled: v === null,
    inputmode: o.numeric ? "numeric" : null, autocomplete: "off", spellcheck: "false", placeholder: o.placeholder,
    maxlength: o.max, "aria-describedby": fid(key) + "-err", "aria-invalid": "false",
    oninput: (e) => {
      const el = e.target;
      if (o.upper) { const at = el.selectionStart; el.value = el.value.toUpperCase(); try { el.setSelectionRange(at, at); } catch {} }
      set(f.state, key, el.value);
      decorate(ctx);
    },
    onchange: () => { f.touched.add(key); o.reshape ? reshape(ctx) : decorate(ctx); },
  });
}

// "I don't have this": the value becomes null, never 0. What was typed is kept to restore on untick.
function unknown(ctx, key) {
  const { f } = ctx;
  const off = get(f.state, key) === null;
  return h("label.fm-unknown", null,
    h("input", { type: "checkbox", "data-k": "fm:" + key + ":unknown", checked: off,
      onchange: (e) => {
        if (e.target.checked) { f.memo[key] = get(f.state, key); set(f.state, key, null); }
        else set(f.state, key, f.memo[key] ?? "");
        draw(ctx);
      } }),
    "I don't have this");
}

function money(ctx, key, text_, hint, withUnknown, placeholder) {
  return h("div.fm-field", null, label(key, text_, hint),
    h("div.fm-row", null, text(ctx, key, { numeric: true, placeholder: placeholder ?? "₹ whole rupees" }), withUnknown && unknown(ctx, key)),
    err(key));
}
function dateField(ctx, key, text_, hint, withUnknown) {
  return h("div.fm-field", null, label(key, text_, hint),
    h("div.fm-row", null, text(ctx, key, { type: "date" }), withUnknown && unknown(ctx, key)),
    err(key));
}
const step = (n, title, sub, ...kids) =>
  h("fieldset.fm-step", { "data-step": String(n) }, h("legend", null, h("span.fm-n", null, String(n)), title), sub && h("p.fm-sub", null, sub), kids);

/* ---------- the four steps ---------- */
function stepContract(ctx) {
  const { f, l } = ctx;
  const radio = (v, t) => h("label.fm-choice", null,
    h("input", { type: "radio", name: "fm-part-" + l.key, value: String(v), checked: f.state.part === v, "data-k": "fm:part:" + v,
      id: v ? fid("part") : null, "aria-describedby": fid("part") + "-err",
      onchange: () => { f.state.part = v; f.touched.add("part"); decorate(ctx); } }), t);
  return step(1, "The contract", null,
    h("div.fm-grid", null,
      h("div.fm-field", null, label("invoice", "Invoice number", HINTS.invoice),
        text(ctx, "invoice", { upper: true, max: 16, placeholder: "e.g. INV1" }), err("invoice")),
      h("div.fm-field", null, label("rate", "Fee percentage", HINTS.rate),
        text(ctx, "rate", { numeric: true, placeholder: "1 to 30" }), err("rate")),
      dateField(ctx, "cutoff", "Last eligible date", HINTS.cutoff, false),
      h("div.fm-field.fm-wide", { role: "radiogroup", "aria-labelledby": "fm-part-q" },
        h("span.fm-label", null, h("span", { id: "fm-part-q" }, "May the undisputed part be paid while the rest is disputed?"), tip(HINTS.part)),
        h("div.fm-row", null, radio(true, "Yes"), radio(false, "No")), err("part"))));
}

function stepClaims(ctx) {
  const { f } = ctx;
  const rows = f.state.claims;
  const add = () => {
    const used = new Set(rows.map((c) => tok(c.id)));
    let n = rows.length + 1;
    while (used.has("L" + n)) n++;
    rows.push({ id: "L" + n, ref: "", amount: "", note: "" });
    draw(ctx);
    ctx.dlg.querySelector(`[data-k="fm:claims.${rows.length - 1}.ref"]`)?.focus();
  };
  const remove = (i) => {
    rows.splice(i, 1);
    f.touched = new Set([...f.touched].filter((k) => !k.startsWith("claims.")));
    draw(ctx);
  };
  return step(2, "What the agency is billing", `One row per claim line, up to ${MAX_LINES}.`,
    h("div.fm-lines", null, rows.map((c, i) => {
      const k = `claims.${i}`;
      return h("div.fm-line", { role: "group", "aria-label": `Line ${i + 1}` },
        h("div.fm-field.fm-id", null, label(`${k}.id`, "Line ID", HINTS.id), text(ctx, `${k}.id`, { upper: true, max: 16 }), err(`${k}.id`)),
        h("div.fm-field", null, label(`${k}.ref`, "Loan reference", HINTS.ref), text(ctx, `${k}.ref`, { upper: true, max: 16, reshape: true, placeholder: "e.g. A" }), err(`${k}.ref`)),
        money(ctx, `${k}.amount`, "Amount recovered", HINTS.amount, false, "₹1 to 10,00,000"),
        h("div.fm-field.fm-notefield", null, label(`${k}.note`, "Agency's note (optional)", HINTS.note),
          text(ctx, `${k}.note`, { placeholder: "Up to 200 characters" }), err(`${k}.note`)),
        h("button.ghost.fm-remove", { type: "button", "data-k": `fm:${k}:remove`, disabled: rows.length < 2, "aria-label": `Remove line ${i + 1}`, onclick: () => remove(i) }, icon("x"), "Remove"));
    })),
    h("div.fm-row", null,
      h("button.ghost", { type: "button", "data-k": "fm-add", disabled: rows.length >= MAX_LINES, onclick: add }, icon("plus"), "Add a line"),
      rows.length >= MAX_LINES && h("span.fm-sub", null, `An invoice can have up to ${MAX_LINES} lines.`)),
    err("claims"));
}

function stepProofs(ctx) {
  const { f } = ctx;
  const rows = f.state.proofs;
  return step(3, "Your records for each loan", "One row per loan reference from step 2. A reference billed on two lines gets one row.",
    rows.length
      ? rows.map((p, i) => {
          const k = `proofs.${i}`;
          return h("div.fm-proof", { role: "group", "aria-label": `Loan ${p.ref}` },
            h("div.fm-proof-head", null, h("b", null, "Loan ", h("code", null, p.ref)),
              h("label.fm-unknown", null,
                h("input", { type: "checkbox", "data-k": `fm:${k}:none`, checked: !!p.none, onchange: (e) => { p.none = e.target.checked; draw(ctx); } }),
                "No record for this loan at all")),
            p.none
              ? h("p.fm-sub", null, "This loan is left out of your records. The audit will stop: proof missing for this loan.")
              : h("div.fm-grid", null,
                  dateField(ctx, `${k}.assigned`, "Date assigned to the agency", HINTS.assigned, true),
                  dateField(ctx, `${k}.received`, "Date the payment came in", HINTS.received, true),
                  money(ctx, `${k}.settled`, "Amount cleared", HINTS.settled, false),
                  money(ctx, `${k}.reversed`, "Amount bounced or reversed", HINTS.reversed, false),
                  money(ctx, `${k}.pending`, "Amount still pending", HINTS.pending, false)));
        })
      : h("p.fm-sub", null, "Enter a loan reference in step 2 and its row appears here."));
}

function stepTotals(ctx) {
  return step(4, "Totals from your books", null,
    h("div.fm-grid", null,
      money(ctx, "bank_net", "Bank total for these loans", HINTS.bank_net, true),
      money(ctx, "credited", "Credits already given on this invoice", HINTS.credited, true),
      money(ctx, "paid", "Fee already paid on this invoice", HINTS.paid, true)),
    err("size"));
}
