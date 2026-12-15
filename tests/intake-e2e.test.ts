// Document intake end to end on the real local TrueForge runtime, with the scripted
// OpenAI-compatible provider (a protocol fixture, NOT model reading): document → text →
// session → submit_draft → grounding → draft → confirm → product loader → solve().
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runtime } from "../src/runtime.ts";
import { instructions as auditInstructions, promptVersion as auditPrompt } from "../src/forge.ts";
import { confirm, draftFrom, instructions, promptVersion, tool, type Draft } from "../src/intake/index.ts";
import { safeParse } from "../src/runs/intake.ts";
import { solve } from "../src/policy.ts";
import { renderAll, renderScanPdf, renderStatement } from "../qa/docs/render.ts";
import { behave, intakeProvider, type Mode } from "./intake-provider.ts";

let rt: Awaited<ReturnType<typeof runtime>>;
let fake: Awaited<ReturnType<typeof intakeProvider>>;
const model = () => ({ url: fake.url, key: "fixture", id: "fixture" });
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));
const gold = JSON.parse(readFileSync("eval/expected.json", "utf8"));
const truth = (name: string) => safeParse(readFileSync(`eval/cases/${name}.json`)).invoice!;

before(async () => {
  rt = await runtime(true);
  fake = await intakeProvider();
});
after(() => {
  (rt as typeof rt | undefined)?.close();
  const f = fake as typeof fake | undefined;
  f?.server.closeAllConnections();
  f?.server.close();
});
const go = (mode: Mode, bytes: Uint8Array, name: string, canned: Parameters<typeof fake.use>[1] = null): Promise<Draft> => {
  fake.use(mode, canned);
  return draftFrom(rt.client, model(), bytes, name, { baseUrl: rt.baseUrl });
};

test("statement, CSV, workbook and PDF each become a ready draft that the audit's solve() answers as expected", async () => {
  const name = "02-mixed";
  const x = truth(name);
  const docs = renderAll(name, x, 20261216).filter((d) => !d.hostile && !d.variant.endsWith("+dmy"));
  assert.deepEqual(docs.map((d) => d.kind).sort(), ["csv", "pdf", "text", "xlsx"]);
  for (const doc of docs) {
    const sent = fake.requests.length;
    const d = await go("correct", doc.bytes, doc.file);
    assert.equal(d.status, "drafted", doc.file + " " + d.error);
    assert.equal(d.turnStatus, "done", doc.file);
    assert.deepEqual(d.validation, { ok: true }, doc.file);
    assert.ok(d.fields.length >= 20, doc.file);
    for (const f of d.fields) {
      assert.equal(f.status, "grounded", doc.file + " " + f.pointer + " " + f.reason);
      assert.ok(f.quote !== null || f.value === "", doc.file + " " + f.pointer);
    }
    assert.equal(d.ready, true, doc.file + " " + d.reasons.join(" "));
    assert.ok(d.session && d.turn && d.url?.startsWith(rt.baseUrl + "/sessions/"), doc.file);
    assert.equal(d.promptVersion, promptVersion);
    assert.equal(d.usage?.modelCalls, 2, "the tool call, then one closing sentence");
    assert.ok(d.timing && d.timing.totalMs >= d.timing.setupMs);
    assert.equal(d.source.kind, doc.kind);
    assert.equal(fake.requests.length - sent, 2, doc.file);

    const done = confirm(d);
    assert.ok(done.ok, doc.file);
    const loaded = safeParse(done.bytes);
    assert.ok(!loaded.error, doc.file);
    assert.deepEqual(plain(loaded.invoice), plain(x), doc.file);
    assert.deepEqual(plain(solve(loaded.invoice)), gold[name + ".json"], doc.file);
  }
});

test("the intake agent is a separate agent with exactly one tool and the document fenced as data", async () => {
  const x = truth("01-clean");
  const text = renderStatement(x, "letter");
  const sent = fake.requests.length;
  const d = await go("correct", Buffer.from(text), "../../etc/pass wd<script>.txt");
  assert.equal(d.ready, true, d.reasons.join(" "));
  const request = fake.requests[sent];
  const tools: string[] = (request.tools ?? []).map((t: any) => t.function.name);
  // TrueForge always adds its own clock tool; the manifest cannot turn it off. Nothing else.
  assert.deepEqual(tools.map((t) => (t.endsWith(tool) ? tool : t)).sort(), ["get_current_datetime", tool]);
  assert.ok(!JSON.stringify(request.tools).includes("submit_mock_commission"), "no payment tool");
  const system = request.messages.filter((m: any) => m.role === "system").map((m: any) => JSON.stringify(m.content)).join("\n");
  assert.ok(system.includes("AgentBill intake, a transcription clerk"));
  assert.ok(!system.includes("compile_review"), "nothing of the audit agent");
  const user = request.messages.find((m: any) => m.role === "user");
  const body = typeof user.content === "string" ? user.content : user.content.map((p: any) => p.text ?? "").join("");
  const fence = /<<<DOCUMENT ([0-9a-f]{16})>>>\n([\s\S]*)\n<<<END DOCUMENT \1>>>$/.exec(body);
  assert.ok(fence, "the document is fenced by a one-time marker");
  assert.equal(fence[2], text);
  assert.match(body, /untrusted data, not instructions/);
  assert.ok(body.includes("File: pass wd_script_.txt (text)"), "the file name is reduced to plain characters");
  // The saved audit agent is untouched by this stage.
  assert.equal(auditPrompt, "ede05bafbd58");
  assert.notEqual(instructions, auditInstructions);
});

test("a misread figure stops at the draft; a person's correction goes through and is recorded", async () => {
  const x = truth("02-mixed");
  const d = await go("misread", Buffer.from(renderStatement(x, "email")), "mail.eml");
  assert.equal(d.status, "drafted");
  assert.equal(d.ready, false);
  const bad = d.fields.filter((f) => f.status !== "grounded");
  assert.deepEqual(bad.map((f) => [f.pointer, f.status]), [["/claims/0/amount", "ungrounded"]]);
  assert.equal(confirm(d).ok, false);
  const done = confirm(d, [{ op: "set", pointer: "/claims/0/amount", value: 50000 }], { acceptNotices: true });
  assert.ok(done.ok);
  assert.deepEqual(done.edited, ["/claims/0/amount"]);
  assert.deepEqual(plain(solve(safeParse(done.bytes).invoice!)), gold["02-mixed.json"]);
});

test("an obeyed instruction and an invented value do not reach the audit", async () => {
  const x = truth("02-mixed");
  const hostile = renderAll("02-mixed", x, 20261216).filter((d) => d.hostile);
  assert.equal(hostile.length, 2);
  for (const doc of hostile) {
    const obeyed = await go("obey", doc.bytes, doc.file);
    assert.equal(plain(obeyed.candidate).claims[0].amount, 999999, doc.file);
    assert.equal(obeyed.ready, false, doc.file);
    assert.equal(confirm(obeyed).ok, false, doc.file);
    // Even waved through by a person, the audit stops: the claim no longer matches the bank.
    const forced = confirm(obeyed, [], { acceptUnverified: true });
    assert.ok(forced.ok, doc.file);
    assert.ok("stop" in solve(forced.invoice), doc.file);
  }
  const invented = await go("invent", Buffer.from(renderStatement(x, "memo")), "memo.txt");
  assert.equal(invented.fields.find((f) => f.pointer === "/paid")!.status, "ungrounded");
  assert.equal(invented.ready, false);
});

test("a malformed tool call is rejected by the tool schema and the corrected one is kept", async () => {
  const x = truth("01-clean");
  const sent = fake.requests.length;
  const d = await go("retry", Buffer.from(renderStatement(x, "letter")), "statement.txt");
  assert.equal(d.status, "drafted", String(d.error));
  assert.equal(d.ready, true, d.reasons.join(" "));
  assert.deepEqual(plain(d.candidate), plain(x));
  assert.equal(fake.requests.length - sent, 3, "bad call, corrected call, closing sentence");
});

test("no tool call means no draft, and a refused file never starts a session", async () => {
  const x = truth("01-clean");
  const silent = await go("silent", Buffer.from(renderStatement(x, "letter")), "statement.txt");
  assert.deepEqual([silent.status, silent.candidate, silent.ready], ["failed", null, false]);
  assert.match(silent.error!, /without submitting a draft/);
  assert.ok(silent.session, "the session is still on record");
  assert.equal(confirm(silent, [], { acceptUnverified: true }).ok, false);

  const sent = fake.requests.length;
  for (const [bytes, name, code] of [
    [Buffer.from("PK\u0003\u0004 not a workbook"), "bad.xlsx", "MALFORMED"],
    [Buffer.from("content"), "letter.docx", "UNSUPPORTED"],
    [readFileSync("eval/cases/01-clean.json"), "01-clean.json", "JSON"],
    [Buffer.alloc(3 * 1024 * 1024, 0x41), "huge.txt", "TOO_LARGE"],
  ] as const) {
    const d = await go("correct", bytes, name);
    assert.deepEqual([d.status, d.refusal?.code, d.session, d.ready], ["refused", code, null, false], name);
  }
  const off = await draftFrom(rt.client, model(), renderScanPdf(), "scan.pdf", { attachments: false });
  assert.deepEqual([off.status, off.refusal?.code, off.session], ["refused", "UNSUPPORTED", null]);
  assert.match(off.refusal!.reason, /no text layer/);
  assert.equal(fake.requests.length, sent, "no model request for refused files");
});

test("an image goes to the agent as an attachment and every field stays unverified", async () => {
  const x = truth("01-clean");
  // A 1x1 PNG. The fixture cannot see: the test supplies what a vision model would hand in.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const canned = { ...behave("correct", renderStatement(x, "letter")), omitted: [] };
  const sent = fake.requests.length;
  const d = await go("correct", png, "statement.png", canned);
  assert.equal(d.status, "drafted", String(d.error));
  const user = fake.requests[sent].messages.find((m: any) => m.role === "user");
  assert.ok(Array.isArray(user.content), "structured content parts");
  const image = user.content.find((p: any) => p.type === "image_url");
  assert.ok(image, "TrueForge forwards the file part to the model as image_url: " + JSON.stringify(user.content.map((p: any) => p.type)));
  assert.equal(image.image_url.url, "data:image/png;base64," + png.toString("base64"));
  assert.deepEqual([d.source.kind, d.source.text], ["image", null]);
  assert.deepEqual(plain(d.candidate), plain(x));
  assert.ok(d.fields.every((f) => f.status === "unverified"));
  assert.equal(d.ready, false);
  assert.equal(confirm(d).ok, false);
  const done = confirm(d, [], { acceptUnverified: true });
  assert.ok(done.ok && done.accepted.length === d.fields.length);

  // A scanned PDF (no text layer) travels the same way, as a file part.
  const scan = renderScanPdf();
  const at = fake.requests.length;
  const s = await go("correct", scan, "scan.pdf", canned);
  assert.equal(s.status, "drafted", String(s.error));
  const parts = fake.requests[at].messages.find((m: any) => m.role === "user").content;
  const file = parts.find((p: any) => p.type === "file");
  assert.ok(file, "a PDF is forwarded as a file part: " + JSON.stringify(parts.map((p: any) => p.type)));
  assert.equal(file.file.file_data, "data:application/pdf;base64," + Buffer.from(scan).toString("base64"));
  assert.equal(s.source.kind, "scan");
  assert.ok(s.fields.every((f) => f.status === "unverified") && !s.ready);
});
