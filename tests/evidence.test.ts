import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { load, refsOf, solve, type Invoice } from "../src/policy.ts";
import { Audit } from "../src/audit.ts";
import { explain, type Explanation } from "../src/evidence.ts";

const TOTALS = [
  "Reported recoveries",
  "Billed commission",
  "Bank-confirmed cash",
  "Eligible recoveries",
  "Earned commission",
  "Posted credit",
  "Prior payment",
  "Amount due",
  "Discrepancy",
  "Execution ceiling",
  "Invoice balance",
];
const file = (name: string) => load("eval/cases/" + name + ".json");
type Done = {
  status: string;
  execution_ceiling?: number;
  gap?: number;
  projection?: unknown;
  payment?: { amount: number };
};
function complete(a: Audit) {
  const refs = refsOf(a.x);
  for (const t of [
    "read_invoice",
    "read_terms",
    "read_history",
    "read_bank_control",
  ])
    a.read(t);
  for (const t of ["get_assignments", "get_bank_summary"]) a.read(t, refs);
  const flags = a.x.proofs
    .filter((p) => refs.includes(p.ref) && (p.pending || p.reversed))
    .map((p) => p.ref);
  if (flags.length) a.read("inspect_adjustments", flags);
  return a.compile() as Done;
}
function compiled(x: Invoice) {
  const a = new Audit(x);
  const res = complete(a);
  const e = a.explanation!;
  a.db.close();
  return { res, e, x: a.x };
}
const resolve = (x: unknown, pointer: string) =>
  pointer
    .split("/")
    .slice(1)
    .reduce((v: any, k) => v?.[k], x);
// The figure a total item arrives at: the number after its last "=".
const total = (e: Explanation, label: string) => {
  const item = e.items.find((i) => i.ref === null && i.label === label);
  assert.ok(item, "missing item " + label);
  const m = [...item.formula.matchAll(/= (?:[a-z ]+ )?(-?\d+)/g)].at(-1);
  assert.ok(m, "no figure in " + item.formula);
  return Number(m[1]);
};
const shuffled = (x: Invoice): Invoice => ({
  ...structuredClone(x),
  claims: structuredClone(x.claims).reverse(),
  proofs: [
    ...structuredClone(x.proofs).slice(2),
    ...structuredClone(x.proofs).slice(0, 2),
  ],
});

test("every cited fact is the original value at its original pointer, for all bundled cases", () => {
  let checked = 0;
  for (const f of readdirSync("eval/cases")) {
    let x: Invoice;
    try {
      x = load("eval/cases/" + f);
    } catch {
      continue; // FORMAT cases never reach evidence
    }
    for (const input of [x, shuffled(x)]) {
      const before = structuredClone(input);
      const p = solve(input);
      const e = explain(input, p);
      assert.deepEqual(input, before, f + " was mutated");
      for (const i of e.items) {
        assert.ok(i.formula.length > 0, f);
        for (const fact of i.facts) {
          assert.deepEqual(
            resolve(input, fact.pointer),
            fact.value,
            f + " " + fact.pointer,
          );
          checked++;
        }
      }
      if (p.stop) {
        // A stop shows why it stopped and never a provisional total.
        assert.deepEqual(e.draft, [], f);
        for (const i of e.items) assert.ok(!TOTALS.includes(i.label), f);
        assert.ok(
          !e.items.some((i) => i.ref !== null && !i.label.match(/^[A-Z_]+$/)),
        );
      } else {
        for (const label of TOTALS)
          assert.ok(
            e.items.some((i) => i.ref === null && i.label === label),
            f + " lacks " + label,
          );
        assert.equal(e.bankGap, 0, f);
        const questioned = e.draft.reduce((n, d) => n + d.questioned, 0);
        assert.equal(questioned, p.dispute, f);
        assert.equal(input.paid! + p.due! + p.dispute!, p.net_bill, f);
        assert.equal(total(e, "Amount due"), p.due, f);
        assert.equal(total(e, "Earned commission"), p.earned, f);
        assert.equal(total(e, "Billed commission"), p.gross, f);
        assert.equal(total(e, "Posted credit"), p.net_bill, f);
        assert.equal(total(e, "Bank-confirmed cash"), input.bank_net, f);
      }
    }
  }
  assert.ok(checked > 500);
});

test("case 02 shows every layer of the decision", () => {
  const { res, e } = compiled(file("02-mixed"));
  assert.equal(total(e, "Reported recoveries"), 150000);
  assert.equal(total(e, "Bank-confirmed cash"), 95000);
  assert.equal(total(e, "Eligible recoveries"), 75000);
  assert.equal(total(e, "Billed commission"), 15000);
  assert.equal(total(e, "Earned commission"), 7500);
  assert.equal(total(e, "Amount due"), 7500);
  assert.equal(total(e, "Discrepancy"), 7500);
  assert.equal(res.execution_ceiling, 7500);
  assert.match(
    e.items.find((i) => i.label === "Execution ceiling")!.formula,
    /at most 7500/,
  );
  assert.deepEqual(e.draft, [
    { ref: "B", questioned: 3000, reason: "REVERSED" },
    { ref: "C", questioned: 2000, reason: "EARLY" },
    { ref: "D", questioned: 1500, reason: "PARTIAL" },
    { ref: "E", questioned: 1000, reason: "PENDING" },
  ]);
  const d = e.items.find((i) => i.ref === "D")!;
  assert.match(d.formula, /Eligible 25000 × 10% rounded = 2500/);
  for (const ptr of [
    "/claims/3/amount",
    "/claims/3/id",
    "/proofs/3/assigned",
    "/proofs/3/received",
    "/proofs/3/settled",
    "/proofs/3/pending",
    "/proofs/3/reversed",
    "/rate",
    "/cutoff",
  ])
    assert.ok(
      d.facts.some((f) => f.pointer === ptr),
      ptr,
    );
  // C is cash in the bank yet earns nothing: timing, not nonpayment.
  const c = e.items.find((i) => i.ref === "C")!;
  assert.match(c.formula, /2026-12-05 precedes assignment 2026-12-07/);
  assert.match(c.formula, /Cash 20000 − 0 = 20000\. Eligible 0/);
});

test("case 03 earns a repeated reference once and keeps both line IDs", () => {
  const { e } = compiled(file("03-duplicate-with-credit"));
  assert.equal(total(e, "Billed commission"), 10000);
  assert.equal(total(e, "Earned commission"), 5000);
  assert.equal(total(e, "Bank-confirmed cash"), 50000);
  assert.equal(total(e, "Posted credit"), 8000);
  assert.equal(total(e, "Discrepancy"), 3000);
  assert.deepEqual(e.draft, [
    { ref: "A", questioned: 5000, reason: "REPEAT + FULL" },
    { ref: "(invoice)", questioned: -2000, reason: "CREDIT" },
  ]);
  const a = e.items.filter((i) => i.ref === "A");
  assert.equal(a.length, 1);
  assert.deepEqual(
    a[0].facts.filter((f) => f.pointer.endsWith("/id")),
    [
      { pointer: "/claims/0/id", value: "L1" },
      { pointer: "/claims/1/id", value: "L2" },
    ],
  );
});

test("bank gaps are signed and suppress every fee total", () => {
  for (const [name, gap, formula] of [
    ["37-bank-short", 50, "95000 − 94950 = 50"],
    ["38-bank-over", -1, "95000 − 95001 = -1"],
  ] as const) {
    const { res, e } = compiled(file(name));
    assert.equal(e.bankGap, gap);
    assert.equal(res.gap, gap);
    assert.equal(res.status, "STOP");
    assert.equal(res.execution_ceiling, 0);
    assert.equal(res.payment, undefined);
    const items = e.items.map((i) => i.label);
    assert.deepEqual(items, ["Bank control"]);
    assert.equal(e.items[0].formula, formula);
    assert.ok(e.items[0].facts.some((f) => f.pointer === "/bank_net"));
    assert.deepEqual(e.draft, []);
  }
});

test("case 40 keeps the verified due and a zero ceiling; case 42 reconciles", () => {
  const hold = compiled(file("40-no-split-mixed"));
  assert.equal(hold.res.status, "HOLD");
  assert.equal(total(hold.e, "Amount due"), 7500);
  assert.equal(hold.res.execution_ceiling, 0);
  assert.equal(hold.res.payment, undefined);
  assert.match(
    hold.e.items.find((i) => i.label === "Execution ceiling")!.formula,
    /Due 7500 with 7500 disputed and split not permitted: ceiling 0/,
  );
  const { res, e } = compiled(file("42-credit-and-paid"));
  assert.equal(total(e, "Posted credit"), 13000);
  assert.equal(total(e, "Amount due"), 6500);
  assert.equal(total(e, "Discrepancy"), 5500);
  assert.match(
    e.items.find((i) => i.label === "Prior payment")!.formula,
    /^1000 /,
  );
  assert.equal(res.execution_ceiling, 6500);
  // The credit stays at invoice level: draft rows are gross and unallocated.
  assert.deepEqual(
    e.draft.filter((d) => d.reason !== "CREDIT"),
    compiled(file("02-mixed")).e.draft,
  );
});

test("shuffling rows moves pointers with the data and changes no total", () => {
  const x = file("42-credit-and-paid");
  const a = compiled(x),
    b = compiled(shuffled(x));
  assert.deepEqual(b.res.projection, a.res.projection);
  assert.deepEqual(b.e.draft, a.e.draft);
  for (const label of TOTALS.slice(0, 5).concat(TOTALS.slice(7, 9)))
    assert.equal(total(b.e, label), total(a.e, label), label);
  for (const label of ["Posted credit", "Prior payment", "Execution ceiling"])
    assert.equal(
      b.e.items.find((i) => i.label === label)!.formula,
      a.e.items.find((i) => i.label === label)!.formula,
      label,
    );
  const d = b.e.items.find((i) => i.ref === "D")!;
  // D moved from proofs[3] to proofs[1] and from claims[3] to claims[1].
  assert.ok(
    d.facts.some((f) => f.pointer === "/proofs/1/settled" && f.value === 25000),
  );
  assert.ok(
    d.facts.some((f) => f.pointer === "/claims/1/amount" && f.value === 40000),
  );
});

test("an unused proof row changes nothing and is never cited", () => {
  const x = file("01-clean");
  const base = compiled(x);
  const extra = structuredClone(x);
  extra.proofs.unshift({
    ref: "ZZ",
    assigned: "2026-12-01",
    received: "2026-12-02",
    settled: 999999,
    reversed: 0,
    pending: 0,
  });
  const got = compiled(extra);
  assert.deepEqual(got.res.projection, base.res.projection);
  assert.equal(got.e.bankGap, 0);
  for (const label of TOTALS)
    assert.equal(
      got.e.items.find((i) => i.label === label)!.formula,
      base.e.items.find((i) => i.label === label)!.formula,
    );
  const text = JSON.stringify(got.e);
  assert.ok(!text.includes("999999") && !text.includes("/proofs/0/"));
  assert.ok(text.includes("/proofs/1/settled"));
});

test("a missing proof cites its containing record and an early stop cites only its cause", () => {
  const miss = compiled(file("18-missing-proof"));
  assert.equal(miss.res.status, "STOP");
  const item = miss.e.items.find((i) => i.label === "PROOF")!;
  assert.ok(item.facts.some((f) => f.pointer.startsWith("/claims/")));
  // No proof row exists, so nothing under /proofs can be cited truthfully.
  assert.ok(item.facts.every((f) => f.pointer.startsWith("/claims/")));
  assert.match(item.formula, /No matching record in \/proofs/);
  const hist = compiled(file("25-unknown-history"));
  assert.deepEqual(
    hist.e.items.flatMap((i) => i.facts.map((f) => f.pointer)),
    ["/credited", "/paid"],
  );
  assert.equal(hist.e.bankGap, null);
});

test("product code never reads the expected answers", () => {
  const files = readdirSync("src", { recursive: true }) as string[];
  assert.ok(files.length >= 9);
  for (const f of files.filter((f) => f.endsWith(".ts")))
    assert.ok(
      !/expected\.json|team\/samples/.test(readFileSync("src/" + f, "utf8")),
      f,
    );
});

test("D5: the draft carries one invoice-level credit line and sums to the dispute", () => {
  const { e, res } = compiled(file("42-credit-and-paid"));
  const credit = e.draft.filter((d) => d.reason === "CREDIT");
  assert.deepEqual(credit, [
    { ref: "(invoice)", questioned: -2000, reason: "CREDIT" },
  ]);
  const gross = e.draft
    .filter((d) => d.reason !== "CREDIT")
    .reduce((n, d) => n + d.questioned, 0);
  assert.equal(gross, 7500);
  assert.equal(
    e.draft.reduce((n, d) => n + d.questioned, 0),
    5500,
  );
  assert.equal((res.projection as { dispute: number }).dispute, 5500);
  // No credit, no credit line.
  assert.ok(
    !compiled(file("02-mixed")).e.draft.some((d) => d.reason === "CREDIT"),
  );
  // The draft always sums to the dispute and the credit stays unallocated.
  for (const f of readdirSync("eval/cases")) {
    let x: Invoice;
    try {
      x = load("eval/cases/" + f);
    } catch {
      continue;
    }
    const p = solve(x);
    if (p.stop) continue;
    const d = explain(x, p).draft;
    assert.equal(
      d.reduce((n, r) => n + r.questioned, 0),
      p.dispute,
      f,
    );
    assert.ok(d.filter((r) => r.reason === "CREDIT").length <= 1, f);
    assert.ok(
      d.every((r) => (r.reason === "CREDIT") === (r.ref === "(invoice)")),
    );
  }
});

test("D15: every fact pointer exists in the input and holds exactly its value, on all 42 cases", () => {
  // Strict RFC 6901 lookup: each segment must be an own key or array index.
  const strict = (doc: unknown, pointer: string) => {
    assert.ok(pointer.startsWith("/"), "not a JSON pointer: " + pointer);
    let v: any = doc;
    for (const raw of pointer.slice(1).split("/")) {
      const k = raw.replaceAll("~1", "/").replaceAll("~0", "~");
      assert.ok(
        v !== null && typeof v === "object" && Object.hasOwn(v, k),
        pointer + " does not resolve",
      );
      v = v[k];
    }
    return v;
  };
  const files = readdirSync("eval/cases");
  assert.equal(files.length, 42);
  let loaded = 0,
    rejected = 0,
    facts = 0;
  for (const f of files) {
    let x: Invoice;
    try {
      x = load("eval/cases/" + f);
    } catch {
      rejected++; // FORMAT: no evidence is ever produced
      continue;
    }
    loaded++;
    // Both the pure helper and what a completed audit actually serves.
    for (const e of [explain(x, solve(x)), compiled(x).e])
      for (const i of e.items)
        for (const fact of i.facts) {
          const got = strict(x, fact.pointer);
          assert.ok(
            got === null || typeof got !== "object",
            f + " " + fact.pointer + " cites a container",
          );
          assert.strictEqual(got, fact.value, f + " " + fact.pointer);
          facts++;
        }
  }
  assert.equal(loaded + rejected, 42);
  assert.ok(loaded >= 35 && facts > 1000);
});
