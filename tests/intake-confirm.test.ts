// confirm(): the only way out of the intake stage (src/intake/draft.ts). Offline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assess, confirm, encode, type Draft } from "../src/intake/draft.ts";
import { safeParse } from "../src/runs/intake.ts";
import { renderStatement } from "../qa/docs/render.ts";
import { behave, type Mode } from "./intake-provider.ts";

const truth = safeParse(readFileSync("eval/cases/02-mixed.json")).invoice!;
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));
const text = renderStatement(truth, "letter");
const drafted = (mode: Mode = "correct", body = text, omitted: string[] = []): Draft =>
  assess({ name: "statement.txt", bytes: Buffer.from(body), kind: "text", text: body }, { ...behave(mode, body), omitted });

test("a ready draft confirms to canonical bytes the product loader accepts", () => {
  const d = drafted();
  assert.equal(d.ready, true);
  const done = confirm(d);
  assert.ok(done.ok);
  assert.deepEqual(plain(safeParse(done.bytes).invoice), plain(truth));
  assert.deepEqual([done.edited, done.accepted, done.acceptedLeftover, done.acceptedOmitted], [[], [], [], []]);
  const json = Buffer.from(done.bytes).toString("utf8");
  assert.ok(json.endsWith("}\n"));
  assert.deepEqual(Object.keys(JSON.parse(json)), ["invoice", "cutoff", "rate", "part", "claims", "proofs", "credited", "paid", "bank_net"]);
  assert.deepEqual(Buffer.from(encode(JSON.parse(json))), Buffer.from(done.bytes), "encoding is stable");
  assert.equal(done.sha256.length, 64);
});

test("an ungrounded field blocks confirmation until a person corrects or accepts it", () => {
  const d = drafted("misread");
  const refused = confirm(d);
  assert.equal(refused.ok, false);
  assert.ok(!refused.ok && refused.error === "UNRESOLVED");
  assert.ok(!refused.ok && refused.unresolved.some((u) => u.pointer === "/claims/0/amount" && u.status === "ungrounded"));

  // The person types the figure from the document: recorded as edited, and the truth comes out.
  const fixed = confirm(d, [{ op: "set", pointer: "/claims/0/amount", value: truth.claims[0].amount }], { acceptNotices: true });
  assert.ok(fixed.ok);
  assert.deepEqual(fixed.edited, ["/claims/0/amount"]);
  assert.deepEqual(plain(fixed.invoice), plain(truth));
  assert.equal(fixed.acceptedLeftover.length, d.leftover.length);

  // Or accepts the agent's value as it is: recorded with the status it had.
  const accepted = confirm(d, [], { acceptUnverified: ["/claims/0/amount"], acceptNotices: true });
  assert.ok(accepted.ok);
  assert.deepEqual(accepted.accepted, [{ pointer: "/claims/0/amount", status: "ungrounded", value: plain(d.candidate).claims[0].amount }]);
  // Accepting some other field does not help.
  assert.equal(confirm(d, [], { acceptUnverified: ["/claims/1/amount"], acceptNotices: true }).ok, false);
  // Blanket acceptance covers fields and leftovers and says which.
  const all = confirm(d, [], { acceptUnverified: true });
  assert.ok(all.ok && all.accepted.length === 1 && all.acceptedLeftover.length === d.leftover.length);
});

test("leftover figures and omitted rows need their own acceptance", () => {
  const d = drafted("drop-row");
  assert.ok(d.fields.every((f) => f.status === "grounded") && d.leftover.length > 0);
  const refused = confirm(d);
  assert.ok(!refused.ok && refused.error === "UNRESOLVED" && refused.leftover === d.leftover.length && refused.unresolved.length === 0);
  // The person adds the missing row back and has looked at the leftover list.
  const last = truth.claims.at(-1)!;
  const done = confirm(d, [{ op: "set", pointer: "/claims/-", value: last }], { acceptNotices: true });
  assert.ok(done.ok);
  assert.deepEqual(plain(done.invoice), plain(truth));
  assert.deepEqual(done.edited, ["id", "ref", "amount", "note"].map((k) => `/claims/${truth.claims.length - 1}/${k}`));

  const omitted = drafted("correct", text, ["line six was illegible"]);
  const blocked = confirm(omitted);
  assert.ok(!blocked.ok && blocked.omitted === 1);
  const seen = confirm(omitted, [], { acceptNotices: true });
  assert.ok(seen.ok);
  assert.deepEqual(seen.acceptedOmitted, ["line six was illegible"]);
});

test("removing a row keeps each remaining field's own status", () => {
  const d = drafted("misread"); // /claims/0/amount is the ungrounded one
  const second = confirm(d, [{ op: "remove", pointer: "/claims/1" }], { acceptNotices: true });
  assert.ok(!second.ok && second.unresolved.length === 1 && second.unresolved[0].pointer === "/claims/0/amount");
  const first = confirm(d, [{ op: "remove", pointer: "/claims/0" }], { acceptNotices: true });
  assert.ok(first.ok, "the bad row is gone; the rows that moved up were grounded and stay so");
  assert.deepEqual(first.edited, []);
  assert.equal(first.invoice.claims.length, truth.claims.length - 1);
  assert.equal(first.invoice.claims[0].id, truth.claims[1].id);
});

test("nothing a person types gets past the product loader", () => {
  const d = drafted();
  for (const [edit, pointer] of [
    [{ op: "set", pointer: "/claims/0/amount", value: 50000.5 }, "/claims/0/amount"],
    [{ op: "set", pointer: "/claims/0/amount", value: "50,000" }, "/claims/0/amount"],
    [{ op: "set", pointer: "/cutoff", value: "10/12/2026" }, "/cutoff"],
    [{ op: "set", pointer: "/rate", value: 31 }, "/rate"],
    [{ op: "set", pointer: "/total", value: 1 }, "/total"],
    [{ op: "remove", pointer: "/paid" }, "/paid"],
    [{ op: "set", pointer: "/claims/0", value: { id: "L1" } }, "/claims/0/ref"],
  ] as const) {
    const r = confirm(d, [edit as any], { acceptUnverified: true });
    assert.ok(!r.ok && r.error === "FORMAT", JSON.stringify(edit));
    assert.equal(!r.ok && r.pointer, pointer, JSON.stringify(edit));
  }
  const dupe = confirm(d, [{ op: "set", pointer: "/claims/1/id", value: truth.claims[0].id }]);
  assert.ok(dupe.ok, "a repeated line id is valid JSON input: the audit's KEYS gate deals with it");
});

test("edits that cannot be applied are refused, and the draft is never changed", () => {
  const d = drafted();
  const before = JSON.stringify(d);
  for (const edit of [
    { op: "set", pointer: "claims/0/amount", value: 1 },
    { op: "set", pointer: "/claims/9/amount", value: 1 },
    { op: "set", pointer: "/claims/7", value: {} },
    { op: "remove", pointer: "/claims/9" },
    { op: "remove", pointer: "" },
    { op: "set", pointer: "/invoice/x", value: 1 },
    { op: "set", pointer: "/__proto__", value: { polluted: true } },
    { op: "set", pointer: "/rate", value: undefined },
  ] as const) {
    const r = confirm(d, [edit as any]);
    assert.ok(!r.ok && r.error === "EDIT", JSON.stringify(edit));
  }
  assert.equal(({} as any).polluted, undefined);
  confirm(d, [{ op: "set", pointer: "/rate", value: 3 }, { op: "remove", pointer: "/claims/0" }], { acceptUnverified: true });
  assert.equal(JSON.stringify(d), before);
});

test("image drafts are unverified field by field and need explicit acceptance; no draft, no bytes", () => {
  const sub = behave("correct", text);
  const image = assess({ name: "scan.png", bytes: Buffer.from([1, 2, 3]), kind: "image", text: null }, { ...sub, omitted: [] });
  assert.equal(image.ready, false);
  assert.ok(image.fields.length > 20 && image.fields.every((f) => f.status === "unverified"));
  assert.equal(confirm(image).ok, false);
  const done = confirm(image, [], { acceptUnverified: true });
  assert.ok(done.ok && done.accepted.length === image.fields.length && done.accepted.every((a) => a.status === "unverified"));

  const none: Draft = { ...image, status: "failed", candidate: null, fields: [], reasons: ["The agent ended without submitting a draft."] };
  const r = confirm(none, [], { acceptUnverified: true });
  assert.ok(!r.ok && r.error === "NO_DRAFT");
});

test("a session that did not finish cleanly is not ready even with a perfect draft", () => {
  const body = text;
  const d = assess({ name: "a.txt", bytes: Buffer.from(body), kind: "text", text: body }, { ...behave("correct", body), omitted: [] }, { turnStatus: "error" });
  assert.equal(d.ready, false);
  assert.match(d.reasons.join(" "), /ended error/);
  const r = confirm(d);
  assert.ok(!r.ok && r.error === "UNRESOLVED" && r.unfinished);
  const seen = confirm(d, [], { acceptNotices: true });
  assert.ok(seen.ok && seen.acceptedUnfinished === "error");
});
