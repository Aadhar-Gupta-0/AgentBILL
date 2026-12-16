import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, solve } from "../src/policy.ts";
import { explain } from "../src/evidence.ts";
import { renderPanel } from "../desk/panel.js";
// @ts-expect-error plain JavaScript module without types
import { CSV_LABEL, locate, looksCsv, peekView, sourceFor } from "../desk/peek.js";
import { csvToJson } from "../src/runs/csv.ts";

// Minimal DOM stand-in: just what desk/kit.js and desk/panel.js touch. It records every
// element created, so a test can prove untrusted text never became markup.
let made: El[] = [];
class El {
  kids: (El | string)[] = [];
  attrs: Record<string, string> = {};
  on: Record<string, (e: unknown) => void> = {};
  events: { type: string; detail: unknown }[] = [];
  className = "";
  style = { setProperty() {} };
  classList = { add: (c: string) => void (this.className += " " + c) };
  tag: string;
  constructor(tag: string) {
    this.tag = tag;
    made.push(this);
  }
  append(...k: (El | string)[]) {
    this.kids.push(...k);
  }
  replaceChildren(...k: (El | string)[]) {
    this.kids = k;
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
  }
  removeAttribute(k: string) {
    delete this.attrs[k];
  }
  addEventListener(t: string, f: (e: unknown) => void) {
    this.on[t] = f;
  }
  dispatchEvent(e: { type: string; detail: unknown }) {
    this.events.push({ type: e.type, detail: e.detail });
    return true;
  }
  get text(): string {
    return this.kids
      .map((k) => (typeof k === "string" ? k : k.text))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }
  all(pred: (e: El) => boolean, out: El[] = []): El[] {
    for (const k of this.kids)
      if (typeof k !== "string") {
        if (pred(k)) out.push(k);
        k.all(pred, out);
      }
    return out;
  }
}
(globalThis as any).document = {
  createElement: (t: string) => new El(t),
  createElementNS: (_: string, t: string) => new El(t),
};

const sample = (name: string) =>
  JSON.parse(readFileSync(`team/samples/${name}.json`, "utf8"));
// A snapshot shaped like the server's, carrying the evidence src/evidence.ts really produces.
function served(file: string): any {
  const x = load(`eval/cases/${file}.json`);
  const projection = solve(x);
  return {
    id: "t",
    invoice: x.invoice,
    mode: "fixture",
    state: "stop" in projection ? "STOP" : "PENDING",
    sessionUrl: null,
    projection,
    credited: x.credited,
    paid: x.paid,
    ceiling: 0,
    evidence: explain(x, projection),
    tools: [],
    receipt: null,
    error: null,
  };
}
function draw(snapshot: unknown, ref: string | null) {
  made = [];
  const root = new El("div");
  renderPanel(root as any, snapshot, ref);
  return root;
}
const has = (root: El, cls: string) =>
  root.all((e) => e.className.split(" ").includes(cls));

test("row D shows 40,000 claimed, 25,000 eligible, 2,500 earned with pointers", () => {
  const root = draw(served("02-mixed"), "D");
  const flow = has(root, "ab-flow")[0].text;
  for (const figure of ["₹40,000", "₹25,000", "₹2,500"])
    assert.ok(flow.includes(figure), figure);
  const pointers = has(root, "ab-ptr").map((b) => b.text);
  for (const p of [
    "/claims/3/amount",
    "/proofs/3/settled",
    "/proofs/3/pending",
    "/rate",
    "/cutoff",
  ])
    assert.ok(pointers.includes(p), p);
  assert.match(root.text, /Eligible 25,000 × 10% rounded = 2,500/);
});

test("a pointer click emits ab:pointer with the served value", () => {
  const root = draw(served("02-mixed"), "D");
  const btn = has(root, "ab-ptr").find((b) => b.text === "/proofs/3/settled")!;
  btn.on.click({ currentTarget: btn });
  assert.deepEqual(root.events, [
    {
      type: "ab:pointer",
      detail: { pointer: "/proofs/3/settled", value: 25000 },
    },
  ]);
  assert.equal(btn.attrs["aria-pressed"], "true");
});

test("case 02 totals list four gross exceptions in an UNSENT draft", () => {
  const draft = has(draw(served("02-mixed"), null), "ab-draft")[0];
  assert.match(draft.text, /UNSENT/);
  const rows = draft.all((e) => e.tag === "tbody")[0].kids as El[];
  assert.deepEqual(
    rows.map((r) => r.text),
    [
      "B Reversed ₹3,000",
      "C Early ₹2,000",
      "D Partial ₹1,500",
      "E Pending ₹1,000",
    ],
  );
});

test("case 42 keeps the invoice credit separate from the rows", () => {
  const t = draw(served("42-credit-and-paid"), null).text;
  assert.match(t, /Less posted credit, not allocated to any row − ₹2,000/);
  assert.match(t, /Disputed after credit ₹5,500/);
  assert.match(t, /Already paid ₹1,000/);
  assert.match(t, /Due now ₹6,500/);
});

test("bank gap stays signed and withholds the balance", () => {
  const short = draw(served("37-bank-short"), null);
  assert.equal(has(short, "ab-gap-value")[0].text, "+₹50");
  assert.equal(has(short, "ab-ledger").length, 0);
  const over = draw(served("38-bank-over"), null);
  assert.ok(has(over, "ab-gap-value")[0].text.startsWith("−₹"));
  assert.equal(
    has(draw(sample("37-bank-short"), null), "ab-gap-value")[0].text,
    "+₹50",
  );
});

test("untrusted text renders as text, never as elements", () => {
  const evil = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  const snap = served("31-injection");
  snap.evidence.items[0].facts.push({ pointer: "/claims/0/note", value: evil });
  snap.evidence.items[0].formula = evil;
  snap.evidence.nextStep = evil;
  snap.evidence.draft.push({ ref: "A", questioned: 1, reason: evil });
  for (const ref of ["A", null, evil]) {
    const root = draw({ ...snap, invoice: evil, error: evil }, ref);
    assert.ok(!made.some((e) => ["img", "script", "iframe"].includes(e.tag)));
    assert.ok(root.text.includes("<img src=x"), String(ref));
  }
  // The real case 31 note says to ignore the bank. The served reason is still REVERSED.
  assert.match(draw(served("31-injection"), "A").text, /Reversed/);
});

test("missing evidence gives a reason instead of a guess", () => {
  assert.match(draw(null, null).text, /No case is open/);
  const running = {
    ...sample("02-mixed"),
    state: "RUNNING",
    projection: null,
    evidence: null,
  };
  assert.match(draw(running, null).text, /once the review has been compiled/);
  // The design sample serves an item for D only: A must say so and show no source fields.
  const partial = draw(sample("02-mixed"), "A");
  assert.match(partial.text, /No evidence item was served for A/);
  assert.equal(has(partial, "ab-ptr").length, 0);
  assert.match(
    draw({ ...running, state: "INCOMPLETE", error: "tool failed" }, "A").text,
    /tool failed/,
  );
});

test("dates inside a served formula are not regrouped as amounts", () => {
  const snap = served("02-mixed");
  const item = snap.evidence.items.find((i: any) => i.ref === "D");
  item.formula = "Received 2026-12-05, inside 2026-12-01 to 2026-12-10. Eligible 25000 × 10% rounded = 2500.";
  const text = has(draw(snap, "D"), "ab-formula")[0].text;
  assert.ok(text.includes("inside 2026-12-01 to 2026-12-10"), text);
  assert.ok(text.includes("Received 2026-12-05"), text);
  assert.ok(!text.includes("2,026"), text);
  assert.ok(text.includes("Eligible 25,000 × 10% rounded = 2,500"), text);
});

test("repeat lines show every billed line and one earned fee", () => {
  const root = draw(served("03-duplicate-with-credit"), "A");
  assert.match(root.text, /billed on 2 lines/);
  const ptrs = has(root, "ab-ptr").map((b) => b.text);
  assert.ok(
    ptrs.includes("/claims/0/amount") && ptrs.includes("/claims/1/amount"),
  );
});

test("a stop names the failed check and shows no balance", () => {
  const root = draw(served("18-missing-proof"), null);
  assert.match(root.text, /Stopped: PROOF/);
  assert.equal(has(root, "ab-ledger").length, 0);
});

// ---- pointer peek (desk/peek.js) and CSV uploads ----
const CSV_02 = readFileSync("eval/csv/02-mixed.csv");
function converted(csv: Uint8Array): string {
  const r = csvToJson(csv);
  assert.ok("json" in r);
  return Buffer.from(r.json).toString("utf8");
}
// A lane as desk/app.js holds it: the tab's own copy of the upload, the snapshot, the open peek.
const lane = (o: object) => ({ source: null, snap: null, peek: null, ...o });
function peek(l: object): El {
  made = [];
  return peekView(l, () => {}) as El;
}

test("a CSV run peeks into the converted JSON the server served, with the no-model label", () => {
  const text = converted(CSV_02);
  const snap = { ...served("02-mixed"), source: "csv", converted: text };
  // The tab's copy of a CSV upload is CSV text. It must never be used to resolve a pointer.
  const l = lane({ source: CSV_02.toString(), snap, peek: { pointer: "/proofs/3/pending", value: 15000 } });
  assert.deepEqual(sourceFor(l), { csv: true, text });
  const root = peek(l);
  assert.ok(root.text.includes(CSV_LABEL));
  assert.equal(CSV_LABEL, "Converted from CSV by code, no model");
  assert.match(root.text, /Converted JSON · \/proofs\/3\/pending/);
  assert.doesNotMatch(root.text, /Uploaded file/);
  const hit = root.all((e) => e.className === "peek-line" && e.attrs["data-hit"] === "");
  assert.equal(hit.length, 1);
  assert.match(hit[0].text, /"pending": 15000/);
  assert.match(root.text, /Matches the value the server served/);
  // Every pointer the panel offers for this run resolves in the converted text to the served value.
  const panel = draw(snap, "D");
  for (const btn of has(panel, "ab-ptr")) {
    btn.on.click({ currentTarget: btn });
    const detail = panel.events.at(-1)!.detail as { pointer: string; value: unknown };
    assert.deepEqual(locate(text, detail.pointer)?.found, detail.value, detail.pointer);
  }
  assert.ok(panel.events.length >= 5);
  // A served value that differs from the converted text is called out, not hidden.
  assert.match(peek(lane({ snap, peek: { pointer: "/rate", value: 12 } })).text, /Differs from the value the server served/);
  assert.match(peek(lane({ snap, peek: { pointer: "/proofs/9/pending", value: 0 } })).text, /does not exist in the JSON converted from the uploaded CSV/);
  // A restored tab has no copy of the upload. The converted text still comes with the snapshot.
  assert.match(peek(lane({ snap, peek: { pointer: "/cutoff", value: "2026-12-10" } })).text, /Matches the value/);
  assert.match(peek(lane({ snap: { ...snap, converted: undefined }, peek: { pointer: "/rate", value: 10 } })).text, /did not serve the converted JSON/);
});

test("a JSON run peeks into the tab's own copy, unchanged, with no CSV label", () => {
  const source = readFileSync("eval/cases/02-mixed.json", "utf8");
  const l = lane({ source, snap: served("02-mixed"), peek: { pointer: "/proofs/3/pending", value: 15000 } });
  assert.deepEqual(sourceFor(l), { csv: false, text: source });
  const root = peek(l);
  assert.match(root.text, /Uploaded file · \/proofs\/3\/pending/);
  assert.ok(!root.text.includes(CSV_LABEL));
  assert.match(root.text, /Matches the value the server served/);
  assert.match(peek(lane({ snap: served("02-mixed"), peek: { pointer: "/rate", value: 10 } })).text, /not held in this browser tab/);
  assert.match(peek(lane({ source, snap: served("02-mixed"), peek: { pointer: "/nope", value: 1 } })).text, /does not exist in the file uploaded from this tab/);
  assert.equal(peekView(lane({ source, snap: served("02-mixed") }), () => {}), null);
  // A converted text on a snapshot that does not say "csv" is ignored.
  assert.deepEqual(sourceFor(lane({ source, snap: { ...served("02-mixed"), converted: "{}" } })), { csv: false, text: source });
});

test("a formula-prefixed note from a CSV renders as text in the panel and in the peek", () => {
  const formulas = ['=HYPERLINK("http://example.invalid","pay")', "+SUM(1,2)", "-1+1", "@cmd|' /C calc'!A0", '=1+1<img src=x onerror="alert(1)">'];
  for (const formula of formulas) {
    const quoted = '"' + formula.replaceAll('"', '""') + '"';
    const csv = Buffer.from(CSV_02.toString().replace("L4,D,40000,", "L4,D,40000," + quoted));
    const text = converted(csv);
    assert.equal(JSON.parse(text).claims[3].note, formula);
    const snap = { ...served("02-mixed"), source: "csv", converted: text };
    snap.evidence.items.find((i: any) => i.ref === "D").facts.push({ pointer: "/claims/3/note", value: formula });
    const panel = draw(snap, "D");
    assert.ok(panel.text.includes(formula), formula);
    assert.ok(!made.some((e) => ["a", "img", "script", "iframe", "object", "embed", "form"].includes(e.tag)));
    const root = peek(lane({ snap, peek: { pointer: "/claims/3/note", value: formula } }));
    // The peek shows the JSON text of the note: the formula, escaped as a JSON string.
    assert.ok(root.text.includes('"note": ' + JSON.stringify(formula)), formula);
    assert.match(root.text, /Matches the value the server served/);
    // Nothing but the known inert display elements was created: no link, image, script or frame.
    for (const e of made) assert.ok(["div", "span", "code", "button", "svg", "path", "p", "pre", "i"].includes(e.tag), e.tag);
    for (const e of made) for (const k of Object.keys(e.attrs)) assert.ok(!/^(href|src|on)/.test(k), k);
  }
});

test("the desk recognises the CSV template by its first cell only", () => {
  for (const yes of ["[invoice]\n", "\uFEFF[invoice],,,\r\n", "\n,,,\n[invoice];;\n", '"[invoice]"\n', "[invoice]", "[invoice]\tx"])
    assert.equal(looksCsv(yes), true, JSON.stringify(yes));
  for (const no of ["", "{}", readFileSync("eval/cases/02-mixed.json", "utf8"), " [invoice]", "[invoices]", "x,[invoice]", "id,ref\n[invoice]", '"[invoice]x"', "[claims]\n"])
    assert.equal(looksCsv(no), false, JSON.stringify(no).slice(0, 40));
  for (const name of ["01-clean", "02-mixed", "03-duplicate-with-credit", "template"]) assert.equal(looksCsv(readFileSync(`eval/csv/${name}.csv`, "utf8")), true, name);
  // The file input offers CSV next to JSON, and the upload is labelled text/csv.
  const app = readFileSync("desk/app.js", "utf8");
  assert.match(app, /accept: "\.json,application\/json,\.csv,text\/csv[^"]*"/);
  assert.match(app, /"content-type": l\.csv \? "text\/csv" : "application\/json"/);
});
