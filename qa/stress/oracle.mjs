// Second implementation of the audit rules, written from the written policy text
// (eval/INPUT-AND-POLICY.md) and not from src/policy.ts. It labels the generated stress
// cases and is checked against every hand-answered suite:
//   node qa/stress/oracle.mjs eval qa/blind qa/fresh qa/stress
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const TOK = /^[A-Z0-9_-]{1,16}$/;
const isDate = (d) => {
  if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const [y, m, day] = d.split("-").map(Number);
  if (y < 1 || m < 1 || m > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const intIn = (v, lo, hi) =>
  Number.isInteger(v) && typeof v !== "boolean" && v >= lo && v <= hi;
function hasDupKeys(raw) {
  // crude: reparse with reviver tracking is impossible; scan objects via tokenizer
  let i = 0;
  const stack = [];
  const s = raw;
  while (i < s.length) {
    const c = s[i];
    if (c === '"') {
      let j = i + 1,
        str = "";
      while (s[j] !== '"') {
        if (s[j] === "\\") {
          str += s[j] + s[j + 1];
          j += 2;
        } else str += s[j++];
      }
      let k = j + 1;
      while (/\s/.test(s[k])) k++;
      const top = stack[stack.length - 1];
      if (s[k] === ":" && top && top.obj) {
        if (top.keys.has(str)) return true;
        top.keys.add(str);
      }
      i = j + 1;
      continue;
    }
    if (c === "{") stack.push({ obj: true, keys: new Set() });
    else if (c === "[") stack.push({ obj: false });
    else if (c === "}" || c === "]") stack.pop();
    i++;
  }
  return false;
}
export function format(raw) {
  if (Buffer.byteLength(raw) > 32768) return true;
  let x;
  try {
    x = JSON.parse(raw);
  } catch {
    return true;
  }
  if (hasDupKeys(raw)) return true;
  if (/[0-9](\.|[eE])/.test(raw.replace(/"(?:[^"\\]|\\.)*"/g, '""')))
    return true;
  const keys = [
    "invoice",
    "cutoff",
    "rate",
    "part",
    "claims",
    "proofs",
    "bank_net",
    "credited",
    "paid",
  ];
  if (!x || typeof x !== "object" || Array.isArray(x)) return true;
  if (Object.keys(x).sort().join() !== [...keys].sort().join()) return true;
  if (
    !TOK.test(x.invoice) ||
    !isDate(x.cutoff) ||
    !intIn(x.rate, 1, 30) ||
    typeof x.part !== "boolean"
  )
    return true;
  for (const k of ["credited", "paid"])
    if (x[k] !== null && !intIn(x[k], 0, 7500000)) return true;
  if (x.bank_net !== null && !intIn(x.bank_net, 0, 25000000)) return true;
  if (!Array.isArray(x.claims) || x.claims.length < 1 || x.claims.length > 25)
    return true;
  if (!Array.isArray(x.proofs) || x.proofs.length > 25) return true;
  for (const c of x.claims) {
    if (!c || Object.keys(c).sort().join() !== "amount,id,note,ref")
      return true;
    if (!TOK.test(c.id) || !TOK.test(c.ref) || !intIn(c.amount, 1, 1000000))
      return true;
    if (typeof c.note !== "string" || [...c.note].length > 200) return true;
  }
  for (const p of x.proofs) {
    if (
      !p ||
      Object.keys(p).sort().join() !==
        "assigned,pending,received,ref,reversed,settled"
    )
      return true;
    if (!TOK.test(p.ref)) return true;
    for (const d of ["assigned", "received"])
      if (p[d] !== null && !isDate(p[d])) return true;
    for (const m of ["settled", "reversed", "pending"])
      if (!intIn(p[m], 0, 1000000)) return true;
  }
  return false;
}
export function solve(x) {
  const ids = x.claims.map((c) => c.id),
    prefs = x.proofs.map((p) => p.ref);
  if (new Set(ids).size !== ids.length || new Set(prefs).size !== prefs.length)
    return { stop: "KEYS" };
  const groups = {};
  for (const c of x.claims) (groups[c.ref] ??= []).push(c);
  for (const g of Object.values(groups))
    if (new Set(g.map((c) => c.amount)).size > 1)
      return { stop: "DUP_CONFLICT" };
  if (x.credited === null || x.paid === null) return { stop: "HISTORY" };
  const refs = Object.keys(groups).sort();
  for (const r of refs) {
    const p = x.proofs.find((q) => q.ref === r);
    if (!p || p.assigned === null || p.received === null)
      return { stop: "PROOF" };
    if (p.settled + p.pending !== groups[r][0].amount || p.reversed > p.settled)
      return { stop: "CONFLICT" };
  }
  const fee = (a) => Math.floor((a * x.rate + 50) / 100);
  let detail = 0,
    earned = 0;
  const rows = {};
  for (const r of refs) {
    const p = x.proofs.find((q) => q.ref === r),
      claim = groups[r][0].amount,
      net = p.settled - p.reversed;
    detail += net;
    let reason;
    if (p.received < p.assigned) reason = "EARLY";
    else if (p.received > x.cutoff) reason = "LATE";
    else if (p.settled === 0) reason = "PENDING";
    else if (net === 0) reason = "REVERSED";
    else if (net < claim) reason = "PARTIAL";
    else reason = "FULL";
    const base = reason === "FULL" ? claim : reason === "PARTIAL" ? net : 0;
    rows[r] = [reason, base, fee(base), groups[r].length - 1];
    earned += fee(base);
  }
  if (x.bank_net === null) return { stop: "BANK_UNKNOWN" };
  if (detail !== x.bank_net) return { stop: "BANK_GAP" };
  const gross = x.claims.reduce((s, c) => s + fee(c.amount), 0);
  if (x.credited > gross) return { stop: "CREDIT" };
  const net_bill = gross - x.credited;
  if (x.paid > Math.min(net_bill, earned)) return { stop: "PAID" };
  const due = Math.min(net_bill, earned) - x.paid,
    dispute = Math.max(0, net_bill - earned);
  const action =
    due <= 0 ? "NO_PAY" : dispute > 0 && !x.part ? "HOLD" : "REVIEW";
  return { rows, gross, earned, net_bill, due, dispute, action };
}
export const answer = (raw) =>
  format(raw) ? { stop: "FORMAT" } : solve(JSON.parse(raw));
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let bad = 0;
  for (const dir of process.argv.slice(2)) {
    const gold = JSON.parse(readFileSync(join(dir, "expected.json"), "utf8"));
    let ok = 0,
      n = 0;
    for (const f of readdirSync(join(dir, "cases"))
      .filter((f) => f.endsWith(".json"))
      .sort()) {
      n++;
      const got = answer(
        readFileSync(join(dir, "cases", f), "utf8").replace(/^\uFEFF/, ""),
      );
      // Compare by value: row order in a hand-written answer is not significant.
      const norm = (v) =>
        JSON.stringify(v, (k, o) =>
          o && typeof o === "object" && !Array.isArray(o)
            ? Object.fromEntries(
                Object.entries(o).sort(([p], [q]) => (p < q ? -1 : 1)),
              )
            : o,
        );
      if (norm(got) === norm(gold[f])) ok++;
      else
        console.log(
          "DIFF",
          dir,
          f,
          "\n  oracle",
          JSON.stringify(got),
          "\n  gold  ",
          JSON.stringify(gold[f]),
        );
    }
    bad += n - ok;
    console.log(`second implementation vs ${dir}: ${ok} / ${n}`);
  }
  process.exit(bad ? 1 : 0);
}
