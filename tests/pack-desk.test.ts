// The desk's dispute-pack section (desk/pack.js), rendered against a minimal DOM stand-in with
// pack views produced by the real PackJob. No browser, no runtime, no model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, solve } from "../src/policy.ts";
import { explain } from "../src/evidence.ts";
import { ALL_LINES } from "../src/pack.ts";
import { PackJob } from "../src/pack-job.ts";
import { eligible, RUN_ID } from "./pack-helpers.ts";
import { packSection, packable } from "../desk/pack.js";

class El {
  kids: (El | string)[] = [];
  attrs: Record<string, string> = {};
  on: Record<string, (e: unknown) => void> = {};
  className = "";
  style = { setProperty() {} };
  tag: string;
  constructor(tag: string) {
    this.tag = tag;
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
  addEventListener(t: string, f: (e: unknown) => void) {
    this.on[t] = f;
  }
  get text(): string {
    return this.kids.map((k) => (typeof k === "string" ? k : k.text)).join(" ").replace(/\s+/g, " ").trim();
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
const keyed = (root: El, k: string) => root.all((e) => e.attrs["data-k"] === k);
const cls = (root: El, c: string) => root.all((e) => e.className.split(" ").includes(c));

// A snapshot shaped like the server's for a finished run of this case.
function served(file: string, state?: string): any {
  const x = load(`eval/cases/${file}.json`);
  const projection = solve(x) as any;
  return {
    id: RUN_ID, invoice: x.invoice, mode: "fixture", sessionUrl: null, projection,
    state: state ?? (projection.stop ? "STOP" : projection.action === "REVIEW" ? "SUBMITTED" : projection.action),
    evidence: projection.stop ? null : explain(x, projection),
  };
}
// The lane object desk/app.js keeps. runId is null so the section's own polling never starts a request.
const lane = (snap: any) => ({ key: "a", runId: null as string | null, snap, pack: null });
const job = (file: string) => new PackJob(eligible(load(`eval/cases/${file}.json`)));

test("the pack button is offered only on a finished run that questions a fee", () => {
  const mixed = served("02-mixed");
  assert.equal(packable(mixed), true);
  const section = packSection(lane(mixed), () => {}) as unknown as El;
  assert.equal(section.attrs["data-pack"], "NONE");
  const [button] = keyed(section, "pack-start");
  assert.equal(button.text, "Prepare dispute pack");
  assert.match(section.text, /Nothing is sent and nothing is paid/);

  for (const [file, state] of [["01-clean", "SUBMITTED"], ["02-mixed", "PENDING"], ["02-mixed", "RUNNING"], ["02-mixed", "INCOMPLETE"], ["02-mixed", "STALE"], ["21-bank-gap", undefined]] as const) {
    const s = served(file, state);
    assert.equal(packable(s), false, `${file} ${s.state}`);
    assert.equal(packSection(lane(s), () => {}), null, `${file} ${s.state}`);
  }
  assert.equal(packSection(lane(null), () => {}), null);
});

test("the question prompt shows the agent's own question and options as text", () => {
  const j = job("02-mixed");
  j.read(RUN_ID);
  const hostile = 'Which lines? <img src=x onerror="alert(1)">';
  j.ask(hostile, [ALL_LINES, "Leave out B"]);
  const l = lane({ ...served("02-mixed"), pack: j.view() });
  const section = packSection(l, () => {}) as unknown as El;
  assert.equal(section.attrs["data-pack"], "QUESTION");
  assert.equal(cls(section, "pack-q-text")[0].text, hostile);
  assert.equal(section.all((e) => e.tag === "img").length, 0, "question text never becomes markup");
  assert.deepEqual([0, 1].map((i) => keyed(section, "pack-opt-" + i)[0].text), [ALL_LINES, "Leave out B"]);
  assert.equal(keyed(section, "pack-text")[0].attrs.maxlength, "500");
  assert.equal(keyed(section, "pack-start").length, 0, "no second pack while one is in flight");
  assert.equal(cls(section, "pack-letter").length, 0);
  j.end("FAILED", "test over");
});

test("a ready pack shows the served letter, rows and total, with copy and download", () => {
  const j = job("02-mixed");
  const refs = j.read(RUN_ID).exceptions.map((e) => e.ref);
  const q = j.ask("Which lines?", [ALL_LINES, ...refs.map((r) => "Leave out " + r)]);
  j.answer(q.id, "Leave out " + refs[0]);
  j.answered("Leave out " + refs[0]);
  j.submit({ lines: refs.slice(1), cover_note: "Please see the questioned references below.", tone: "neutral" });
  j.end("READY");
  const view = j.view();
  const l = lane({ ...served("02-mixed"), pack: view });
  l.runId = RUN_ID; // a finished pack is not polled, so the id is safe to set
  const section = packSection(l, () => {}) as unknown as El;
  assert.equal(section.attrs["data-pack"], "READY");
  assert.equal(cls(section, "pack-letter")[0].text, view.letter!.replace(/\s+/g, " ").trim());
  const grouped = (n: number) => "₹" + new Intl.NumberFormat("en-IN").format(n);
  assert.equal(cls(section, "pack-total")[0].text, "Total disputed " + grouped(view.total!));
  assert.equal(section.all((e) => e.tag === "tbody")[0].kids.length, view.rows!.length + 1);
  assert.match(cls(section, "pack-sum")[0].text, new RegExp("Left out at your request: " + refs[0]));
  assert.equal(keyed(section, "pack-download")[0].attrs.href, `/api/runs/${RUN_ID}/dispute-pack/letter`);
  assert.equal(keyed(section, "pack-copy")[0].text, "Copy letter");
  assert.equal(keyed(section, "pack-start")[0].text, "Prepare again");
  assert.match(section.text, /Scripted fixture wording, not model writing/);
});

test("a refused pack shows the refusal and no letter", () => {
  const j = job("02-mixed");
  j.read(RUN_ID);
  const q = j.ask("Which lines?", [ALL_LINES]);
  j.answer(q.id, ALL_LINES);
  j.answered(ALL_LINES);
  assert.throws(() => j.submit({ lines: ["B"], cover_note: "We dispute 999999 in total.", tone: "firm" }));
  j.end("REJECTED", "The agent's submission was refused by code.");
  const section = packSection(lane({ ...served("02-mixed"), pack: j.view() }), () => {}) as unknown as El;
  assert.equal(section.attrs["data-pack"], "REJECTED");
  assert.equal(cls(section, "pack-letter").length, 0);
  assert.match(section.text, /Code refused this pack, so no letter is shown/);
  assert.ok(cls(section, "pack-rej")[0].text.length > 0);
});
