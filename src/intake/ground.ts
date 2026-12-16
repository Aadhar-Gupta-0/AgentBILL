// Grounding check: deterministic, after the extraction agent, with no model involved.
// For every leaf value of a draft the agent must have supplied the excerpt it was read from.
// A field is "grounded" only when
//   1. the excerpt occurs literally in the source text (whitespace-normalised), standing on
//      its own and not inside a longer figure, word, date or vendor note,
//   2. the fixed normaliser derives exactly the submitted value from the excerpt, and
//   3. for amounts, the document shows the figure at least as often as the draft uses it.
// Figures in the document that no field accounts for are returned as "leftover": a displaced
// or skipped value shows up there even when every submitted field passes.
//   4. for amounts and dates, the excerpt does not stand under a column header, row label or
//      preceding words that name a different field ("Pending", "Assigned"): see LABELS.
// What this cannot prove: that a value sits in the right row, or under the right label where
// the document gives no usable label for it (a header that does not line up word for word
// with the row, a label on another line, a layout the rules in Source.misplaced do not read).
import {
  DATE_PATTERN,
  MAGNITUDE,
  NEGATORS,
  readBoolean,
  readDate,
  readInteger,
  readRate,
  readUnknown,
  type Read,
} from "./normalise.ts";

export type Leaf = string | number | boolean | null;
export type FieldStatus = "grounded" | "ungrounded" | "ambiguous" | "unverified";
export type Field = {
  /** JSON pointer into the candidate, e.g. /claims/0/amount. */
  pointer: string;
  value: Leaf;
  /** The agent's excerpt for this value, or null when it gave none. */
  quote: string | null;
  status: FieldStatus;
  /** Why the field is not grounded; null when it is. */
  reason: string | null;
  /** 1-based line of the source text where the excerpt was found. */
  line: number | null;
};
export type Leftover = {
  /** A figure in the document that no field of the draft accounts for. */
  figure: string;
  line: number;
  /** The line it stands on, shortened. */
  context: string;
};
export type Grounding = {
  fields: Field[];
  leftover: Leftover[];
  /** Pointers the agent quoted for that are not leaves of the candidate. */
  strayQuotes: string[];
};

type Kind = "token" | "date" | "rate" | "bool" | "amount" | "note";
const KINDS: [RegExp, Kind][] = [
  [/^\/invoice$/, "token"],
  [/^\/cutoff$/, "date"],
  [/^\/rate$/, "rate"],
  [/^\/part$/, "bool"],
  [/^\/(?:credited|paid|bank_net)$/, "amount"],
  [/^\/claims\/\d+\/(?:id|ref)$/, "token"],
  [/^\/claims\/\d+\/amount$/, "amount"],
  [/^\/claims\/\d+\/note$/, "note"],
  [/^\/proofs\/\d+\/ref$/, "token"],
  [/^\/proofs\/\d+\/(?:assigned|received)$/, "date"],
  [/^\/proofs\/\d+\/(?:settled|reversed|pending)$/, "amount"],
];
const kindOf = (pointer: string) => KINDS.find(([re]) => re.test(pointer))?.[1];

const TOP = ["invoice", "cutoff", "rate", "part", "claims", "proofs", "credited", "paid", "bank_net"];
const ROWS: Record<string, string[]> = {
  claims: ["id", "ref", "amount", "note"],
  proofs: ["ref", "assigned", "received", "settled", "reversed", "pending"],
};
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const ordered = (o: Record<string, unknown>, first: string[]) => {
  const out: Record<string, unknown> = {};
  for (const k of [...first.filter((k) => k in o), ...Object.keys(o).filter((k) => !first.includes(k))])
    out[k] = o[k];
  return out;
};
/** The candidate with its keys in input-card order, so the bytes handed on are stable. */
export function canonical(candidate: unknown): unknown {
  if (!isObject(candidate)) return candidate;
  const top = ordered(candidate, TOP);
  for (const k of Object.keys(ROWS)) {
    const rows = top[k];
    if (Array.isArray(rows)) top[k] = rows.map((r) => (isObject(r) ? ordered(r, ROWS[k]) : r));
  }
  return top;
}
const esc = (s: string) => s.replaceAll("~", "~0").replaceAll("/", "~1");
/** Every leaf of a JSON value with its pointer, in document order. */
export function leaves(value: unknown, at = ""): { pointer: string; value: Leaf }[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => leaves(v, at + "/" + i));
  if (isObject(value)) return Object.entries(value).flatMap(([k, v]) => leaves(v, at + "/" + esc(k)));
  if (value === undefined) return [];
  return [{ pointer: at, value: value as Leaf }];
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const isDigit = (c: string | undefined) => c !== undefined && c >= "0" && c <= "9";
const isLetter = (c: string | undefined) => c !== undefined && /\p{L}/u.test(c);
const isWord = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}_]/u.test(c);

/** The source text with whitespace collapsed, and the way back to lines of the original. */
class Source {
  raw: string;
  norm = "";
  /** norm index → raw index */
  private map: number[] = [];
  private starts: number[] = [0];
  constructor(raw: string) {
    this.raw = raw;
    let space = true;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === "\n") this.starts.push(i + 1);
      if (/\s/.test(ch)) {
        if (!space) {
          this.norm += " ";
          this.map.push(i);
        }
        space = true;
      } else {
        this.norm += ch;
        this.map.push(i);
        space = false;
      }
    }
  }
  /** Start offsets of every occurrence, overlapping ones included. */
  find(q: string): number[] {
    const out: number[] = [];
    if (!q) return out;
    for (let i = this.norm.indexOf(q); i >= 0; i = this.norm.indexOf(q, i + 1)) out.push(i);
    return out;
  }
  rawAt(i: number) {
    return this.map[Math.min(i, this.map.length - 1)] ?? 0;
  }
  line(i: number) {
    const at = this.rawAt(i);
    let lo = 0,
      hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.starts[mid] <= at) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  }
  /** The raw text that follows norm offset j on the same line (a few characters). */
  after(j: number) {
    if (j <= 0 || j > this.map.length) return "";
    const from = this.map[j - 1] + 1;
    return this.raw.slice(from, from + 12).split("\n")[0];
  }
  /**
   * The label that places the value at norm offset i under ANOTHER field, or null.
   * Tab-separated lines (spreadsheets, CSV): the column header, i.e. the same cell of the top
   * line of the table, else the row label in the first cell. Other lines: the words between
   * the previous digit on the line and the value ("settled Rs. 50,000 | pending Rs. 0"); when
   * those name nothing, a header line above in the same block that has no digits and exactly
   * as many words as this line has, word for word ("REF ASSIGNED RECEIVED SETTLED ...").
   */
  misplaced(i: number, field: string, kind: "amount" | "date"): string | null {
    const ln = this.line(i);
    const text = this.textOfLine(ln);
    const col = this.rawAt(i) - this.starts[ln - 1];
    if (!text.includes("\t")) {
      const said = labelVerdict(/[^\d]*$/.exec(text.slice(0, col))![0], field, kind);
      if (said !== undefined) return said;
      const words = (t: string) => t.trim().split(/\s+/);
      const width = words(text).length;
      const k = words(text.slice(0, col) + "x").length - 1;
      for (let up = ln - 1; up >= 1 && ln - up <= 200; up--) {
        const above = this.textOfLine(up);
        if (!above.trim() || above.includes("\t")) break;
        if (!/\d/.test(above) && words(above).length === width) return labelVerdict(words(above)[k], field, kind) ?? null;
      }
      return null;
    }
    const k = text.slice(0, col).split("\t").length - 1;
    let top = ln;
    while (top > 1 && this.textOfLine(top - 1).includes("\t")) top--;
    const head = top < ln ? this.textOfLine(top).split("\t")[k] : undefined;
    if (head !== undefined && !/\d/.test(head)) {
      const v = labelVerdict(head, field, kind);
      if (v !== undefined) return v;
    }
    const first = text.split("\t")[0];
    return (k >= 1 && !/\d/.test(first) ? labelVerdict(first, field, kind) : undefined) ?? null;
  }
  textOfLine(line: number) {
    const from = this.starts[line - 1],
      to = this.starts[line] ?? this.raw.length + 1;
    return this.raw.slice(from, to - 1);
  }
}

type Span = [number, number];
const inside = (spans: Span[], s: number, e: number) => spans.some(([a, b]) => s >= a && e <= b);
const overlaps = (spans: Span[], s: number, e: number) => spans.some(([a, b]) => s < b && e > a);

/** Spans of the text that read as dates, so a day or a year is never taken for an amount. */
function dateSpans(n: string): Span[] {
  const out: Span[] = [];
  for (const m of n.matchAll(DATE_PATTERN)) {
    const s = m.index,
      e = s + m[0].length;
    if (isWord(n[s - 1]) || isWord(n[e])) continue;
    const r = readDate(m[0]);
    if (r.ok || r.candidates?.length) out.push([s, e]);
  }
  return out;
}

const CURRENCY_WORD = /(?:^|[^\p{L}])(?:rs|inr)$/iu;
type Fit = "whole" | "partial" | "bracketed" | "negated";

/**
 * Words by which a column header, a row label or the text just before a value names one field.
 * Deliberately few and literal: a label that names none of these decides nothing.
 */
const LABELS: Record<"amount" | "date", [RegExp, string][]> = {
  amount: [
    [/settl/i, "settled"],
    [/revers/i, "reversed"],
    [/pending|outstanding/i, "pending"],
    [/claim|amount/i, "amount"],
    [/credit/i, "credited"],
    [/\bpaid\b/i, "paid"],
    [/\bbank\b/i, "bank_net"],
  ],
  date: [
    [/assign/i, "assigned"],
    [/\breceived\b|receipt date|date of receipt/i, "received"],
    [/cut-?off/i, "cutoff"],
  ],
};
/** undefined: the label names no field. null: it names this one. Otherwise the label itself. */
function labelVerdict(label: string, field: string, kind: "amount" | "date"): string | null | undefined {
  const names = LABELS[kind].filter(([re]) => re.test(label)).map(([, f]) => f);
  return names.length === 0 ? undefined : names.includes(field) ? null : label.trim().replace(/^[\s|;,:/-]+|[\s|;,:/(-]+$/g, "");
}
/** Does the occurrence [i, j) of a figure stand alone, rather than inside a longer figure or word? */
function figureFit(n: string, i: number, j: number, kind: "amount" | "rate", sameLine: string): Fit {
  const p = n[i - 1],
    pp = n[i - 2],
    x = n[j],
    xx = n[j + 1];
  if (isDigit(n[i])) {
    if (isDigit(p) || p === "_") return "partial";
    if (isLetter(p) && !CURRENCY_WORD.test(n.slice(Math.max(0, i - 4), i))) return "partial";
    if ((p === "," || p === ".") && isDigit(pp)) return "partial";
    if (p === "/" && isDigit(pp)) return "partial";
    // "-500" is negative and "INV-500" is an identifier; "Amount:-500" is a label idiom.
    if ((p === "-" || p === "−" || p === "+") && pp !== ":") return "partial";
  } else if (isWord(p)) return "partial";
  if (isDigit(n[j - 1])) {
    if (isDigit(x) || isLetter(x) || x === "_") return "partial";
    if ((x === "," || x === ".") && isDigit(xx)) return "partial";
    if ((x === "/" || x === "-") && (isDigit(xx) || isLetter(xx))) return "partial";
    if (MAGNITUDE.test(sameLine)) return "partial";
    if (kind === "amount" && /^\s?(?:%|per\s?cent|pct)/i.test(n.slice(j, j + 12))) return "partial";
  } else if (isWord(n[j - 1]) && isWord(x)) return "partial";
  if (p === "(" && x === ")") return "bracketed";
  return "whole";
}
function wordFit(n: string, i: number, j: number, hyphens: boolean): Fit {
  const p = n[i - 1],
    x = n[j];
  if ((isWord(p) && isWord(n[i])) || (isWord(x) && isWord(n[j - 1]))) return "partial";
  if (hyphens) {
    // Tokens and dates may contain hyphens, so one must not be cut out of a longer token.
    if (/[-/.]/.test(p ?? "") && isWord(n[i - 2])) return "partial";
    if (/[-/.]/.test(x ?? "") && isWord(n[j + 1])) return "partial";
  }
  return "whole";
}
/** A yes-phrase right after "not", "no", "never"… says the opposite. */
function negated(n: string, i: number): boolean {
  const before = /([\p{L}']+)[\s-]*$/u.exec(n.slice(Math.max(0, i - 16), i));
  return !!before && NEGATORS.has(before[1].toLowerCase());
}

const EMPTY_NOTE = new Set(["", "none", "(none)", "nil", "-", "–", "—", "n/a", "no note", "no remarks", "blank"]);
const BEFORE_NOTE = new Set([",", "|", '"', "'", "“", "‘", ":", ";", "(", "/", "\t", "\n", "\f"]);
const AFTER_NOTE = new Set([",", "|", '"', "'", "”", "’", ";", ")", "/", "\t", "\n", "\f"]);
/** Does the note start and end at a field boundary (line end, delimiter, or a column gap)? */
function noteBounded(raw: string, from: number, to: number): boolean {
  let a = from - 1,
    gap = 0;
  while (a >= 0 && raw[a] === " ") {
    a--;
    gap++;
  }
  const left = a < 0 || gap >= 2 || BEFORE_NOTE.has(raw[a]);
  let b = to;
  gap = 0;
  while (b < raw.length && raw[b] === " ") {
    b++;
    gap++;
  }
  return left && (b >= raw.length || gap >= 2 || AFTER_NOTE.has(raw[b]));
}

const PART_LINE = /\bpart(?:ial)?\b|\bsplit\b|undisputed/i;
const MAX_LEFTOVER = 100;

/**
 * Check every leaf of `candidate` against `text`. `quotes` maps JSON pointers to excerpts.
 * With `text === null` (an image: nothing to compare with) every field is "unverified".
 */
export function ground(candidate: unknown, quotes: Record<string, string>, text: string | null): Grounding {
  const all = leaves(candidate);
  const known = new Set(all.map((l) => l.pointer));
  const strayQuotes = Object.keys(quotes).filter((p) => !known.has(p));
  const quoteOf = (pointer: string) => {
    const q = Object.hasOwn(quotes, pointer) ? quotes[pointer] : undefined;
    return typeof q === "string" ? q : null;
  };
  if (text === null)
    return {
      fields: all.map((l) => ({
        ...l,
        quote: quoteOf(l.pointer),
        status: "unverified",
        reason: "image input: there is no text to check this value against",
        line: null,
      })),
      leftover: [],
      strayQuotes,
    };

  const src = new Source(text);
  const n = src.norm;
  // Dates and clock times are not figures: a day, a year or "10:42" is never an amount.
  const dates = dateSpans(n);
  for (const m of n.matchAll(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g)) dates.push([m.index, m.index + m[0].length]);
  const covered: Span[] = [];
  const noteSpans: Span[] = [];
  /** Amount fields waiting for a printed figure of their own: [leaf, excerpt, candidate offsets, doubt]. */
  const waiting: { leaf: { pointer: string; value: Leaf }; q: string; at: number[]; unsure: string | null }[] = [];
  const fields = new Map<string, Field>();
  const set = (l: { pointer: string; value: Leaf }, status: FieldStatus, reason: string | null, at: number | null = null) =>
    fields.set(l.pointer, {
      ...l,
      quote: quoteOf(l.pointer),
      status,
      reason,
      line: at === null ? null : src.line(at),
    });

  // Notes first: the text they occupy can never be the source of another field.
  for (const l of all) {
    if (kindOf(l.pointer) !== "note") continue;
    const q = squash(quoteOf(l.pointer) ?? "");
    if (typeof l.value !== "string") {
      set(l, "ungrounded", "a note must be text");
      continue;
    }
    if (l.value === "") {
      // Absence cannot be shown by an excerpt: an empty note is accepted without one.
      if (EMPTY_NOTE.has(q.toLowerCase())) set(l, "grounded", null);
      else set(l, "ungrounded", "the note is empty but the excerpt is not");
      continue;
    }
    const want = squash(l.value);
    if (q !== want) {
      set(l, "ungrounded", q ? "the note differs from its excerpt" : "no excerpt was given");
      continue;
    }
    const hits = src.find(want);
    if (!hits.length) {
      set(l, "ungrounded", "the excerpt does not occur in the document");
      continue;
    }
    for (const i of hits) noteSpans.push([i, i + want.length]);
    const bounded = hits.find((i) => noteBounded(src.raw, src.rawAt(i), src.rawAt(i + want.length - 1) + 1));
    if (!src.raw.includes(l.value))
      set(l, "ambiguous", "the note matches only after collapsing whitespace (a wrapped line?)", hits[0]);
    else if (bounded === undefined)
      set(l, "ambiguous", "the note may be cut short: it does not start and end at a field boundary", hits[0]);
    else set(l, "grounded", null, bounded);
  }
  covered.push(...noteSpans);

  for (const l of all) {
    const kind = kindOf(l.pointer);
    if (kind === "note") continue;
    if (!kind) {
      set(l, "ungrounded", "not a field of the input card");
      continue;
    }
    const given = quoteOf(l.pointer);
    const q = squash(given ?? "");
    if (!q) {
      set(l, "ungrounded", "no excerpt was given");
      continue;
    }
    // What does the excerpt say, independent of the document?
    let read: Read<Leaf>;
    const v = l.value;
    if (v === null) read = readUnknown(q);
    else if (kind === "token") read = typeof v === "string" && q === v ? { ok: true, value: v } : { ok: false, why: "the token is not exactly the excerpt" };
    else if (kind === "date") read = typeof v === "string" ? readDate(q) : { ok: false, why: "a date must be text" };
    else if (kind === "bool") read = typeof v === "boolean" ? readBoolean(q) : { ok: false, why: "must be true or false" };
    else if (typeof v !== "number") read = { ok: false, why: "must be a number" };
    else read = kind === "rate" ? readRate(q) : readInteger(q);

    let unsure: string | null = null;
    if (read.ok) {
      if (read.value !== v) {
        set(l, "ungrounded", `the excerpt reads as ${JSON.stringify(read.value)}, not ${JSON.stringify(v)}`);
        continue;
      }
    } else if (read.candidates?.includes(v)) unsure = read.why;
    else {
      set(l, "ungrounded", read.why);
      continue;
    }

    // Where does the excerpt stand in the document?
    const hits = src.find(q);
    if (!hits.length) {
      set(l, "ungrounded", "the excerpt does not occur in the document");
      continue;
    }
    const figure = v !== null && (kind === "amount" || kind === "rate") && /\d/.test(q);
    const field = l.pointer.slice(l.pointer.lastIndexOf("/") + 1);
    let under = "";
    const fits = hits.map((i): { i: number; fit: Fit | "note" | "date" | "misplaced" } => {
      const j = i + q.length;
      if (inside(noteSpans, i, j)) return { i, fit: "note" };
      let fit: Fit;
      if (figure) {
        if (overlaps(dates, i, j)) return { i, fit: "date" };
        fit = figureFit(n, i, j, kind as "amount" | "rate", src.after(j));
      } else {
        fit = wordFit(n, i, j, kind === "token" || kind === "date");
        if (fit === "whole" && v === true && negated(n, i)) return { i, fit: "negated" };
      }
      if (fit === "whole" && v !== null && (kind === "amount" || kind === "date")) {
        const label = src.misplaced(i, field, kind);
        if (label !== null) {
          under = label;
          return { i, fit: "misplaced" };
        }
      }
      return { i, fit };
    });
    let usable = fits.filter((f) => f.fit === "whole");
    if (!usable.length) {
      const seen = new Set(fits.map((f) => f.fit));
      if (seen.has("bracketed")) set(l, "ambiguous", "the figure stands in brackets, which may mean negative", fits[0].i);
      else if (seen.has("misplaced"))
        set(l, "ambiguous", `the excerpt stands only under "${under.slice(0, 40)}", which names another field`, fits.find((f) => f.fit === "misplaced")!.i);
      else if (seen.has("negated")) set(l, "ungrounded", "the document negates this phrase");
      else if (seen.has("note")) set(l, "ungrounded", "the excerpt occurs only inside a vendor note, which is never a source of values");
      else if (seen.has("date")) set(l, "ungrounded", "the excerpt occurs only as part of a date or time");
      else set(l, "ungrounded", "the excerpt occurs only inside a longer figure or word");
      continue;
    }
    if (kind === "bool") {
      // "Yes" and "No" occur everywhere: the phrase must stand on a line about part payment.
      const onTopic = usable.filter((f) => PART_LINE.test(src.textOfLine(src.line(f.i))));
      if (!onTopic.length) unsure ??= "the phrase is not on a line that mentions part payment";
      else usable = onTopic;
    }
    if (kind === "amount" && figure) {
      waiting.push({ leaf: l, q, at: usable.map((f) => f.i), unsure });
      continue;
    }
    for (const f of usable) covered.push([f.i, f.i + q.length]);
    set(l, unsure ? "ambiguous" : "grounded", unsure, usable[0].i);
  }

  // One printed figure supports one amount field. Excerpts such as "0" and "0/-" can stand on
  // the same digits, so this is a matching problem (augmenting paths), not first come first served.
  const digitAt = (w: (typeof waiting)[number], i: number) => i + w.q.search(/\d/);
  const holder = new Map<number, number>();
  const taken: (number | undefined)[] = [];
  const place = (k: number, tried: Set<number>): boolean => {
    for (const i of waiting[k].at) {
      const d = digitAt(waiting[k], i);
      if (tried.has(d)) continue;
      tried.add(d);
      const other = holder.get(d);
      if (other === undefined || place(other, tried)) {
        holder.set(d, k);
        taken[k] = i;
        return true;
      }
    }
    return false;
  };
  waiting.forEach((_, k) => {
    if (!place(k, new Set())) taken[k] = undefined;
  });
  waiting.forEach((w, k) => {
    const i = taken[k];
    if (i === undefined) {
      const uses = waiting.filter((o) => o.at.some((a) => w.at.some((b) => digitAt(o, a) === digitAt(w, b)))).length;
      set(w.leaf, "ambiguous", `the document shows this figure ${w.at.length} time(s) and the draft uses it ${uses} times`, w.at[0]);
      return;
    }
    covered.push([i, i + w.q.length]);
    set(w.leaf, w.unsure ? "ambiguous" : "grounded", w.unsure, i);
  });

  // Figures nobody accounted for. Dates, times and digits inside identifiers are not figures.
  const leftover: Leftover[] = [];
  for (const m of n.matchAll(/\d+(?:,\d+)*(?:\.\d+)?/g)) {
    const s = m.index,
      e = s + m[0].length;
    if (overlaps(covered, s, e) || overlaps(dates, s, e)) continue;
    const p = n[s - 1],
      x = n[e];
    if (p === "_" || (isLetter(p) && !CURRENCY_WORD.test(n.slice(Math.max(0, s - 4), s)))) continue;
    if ((p === "-" || p === "/") && isLetter(n[s - 2])) continue;
    if ((x === "-" || x === "/" || x === "_") && isLetter(n[e + 1])) continue;
    if (/^(?:st|nd|rd|th)\b/i.test(n.slice(e, e + 3))) continue;
    if (leftover.length >= MAX_LEFTOVER) break;
    const line = src.line(s);
    leftover.push({ figure: m[0], line, context: src.textOfLine(line).trim().slice(0, 160) });
  }
  return { fields: all.map((l) => fields.get(l.pointer)!), leftover, strayQuotes };
}
