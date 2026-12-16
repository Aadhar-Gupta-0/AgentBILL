// Dispute pack on the controller desk. Shown only on a finished run that questions a fee.
//   POST /api/runs/:id/dispute-pack → 202     POST …/dispute-pack/answer {question, answer}
//   GET  /api/runs/:id → Snapshot.pack         GET …/dispute-pack/letter → the letter file
// The question shown is the one the dispute-pack agent asked through TrueForge, with its own
// options. The letter and every amount are served by the API; nothing here computes a figure.
import { h, icon, inr } from "./kit.js";

const POLL_MS = 600;
const PACKABLE = new Set(["SUBMITTED", "DENIED", "HOLD", "NO_PAY"]);
const ACTIVE = new Set(["RUNNING", "QUESTION"]);
const watching = new Map(); // lane key → run id being polled for its pack
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safeUrl = (u) => { try { return ["http:", "https:"].includes(new URL(u).protocol) ? u : null; } catch { return null; } };
const api = (l, tail = "") => "/api/runs/" + encodeURIComponent(l.runId) + "/dispute-pack" + tail;

export const packable = (s) =>
  !!s && PACKABLE.has(s.state) && Number.isInteger(s.projection?.dispute) && s.projection.dispute > 0 &&
  (s.evidence?.draft ?? []).some((d) => d.questioned > 0);

// Poll the run snapshot while its pack is in flight. The lane's own poll stops at a finished run.
async function watch(l, paint) {
  const id = l.runId;
  if (!id || watching.get(l.key) === id) return;
  watching.set(l.key, id);
  try {
    while (l.runId === id) {
      await sleep(POLL_MS);
      if (l.runId !== id) return;
      try {
        const res = await fetch("/api/runs/" + encodeURIComponent(id), { cache: "no-store" });
        if (res.status === 404) return;
        if (!res.ok) continue;
        const snap = await res.json();
        if (l.runId !== id || snap?.id !== id) return;
        l.snap = snap;
        paint();
        if (!ACTIVE.has(snap.pack?.state)) return;
      } catch { /* keep the last served state and try again */ }
    }
  } finally {
    if (watching.get(l.key) === id) watching.delete(l.key);
  }
}

async function start(l, paint) {
  l.pack = { busy: true, error: null };
  paint();
  let res, body = null;
  try {
    res = await fetch(api(l), { method: "POST" });
    body = await res.json().catch(() => null);
  } catch {
    l.pack = { busy: false, error: "Could not reach the AgentBill server. No pack was started." };
    return paint();
  }
  l.pack = { busy: false, error: res.status === 202 ? null : (body?.message ?? `The server answered ${res.status}. No pack was started.`) };
  paint();
  if (res.status === 202 || body?.error === "PACK_RUNNING") watch(l, paint);
}

async function answer(l, paint, question, text) {
  const value = String(text ?? "").trim();
  if (!value || l.pack?.busy) return;
  l.pack = { busy: true, error: null };
  paint();
  let res;
  try {
    res = await fetch(api(l, "/answer"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: question.id, answer: value }) });
  } catch {
    l.pack = { busy: false, error: "Could not reach the AgentBill server. Your answer was not sent." };
    return paint();
  }
  l.pack = { busy: false, error: res.ok ? null : res.status === 409 ? "That question is no longer open." : `The server answered ${res.status}. Your answer was not sent.` };
  paint();
  watch(l, paint);
}

function questionCard(l, paint, q) {
  const busy = !!l.pack?.busy;
  const input = h("input.pack-input", { type: "text", maxlength: "500", "data-k": "pack-text", "aria-label": "Type another answer", placeholder: "Or type an answer, for example: Leave out B", disabled: busy });
  const send = () => answer(l, paint, q, input.value);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") send(); });
  return h("div.pack-q", { role: "group", "aria-label": "Question from the dispute-pack agent" },
    h("p.pack-q-from", null, icon("question"), "The agent asks, through TrueForge"),
    h("p.pack-q-text", null, q.question),
    q.options.length ? h("div.pack-opts", null, q.options.map((o, i) =>
      h("button.btn", { type: "button", "data-k": "pack-opt-" + i, "data-primary": i === 0, disabled: busy, onclick: () => answer(l, paint, q, o) }, o))) : null,
    h("div.pack-free", null, input,
      h("button.btn", { type: "button", "data-k": "pack-send", disabled: busy, onclick: send }, "Send answer")));
}

function letterView(l, s, p) {
  const copy = h("button.ghost", { type: "button", "data-k": "pack-copy", onclick: async () => {
    let ok = true;
    try { await navigator.clipboard.writeText(p.letter); } catch { ok = false; }
    copy.replaceChildren(icon(ok ? "check" : "alert"), ok ? "Copied" : "Copy failed: select the text");
    setTimeout(() => copy.replaceChildren(icon("copy"), "Copy letter"), 2200);
  } }, icon("copy"), "Copy letter");
  const url = safeUrl(p.sessionUrl);
  const f = p.features;
  return [
    h("p.pack-sum", null,
      h("b.mark", null, inr(p.total)), " disputed across ", p.selected.join(", "), ".",
      p.omitted?.length ? ` Left out at your request: ${p.omitted.join(", ")}.` : ""),
    h("div.pack-table", null, h("table.pack-grid", null,
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Reference"), h("th", { scope: "col" }, "Reason"), h("th.n", { scope: "col" }, "Fee questioned"))),
      h("tbody", null,
        p.rows.map((r) => h("tr", null,
          h("th.ref", { scope: "row" }, r.ref === "(invoice)" ? "Invoice level" : r.ref),
          h("td", null, r.ref === "(invoice)" ? "Credit already posted" : r.reason),
          h("td.n", null, (r.questioned < 0 ? "− " : "") + inr(Math.abs(r.questioned))))),
        h("tr.pack-total", null, h("th", { scope: "row" }, "Total disputed"), h("td"), h("td.n", null, inr(p.total)))))),
    p.answers.length ? h("dl.pack-answers", null, p.answers.map((a) => [h("dt", null, a.question), h("dd", null, a.answer)])) : null,
    h("div.pack-bar", null,
      h("span.pack-bar-title", null, "Letter to the vendor"),
      copy,
      h("a.ghost", { href: api(l, "/letter"), download: "", "data-k": "pack-download" }, icon("doc"), "Download .md"),
      url && h("a.ghost", { href: url, target: "_blank", rel: "noopener noreferrer", "data-k": "pack-session" }, icon("out"), "Pack session in TrueForge")),
    h("pre.pack-letter", { tabindex: "0", "aria-label": "Dispute letter text" }, p.letter),
    h("p.pack-note", null,
      "Every figure in the letter is copied by code from this run's compiled review, and the total is summed by code. The agent chose the wording",
      p.selectionChecked ? "; the lines are the ones you chose." : " and read your typed answer to choose the lines: check them above.",
      f ? ` TrueForge: ${f.userQuestions.answered} question(s) answered` +
        (f.generativeUi.block === "matches-code" ? ", table shown in the pack session." : ", no table in the pack session.") : ""),
    p.warnings.map((w) => h("p.banner.pack-banner", { role: "status" }, icon("alert"), w)),
  ];
}

// The section under the investigation steps. Returns null on runs that cannot have a pack.
export function packSection(l, paint) {
  const s = l.snap, p = s?.pack ?? null;
  if (!s || (!p && !packable(s))) return null;
  if (p && ACTIVE.has(p.state)) watch(l, paint);
  const busy = !!l.pack?.busy, active = p && ACTIVE.has(p.state);
  const startBtn = !active && packable(s) && h("button.btn", { type: "button", "data-k": "pack-start", "data-primary": !p, disabled: busy, onclick: () => start(l, paint) },
    icon("doc"), busy ? "Starting…" : p ? "Prepare again" : "Prepare dispute pack");
  let body;
  if (!p) body = h("p.empty", null, `Draft the letter that disputes ${inr(s.projection.dispute)} with the vendor. A second agent asks you which questioned lines to include and words the letter; code supplies every figure. Nothing is sent and nothing is paid.`);
  else if (p.state === "QUESTION" && p.question) body = questionCard(l, paint, p.question);
  else if (active) body = h("p.pack-wait", { role: "status" }, h("span.spinner"), p.state === "QUESTION" ? "Sending your answer to the agent…" : p.answers.length ? "The agent is wording the letter…" : "The agent is reading the review…");
  else if (p.state === "READY") body = letterView(l, s, p);
  else body = [
    h("p.banner.pack-banner", { role: "alert", "data-tone": "block" }, icon("alert"),
      (p.state === "REJECTED" ? "Code refused this pack, so no letter is shown. " : "The pack did not finish. ") + (p.error ?? "")),
    p.rejections.length ? h("ul.pack-rej", null, p.rejections.map((r) => h("li", null, h("code", null, r.code), " ", r.message))) : null,
  ];
  return h("section.pack", { "aria-label": "Dispute pack", "data-pack": p?.state ?? "NONE" },
    h("div.sec-head", null,
      h("h2", null, "Dispute pack", p?.state === "READY" ? h("span.count", null, "Ready") : null),
      p && s.mode !== "live" && h("span.trail-note", null, "Scripted fixture wording, not model writing"),
      startBtn),
    l.pack?.error && h("p.lane-error", { role: "alert" }, icon("alert"), l.pack.error),
    body);
}
