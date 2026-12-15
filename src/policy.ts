import { z } from "zod";
import { readFileSync } from "node:fs";
import { visit } from "jsonc-parser";

const token = z.string().regex(/^[A-Z0-9_-]{1,16}$/);
const money = z.int().min(0).max(1000000);
const date = z.iso
  .date()
  .refine((d) => !d.startsWith("0000"))
  .nullable();
/** Most claim lines, and most proofs, one invoice may carry. Read tools accept this many refs. */
export const MAX_ROWS = 25;
// The invoice-level money bounds follow from the row cap: 25 lines of at most 1,000,000 can
// settle 25,000,000, and at the top rate of 30% bill 7,500,000 of commission.
const MAX_BANK = MAX_ROWS * 1000000;
const MAX_FEES = (MAX_BANK * 30) / 100;
const input = z.strictObject({
  invoice: token,
  cutoff: date.unwrap(),
  rate: z.int().min(1).max(30),
  part: z.boolean(),
  credited: z.int().min(0).max(MAX_FEES).nullable(),
  paid: z.int().min(0).max(MAX_FEES).nullable(),
  bank_net: z.int().min(0).max(MAX_BANK).nullable(),
  claims: z
    .array(
      z.strictObject({
        id: token,
        ref: token,
        amount: money.min(1),
        note: z.string().refine((s) => [...s].length <= 200),
      }),
    )
    .min(1)
    .max(MAX_ROWS),
  proofs: z
    .array(
      z.strictObject({
        ref: token,
        assigned: date,
        received: date,
        settled: money,
        reversed: money,
        pending: money,
      }),
    )
    .max(MAX_ROWS),
});
export type Invoice = z.infer<typeof input>;
export function load(path: string): Invoice {
  const buf = readFileSync(path);
  if (buf.length > 32768) throw Error("FORMAT");
  const raw = new TextDecoder("utf8", { fatal: true }).decode(buf);
  try {
    return parse(raw);
  } catch (err) {
    // Nesting deep enough to exhaust the stack is a malformed file, not a crash.
    if (err instanceof RangeError) throw Error("FORMAT");
    throw err;
  }
}
// An invoice nests three levels deep. Anything past this is malformed, and
// rejecting it here keeps the answer independent of how much stack is free.
export const MAX_DEPTH = 32;
export function depth(raw: string): number {
  let d = 0,
    max = 0,
    str = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (str) {
      if (c === 92) i++;
      else if (c === 34) str = false;
    } else if (c === 34) str = true;
    else if (c === 123 || c === 91) max = Math.max(max, ++d);
    else if (c === 125 || c === 93) d--;
  }
  return max;
}
function parse(raw: string): Invoice {
  JSON.parse(raw);
  if (depth(raw) > MAX_DEPTH) throw Error("FORMAT");
  const keys = new Map<string, Set<string>>();
  // Validate duplicate object keys before accepting the parsed object.
  visit(raw, {
    onObjectBegin: (_a, _b, _c, _d, get) => {
      keys.set(JSON.stringify(get()), new Set());
    },
    onObjectProperty: (k, _a, _b, _c, _d, get) => {
      const set = keys.get(JSON.stringify(get()))!;
      if (set.has(k)) throw Error("FORMAT");
      set.add(k);
    },
    onLiteralValue: (v, o, len) => {
      if (typeof v === "number" && !/^-?\d+$/.test(raw.slice(o, o + len)))
        throw Error("FORMAT");
    },
  });
  return input.parse(JSON.parse(raw));
}
export const refsOf = (x: Invoice) =>
  [...new Set(x.claims.map((r) => r.ref))].sort();
export const distinct = (a: string[]) => new Set(a).size === a.length;
export function early(x: Invoice) {
  if (
    !distinct(x.claims.map((q) => q.id)) ||
    !distinct(x.proofs.map((q) => q.ref))
  )
    return "KEYS";
  if (
    refsOf(x).some(
      (ref) =>
        new Set(x.claims.filter((q) => q.ref === ref).map((q) => q.amount))
          .size > 1,
    )
  )
    return "DUP_CONFLICT";
}
export function solve(x: Invoice) {
  const pre = early(x);
  if (pre) return { stop: pre };
  if (x.credited === null || x.paid === null) return { stop: "HISTORY" };
  const fee = (a: number) => Math.floor((a * x.rate + 50) / 100);
  const gross = x.claims.reduce((s, c) => s + fee(c.amount), 0);
  let earned = 0,
    bank = 0;
  const rows: Record<string, [string, number, number, number]> =
    Object.create(null);
  for (const ref of refsOf(x)) {
    const g = x.claims.filter((c) => c.ref === ref),
      p = x.proofs.find((p) => p.ref === ref);
    if (!p?.received || !p.assigned) return { stop: "PROOF" };
    if (p.settled + p.pending !== g[0].amount || p.reversed > p.settled)
      return { stop: "CONFLICT" };
    const net = p.settled - p.reversed;
    bank += net;
    const reason =
      p.received < p.assigned
        ? "EARLY"
        : p.received > x.cutoff
          ? "LATE"
          : !p.settled
            ? "PENDING"
            : !net
              ? "REVERSED"
              : net < g[0].amount
                ? "PARTIAL"
                : "FULL";
    const base = ["FULL", "PARTIAL"].includes(reason) ? net : 0;
    rows[ref] = [reason, base, fee(base), g.length - 1];
    earned += fee(base);
  }
  if (x.bank_net === null) return { stop: "BANK_UNKNOWN" };
  if (x.bank_net !== bank) return { stop: "BANK_GAP" };
  if (x.credited > gross) return { stop: "CREDIT" };
  const net_bill = gross - x.credited;
  if (x.paid > Math.min(earned, net_bill)) return { stop: "PAID" };
  const due = Math.min(earned, net_bill) - x.paid,
    dispute = Math.max(0, net_bill - earned);
  return {
    rows,
    gross,
    earned,
    net_bill,
    due,
    dispute,
    action: !due ? "NO_PAY" : dispute && !x.part ? "HOLD" : "REVIEW",
  };
}
