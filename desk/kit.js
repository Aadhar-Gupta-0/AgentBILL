// Shared presentation helpers for the desk and the evidence panel.
// Nothing here decides money: it only formats values the API already served.

const SVG = "http://www.w3.org/2000/svg";
const grouped = new Intl.NumberFormat("en-IN");

export const BLANK = "—";
export const num = (n) => (Number.isInteger(n) ? grouped.format(n) : BLANK);
export const inr = (n) => (Number.isInteger(n) ? "₹" + grouped.format(n) : BLANK);
// Signed gap: the sign is evidence, so zero is the only unsigned value.
export const signed = (n) =>
  !Number.isInteger(n) ? BLANK : n === 0 ? "₹0" : (n > 0 ? "+₹" : "−₹") + grouped.format(Math.abs(n));
// Regroup bare integers inside a served formula string, e.g. 25000 → 25,000.
// A run that is part of a YYYY-MM-DD date is left alone: 2026-12-01 must not become 2,026-12-01.
export const regroup = (s) =>
  String(s).replace(/(?<![\d,.]|\d-)\d{4,}(?![\d,]|-\d)/g, (d) => grouped.format(Number(d)));
export const day = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  if (!m) return iso == null ? BLANK : String(iso);
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(m[3])} ${mon[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
};

// h("div.card", {title:"x", onclick:fn}, child, "text") — strings always become text nodes.
export function h(spec, props, ...kids) {
  const [tag, ...cls] = spec.split(".");
  const el = document.createElement(tag || "div");
  if (cls.length) el.className = cls.join(" ");
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid);
  return el;
}

const ICONS = {
  check: "M3.5 8.5l3 3 6-7",
  half: "M8 2.5a5.5 5.5 0 100 11zM8 2.5a5.5 5.5 0 010 11",
  clock: "M8 4.5V8l2.5 1.5M8 2.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11z",
  undo: "M6 4L3 7l3 3M3.5 7H10a3 3 0 010 6H8",
  before: "M4 3v10M12.5 8H7m2.5-2.5L7 8l2.5 2.5",
  after: "M12 3v10M3.5 8H9M6.5 5.5L9 8l-2.5 2.5",
  copy: "M5.5 5.5h7v7h-7zM3.5 10.5v-7h7",
  differ: "M4 6h8M4 10h8M10.5 3l-5 10",
  question: "M6 6.2a2 2 0 113 1.7c-.7.4-1 .8-1 1.6M8 12v.1",
  stop: "M5.5 2.5h5l3 3v5l-3 3h-5l-3-3v-5zM8 5.2v3.6M8 11v.1",
  lock: "M4.5 7.5h7v5.5h-7zM6 7.5V5.5a2 2 0 014 0v2",
  out: "M6.5 3.5h6v6M12.5 3.5L6 10M10.5 9.5v3h-7v-7h3",
  doc: "M4.5 2.5h5l2.5 2.5v8.5h-7.5zM9.5 2.5V5H12M6.5 8h3.5M6.5 10.5h3.5",
  dot: "M8 5.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z",
  x: "M4 4l8 8M12 4l-8 8",
  chevron: "M6 3.5L10.5 8 6 12.5",
  minus: "M4 8h8",
  alert: "M8 2.5l6 10.5H2zM8 6.5v3M8 11.5v.1",
  receipt: "M4 2.5h8v11l-2-1.2-2 1.2-2-1.2-2 1.2zM6.2 6h3.6M6.2 8.5h3.6",
  sort: "M4.5 4h7M4.5 8h5M4.5 12h3",
  plus: "M8 3.5v9M3.5 8h9",
  upload: "M8 10.5v-7M5 6l3-3 3 3M3 12.5h10",
};
export function icon(name, label) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("class", "ab-icon");
  if (label) {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
  } else svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", ICONS[name] ?? ICONS.dot);
  svg.append(path);
  return svg;
}

// Row reasons and stop codes as the policy emits them. `tone` picks colour, `icon` a shape,
// so a status never depends on colour alone.
export const REASONS = {
  FULL: { text: "Full", plain: "Fully settled in time", tone: "ok", icon: "check", why: "The whole claim settled inside the assignment-to-cutoff window, so the full amount earns commission." },
  PARTIAL: { text: "Partial", plain: "Part still pending", tone: "wait", icon: "half", why: "Only the money that settled and stayed settled counts. Anything still pending at the cutoff earns nothing yet and may qualify on a later statement." },
  PENDING: { text: "Pending", plain: "Not settled yet", tone: "wait", icon: "clock", why: "Nothing had settled by the cutoff. Pending money earns no commission until the bank settles it." },
  REVERSED: { text: "Reversed", plain: "Bank took it back", tone: "block", icon: "undo", why: "Everything that settled was reversed by the bank, so no recovery remains to earn commission." },
  EARLY: { text: "Early", plain: "Came in before assignment", tone: "mute", icon: "before", why: "The bank's attempt date is before the assignment date. The cash is real, but it arrived before this vendor was assigned the case." },
  LATE: { text: "Late", plain: "Came in after the cutoff", tone: "mute", icon: "after", why: "The bank's attempt date is after the cutoff, outside this invoice's assessment window." },
  PROOF: { text: "Proof missing", plain: "A record is missing", tone: "block", icon: "question", why: "An authoritative record or date is missing for this reference. A missing record is never treated as zero." },
  CONFLICT: { text: "Conflict", plain: "Numbers don't add up", tone: "block", icon: "differ", why: "Settled plus pending does not equal the claim, or the reversal exceeds what settled. The records must be reconciled first." },
};
export const reasonOf = (code) =>
  REASONS[code] ?? { text: String(code ?? BLANK), plain: String(code ?? BLANK), tone: "mute", icon: "dot", why: "" };

export const STOPS = {
  FORMAT: "The file does not match the input card",
  KEYS: "A line ID or proof reference is repeated",
  DUP_CONFLICT: "A repeated reference carries different amounts",
  HISTORY: "Credit or payment history is unknown",
  PROOF: "A required proof record or date is missing",
  CONFLICT: "Claim, settlement and reversal do not reconcile",
  BANK_UNKNOWN: "No bank batch control was supplied",
  BANK_GAP: "Bank detail does not match the batch control",
  CREDIT: "Posted credits exceed the billed fee",
  PAID: "Earlier payments exceed what could be owed",
};

// Which logical source a JSON pointer belongs to (the source model in the data contract).
export function sourceOf(pointer) {
  const p = String(pointer);
  if (p.startsWith("/claims/")) return "Vendor invoice";
  if (/^\/proofs\/\d+\/assigned$/.test(p)) return "Assignment register";
  if (p.startsWith("/proofs/")) return "Bank";
  if (p === "/bank_net") return "Bank batch control";
  if (p === "/credited" || p === "/paid") return "Accounts payable";
  if (p === "/rate" || p === "/part" || p === "/cutoff") return "Contract";
  return "Source file";
}
export const factAt = (facts, re) => (facts ?? []).find((f) => re.test(f.pointer));
