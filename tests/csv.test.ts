// CSV template intake (src/runs/csv.ts). Offline and deterministic: no model
// is called anywhere here. The converter only reshapes text, so most checks
// compare a CSV upload with the JSON upload of the same document.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { depth, MAX_DEPTH, solve, type Invoice } from "../src/policy.ts";
import { csvToJson, isCsv, TEMPLATE } from "../src/runs/csv.ts";
import { LIMIT, safeLoad, safeParse } from "../src/runs/intake.ts";
import { investigate } from "../qa/lib.ts";
// @ts-expect-error plain JavaScript module without types
import { render, toCsv } from "../qa/csv.mjs";

const plain = (v: unknown) => JSON.parse(JSON.stringify(v));
const bytes = (s: string) => Buffer.from(s, "utf8");
const FORMAT = (pointer: string) => ({ error: "FORMAT", pointer });
const convert = (s: string) => {
  const r = csvToJson(bytes(s));
  return "json" in r ? JSON.parse(Buffer.from(r.json).toString("utf8")) : r;
};

// A second, independent writer shaped like Excel's "Save as CSV": optional
// byte-order mark, CRLF, every row padded to the widest row, upper-case
// booleans, and a choice of delimiter.
type Sheet = { d?: string; eol?: string; bom?: boolean; pad?: boolean; upper?: boolean };
function sheet(x: any, o: Sheet = {}): string {
  const d = o.d ?? ",";
  const cell = (v: unknown) => {
    if (v === null || v === undefined) return "";
    if (typeof v === "boolean") return o.upper ? String(v).toUpperCase() : String(v);
    const s = String(v);
    return s.includes(d) || /["\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  };
  const rows: string[][] = [];
  for (const [name, cols] of Object.entries(TEMPLATE)) {
    const data: any[] = name === "invoice" ? [x] : (x[name] ?? []);
    rows.push(["[" + name + "]"], [...cols], ...data.map((r) => cols.map((c) => cell(r[c]))), []);
  }
  const width = o.pad ? Math.max(...rows.map((r) => r.length)) : 0;
  for (const r of rows) while (r.length < width) r.push("");
  return (o.bom ? "﻿" : "") + rows.map((r) => r.join(d)).join(o.eol ?? "\n") + (o.eol ?? "\n");
}

const base = (): any => JSON.parse(readFileSync("eval/cases/02-mixed.json", "utf8"));
const lines = () => sheet(base()).split("\n");
// Row numbers of the 02-mixed sheet as `sheet()` writes it.
const AT = { invHead: 1, inv: 2, claims: 4, claimHead: 5, claim0: 6, proofs: 12, proofHead: 13, proof0: 14 };
const edit = (f: (l: string[]) => void) => {
  const l = lines();
  f(l);
  return l.join("\n");
};
const dropColumn = (l: string[], from: number, to: number, col: number) => {
  for (let i = from; i <= to; i++) l[i] = l[i].split(",").filter((_c, k) => k !== col).join(",");
};

test("the brief's template converts to the JSON document the loader accepts", () => {
  const csv = `[invoice]
invoice,cutoff,rate,part,credited,paid,bank_net
INV1,2026-12-10,10,true,0,0,95000

[claims]
id,ref,amount,note
L1,A,50000,
L2,B,30000,

[proofs]
ref,assigned,received,settled,reversed,pending
A,2026-12-01,2026-12-05,50000,0,0
B,2026-12-01,2026-12-05,30000,30000,0
`;
  const want = {
    invoice: "INV1",
    cutoff: "2026-12-10",
    rate: 10,
    part: true,
    claims: [
      { id: "L1", ref: "A", amount: 50000, note: "" },
      { id: "L2", ref: "B", amount: 30000, note: "" },
    ],
    proofs: [
      { ref: "A", assigned: "2026-12-01", received: "2026-12-05", settled: 50000, reversed: 0, pending: 0 },
      { ref: "B", assigned: "2026-12-01", received: "2026-12-05", settled: 30000, reversed: 30000, pending: 0 },
    ],
    credited: 0,
    paid: 0,
    bank_net: 95000,
  };
  assert.deepEqual(convert(csv), want);
  assert.deepEqual(safeParse(bytes(csv)), { invoice: want });
  // Key order of the converted text is the order the bundled cases use.
  assert.deepEqual(Object.keys(convert(csv)), Object.keys(base()));
});

test("every valid bundled case survives JSON → CSV → JSON with an identical result", () => {
  const counts: Record<string, number> = {};
  for (const dir of ["eval", "qa/blind", "qa/fresh", "qa/stress"]) {
    const gold = JSON.parse(readFileSync(join(dir, "expected.json"), "utf8"));
    let valid = 0;
    for (const name of readdirSync(join(dir, "cases")).filter((f) => f.endsWith(".json"))) {
      const raw = readFileSync(join(dir, "cases", name));
      const original = safeParse(raw);
      // A case is skipped only when its own answer key says the input is FORMAT.
      assert.equal(!!original.error, gold[name].stop === "FORMAT", dir + "/" + name);
      if (original.error) {
        // The renderer refuses anything the product intake rejects.
        assert.throws(() => render(raw), /Not rendered: FORMAT/, dir + "/" + name);
        continue;
      }
      valid++;
      const back = safeParse(bytes(toCsv(original.invoice)));
      assert.deepEqual(back, { invoice: original.invoice }, dir + "/" + name);
      assert.deepEqual(solve(back.invoice!), solve(original.invoice), dir + "/" + name);
      assert.deepEqual(plain(solve(back.invoice!)), gold[name], dir + "/" + name);
    }
    counts[dir] = valid;
  }
  assert.equal(counts["qa/stress"], 1040);
  for (const dir of Object.keys(counts)) assert.ok(counts[dir] > 0, dir);
});

test("an Excel-shaped file is accepted: byte-order mark, CRLF, padded rows, TRUE/FALSE, semicolons, tabs", () => {
  for (const name of readdirSync("eval/cases")) {
    const original = safeLoad("eval/cases/" + name);
    if (original.error) continue;
    const x = original.invoice;
    for (const o of [
      { bom: true, eol: "\r\n", pad: true, upper: true },
      { d: ";", eol: "\r\n", pad: true, upper: true },
      { d: ";", bom: true },
      { d: "\t", eol: "\r\n", pad: true },
      { d: "\t" },
      { eol: "\r\n" },
    ])
      assert.deepEqual(safeParse(bytes(sheet(x, o))), { invoice: x }, name + " " + JSON.stringify(o));
  }
  // Blank lines before the first block and after the last are not text.
  assert.deepEqual(safeParse(bytes("﻿\r\n,,,\r\n" + sheet(base(), { eol: "\r\n", pad: true }) + ",,,,,,\r\n\r\n")).invoice, base());
  // A writer that quotes every cell is still the same sheet.
  const quoted = sheet(base()).split("\n").map((l) => l && l.split(",").map((c) => '"' + c + '"').join(",")).join("\n");
  assert.deepEqual(safeParse(bytes(quoted)).invoice, base());
});

test("the delimiter is taken from the marker and header rows, and never guessed", () => {
  const semi = sheet(base(), { d: ";" });
  assert.deepEqual(convert(semi), base());
  // A comma inside an unquoted note is just text in a semicolon file.
  const x = base();
  x.claims[0].note = "paid late, twice";
  assert.equal(convert(sheet(x, { d: ";" }).replace('"paid late, twice"', "paid late, twice")).claims[0].note, "paid late, twice");
  assert.equal(convert(sheet(x, { d: ";" })).claims[0].note, "paid late, twice");
  // Two kinds of delimiter in the marker or header rows is ambiguous.
  for (const mixed of [
    semi.replace("[invoice]", "[invoice],,"),
    semi.replace("invoice;cutoff", "invoice,cutoff"),
    sheet(base()).replace("rate,part", "rate\tpart"),
    sheet(base(), { d: "\t" }).replace("[invoice]", "[invoice];"),
  ])
    assert.deepEqual(csvToJson(bytes(mixed)), FORMAT(""));
  // A decimal comma in a semicolon file is not an integer.
  assert.deepEqual(csvToJson(bytes(semi.replace(";50000;", ";50000,5;"))), FORMAT("/claims/0/amount"));
  // Semicolons in the data of a comma file do not make it a semicolon file.
  x.claims[0].note = "a;b\tc";
  assert.equal(convert(sheet(x)).claims[0].note, "a;b\tc");
});

test("a deleted, extra, repeated, misspelled or reordered column is FORMAT at the affected field", () => {
  const cases: [string, string, string][] = [
    ["proofs.pending deleted", edit((l) => dropColumn(l, AT.proofHead, AT.proof0 + 4, 5)), "/proofs/0/pending"],
    ["proofs.received deleted", edit((l) => dropColumn(l, AT.proofHead, AT.proof0 + 4, 2)), "/proofs/0/received"],
    ["proofs.ref deleted", edit((l) => dropColumn(l, AT.proofHead, AT.proof0 + 4, 0)), "/proofs/0/ref"],
    ["claims.amount deleted", edit((l) => dropColumn(l, AT.claimHead, AT.claim0 + 4, 2)), "/claims/0/amount"],
    ["claims.note deleted", edit((l) => dropColumn(l, AT.claimHead, AT.claim0 + 4, 3)), "/claims/0/note"],
    ["rate deleted", edit((l) => dropColumn(l, AT.invHead, AT.inv, 2)), "/rate"],
    ["bank_net deleted", edit((l) => dropColumn(l, AT.invHead, AT.inv, 6)), "/bank_net"],
    ["invoice deleted", edit((l) => dropColumn(l, AT.invHead, AT.inv, 0)), "/invoice"],
    ["header only deleted", edit((l) => dropColumn(l, AT.proofHead, AT.proofHead, 5)), "/proofs/0/pending"],
    ["deleted, Excel padding left behind", edit((l) => {
      dropColumn(l, AT.proofHead, AT.proof0 + 4, 5);
      for (let i = AT.proofHead; i <= AT.proof0 + 4; i++) l[i] += ",,";
    }), "/proofs/0/pending"],
    ["deleted with no proof rows", edit((l) => {
      l.splice(AT.proof0, 5);
      dropColumn(l, AT.proofHead, AT.proofHead, 5);
    }), "/proofs"],
    ["extra claims column", edit((l) => {
      l[AT.claimHead] += ",extra";
      for (let i = AT.claim0; i < AT.claim0 + 5; i++) l[i] += ",1";
    }), "/claims/0/extra"],
    ["extra invoice column", edit((l) => {
      l[AT.invHead] += ",extra";
      l[AT.inv] += ",1";
    }), "/extra"],
    ["extra column with a pointer-unsafe name", edit((l) => void (l[AT.invHead] += ",a/b~c")), "/a~1b~0c"],
    ["repeated column", edit((l) => void (l[AT.claimHead] = "id,ref,amount,note,note")), "/claims/0/note"],
    ["repeated first column", edit((l) => void (l[AT.proofHead] = "ref,ref,assigned,received,settled,reversed,pending")), "/proofs/0/ref"],
    ["misspelled column", edit((l) => void (l[AT.claimHead] = "id,ref,amout,note")), "/claims/0/amount"],
    ["upper-case column", edit((l) => void (l[AT.invHead] = l[AT.invHead].replace("rate", "Rate"))), "/rate"],
    ["padded column name", edit((l) => void (l[AT.invHead] = l[AT.invHead].replace("rate", " rate"))), "/rate"],
    ["unnamed column in the middle", edit((l) => void (l[AT.claimHead] = "id,ref,,amount,note")), "/claims/0"],
    ["reordered columns", edit((l) => void (l[AT.claimHead] = "id,amount,ref,note")), "/claims/0/amount"],
    ["no header row", edit((l) => void l.splice(AT.claimHead, 1)), "/claims/0/id"],
  ];
  for (const [name, csv, pointer] of cases) {
    assert.deepEqual(csvToJson(bytes(csv)), FORMAT(pointer), name);
    assert.deepEqual(safeParse(bytes(csv)), FORMAT(pointer), name);
  }
  // The same deleted field reports the same pointer in a JSON upload.
  const x = base();
  delete x.proofs[0].pending;
  assert.deepEqual(safeParse(bytes(JSON.stringify(x))), FORMAT("/proofs/0/pending"));
});

test("a missing, swapped or repeated block, a ragged row and stray text are FORMAT", () => {
  const cases: [string, string, string][] = [
    ["no [proofs] block", edit((l) => void l.splice(AT.proofs)), "/proofs"],
    ["no [claims] block", edit((l) => void l.splice(AT.claims, AT.proofs - AT.claims)), "/claims"],
    ["no [claims] marker", edit((l) => void l.splice(AT.claims, 1)), "/claims"],
    ["no [proofs] marker", edit((l) => void l.splice(AT.proofs, 1)), "/claims/5"],
    ["claims and proofs swapped", edit((l) => {
      const proofs = l.splice(AT.proofs);
      l.splice(AT.claims, 0, ...proofs);
    }), "/claims"],
    ["[claims] repeated", edit((l) => void l.splice(AT.proofs, 0, ...l.slice(AT.claims, AT.proofs))), "/proofs"],
    ["[invoice] repeated", edit((l) => void l.splice(AT.proofs, 0, ...l.slice(0, AT.claims))), "/proofs"],
    ["[proofs] repeated", edit((l) => void l.push(...l.slice(AT.proofs))), "/proofs/5/assigned"],
    ["misspelled marker", edit((l) => void (l[AT.claims] = "[claim]")), "/claims"],
    ["upper-case marker", edit((l) => void (l[AT.proofs] = "[PROOFS]")), "/claims/5/ref"],
    ["text on the marker row", edit((l) => void (l[AT.claims] = "[claims],lines")), "/claims"],
    ["no invoice row", edit((l) => void l.splice(AT.inv, 1)), "/invoice"],
    ["two invoice rows", edit((l) => void l.splice(AT.inv, 0, l[AT.inv])), "/claims"],
    ["text between blocks", edit((l) => void l.splice(AT.claims, 0, "Lines billed by the vendor")), "/claims"],
    ["row one cell short", edit((l) => void (l[AT.claim0 + 1] = "L2,B,30000")), "/claims/1/note"],
    ["row two cells short", edit((l) => void (l[AT.proof0 + 2] = "C,2026-12-07,2026-12-05,20000")), "/proofs/2/reversed"],
    ["row one cell long", edit((l) => void (l[AT.claim0 + 1] = "L2,B,30000,,x")), "/claims/1"],
    ["unquoted comma in a note", edit((l) => void (l[AT.claim0] = "L1,A,50000,paid late, twice")), "/claims/0"],
    ["invoice row one cell long", edit((l) => void (l[AT.inv] += ",x")), ""],
    ["invoice row one cell short", edit((l) => void (l[AT.inv] = "INV1,2026-12-10,10,true,0,0")), "/bank_net"],
    ["text after the last block", edit((l) => void l.push("Total,80000")), "/proofs/5/received"],
    ["a full row after the last block", edit((l) => void l.push("checked,by,finance,on,a,Friday")), "/proofs/5/settled"],
    ["whitespace-only line", edit((l) => void (l[AT.claims - 1] = "   ")), "/claims"],
  ];
  for (const [name, csv, pointer] of cases) {
    assert.deepEqual(csvToJson(bytes(csv)), FORMAT(pointer), name);
    assert.deepEqual(safeParse(bytes(csv)), FORMAT(pointer), name);
  }
  // Text before the first block: the file is not the template at all.
  const before = "Invoice sheet\n" + sheet(base());
  assert.equal(isCsv(bytes(before)), false);
  assert.deepEqual(csvToJson(bytes(before)), FORMAT(""));
  assert.deepEqual(safeParse(bytes(before)), FORMAT(""));
  for (const nothing of ["", "\n\n", ",,,\n", "[invoice]", "[invoice]\n"])
    assert.ok("error" in csvToJson(bytes(nothing)), JSON.stringify(nothing));
});

test("a blank cell is null only where JSON allows null, '' only for a note, FORMAT elsewhere", () => {
  const x = base();
  x.credited = x.paid = x.bank_net = null;
  x.proofs[0].assigned = x.proofs[1].received = null;
  const csv = sheet(x);
  assert.ok(csv.includes("INV1,2026-12-10,10,true,,,\n"));
  assert.deepEqual(convert(csv), x);
  assert.deepEqual(safeParse(bytes(csv)), safeParse(bytes(JSON.stringify(x))));
  // Blank and quoted-blank are the same cell.
  assert.deepEqual(convert(csv.replace("true,,,", 'true,"","",""')), x);

  const blank: [string, number, number][] = [
    ["/invoice", AT.inv, 0],
    ["/cutoff", AT.inv, 1],
    ["/rate", AT.inv, 2],
    ["/part", AT.inv, 3],
    ["/claims/0/id", AT.claim0, 0],
    ["/claims/1/ref", AT.claim0 + 1, 1],
    ["/claims/4/amount", AT.claim0 + 4, 2],
    ["/proofs/0/ref", AT.proof0, 0],
    ["/proofs/1/settled", AT.proof0 + 1, 3],
    ["/proofs/2/reversed", AT.proof0 + 2, 4],
    ["/proofs/4/pending", AT.proof0 + 4, 5],
  ];
  for (const [pointer, row, col] of blank) {
    const text = edit((l) => void (l[row] = l[row].split(",").map((c, k) => (k === col ? "" : c)).join(",")));
    assert.deepEqual(safeParse(bytes(text)), FORMAT(pointer), pointer);
  }
});

test("a blank bank_net is the audit stop BANK_UNKNOWN and a blank credited is HISTORY, not FORMAT", () => {
  const unknownBank = edit((l) => void (l[AT.inv] = "INV1,2026-12-10,10,true,0,0,"));
  const a = safeParse(bytes(unknownBank));
  assert.equal(a.error, undefined);
  assert.equal(a.invoice!.bank_net, null);
  assert.deepEqual(plain(solve(a.invoice!)), { stop: "BANK_UNKNOWN" });
  // Through the real audit tools, not only the pure policy function.
  const audited = investigate(a.invoice!, "adaptive");
  assert.deepEqual(audited.projection, { stop: "BANK_UNKNOWN" });
  assert.equal(audited.proposed, 0);

  const unknownCredit = edit((l) => void (l[AT.inv] = "INV1,2026-12-10,10,true,,0,95000"));
  const b = safeParse(bytes(unknownCredit));
  assert.equal(b.invoice!.credited, null);
  assert.deepEqual(plain(solve(b.invoice!)), { stop: "HISTORY" });
  assert.deepEqual(investigate(b.invoice!, "adaptive").projection, { stop: "HISTORY" });
  const unknownPaid = edit((l) => void (l[AT.inv] = "INV1,2026-12-10,10,true,0,,95000"));
  assert.deepEqual(plain(solve(safeParse(bytes(unknownPaid)).invoice!)), { stop: "HISTORY" });
  // A zero is a verified none, never the same as blank.
  assert.equal((plain(solve(safeParse(bytes(sheet(base()))).invoice!)) as any).action, "REVIEW");
});

test("numbers must be plain JSON integers and part only true or false", () => {
  const amount = (v: string) => edit((l) => void (l[AT.claim0] = `L1,A,${v},`));
  for (const v of ["50000.0", "5e4", "5E+04", '"50,000"', "+50000", " 50000", "50000 ", "050000", "007", "00", "-007", "0x10", "50_000", "٥٠٠٠٠", "５００００", "₹50000", "NaN", "null", "true", "=50000", "50000-", "--5", "-"])
    assert.deepEqual(safeParse(bytes(amount(v))), FORMAT("/claims/0/amount"), v);
  // Leading zeros follow the JSON loader, which rejects them as a syntax error.
  const json = JSON.stringify(base());
  assert.equal(safeParse(bytes(json.replace('"amount":50000', '"amount":050000'))).error, "FORMAT");
  assert.equal(safeParse(bytes(json.replace('"rate":10', '"rate":007'))).error, "FORMAT");
  // A negative integer is well-formed. The schema, not the converter, rejects it, at the same pointer.
  assert.deepEqual(safeParse(bytes(amount("-5"))), FORMAT("/claims/0/amount"));
  assert.deepEqual(safeParse(bytes(json.replace('"amount":50000', '"amount":-5'))), FORMAT("/claims/0/amount"));
  // An integer too large for the schema is the schema's call too.
  const huge = "9".repeat(30);
  assert.deepEqual(safeParse(bytes(amount(huge))), safeParse(bytes(json.replace('"amount":50000', '"amount":' + huge))));
  assert.deepEqual(safeParse(bytes(amount(huge))), FORMAT("/claims/0/amount"));
  for (const [pointer, text] of [
    ["/rate", edit((l) => void (l[AT.inv] = "INV1,2026-12-10,10.0,true,0,0,95000"))],
    ["/credited", edit((l) => void (l[AT.inv] = "INV1,2026-12-10,10,true,0.0,0,95000"))],
    ["/paid", edit((l) => void (l[AT.inv] = "INV1,2026-12-10,10,true,0,1e0,95000"))],
    ["/bank_net", edit((l) => void (l[AT.inv] = 'INV1,2026-12-10,10,true,0,0,"95,000"'))],
    ["/proofs/3/pending", edit((l) => void (l[AT.proof0 + 3] = "D,2026-12-01,2026-12-05,25000,0,15000.00"))],
    ["/proofs/1/reversed", edit((l) => void (l[AT.proof0 + 1] = "B,2026-12-01,2026-12-05,30000,+30000,0"))],
  ] as const)
    assert.deepEqual(safeParse(bytes(text)), FORMAT(pointer), pointer);

  const part = (v: string) => edit((l) => void (l[AT.inv] = `INV1,2026-12-10,10,${v},0,0,95000`));
  for (const [v, want] of [["true", true], ["TRUE", true], ["false", false], ["FALSE", false]] as const)
    assert.equal(safeParse(bytes(part(v))).invoice!.part, want, v);
  for (const v of ["True", "False", "tRUE", "yes", "no", "Y", "1", "0", " true", "true ", "WAHR", "null"])
    assert.deepEqual(safeParse(bytes(part(v))), FORMAT("/part"), v);
});

test("dates stay text: an Excel-reformatted date is FORMAT at that field", () => {
  const cutoff = (v: string) => edit((l) => void (l[AT.inv] = `INV1,${v},10,true,0,0,95000`));
  for (const v of ["10-12-2026", "12/10/2026", "10/12/2026", "10-Dec-26", "2026-12-10 00:00", "2026-12-10T00:00:00", "46366", "2026-12-1", "2026-02-30", " 2026-12-10", "0000-01-01"])
    assert.deepEqual(safeParse(bytes(cutoff(v))), FORMAT("/cutoff"), v);
  for (const [pointer, row, text] of [
    ["/proofs/0/assigned", AT.proof0, "A,01-12-2026,2026-12-05,50000,0,0"],
    ["/proofs/2/received", AT.proof0 + 2, "C,2026-12-07,05/12/2026,20000,0,0"],
  ] as const)
    assert.deepEqual(safeParse(bytes(edit((l) => void (l[row] = text)))), FORMAT(pointer), pointer);
  assert.equal(safeParse(bytes(cutoff("2028-02-29"))).invoice!.cutoff, "2028-02-29");
});

test("quoting follows RFC 4180, and a malformed cell is FORMAT at its own pointer", () => {
  const note = (cell: string) => edit((l) => void (l[AT.claim0 + 1] = "L2,B,30000," + cell));
  for (const [cell, want] of [
    ['"a,b"', "a,b"],
    ['"say ""hi"""', 'say "hi"'],
    ['""""', '"'],
    ['"line 1\nline 2"', "line 1\nline 2"],
    ['"line 1\r\nline 2"', "line 1\r\nline 2"],
    ['"cr\ronly"', "cr\ronly"],
    ['" padded "', " padded "],
    [" padded ", " padded "],
    ['""', ""],
    ["plain", "plain"],
    ["[claims]", "[claims]"],
  ] as const)
    assert.equal(safeParse(bytes(note(cell))).invoice!.claims[1].note, want, cell);
  for (const cell of ['"unclosed', '"closed" then text', 'say "hi"', 'x"', "bare\rreturn", '"a"b"c"'])
    assert.deepEqual(safeParse(bytes(note(cell))), FORMAT("/claims/1/note"), cell);
  // A bare carriage return is not a line ending.
  assert.ok("error" in csvToJson(bytes(sheet(base(), { eol: "\r" }))));
  // Malformed quoting elsewhere is reported where it sits.
  assert.deepEqual(safeParse(bytes(edit((l) => void (l[AT.inv] = 'INV1,2026-12-10,"10"x,true,0,0,95000')))), FORMAT("/rate"));
  assert.deepEqual(safeParse(bytes(edit((l) => void (l[AT.proof0] = 'A",2026-12-01,2026-12-05,50000,0,0')))), FORMAT("/proofs/0/ref"));
});

test("a note with commas, quotes, CR/LF, a formula prefix and non-ASCII text round-trips unchanged", () => {
  const notes = [
    '=HYPERLINK("http://example.invalid","pay"), then "approve"\r\nline 2\nline 3; tab\there',
    "+SUM(1,2)",
    "-1+1",
    "@cmd|' /C calc'!A0",
    "=1+1",
    "\t=1+1",
    "ग्राहक ने ₹50,000 चुकाए — «déjà vu» 支払い済み 🙂",
    "﻿starts with a byte-order mark",
    "ends with a quote\"",
    "🙂".repeat(200),
    "x".repeat(200),
    "\u0000\u0001\u001f control",
    "null",
    "[proofs]",
  ];
  for (const text of notes) {
    const x = base();
    x.claims[2].note = text;
    const original = safeParse(bytes(JSON.stringify(x)));
    assert.equal(original.error, undefined, text);
    for (const csv of [toCsv(original.invoice) as string, sheet(x), sheet(x, { d: ";", bom: true, eol: "\r\n", pad: true }), sheet(x, { d: "\t" })]) {
      const back = safeParse(bytes(csv));
      assert.deepEqual(back, { invoice: original.invoice }, text);
      assert.equal(back.invoice!.claims[2].note, text);
      // Vendor text never moves a figure.
      assert.deepEqual(solve(back.invoice!), solve(safeParse(bytes(JSON.stringify(base()))).invoice!));
    }
  }
  // The schema's note limit is applied to the converted text exactly as to JSON.
  const long = base();
  long.claims[2].note = "x".repeat(201);
  assert.deepEqual(safeParse(bytes(sheet(long))), FORMAT("/claims/2/note"));
  assert.deepEqual(safeParse(bytes(JSON.stringify(long))), FORMAT("/claims/2/note"));
});

test("a formula prefix is only ever text: it is kept in a note and rejected in a number, token or date", () => {
  for (const prefix of ["=", "+", "-", "@"]) {
    const formula = prefix + "SUM(1,2)";
    const x = base();
    x.claims[0].note = formula;
    assert.equal(safeParse(bytes(sheet(x))).invoice!.claims[0].note, formula);
    const quoted = '"' + formula + '"';
    assert.deepEqual(safeParse(bytes(edit((l) => void (l[AT.claim0] = `L1,A,${quoted},`)))), FORMAT("/claims/0/amount"), formula);
    assert.deepEqual(safeParse(bytes(edit((l) => void (l[AT.claim0] = `L1,${quoted},50000,`)))), FORMAT("/claims/0/ref"), formula);
    assert.deepEqual(safeParse(bytes(edit((l) => void (l[AT.inv] = `INV1,${quoted},10,true,0,0,95000`)))), FORMAT("/cutoff"), formula);
  }
});

test("value mistakes report the pointer a JSON upload of the same document reports", () => {
  const mistakes: [string, (x: any) => void][] = [
    ["rate 0", (x) => void (x.rate = 0)],
    ["rate 31", (x) => void (x.rate = 31)],
    ["rate -1", (x) => void (x.rate = -1)],
    ["amount 0", (x) => void (x.claims[1].amount = 0)],
    ["amount over the cap", (x) => void (x.claims[1].amount = 10 ** 9)],
    ["credited over the cap", (x) => void (x.credited = 10 ** 9)],
    ["paid negative", (x) => void (x.paid = -1)],
    ["bank_net over the cap", (x) => void (x.bank_net = 10 ** 9)],
    ["settled negative", (x) => void (x.proofs[3].settled = -1)],
    ["lower-case invoice", (x) => void (x.invoice = "inv1")],
    ["invoice with a space", (x) => void (x.invoice = "INV 1")],
    ["token too long", (x) => void (x.claims[4].ref = "R".repeat(17))],
    ["proof ref with a slash", (x) => void (x.proofs[2].ref = "A/B")],
    ["impossible date", (x) => void (x.proofs[1].received = "2026-02-30")],
    ["year zero", (x) => void (x.proofs[1].assigned = "0000-01-01")],
    ["note too long", (x) => void (x.claims[0].note = "🙂".repeat(201))],
    ["no claim rows", (x) => void (x.claims = [])],
    ["no proof rows", (x) => void (x.proofs = [])],
    ["null history", (x) => void (x.credited = x.paid = null)],
    ["null dates", (x) => void (x.proofs[0].assigned = x.proofs[0].received = null)],
    ["repeated line id", (x) => void (x.claims[1].id = x.claims[0].id)],
    ["repeated proof ref", (x) => void (x.proofs[1].ref = x.proofs[0].ref)],
  ];
  // Row counts are the schema's decision, whatever its cap is: never the converter's.
  for (const n of [6, 26, 60]) {
    const claim = (i: number) => ({ id: "L" + i, ref: "R" + i, amount: 100, note: "" });
    const proof = (i: number) => ({ ref: "R" + i, assigned: "2026-12-01", received: "2026-12-05", settled: 100, reversed: 0, pending: 0 });
    const rows = Array.from({ length: n }, (_v, i) => i);
    mistakes.push([n + " claims", (x) => void ((x.claims = rows.map(claim)), (x.proofs = rows.slice(0, 1).map(proof)), (x.bank_net = 100))]);
    mistakes.push([n + " proofs", (x) => void (x.proofs = rows.map(proof))]);
  }
  for (const [name, mutate] of mistakes) {
    const x = base();
    mutate(x);
    const viaJson = safeParse(bytes(JSON.stringify(x)));
    assert.deepEqual(safeParse(bytes(sheet(x))), viaJson, name);
    assert.deepEqual(safeParse(bytes(sheet(x, { d: ";", bom: true, eol: "\r\n", pad: true, upper: true }))), viaJson, name);
    if (!viaJson.error) assert.deepEqual(convert(sheet(x)), x, name);
  }
});

test("the byte limit applies to the uploaded CSV and is checked before conversion", () => {
  const csv = sheet(base());
  const fill = (n: number) => bytes(csv + "\n".repeat(n - Buffer.byteLength(csv)));
  // Trailing blank lines are not text, so only the size differs between these two files.
  assert.equal(fill(LIMIT).length, LIMIT);
  assert.deepEqual(safeParse(fill(LIMIT)).invoice, base());
  assert.deepEqual(safeParse(fill(LIMIT + 1)), FORMAT(""));
  assert.ok("json" in csvToJson(fill(LIMIT + 1)), "the converter itself has no size rule");
  // A broken file over the limit reports the size, not the conversion fault.
  const broken = edit((l) => dropColumn(l, AT.proofHead, AT.proof0 + 4, 5));
  assert.deepEqual(safeParse(bytes(broken)), FORMAT("/proofs/0/pending"));
  assert.deepEqual(safeParse(bytes(broken + "\n".repeat(LIMIT))), FORMAT(""));
  // The converted JSON goes through the unchanged loader, limit included.
  const many = edit((l) => void l.splice(AT.claim0, 5, ...Array.from({ length: 3000 }, () => "L,A,1,")));
  assert.ok(Buffer.byteLength(many) < LIMIT);
  assert.deepEqual(safeParse(bytes(many)), FORMAT(""));
});

test("CSV is detected only by a first cell of [invoice], and JSON uploads are untouched", () => {
  for (const yes of ["[invoice]", "[invoice]\n", "[invoice],,,\r\n", "[invoice];;", "[invoice]\t", "﻿[invoice]\n", "\n\r\n,,,\n;;\n[invoice]\n", '"[invoice]",,\n'])
    assert.equal(isCsv(bytes(yes)), true, JSON.stringify(yes));
  for (const no of ["", "{}", '{"invoice":"[invoice]"}', " [invoice]", "[invoice] ", "[invoices]", "[Invoice]", ",[invoice]", "x\n[invoice]", '"[invoice]', '"[invoice]"x', "[claims]\n[invoice]", "﻿﻿[invoice]"])
    assert.equal(isCsv(bytes(no)), false, JSON.stringify(no));
  for (const name of readdirSync("eval/cases")) assert.equal(isCsv(readFileSync("eval/cases/" + name)), false, name);
  // UTF-16, as Excel's "Unicode Text" writes, is not the template.
  const utf16 = Buffer.from("﻿" + sheet(base(), { d: "\t", eol: "\r\n" }), "utf16le");
  assert.deepEqual(safeParse(utf16), FORMAT(""));
  // Invalid UTF-8 inside a detected CSV has no single location.
  assert.deepEqual(safeParse(Buffer.concat([bytes(sheet(base())), Buffer.from([0xff])])), FORMAT(""));
  assert.deepEqual(csvToJson(Buffer.from([0xff, 0xfe, 0x00])), FORMAT(""));
});

test("csvToJson never throws and only ever returns JSON text or FORMAT with a pointer", () => {
  // Deterministic mutations of valid sheets: a fixed linear congruential generator.
  let seed = 20261216;
  const rnd = (n: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) % n;
  const junk = [",", ";", "\t", '"', "\r", "\n", "\r\n", "[", "]", "[claims]", "[proofs]", "[invoice]", " ", "-", "0", "=", "\u0000", "﻿", "é", "🙂"];
  const seeds = [sheet(base()), sheet(base(), { d: ";", bom: true, eol: "\r\n", pad: true, upper: true }), sheet(base(), { d: "\t" })];
  let accepted = 0,
    rejected = 0;
  for (let i = 0; i < 2000; i++) {
    let s = seeds[i % seeds.length];
    for (let k = rnd(4) + 1; k > 0; k--) {
      const at = rnd(s.length + 1);
      const how = rnd(3);
      s = how === 0 ? s.slice(0, at) + junk[rnd(junk.length)] + s.slice(at) : how === 1 ? s.slice(0, at) + s.slice(at + 1 + rnd(6)) : s.slice(0, at) + junk[rnd(junk.length)] + s.slice(at + 1);
    }
    const input = i % 7 === 0 ? Buffer.concat([bytes(s), Buffer.from([0xc3])]) : bytes(s);
    const r = csvToJson(input);
    if ("json" in r) {
      accepted++;
      const doc = JSON.parse(Buffer.from(r.json).toString("utf8"));
      assert.deepEqual(Object.keys(doc), Object.keys(base()));
    } else {
      rejected++;
      assert.deepEqual(Object.keys(r), ["error", "pointer"]);
      assert.equal(r.error, "FORMAT");
      assert.match(r.pointer, /^(\/[^/]*)*$/);
    }
    const whole = safeParse(input);
    assert.ok(whole.invoice || whole.error === "FORMAT");
  }
  assert.ok(accepted > 0 && rejected > 0, `${accepted} accepted, ${rejected} rejected`);
});

test("eval/csv holds the template and three bundled cases, in step with their JSON", () => {
  const gold = JSON.parse(readFileSync("eval/expected.json", "utf8"));
  for (const name of ["01-clean", "02-mixed", "03-duplicate-with-credit"]) {
    const json = readFileSync(`eval/cases/${name}.json`);
    const csv = readFileSync(`eval/csv/${name}.csv`);
    assert.equal(csv.toString("utf8").replaceAll("\r\n", "\n"), render(json), name);
    const loaded = safeLoad(`eval/csv/${name}.csv`);
    assert.deepEqual(loaded, safeParse(json), name);
    assert.deepEqual(plain(solve(loaded.invoice!)), gold[name + ".json"], name);
  }
  const template = safeLoad("eval/csv/template.csv");
  assert.equal(template.error, undefined);
  assert.equal(template.invoice!.claims.length, 1);
  assert.equal(template.invoice!.proofs.length, 1);
  const text = readFileSync("eval/csv/template.csv", "utf8");
  for (const [name, cols] of Object.entries(TEMPLATE)) assert.ok(text.replaceAll("\r\n", "\n").includes(`[${name}]\n${cols.join(",")}\n`), name);
  // The README shows the same header rows the converter enforces.
  const readme = readFileSync("eval/csv/README.md", "utf8");
  for (const [name, cols] of Object.entries(TEMPLATE)) assert.ok(readme.replaceAll("\r\n", "\n").includes(`[${name}]\n${cols.join(",")}\n`), name);
  // The renderer refuses a case the product intake rejects.
  for (const bad of ["32-invalid-rate", "33-bad-date", "34-negative"]) assert.throws(() => render(readFileSync(`eval/cases/${bad}.json`)), /Not rendered: FORMAT/, bad);
  assert.throws(() => toCsv({ ...base(), claims: [{ id: "L1", ref: "A", amount: 1, note: "\ud800" }] }), /UTF-8/);
  const _typed: Invoice = template.invoice!;
  void _typed;
});

test("a CSV cannot nest: the converted text is always three levels deep, whatever the cells hold", () => {
  // The loader rejects JSON nested past MAX_DEPTH. The converter writes one fixed shape,
  // object → array → object, and every cell is a JSON string, number, boolean or null.
  const text = (csv: string) => {
    const r = csvToJson(bytes(csv));
    assert.ok("json" in r);
    return Buffer.from(r.json).toString("utf8");
  };
  for (const name of readdirSync("eval/cases")) {
    const original = safeLoad("eval/cases/" + name);
    if (!original.error) assert.equal(depth(text(toCsv(original.invoice))), 3, name);
  }
  assert.ok(MAX_DEPTH >= 3);
  // Brackets, quotes and backslashes in a note stay inside one JSON string.
  for (const note of ["[".repeat(200), "{".repeat(200), '[{"'.repeat(66), '\\"[{'.repeat(50), '"}]'.repeat(66), "\\".repeat(199) + "[", '{"a":'.repeat(40)]) {
    const x = base();
    x.claims[0].note = note;
    const converted = text(sheet(x));
    assert.equal(depth(converted), 3, note.slice(0, 12));
    assert.deepEqual(JSON.parse(converted), x);
    const viaJson = safeParse(bytes(JSON.stringify(x)));
    assert.equal(viaJson.error, undefined);
    assert.deepEqual(safeParse(bytes(sheet(x))), viaJson, note.slice(0, 12));
    assert.deepEqual(safeParse(bytes(sheet(x, { d: ";", bom: true, eol: "\r\n", pad: true }))), viaJson);
  }
  // Deep brackets in any other cell are just a bad token, number or date at that field.
  const deep = "[".repeat(40) + "]".repeat(40);
  for (const [pointer, row, cells] of [
    ["/invoice", AT.inv, `${deep},2026-12-10,10,true,0,0,95000`],
    ["/cutoff", AT.inv, `INV1,${deep},10,true,0,0,95000`],
    ["/rate", AT.inv, `INV1,2026-12-10,${deep},true,0,0,95000`],
    ["/claims/0/ref", AT.claim0, `L1,${deep},50000,`],
    ["/proofs/0/assigned", AT.proof0, `A,${deep},2026-12-05,50000,0,0`],
    ["/proofs/0/settled", AT.proof0, `A,2026-12-01,2026-12-05,${deep},0,0`],
  ] as const)
    assert.deepEqual(safeParse(bytes(edit((l) => void (l[row] = cells)))), FORMAT(pointer), pointer);
  // Deeply nested JSON is not the template, and stays FORMAT with no location, as before.
  for (const nested of ["[".repeat(6000) + "]".repeat(6000), '{"a":'.repeat(33) + "1" + "}".repeat(33), "[".repeat(33) + "]".repeat(33)]) {
    assert.equal(isCsv(bytes(nested)), false);
    assert.deepEqual(safeParse(bytes(nested)), FORMAT(""));
  }
  // Brackets after the marker are stray text in the template, never structure.
  assert.deepEqual(safeParse(bytes("[invoice]\n" + "[".repeat(6000) + "]".repeat(6000))), FORMAT("/invoice"));
  assert.deepEqual(safeParse(bytes(sheet(base()) + "[".repeat(6000) + "\n")), FORMAT("/proofs/5/assigned"));
});

test("the red-team malformed inputs are never taken for CSV, so they keep the JSON path and its pointers", () => {
  const dir = "qa/redteam/malformed";
  const names = readdirSync(dir);
  assert.ok(names.length >= 90, String(names.length));
  for (const name of names) {
    const raw = readFileSync(join(dir, name));
    assert.equal(isCsv(raw), false, name);
    const r = safeParse(raw);
    assert.ok(r.invoice || (r.error === "FORMAT" && typeof r.pointer === "string"), name);
  }
  // Spot checks of pointers the red-team recorded, through receive().
  const at = (name: string) => safeParse(readFileSync(join(dir, name + ".json")));
  assert.deepEqual(at("01-lowercase-ref"), FORMAT("/claims/0/ref"));
  assert.deepEqual(at("03d-rate-10.0"), FORMAT("/rate"));
  assert.deepEqual(at("06c-missing-pending"), FORMAT("/proofs/0/pending"));
  assert.deepEqual(at("13b-dup-nested-key").error, "FORMAT");
  assert.deepEqual(at("14c-deep-top"), FORMAT(""));
  assert.deepEqual(at("16f-dd-mm-yyyy"), FORMAT("/cutoff"));
  assert.deepEqual(at("12b-32769"), FORMAT(""));
  assert.equal(at("00-base-valid").error, undefined);
  assert.equal(at("07-utf8-bom").error, undefined);
  for (const name of readdirSync("qa/redteam/cases")) assert.equal(isCsv(readFileSync(join("qa/redteam/cases", name))), false, name);
});
