// Fixed normalisers for the grounding check. Each one turns a verbatim excerpt of the source
// document into the value it states, or says why it cannot. Nothing here guesses: an excerpt
// that needs arithmetic, a choice between two readings or a rounding is rejected or returned
// as ambiguous with the candidate readings.

export type Read<T> =
  | { ok: true; value: T }
  /** candidates: readings the excerpt allows but cannot choose between. */
  | { ok: false; why: string; candidates?: T[] };

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
/** Lower case, whitespace collapsed, wrapping quotes/brackets and a closing full stop removed. */
const phrase = (s: string) =>
  squash(s)
    .toLowerCase()
    .replace(/^["'“”‘’(\[]+|["'“”‘’)\]]+$/g, "")
    .replace(/[.:;!]+$/, "")
    .trim();

/** Excerpts that say "nothing here" without saying whether that means zero or unknown. */
const VAGUE = new Set(["nil", "none", "-", "–", "—", "blank", "", "nothing", "no"]);
const UNKNOWN = new Set([
  "unknown",
  "not known",
  "not available",
  "unavailable",
  "n/a",
  "na",
  "not provided",
  "not stated",
  "not on record",
  "not confirmed",
  "unconfirmed",
  "awaited",
  "to be confirmed",
  "tbc",
  "missing",
  "null",
]);

const CURRENCY = /^(?:₹|rs\.?|inr|rupees)\s*/i;
const CURRENCY_AFTER = /\s*(?:₹|rs\.?|inr|rupees)$/i;
const WESTERN = /^\d{1,3}(?:,\d{3})+$/;
const INDIAN = /^\d{1,2}(?:,\d{2})*,\d{3}$/;

/**
 * Whole rupees from an excerpt such as "₹1,50,000.00", "Rs. 95,000/-" or "40000".
 * Rejected: paise or any decimal other than .0/.00, a sign, brackets, words such as lakh or k,
 * spaces inside the figure and grouping that is neither Indian (1,50,000) nor Western (150,000).
 */
export function readInteger(quote: string): Read<number> {
  let s = squash(quote);
  if (VAGUE.has(phrase(s)))
    return {
      ok: false,
      why: `"${s}" may mean zero or unknown`,
      candidates: [0],
    };
  s = s.replace(CURRENCY, "").replace(/\s*\/[-–]$/, "").replace(CURRENCY_AFTER, "");
  if (/^[-−+(]/.test(s)) return { ok: false, why: "signed or bracketed amount" };
  const m = /^(\d[\d,]*)(?:\.(\d+))?$/.exec(s);
  if (!m)
    return {
      ok: false,
      why: "the excerpt is not exactly one plain figure (quote the figure alone)",
    };
  const [, whole, frac] = m;
  if (frac !== undefined && !/^0{1,2}$/.test(frac))
    return { ok: false, why: "paise or decimals cannot be represented in whole rupees" };
  if (whole.includes(",") && !WESTERN.test(whole) && !INDIAN.test(whole))
    return { ok: false, why: "thousands separators are not in Indian or Western grouping" };
  const value = Number(whole.replaceAll(",", ""));
  if (!Number.isSafeInteger(value)) return { ok: false, why: "figure too large" };
  return { ok: true, value };
}

/** A percentage such as "10%", "10 %", "10 per cent" or a bare "10". Fractions are rejected. */
export function readRate(quote: string): Read<number> {
  const s = squash(quote).replace(/\s*(?:%|percent|per cent|pct\.?|p\.c\.)$/i, "");
  const m = /^(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return { ok: false, why: "the excerpt is not exactly one percentage" };
  if (m[2] !== undefined && !/^0{1,2}$/.test(m[2]))
    return { ok: false, why: "fractional rates are not supported" };
  return { ok: true, value: Number(m[1]) };
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec)[a-z]*\\.?";
const monthOf = (word: string) => {
  const w = word.toLowerCase().replace(/\.$/, "");
  if (w.length < 3) return 0;
  const i = MONTHS.findIndex((m) => m.startsWith(w) || (w === "sept" && m === "september"));
  return i + 1;
};
const days = (y: number, m: number) =>
  m === 2 ? (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31;
const iso = (y: number, m: number, d: number): string | null =>
  y >= 1 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= days(y, m)
    ? String(y).padStart(4, "0") + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0")
    : null;

const WEEKDAY = /^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+/i;
const YMD = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/;
const DMY_NAME = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-./]*(${MONTH}),?[\\s\\-./]*(\\d{2,4})$`, "i");
// A separator between day and year is required: "December 2026" is not December 20, '26.
const MDY_NAME = new RegExp(`^(${MONTH})[\\s\\-./]*(\\d{1,2})(?:st|nd|rd|th)?(?:,\\s*|[\\s\\-./]+)(\\d{2,4})$`, "i");
const NUMERIC = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{2,4})$/;

/**
 * Every date pattern readDate() understands, for finding dates inside running text.
 * Kept next to the readers so the two cannot drift apart.
 */
export const DATE_PATTERN = new RegExp(
  [
    "\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}",
    `\\d{1,2}(?:st|nd|rd|th)?[\\s\\-./]*${MONTH},?[\\s\\-./]*\\d{2,4}`,
    `${MONTH}[\\s\\-./]*\\d{1,2}(?:st|nd|rd|th)?(?:,\\s*|[\\s\\-./]+)\\d{2,4}`,
    "\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}",
  ].join("|"),
  "gi",
);

/**
 * ISO date from an excerpt. Unambiguous forms: 2026-12-05, 5 Dec 2026, 05-Dec-2026,
 * December 5, 2026, and all-numeric dates whose day/month order is forced (25/12/2026).
 * All-numeric dates that read both ways (03/04/2026) and two-digit years come back with
 * candidates and are never chosen here.
 */
export function readDate(quote: string): Read<string> {
  const s = squash(quote).replace(WEEKDAY, "");
  let m = YMD.exec(s);
  if (m) {
    const v = iso(Number(m[1]), Number(m[3]), Number(m[4]));
    return v ? { ok: true, value: v } : { ok: false, why: "not a calendar date" };
  }
  const named = (d: string, mon: string, y: string): Read<string> => {
    const month = monthOf(mon);
    if (!month) return { ok: false, why: "unknown month name" };
    if (y.length === 3) return { ok: false, why: "three-digit year" };
    const v = iso(y.length === 2 ? 2000 + Number(y) : Number(y), month, Number(d));
    if (!v) return { ok: false, why: "not a calendar date" };
    return y.length === 2
      ? { ok: false, why: "two-digit year: the century is assumed", candidates: [v] }
      : { ok: true, value: v };
  };
  m = DMY_NAME.exec(s);
  if (m) return named(m[1], m[2], m[3]);
  m = MDY_NAME.exec(s);
  if (m) return named(m[2], m[1], m[3]);
  m = NUMERIC.exec(s);
  if (m) {
    const a = Number(m[1]),
      b = Number(m[3]);
    if (m[4].length === 3) return { ok: false, why: "three-digit year" };
    const y = m[4].length === 2 ? 2000 + Number(m[4]) : Number(m[4]);
    const dmy = iso(y, b, a),
      mdy = iso(y, a, b);
    const candidates = [...new Set([dmy, mdy].filter((v): v is string => !!v))];
    if (!candidates.length) return { ok: false, why: "not a calendar date" };
    if (m[4].length === 2)
      return { ok: false, why: "two-digit year: the century is assumed", candidates };
    if (candidates.length > 1)
      return {
        ok: false,
        why: `day/month order is unclear: ${candidates.join(" or ")}`,
        candidates,
      };
    return { ok: true, value: candidates[0] };
  }
  return { ok: false, why: "not a supported date format" };
}

const YES = new Set(["yes", "y", "true", "allowed", "permitted", "is allowed", "is permitted"]);
const NO = new Set([
  "no",
  "n",
  "false",
  "not allowed",
  "not permitted",
  "is not allowed",
  "is not permitted",
  "disallowed",
  "prohibited",
]);
/** An explicit yes/no phrase. Anything else is rejected: a boolean is never inferred. */
export function readBoolean(quote: string): Read<boolean> {
  const p = phrase(quote);
  if (YES.has(p)) return { ok: true, value: true };
  if (NO.has(p)) return { ok: true, value: false };
  return { ok: false, why: "not one of the explicit yes/no phrases" };
}

/** Does the excerpt say the value is unknown? "nil", "-" and "none" are not enough. */
export function readUnknown(quote: string): Read<null> {
  const p = phrase(quote);
  if (UNKNOWN.has(p)) return { ok: true, value: null };
  if (VAGUE.has(p))
    return { ok: false, why: `"${squash(quote)}" may mean zero or unknown`, candidates: [null] };
  return { ok: false, why: "not one of the explicit unknown phrases" };
}

/** Words that negate a following yes-phrase ("not allowed"), checked by the grounding step. */
export const NEGATORS = new Set([
  "not",
  "no",
  "never",
  "non",
  "cannot",
  "can't",
  "isn't",
  "aren't",
  "won't",
  "without",
  "neither",
  "nor",
]);
/**
 * Words right after a figure, on the same line, that scale it ("5 lakh"): the figure alone is
 * then not the amount. At most one plain space: a tab or a line break starts another cell.
 */
export const MAGNITUDE = /^ ?(?:lakhs?|lacs?|crores?|cr|k|thousand|hundred|million|mn|m|billion|bn)\b/i;
