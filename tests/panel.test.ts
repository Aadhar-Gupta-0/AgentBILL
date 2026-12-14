import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, solve } from "../src/policy.ts";
import { explain } from "../src/evidence.ts";
import { renderPanel } from "../desk/panel.js";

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
