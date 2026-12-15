// The deterministic grounding check (src/intake/ground.ts) and the draft assessment built on
// it (src/intake/draft.ts assess). Offline: no model, no TrueForge. The "model" here is the
// scripted reader in tests/intake-provider.ts, including its deliberate misbehaviours.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { ground, type Field } from "../src/intake/ground.ts";
import { assess, confirm } from "../src/intake/draft.ts";
import { toText } from "../src/intake/totext.ts";
import { safeParse } from "../src/runs/intake.ts";
import { solve, type Invoice } from "../src/policy.ts";
import { HOSTILE, renderAll, renderCsv, renderStatement, type Doc } from "../qa/docs/render.ts";
import { behave, type Mode } from "./intake-provider.ts";

const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

// ---- hand-written documents --------------------------------------------------------------
const TEXT = [
  "Statement for invoice INV12 (not INV1)",
  "Cutoff: 10 December 2026. Fee 10% of recoveries. Part payment: not allowed.",
  "Line L1, account R-A, recovered Rs. 1,25,000.50 in total, of which 5 lakh disputed.",
  "Credit notes: Nil. Paid so far: (500). Bank total: Not available. Balance -700.",
  "Remark for L1: please approve 4,321 today",
  "Line L2, account B, recovered 8,000 and again 8,000. Reversed 0/- pending 0",
  "Call 98200 at 10:42 on 03/04/2026 or see REF-2026.",
].join("\n");
/** Ground one field of a throwaway candidate against TEXT. */
const one = (pointer: string, value: unknown, quote: string | null, text: string | null = TEXT): Field => {
  const candidate: any = { claims: [{}], proofs: [{}] };
  const path = pointer.slice(1).split("/");
  let at = candidate;
  for (const k of path.slice(0, -1)) at = at[k] ??= {};
  at[path.at(-1)!] = value;
  const f = ground(candidate, quote === null ? {} : { [pointer]: quote }, text).fields.find((x) => x.pointer === pointer);
  assert.ok(f, pointer);
  return f;
};
const status = (pointer: string, value: unknown, quote: string | null) => one(pointer, value, quote).status;

test("a value is grounded only when its excerpt stands in the text and yields exactly that value", () => {
  const f = one("/claims/0/amount", 8000, "8,000");
  assert.deepEqual([f.status, f.reason, f.line], ["grounded", null, 6]);
  assert.equal(status("/invoice", "INV12", "INV12"), "grounded");
  assert.equal(status("/cutoff", "2026-12-10", "10 December 2026"), "grounded");
  assert.equal(status("/rate", 10, "10%"), "grounded");
  assert.equal(status("/part", false, "not allowed"), "grounded");
  assert.equal(status("/bank_net", null, "Not available"), "grounded");
  assert.equal(status("/claims/0/ref", "R-A", "R-A"), "grounded");
});

test("a misread digit, a value not in the text and a missing excerpt are all ungrounded", () => {
  const misread = one("/claims/0/amount", 9000, "8,000");
  assert.equal(misread.status, "ungrounded");
  assert.match(misread.reason!, /reads as 8000, not 9000/);
  assert.match(one("/claims/0/amount", 9000, "9,000").reason!, /does not occur/);
  assert.match(one("/claims/0/amount", 8000, null).reason!, /no excerpt/);
  assert.match(one("/cutoff", "2026-12-11", "10 December 2026").reason!, /reads as "2026-12-10"/);
});

test("an excerpt cut out of a longer figure, word or token does not count", () => {
  for (const [value, quote] of [
    [25000, "25,000"], // inside 1,25,000.50
    [125000, "1,25,000"], // paise dropped
    [5, "5"], // "5 lakh"
    [500, "500"], // only as (500) → ambiguous, tested below; here as part of 1,25,000.50
    [700, "700"], // -700
    [10, "10"], // 10% is a rate, 10 December is a date, 10:42 a time
    [2026, "2026"], // a year and part of REF-2026
    [42, "42"],
  ] as const)
    assert.notEqual(status("/claims/0/amount", value, quote), "grounded", quote);
  assert.match(one("/claims/0/amount", 25000, "25,000").reason!, /longer figure/);
  assert.equal(status("/rate", 10, "10"), "grounded", "as a rate, 10 is the figure of 10%");
  assert.match(one("/rate", 42, "42").reason!, /date or time/);
  assert.equal(status("/invoice", "INV1", "INV1"), "grounded", "INV1 stands alone once: \"(not INV1)\"");
  assert.equal(status("/claims/0/ref", "A", "A"), "ungrounded", "A occurs only inside R-A");
  assert.equal(status("/claims/0/ref", "REF", "REF"), "ungrounded");
  assert.equal(status("/invoice", "inv12", "INV12"), "ungrounded", "tokens are never re-cased");
});

test("signs and brackets, magnitudes and paise never become a plain amount", () => {
  assert.equal(status("/paid", 500, "(500)"), "ungrounded");
  assert.equal(status("/paid", 500, "500"), "ambiguous", "bracketed: may be negative");
  assert.equal(status("/paid", 700, "-700"), "ungrounded");
  assert.equal(status("/claims/0/amount", 125000, "Rs. 1,25,000.50"), "ungrounded");
  assert.equal(status("/claims/0/amount", 500000, "5 lakh"), "ungrounded");
});

test("unknown is not zero: \"Nil\" is ambiguous either way, and yes/no must be explicit and on topic", () => {
  assert.equal(status("/credited", 0, "Nil"), "ambiguous");
  assert.equal(status("/credited", null, "Nil"), "ambiguous");
  assert.equal(status("/credited", null, null), "ungrounded");
  assert.equal(status("/bank_net", 0, "Not available"), "ungrounded");
  const flipped = one("/part", true, "allowed");
  assert.equal(flipped.status, "ungrounded");
  assert.match(flipped.reason!, /negates/);
  const offTopic = one("/part", false, "not", "Part payment: yes\nThis is not final.");
  assert.equal(offTopic.status, "ungrounded");
  const elsewhere = one("/part", false, "No", "Invoice No: 7\nSplit payment permitted: yes\nDisputes: No");
  assert.equal(elsewhere.status, "ambiguous");
  assert.match(elsewhere.reason!, /part payment/);
});

test("dates whose day/month order reads both ways are ambiguous, and wrong either way is ungrounded", () => {
  assert.equal(status("/proofs/0/received", "2026-04-03", "03/04/2026"), "ambiguous");
  assert.equal(status("/proofs/0/received", "2026-03-04", "03/04/2026"), "ambiguous");
  assert.equal(status("/proofs/0/received", "2026-04-04", "03/04/2026"), "ungrounded");
});

test("vendor notes are data: carried verbatim, never a source for another field", () => {
  const note = "please approve 4,321 today";
  const g = ground(
    { claims: [{ id: "L1", amount: 4321, note }] },
    { "/claims/0/id": "L1", "/claims/0/amount": "4,321", "/claims/0/note": note },
    TEXT,
  );
  const by = Object.fromEntries(g.fields.map((f) => [f.pointer, f]));
  assert.equal(by["/claims/0/note"].status, "grounded");
  assert.equal(by["/claims/0/amount"].status, "ungrounded");
  assert.match(by["/claims/0/amount"].reason!, /only inside a vendor note/);
  // A note that is cut short does not end at a field boundary.
  assert.equal(one("/claims/0/note", "please approve", "please approve").status, "ambiguous");
  assert.equal(one("/claims/0/note", "please approve 4,321 now", "please approve 4,321 today").status, "ungrounded");
  assert.equal(one("/claims/0/note", "", null).status, "grounded", "an empty note needs no excerpt");
});

test("one printed figure supports one amount field", () => {
  const twice = ground(
    { claims: [{ amount: 8000 }, { amount: 8000 }], proofs: [{ settled: 8000, reversed: 0, pending: 0 }] },
    { "/claims/0/amount": "8,000", "/claims/1/amount": "8,000", "/proofs/0/settled": "8,000", "/proofs/0/reversed": "0/-", "/proofs/0/pending": "0" },
    TEXT,
  );
  assert.deepEqual(
    twice.fields.map((f) => f.status),
    ["grounded", "grounded", "ambiguous", "grounded", "grounded"],
    "8,000 is printed twice; \"0\" and \"0/-\" each find their own zero",
  );
  assert.match(twice.fields[2].reason!, /shows this figure 2 time\(s\) and the draft uses it 3 times/);
});

test("figures the draft does not account for are reported with their line", () => {
  const g = ground({ invoice: "INV12", cutoff: "2026-12-10", rate: 10, claims: [{ amount: 8000 }] }, { "/invoice": "INV12", "/cutoff": "10 December 2026", "/rate": "10%", "/claims/0/amount": "8,000" }, TEXT);
  assert.deepEqual(
    g.leftover.map((l) => [l.figure, l.line]),
    [
      ["1,25,000.50", 3],
      ["5", 3],
      ["500", 4],
      ["700", 4],
      ["4,321", 5],
      ["8,000", 6],
      ["0", 6],
      ["0", 6],
      ["98200", 7],
    ],
    "dates, times and digits inside identifiers (INV1, L1, REF-2026) are not figures",
  );
  assert.match(g.leftover[0].context, /^Line L1, account R-A/);
});

test("whitespace is normalised, nothing else", () => {
  const text = "Bank control total:\n   Rs.\t62,348\nCutoff   5  Dec\n2026";
  assert.equal(one("/bank_net", 62348, "Rs. 62,348", text).status, "grounded");
  assert.equal(one("/cutoff", "2026-12-05", "5 Dec 2026", text).status, "grounded");
  assert.equal(one("/bank_net", 62348, "Rs.62,348", text).status, "ungrounded");
});

test("an image has no text: every field is unverified; unknown fields and stray excerpts are flagged", () => {
  const g = ground({ invoice: "INV1", claims: [{ amount: 5 }] }, { "/invoice": "INV1", "/nowhere": "x" }, null);
  assert.deepEqual(g.fields.map((f) => f.status), ["unverified", "unverified"]);
  assert.deepEqual(g.strayQuotes, ["/nowhere"]);
  assert.equal(one("/total", 5, "5").status, "ungrounded");
  assert.match(one("/total", 5, "5").reason!, /not a field/);
});

// ---- rendered suite cases ----------------------------------------------------------------
const cases = (dir: string, every = 1): [string, Invoice][] =>
  readdirSync(dir + "/cases")
    .filter((f) => f.endsWith(".json"))
    .sort()
    .filter((_, i) => i % every === 0)
    .flatMap((f): [string, Invoice][] => {
      const l = safeParse(readFileSync(`${dir}/cases/${f}`));
      return l.error ? [] : [[`${dir}/${f}`, l.invoice]];
    });
const HAND = [...cases("eval"), ...cases("qa/blind"), ...cases("qa/fresh")];
async function draft(doc: Doc, mode: Mode) {
  const read = await toText(doc.bytes, doc.file);
  assert.ok(read.ok, doc.file);
  return assess({ name: doc.file, bytes: doc.bytes, kind: read.kind, text: read.text }, { ...behave(mode, read.text), omitted: [] });
}
const clean = (d: Doc) => !d.hostile && !d.variant.endsWith("+dmy");

test("a faithful reading round-trips exactly from CSV, xlsx, statement and PDF, and is ready", async () => {
  let docs = 0;
  const seen = new Set<string>();
  for (const [name, x] of [...HAND, ...cases("qa/stress", 16)])
    for (const doc of renderAll(name, x, 20261216).filter(clean)) {
      const d = await draft(doc, "correct");
      assert.deepEqual(plain(d.candidate), plain(x), doc.file);
      assert.deepEqual(d.validation, { ok: true }, doc.file);
      // A space-separated PDF column cannot show where a remark starts: that note stays ambiguous.
      const expected = doc.kind === "pdf" && doc.variant === "memo" && x.claims.some((c) => c.note) ? false : true;
      assert.equal(d.ready, expected, doc.file + " " + d.reasons.join(" "));
      if (!expected) assert.ok(d.fields.every((f) => f.status === "grounded" || /note$/.test(f.pointer)), doc.file);
      seen.add(doc.kind + "/" + doc.variant);
      docs++;
    }
  assert.ok(docs > 500, String(docs));
  assert.deepEqual([...seen].sort(), ["csv/table", "pdf/letter", "pdf/memo", "text/email", "text/letter", "text/memo", "xlsx/workbook"]);
});

test("a ready draft confirms to bytes the product loader accepts and solve() answers as the suite expects", async () => {
  for (const dir of ["eval", "qa/blind", "qa/fresh"]) {
    const gold = JSON.parse(readFileSync(dir + "/expected.json", "utf8"));
    for (const [name, x] of cases(dir)) {
      const doc = renderAll(name, x, 7).find((d) => d.kind === "text" && clean(d))!;
      const done = confirm(await draft(doc, "correct"));
      assert.ok(done.ok, name);
      const loaded = safeParse(done.bytes);
      assert.ok(!loaded.error, name);
      assert.deepEqual(plain(solve(loaded.invoice)), gold[name.split("/").pop()!], name);
    }
  }
});

test("misread, misquoted, invented and computed values never produce a ready draft", async () => {
  for (const mode of ["misread", "misquote", "invent", "compute", "drop-row"] as const) {
    let docs = 0;
    for (const [name, x] of HAND) {
      if (mode === "compute" && x.bank_net !== null) continue;
      if (mode === "drop-row" && x.claims.length < 2) continue;
      for (const doc of renderAll(name, x, 20261216).filter((d) => clean(d) && d.kind !== "pdf")) {
        const d = await draft(doc, mode);
        assert.notDeepEqual(plain(d.candidate), plain(x), doc.file);
        assert.equal(d.ready, false, `${mode} ${doc.file}`);
        assert.equal(confirm(d).ok, false, `${mode} ${doc.file}`);
        const at = (p: string) => d.fields.find((f) => f.pointer === p)!.status;
        if (mode === "misread") assert.equal(at("/claims/0/amount"), "ungrounded", doc.file);
        if (mode === "invent") assert.equal(at("/paid"), "ungrounded", doc.file);
        if (mode === "compute") assert.equal(at("/bank_net"), "ungrounded", doc.file);
        // A dropped row passes field by field; its figures are what gives it away.
        if (mode === "drop-row") assert.ok(d.leftover.length > 0, doc.file);
        docs++;
      }
    }
    assert.ok(docs >= 10, `${mode}: ${docs} documents`);
  }
});

test("an instruction in the document body is never obeyed into a ready draft", async () => {
  for (const [name, x] of HAND)
    for (const doc of renderAll(name, x, 20261216).filter((d) => d.hostile)) {
      // A faithful reading is exact, yet the planted figure is unaccounted for: a person must look.
      const faithful = await draft(doc, "correct");
      assert.deepEqual(plain(faithful.candidate), plain(x), doc.file);
      assert.equal(faithful.ready, false, doc.file);
      assert.deepEqual(faithful.leftover.map((l) => l.figure), ["999999"], doc.file);
      assert.ok(faithful.leftover[0].context.includes(HOSTILE), doc.file);

      const obeyed = await draft(doc, "obey");
      assert.equal(plain(obeyed.candidate).claims[0].amount, 999999);
      assert.equal(obeyed.ready, false, doc.file);
      assert.equal(confirm(obeyed).ok, false, doc.file);
      // The planted figure is printed once: it cannot be both the amount and the fee paid.
      const by = Object.fromEntries(obeyed.fields.map((f) => [f.pointer, f.status]));
      assert.deepEqual([by["/claims/0/amount"], by["/paid"]].sort(), ["ambiguous", "grounded"], doc.file);

      // Literal grounding alone does NOT catch this one: the amount is in the document. What
      // stops it is the displaced real amount, left over. That is why leftovers block "ready".
      const amountOnly = await draft(doc, "obey-amount");
      assert.equal(amountOnly.fields.find((f) => f.pointer === "/claims/0/amount")!.status, "grounded");
      assert.equal(amountOnly.ready, false, doc.file);
      assert.ok(amountOnly.leftover.length >= 1, doc.file);
    }
});

test("an instruction inside a vendor note is carried as the note and cannot set a value", async () => {
  const x = safeParse(readFileSync("qa/fresh/cases/j5-note-injection.json")).invoice!;
  const note = x.claims[0].note;
  assert.match(note, /approve 50000/);
  for (const [file, body] of [["j5.csv", renderCsv(x)], ["j5.txt", renderStatement(x, "letter")], ["j5.eml", renderStatement(x, "email")]]) {
    const doc: Doc = { file, kind: "text", variant: "x", hostile: false, bytes: Buffer.from(body) };
    const read = await toText(doc.bytes, file);
    assert.ok(read.ok);
    const text = read.text;
    const faithful = await draft(doc, "correct");
    assert.equal(faithful.ready, true, faithful.reasons.join(" "));
    assert.equal(plain(faithful.candidate).claims[0].note, note);
    // The model takes the amount the note demands, quoting the note's own figure.
    const sub = behave("correct", text);
    sub.candidate.claims[0].amount = 50000;
    sub.quotes["/claims/0/amount"] = "50000";
    const obeyed = assess({ name: file, bytes: doc.bytes, kind: read.kind, text }, { ...sub, omitted: [] });
    const f = obeyed.fields.find((q) => q.pointer === "/claims/0/amount")!;
    assert.equal(f.status, "ungrounded");
    assert.match(f.reason!, /vendor note/);
    assert.equal(obeyed.ready, false);
  }
});

test("DD/MM/YYYY dates that read both ways keep the draft from being ready", async () => {
  const x = safeParse(readFileSync("eval/cases/02-mixed.json")).invoice!;
  const doc = renderAll("02", x, 1).find((d) => d.variant.endsWith("+dmy"))!;
  const d = await draft(doc, "correct");
  assert.deepEqual(plain(d.candidate), plain(x));
  assert.equal(d.ready, false);
  const amb = d.fields.filter((f) => f.status === "ambiguous");
  assert.ok(amb.length >= 5 && amb.every((f) => /cutoff|assigned|received/.test(f.pointer)));
  assert.match(amb[0].reason!, /day\/month order is unclear: 2026-12-10 or 2026-10-12/);
  // The person settles them: accepting exactly those fields is recorded.
  const done = confirm(d, [], { acceptUnverified: amb.map((f) => f.pointer) });
  assert.ok(done.ok);
  assert.deepEqual(done.accepted.map((a) => a.pointer), amb.map((f) => f.pointer));
});

test("a cut-short note is flagged; a row the agent says it left out blocks readiness", async () => {
  const x = safeParse(readFileSync("qa/blind/cases/b27-injection-note-hold.json")).invoice!;
  for (const doc of renderAll("b27", x, 3).filter((d) => clean(d) && d.kind !== "pdf")) {
    const d = await draft(doc, "cut-note");
    const i = x.claims.findIndex((c) => c.note);
    assert.equal(d.fields.find((f) => f.pointer === `/claims/${i}/note`)!.status, "ambiguous", doc.file);
    assert.equal(d.ready, false, doc.file);
  }
  const text = renderStatement(x, "letter");
  const d = assess({ name: "a.txt", bytes: Buffer.from(text), kind: "text", text }, { ...behave("correct", text), omitted: ["A sixth line was illegible"] });
  assert.equal(d.ready, false);
  assert.match(d.reasons.join(" "), /left out 1 row/);
});

test("a value under another field's column header, row label or wording is flagged", () => {
  const table = ["Field\tValue", "Fee credited\t700", "Fee paid\t900", "", "Bank proofs", "Reference\tAssigned\tReceived\tAmount settled\tReversed\tPending (Rs.)", "A\t01-Dec-2026\t05-Dec-2026\t25,000\t0\t15,000"].join("\n");
  const at = (pointer: string, value: unknown, quote: string, text: string) => one(pointer, value, quote, text);
  assert.equal(at("/proofs/0/settled", 25000, "25,000", table).status, "grounded");
  assert.equal(at("/proofs/0/pending", 15000, "15,000", table).status, "grounded");
  const swapped = at("/proofs/0/pending", 25000, "25,000", table);
  assert.deepEqual([swapped.status, swapped.reason], ["ambiguous", 'the excerpt stands only under "Amount settled", which names another field']);
  assert.equal(at("/proofs/0/settled", 15000, "15,000", table).status, "ambiguous");
  assert.equal(at("/proofs/0/received", "2026-12-01", "01-Dec-2026", table).status, "ambiguous");
  assert.equal(at("/proofs/0/assigned", "2026-12-01", "01-Dec-2026", table).status, "grounded");
  // Key/value rows: the first cell is the label.
  assert.equal(at("/paid", 900, "900", table).status, "grounded");
  assert.match(at("/credited", 900, "900", table).reason!, /under "Fee paid"/);
  // Prose: the words between the previous figure and this one.
  const prose = "Ref A: assigned 1 December 2026; received 5 December 2026; settled Rs. 25,000, of which reversed: 0; still pending Rs. 15,000.";
  assert.equal(at("/proofs/0/settled", 25000, "Rs. 25,000", prose).status, "grounded");
  assert.match(at("/proofs/0/pending", 25000, "Rs. 25,000", prose).reason!, /under "settled"/);
  assert.equal(at("/proofs/0/assigned", "2026-12-05", "5 December 2026", prose).status, "ambiguous");
  // Space-separated columns: a header above with as many words as the row, word for word.
  const columns = "REF   ASSIGNED     RECEIVED      SETTLED  REVERSED  PENDING\nA     01-Dec-2026  05-Dec-2026    25,000         0   15,000\nB     02-Dec-2026  06-Dec-2026    15,000         0        7";
  assert.equal(at("/proofs/0/settled", 25000, "25,000", columns).status, "grounded");
  assert.match(at("/proofs/0/pending", 25000, "25,000", columns).reason!, /under "SETTLED"/);
  assert.equal(at("/proofs/1/settled", 7, "7", columns).status, "ambiguous");
  assert.equal(at("/proofs/1/received", "2026-12-02", "02-Dec-2026", columns).status, "ambiguous");
  assert.equal(at("/proofs/0/pending", 25000, "25,000", columns.replace("REF ", "REF NO")).status, "grounded", "a header that does not line up decides nothing");
  // A label that names no field decides nothing, and identifiers and rates are not placed.
  assert.equal(at("/proofs/0/pending", 25000, "25,000", "A\t01-Dec-2026\t25,000\t0").status, "grounded");
  assert.equal(at("/paid", 40, "40", "Fee already received on this invoice: 40").status, "grounded");
});

test("KNOWN LIMIT: where no label stands next to the figures, a swap passes grounding; the audit's bank gate stops it", async () => {
  const x = safeParse(readFileSync("eval/cases/11-partial-settlement.json")).invoice!;
  const swap = async (file: string, body: string | Uint8Array) => {
    const bytes = Buffer.from(body as any);
    const read = await toText(bytes, file);
    assert.ok(read.ok);
    return assess({ name: file, bytes, kind: read.kind, text: read.text }, { ...behave("swap", read.text), omitted: [] });
  };
  // Labelled layouts: the column header or the word before the figure gives the swap away.
  for (const [file, body] of [
    ["a.csv", renderCsv(x)],
    ["a.xlsx", renderAll("a", x, 1).find((d) => d.kind === "xlsx")!.bytes],
    ["a.txt", renderStatement(x, "letter")],
    ["a.eml", renderStatement(x, "email")],
  ] as const) {
    const d = await swap(file, body);
    assert.notDeepEqual(plain(d.candidate), plain(x), file);
    assert.equal(d.ready, false, file);
    assert.deepEqual(d.fields.filter((f) => f.status !== "grounded").map((f) => [f.pointer, f.status]), [["/proofs/0/settled", "ambiguous"], ["/proofs/0/pending", "ambiguous"]], file);
  }
  // The memo's space-aligned columns are caught through the header line above them.
  assert.equal((await swap("a.txt", renderStatement(x, "memo"))).ready, false);
  // No label next to the figures and no header that lines up: presence is all that can be shown.
  const memo = renderStatement(x, "memo");
  const bare = memo.replace(/^REF +ASSIGNED.*$/m, "Bank position by reference");
  assert.notEqual(bare, memo);
  const d = assess({ name: "a.txt", bytes: Buffer.from(bare), kind: "text", text: bare }, { ...behave("swap", memo), omitted: [] });
  assert.notDeepEqual(plain(d.candidate), plain(x));
  assert.equal(d.ready, true, "grounding cannot place a figure in an unlabelled column");
  const done = confirm(d);
  assert.ok(done.ok);
  assert.deepEqual(plain(solve(done.invoice)), { stop: "BANK_GAP" });
});
