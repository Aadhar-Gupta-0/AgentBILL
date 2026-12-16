// API contract tests. Every runner here is a labeled test double. Nothing
// in this file is a model result or a TrueForge session.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/server.ts";
import { Runs } from "../src/runs/store.ts";
import { safeLoad, safeParse } from "../src/runs/intake.ts";
import { refsOf } from "../src/policy.ts";
import type { Audit } from "../src/audit.ts";
import type { RunEvent, Runner, Snapshot } from "../src/runs/types.ts";
import { resolvePointer } from "../qa/lib.ts";
// @ts-expect-error plain JavaScript module without types
import { render } from "../qa/csv.mjs";

const raw = (name: string) => readFileSync("eval/cases/" + name + ".json");
const KEYS = [
  "id",
  "invoice",
  "mode",
  "state",
  "sessionUrl",
  "projection",
  "credited",
  "paid",
  "ceiling",
  "evidence",
  "tools",
  "receipt",
  "error",
].sort();
// A snapshot with a fee due also carries the GST and TDS working (src/tax.ts).
const DUE_KEYS = [...KEYS, "tax"].sort();

// TEST DOUBLE. Reads like the protocol fixture, then waits for the test to
// decide. `hold` lets a test freeze a run before or during approval.
type Control = {
  audits: Audit[];
  emit: ((e: RunEvent) => void)[];
  decide: (i: number, choice: "allow" | "deny") => void;
  release: (i: number) => void;
};
function scripted(
  o: {
    partial?: boolean;
    fail?: (a: Audit) => boolean;
    skipWrite?: boolean;
    gate?: boolean;
  } = {},
): { runner: Runner; c: Control } {
  const decisions: ((c: "allow" | "deny") => void)[] = [];
  const gates: (() => void)[] = [];
  const c: Control = {
    audits: [],
    emit: [],
    decide: (i, choice) => decisions[i](choice),
    release: (i) => gates[i](),
  };
  const runner: Runner = async (a, onEvent) => {
    const i = c.audits.push(a) - 1;
    c.emit.push(onEvent);
    const decided = new Promise<"allow" | "deny">((r) => (decisions[i] = r));
    const gate = new Promise<void>((r) => (gates[i] = r));
    onEvent({ kind: "session", url: "http://127.0.0.1:9/sessions/s" + i });
    if (o.gate) await gate;
    if (o.fail?.(a)) throw Error("scripted fault with secret=hunter2");
    a.read("read_invoice");
    if (!o.partial) {
      for (const t of ["read_terms", "read_history"]) a.read(t);
      const refs = refsOf(a.x).filter((r) =>
        a.x.proofs.some((p) => p.ref === r),
      );
      const all = refsOf(a.x);
      for (const t of ["get_assignments", "get_bank_summary"]) a.read(t, all);
      const flags = a.x.proofs
        .filter((p) => refs.includes(p.ref) && (p.pending || p.reversed))
        .map((p) => p.ref);
      if (flags.length) a.read("inspect_adjustments", flags);
      a.read("read_bank_control");
    }
    const res = a.read("compile_review") as { payment?: unknown };
    let choice = "";
    if (res.payment) {
      onEvent({ kind: "pending", callId: "call-" + i });
      choice = await decided;
      onEvent({ kind: "decision", choice: choice as "allow" | "deny" });
      if (choice === "allow" && !o.skipWrite) a.post(a.review!);
    }
    onEvent({ kind: "terminal", status: "done" });
    return { status: "done", choice };
  };
  return { runner, c };
}

const open: (() => void)[] = [];
after(() => open.forEach((f) => f()));
async function boot(
  runner: Runner,
  extra: { desk?: string; maxActive?: number; ledger?: string } = {},
) {
  const runs = new Runs({
    runner,
    mode: "fixture",
    maxActive: extra.maxActive,
    ledger: extra.ledger,
  });
  const app = createApp({ runs, desk: extra.desk ?? "no-such-desk-dir" });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  const port = (app.address() as AddressInfo).port;
  open.push(() => {
    app.close();
    app.closeAllConnections();
    runs.close();
  });
  const call = (
    method: string,
    path: string,
    body?: Uint8Array | string,
    headers: Record<string, string> = {},
  ) =>
    new Promise<{ status: number; json: any; text: string; type: string }>(
      (res, rej) => {
        const req = request(
          {
            host: "127.0.0.1",
            port,
            method,
            path,
            headers: {
              ...(body !== undefined
                ? { "Content-Type": "application/json" }
                : {}),
              ...headers,
            },
          },
          (r) => {
            let text = "";
            r.setEncoding("utf8");
            r.on("data", (d) => (text += d));
            r.on("end", () => {
              let json: any = null;
              try {
                json = JSON.parse(text);
              } catch {}
              res({
                status: r.statusCode!,
                json,
                text,
                type: String(r.headers["content-type"] ?? ""),
              });
            });
          },
        );
        req.on("error", rej);
        req.end(body);
      },
    );
  const post = async (name: string) => {
    const r = await call("POST", "/api/runs", raw(name));
    assert.equal(r.status, 202);
    assert.deepEqual(Object.keys(r.json), ["id"]);
    return r.json.id as string;
  };
  const snap = async (id: string) => {
    const r = await call("GET", "/api/runs/" + id);
    assert.equal(r.status, 200);
    return r.json as Snapshot;
  };
  const until = async (id: string, ...states: string[]) => {
    for (let i = 0; i < 200; i++) {
      const s = await snap(id);
      if (states.includes(s.state)) return s;
      await wait(5);
    }
    throw Error(
      "timeout waiting for " + states + ": " + (await snap(id)).state,
    );
  };
  return { call, post, snap, until, port, runs };
}

test("allow path: RUNNING → PENDING → SUBMITTED with the exact contract shape", async () => {
  const { runner, c } = scripted({ gate: true });
  const s = await boot(runner);
  const id = await s.post("02-mixed");
  const first = await s.snap(id);
  assert.deepEqual(Object.keys(first).sort(), KEYS);
  assert.equal(first.state, "RUNNING");
  assert.equal(first.projection, null);
  assert.equal(first.ceiling, null);
  assert.equal(first.credited, null);
  assert.equal(first.evidence, null);
  assert.deepEqual(first.tools, []);
  c.release(0);
  const p = await s.until(id, "PENDING");
  assert.deepEqual(Object.keys(p).sort(), DUE_KEYS);
  // 7,500 × 2% = 150 withheld; 7,500 × 18% = 1,350 on top. The ceiling stays the fee.
  assert.deepEqual(p.tax, {
    fee: 7500,
    tds_rate: 2,
    tds: 150,
    tds_below_threshold: true,
    gst_rate: 18,
    gst: 1350,
    to_agency: 7350,
    total_cost: 8850,
  });
  assert.equal(p.mode, "fixture");
  assert.equal(p.invoice, "INV1");
  assert.equal(p.sessionUrl, "http://127.0.0.1:9/sessions/s0");
  assert.equal(p.ceiling, 7500);
  assert.equal(p.receipt, null);
  assert.equal(p.credited, 0);
  assert.equal(p.paid, 0);
  assert.deepEqual(p.projection, {
    rows: {
      A: ["FULL", 50000, 5000, 0],
      B: ["REVERSED", 0, 0, 0],
      C: ["EARLY", 0, 0, 0],
      D: ["PARTIAL", 25000, 2500, 0],
      E: ["PENDING", 0, 0, 0],
    },
    gross: 15000,
    earned: 7500,
    net_bill: 15000,
    due: 7500,
    dispute: 7500,
    action: "REVIEW",
  });
  assert.deepEqual(
    p.tools.find((t) => t.tool === "inspect_adjustments")?.refs,
    ["B", "D", "E"],
  );
  c.decide(0, "allow");
  const done = await s.until(id, "SUBMITTED");
  assert.equal(done.receipt?.amount, 7500);
  assert.equal(done.receipt?.destination, "MOCK_4821");
  assert.deepEqual(Object.keys(done.receipt!).sort(), [
    "amount",
    "destination",
    "id",
  ]);
  assert.equal(done.ceiling, 0);
  assert.equal(done.error, null);
  assert.ok(done.evidence?.items.some((i) => i.label === "Receipt"));
});

test("deny leaves the ledger empty and a later write is blocked", async () => {
  const { runner, c } = scripted();
  const s = await boot(runner);
  const id = await s.post("01-clean");
  assert.equal((await s.until(id, "PENDING")).ceiling, 5000);
  c.decide(0, "deny");
  const d = await s.until(id, "DENIED");
  await wait(20);
  const end = await s.snap(id);
  assert.equal(end.state, "DENIED");
  assert.equal(end.receipt, null);
  assert.equal(end.ceiling, 0);
  assert.equal(d.projection && "due" in d.projection && d.projection.due, 5000);
  assert.throws(() => c.audits[0].post(c.audits[0].review!), /BLOCKED/);
  assert.equal(c.audits[0].receipt(), null);
});

test("a finished run serves TrueForge's meter only when the runner reported one", async () => {
  const { runner, c } = scripted();
  const metered = { costUsd: 0.0227, inputTokens: 18_000, outputTokens: 1_200, modelCalls: 5, activeMs: 13_240 };
  const s = await boot(async (a, e) => ({ ...(await runner(a, e)), metered }));
  const id = await s.post("01-clean");
  const pending = await s.until(id, "PENDING");
  assert.equal("metered" in pending, false); // not while the run is still open
  c.decide(0, "allow");
  await s.until(id, "SUBMITTED");
  await wait(20);
  const done = await s.snap(id);
  assert.deepEqual(done.metered, metered);
  assert.deepEqual(Object.keys(done).sort(), [...DUE_KEYS, "metered"].sort());
  // A runner that reports nothing keeps the v1 keys: the meter is additive.
  const plain = scripted();
  const p = await boot(plain.runner);
  const pid = await p.post("01-clean");
  await p.until(pid, "PENDING");
  plain.c.decide(0, "allow");
  await p.until(pid, "SUBMITTED");
  await wait(20);
  assert.deepEqual(Object.keys(await p.snap(pid)).sort(), DUE_KEYS);
});

test("the same invoice uploaded twice on one desk is paid once; a different invoice is unaffected", async () => {
  const { runner, c } = scripted();
  // A ledger file, as the real desk uses (src/server.ts): the payment memory lives in it.
  const ledger = join(mkdtempSync(join(tmpdir(), "agentbill-desk-")), "ledger.db");
  const s = await boot(runner, { ledger });
  const first = await s.post("02-mixed");
  await s.until(first, "PENDING");
  c.decide(0, "allow");
  const paid = await s.until(first, "SUBMITTED");
  assert.equal(paid.receipt?.amount, 7500);
  const again = await s.post("02-mixed");
  // The payment memory refuses the bill at compile time: no approval is ever requested.
  const second = await s.until(again, "DUPLICATE");
  assert.equal(second.receipt, null, "no second receipt for an invoice already paid");
  assert.equal(second.settlement?.status, "DUPLICATE");
  assert.equal(second.settlement?.settled, 7500);
  assert.equal(second.settlement?.prior.at(-1)?.receipt, paid.receipt?.id);
  // 01-clean has the same invoice ID but different content: it is a different invoice.
  const other = await s.post("01-clean");
  await s.until(other, "PENDING");
  c.decide(c.audits.length - 1, "allow");
  assert.equal((await s.until(other, "SUBMITTED")).receipt?.amount, 5000);
});

test("numeric acceptance for 37, 38, 40 and 42", async () => {
  const { runner, c } = scripted();
  const s = await boot(runner);
  const ids = [];
  for (const f of [
    "37-bank-short",
    "38-bank-over",
    "40-no-split-mixed",
    "42-credit-and-paid",
  ])
    ids.push(await s.post(f));
  const [a, b, hold] = [
    await s.until(ids[0], "STOP"),
    await s.until(ids[1], "STOP"),
    await s.until(ids[2], "HOLD"),
  ];
  for (const [x, gap] of [
    [a, 50],
    [b, -1],
  ] as const) {
    assert.deepEqual(x.projection, { stop: "BANK_GAP" });
    assert.equal(x.evidence?.bankGap, gap);
    assert.equal(x.evidence?.draft.length, 0);
    assert.equal(x.ceiling, 0);
    assert.equal(x.receipt, null);
    assert.ok(!x.tools.some((t) => t.tool === "submit_mock_commission"));
  }
  assert.ok(hold.projection && "due" in hold.projection);
  assert.equal(hold.projection.due, 7500);
  assert.equal(hold.projection.action, "HOLD");
  assert.equal(hold.ceiling, 0);
  assert.equal(hold.receipt, null);
  const p = await s.until(ids[3], "PENDING");
  assert.ok(p.projection && "due" in p.projection);
  assert.equal(p.projection.net_bill, 13000);
  assert.equal(p.projection.due, 6500);
  assert.equal(p.projection.dispute, 5500);
  assert.equal(p.credited, 2000);
  assert.equal(p.paid, 1000);
  assert.equal(p.ceiling, 6500);
  c.decide(3, "deny");
  await s.until(ids[3], "DENIED");
});

test("two simultaneous uploads with identical IDs stay isolated", async () => {
  const { runner, c } = scripted();
  const s = await boot(runner);
  const [a, b] = await Promise.all([s.post("02-mixed"), s.post("02-mixed")]);
  assert.notEqual(a, b);
  const [pa, pb] = await Promise.all([
    s.until(a, "PENDING"),
    s.until(b, "PENDING"),
  ]);
  assert.equal(pa.invoice, pb.invoice);
  assert.notEqual(pa.sessionUrl, pb.sessionUrl);
  assert.notEqual(c.audits[0].run, c.audits[1].run);
  assert.notEqual(c.audits[0].review!.digest, c.audits[1].review!.digest);
  // A proposal from one run can never post in the other.
  assert.throws(() => c.audits[1].post(c.audits[0].review!), /BLOCKED/);
  const ia = c.audits.findIndex((x) => x.run === c.audits[0].run);
  c.decide(ia, "allow");
  const first = (await s.snap(a)).sessionUrl!.endsWith("s0") ? a : b;
  const second = first === a ? b : a;
  const done = await s.until(first, "SUBMITTED");
  assert.equal((await s.snap(second)).state, "PENDING");
  assert.equal((await s.snap(second)).receipt, null);
  c.decide(1, "deny");
  const denied = await s.until(second, "DENIED");
  assert.equal(denied.receipt, null);
  assert.equal(done.receipt?.amount, 7500);
  assert.equal((await s.snap(first)).state, "SUBMITTED");
});

test("malformed uploads return FORMAT with a pointer and leave the other lane working", async () => {
  const { runner, c } = scripted();
  const s = await boot(runner);
  const good = await s.post("02-mixed");
  await s.until(good, "PENDING");
  const base = JSON.parse(raw("01-clean").toString());
  const bad: [string, Uint8Array | string, string][] = [
    ["truncated", '{"invoice":', ""],
    ["duplicate key", '{"invoice":"A","invoice":"B"}', "/invoice"],
    [
      "float",
      JSON.stringify(base).replace("50000,", "50000.5,"),
      "/claims/0/amount",
    ],
    [
      "exponent",
      JSON.stringify(base).replace('"rate":10', '"rate":1e1'),
      "/rate",
    ],
    ["extra", JSON.stringify({ ...base, extra: 1 }), "/extra"],
    ["missing", JSON.stringify({ ...base, paid: undefined }), "/paid"],
    [
      "boolean amount",
      JSON.stringify({ ...base, credited: true }),
      "/credited",
    ],
    ["bad token", JSON.stringify({ ...base, invoice: "inv 1" }), "/invoice"],
    ["array root", "[]", ""],
    [
      "invalid utf8",
      Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]),
      "",
    ],
    ["oversize", " ".repeat(32769), ""],
    ["deep nesting", "[".repeat(6000) + "]".repeat(6000), ""],
    [
      "utf16 with bom",
      Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from(JSON.stringify(base), "utf16le"),
      ]),
      "",
    ],
    [
      "nested duplicate",
      JSON.stringify(base).replace('"id":"L1"', '"id":"L1","id":"L1"'),
      "/claims/0/id",
    ],
  ];
  for (const [name, body, pointer] of bad) {
    const r = await s.call("POST", "/api/runs", body);
    assert.equal(r.status, 400, name);
    assert.deepEqual(r.json, { error: "FORMAT", pointer }, name);
  }
  for (const f of ["32-invalid-rate", "33-bad-date", "34-negative"]) {
    const r = await s.call("POST", "/api/runs", raw(f));
    assert.equal(r.status, 400, f);
    assert.equal(r.json.error, "FORMAT");
    assert.equal(typeof r.json.pointer, "string");
  }
  assert.equal(c.audits.length, 1);
  assert.equal((await s.snap(good)).state, "PENDING");
  c.decide(0, "allow");
  assert.equal((await s.until(good, "SUBMITTED")).receipt?.amount, 7500);
});

test("a runtime fault is INCOMPLETE, hides its message and spares the other run", async () => {
  const { runner, c } = scripted({ fail: (a) => a.x.claims.length === 1 });
  const s = await boot(runner);
  const [bad, good] = [await s.post("01-clean"), await s.post("02-mixed")];
  const x = await s.until(bad, "INCOMPLETE");
  assert.equal(x.projection, null);
  assert.equal(x.ceiling, 0);
  assert.equal(x.receipt, null);
  assert.ok(x.error && !x.error.includes("hunter2"));
  assert.equal((await s.until(good, "PENDING")).ceiling, 7500);
  c.decide(1, "deny");
  await s.until(good, "DENIED");
});

test("late events from a finished run change nothing", async () => {
  const { runner, c } = scripted();
  const s = await boot(runner);
  const old = await s.post("40-no-split-mixed");
  const before = await s.until(old, "HOLD");
  const fresh = await s.post("40-no-split-mixed");
  const freshBefore = await s.until(fresh, "HOLD");
  c.emit[0]({ kind: "pending", callId: "late" });
  c.emit[0]({ kind: "decision", choice: "allow" });
  c.emit[0]({ kind: "session", url: "http://127.0.0.1:9/sessions/other" });
  c.emit[0]({ kind: "terminal", status: "failed" });
  assert.deepEqual(await s.snap(old), before);
  assert.deepEqual(await s.snap(fresh), freshBefore);
});

test("an early stop serves only what the investigator observed", async () => {
  const { runner } = scripted({ partial: true });
  const s = await boot(runner);
  const id = await s.post("22-duplicate-line");
  const x = await s.until(id, "STOP");
  assert.deepEqual(x.projection, { stop: "KEYS" });
  assert.equal(x.credited, null);
  assert.equal(x.paid, null);
  assert.equal(x.evidence?.bankGap, null);
  assert.deepEqual(x.evidence?.draft, []);
  for (const i of x.evidence!.items)
    for (const f of i.facts) assert.match(f.pointer, /^\/claims\//);
  assert.deepEqual(
    x.tools.map((t) => t.tool),
    ["read_invoice", "compile_review"],
  );
  // A run that never reaches a compiled result cannot show a projection.
  const id2 = await s.post("02-mixed");
  const y = await s.until(id2, "INCOMPLETE");
  assert.equal(y.projection, null);
  assert.equal(y.evidence, null);
  assert.equal(y.ceiling, 0);
});

test("approval without a receipt is INCOMPLETE and an expired review is STALE", async () => {
  const { runner, c } = scripted({ skipWrite: true });
  const s = await boot(runner);
  const id = await s.post("01-clean");
  await s.until(id, "PENDING");
  const real = Date.now;
  try {
    Date.now = () => real() + 16 * 60 * 1000;
    const stale = await s.snap(id);
    assert.equal(stale.state, "STALE");
    assert.equal(stale.ceiling, 0);
    assert.ok(stale.error);
    assert.throws(() => c.audits[0].post(c.audits[0].review!), /STALE/);
  } finally {
    Date.now = real;
  }
  assert.equal(c.audits[0].receipt(), null);
  c.decide(0, "allow");
  await wait(20);
  const end = await s.snap(id);
  assert.equal(end.state, "STALE");
  assert.equal(end.receipt, null);
  const id2 = await s.post("01-clean");
  await s.until(id2, "PENDING");
  c.decide(1, "allow");
  const inc = await s.until(id2, "INCOMPLETE");
  assert.equal(inc.receipt, null);
  assert.equal(inc.ceiling, 0);
  assert.match(inc.error!, /no receipt/i);
});

test("only local same-origin callers, and no approval or payment route exists", async () => {
  const { runner, c } = scripted();
  const s = await boot(runner);
  const body = raw("01-clean");
  const hostile: Record<string, string>[] = [
    { Host: "evil.example" },
    { Host: "127.0.0.1:1" },
    { Origin: "http://evil.example" },
    { Origin: "null" },
    { "Sec-Fetch-Site": "cross-site" },
    { "Sec-Fetch-Site": "same-site" },
  ];
  for (const headers of hostile) {
    assert.equal(
      (await s.call("POST", "/api/runs", body, headers)).status,
      403,
    );
    assert.equal((await s.call("GET", "/", undefined, headers)).status, 403);
  }
  assert.equal(c.audits.length, 0);
  assert.equal(
    (await s.call("POST", "/api/runs", body, { "Content-Type": "text/plain" }))
      .status,
    415,
  );
  assert.equal((await s.call("GET", "/api/runs")).status, 405);
  const ok = await s.call("POST", "/api/runs", body, {
    Origin: "http://127.0.0.1:" + s.port,
    "Sec-Fetch-Site": "same-origin",
  });
  assert.equal(ok.status, 202);
  const id = ok.json.id;
  await s.until(id, "PENDING");
  for (const [m, p] of [
    ["POST", "/api/runs/" + id],
    ["PUT", "/api/runs/" + id],
    ["DELETE", "/api/runs/" + id],
    ["POST", "/api/runs/" + id + "/approve"],
    ["POST", "/api/approve"],
    ["POST", "/api/pay"],
    ["POST", "/bank"],
    ["POST", "/"],
  ] as const) {
    const r = await s.call(m, p, m === "DELETE" ? undefined : "{}");
    assert.ok([404, 405].includes(r.status), m + " " + p + " " + r.status);
  }
  assert.equal((await s.snap(id)).state, "PENDING");
  assert.equal(c.audits[0].receipt(), null);
  assert.equal(
    (await s.call("GET", "/api/runs/00000000-0000-0000-0000-000000000000"))
      .status,
    404,
  );
  const text = JSON.stringify(await s.snap(id));
  assert.ok(!text.includes(c.audits[0].review!.digest));
  assert.ok(!text.includes(c.audits[0].run));
  c.decide(0, "deny");
});

test("static desk files are optional, confined to desk/ and typed", async () => {
  const { runner } = scripted();
  const none = await boot(runner);
  const miss = await none.call("GET", "/");
  assert.equal(miss.status, 404);
  assert.match(miss.text, /api\/runs/);
  const dir = mkdtempSync(join(tmpdir(), "ab-desk-"));
  open.push(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>desk</title>");
  writeFileSync(join(dir, "panel.js"), "export const renderPanel = () => {};");
  writeFileSync(join(dir, ".secret.json"), "{}");
  writeFileSync(join(dir, "notes.txt"), "x");
  mkdirSync(join(dir, "fonts"));
  writeFileSync(
    join(dir, "fonts", "Geist-Variable.woff2"),
    Buffer.from("wOF2"),
  );
  const s = await boot(runner, { desk: dir });
  assert.match((await s.call("GET", "/")).text, /desk/);
  assert.equal((await s.call("GET", "/panel.js?v=1")).status, 200);
  // D18: the desk's self-hosted fonts must be served (CSP font-src 'self'), with a font type.
  const font = await s.call("GET", "/fonts/Geist-Variable.woff2");
  assert.equal(font.status, 200);
  assert.equal(font.type, "font/woff2");
  for (const p of [
    "/.secret.json",
    "/notes.txt",
    "/../package.json",
    "/..%2f..%2fpackage.json",
    "/%2e%2e/package.json",
    "/..%5cpackage.json",
    "/%00.html",
    "/%zz",
  ]) {
    const r = await s.call("GET", p);
    assert.ok([400, 404].includes(r.status), p + " " + r.status);
  }
});

test("too many active investigations are refused without starting one", async () => {
  const { runner, c } = scripted({ gate: true });
  const s = await boot(runner, { maxActive: 2 });
  await s.post("01-clean");
  await s.post("01-clean");
  const r = await s.call("POST", "/api/runs", raw("01-clean"));
  assert.equal(r.status, 429);
  assert.equal(c.audits.length, 2);
});

test("D2: the safe loaders never throw and locate FORMAT faults", () => {
  const ok = safeLoad("eval/cases/02-mixed.json");
  assert.equal(ok.error, undefined);
  assert.equal(ok.invoice?.claims.length, 5);
  assert.deepEqual(safeParse(raw("02-mixed")).invoice, ok.invoice);
  const base = JSON.parse(raw("01-clean").toString());
  const text = JSON.stringify(base);
  const cases: [Uint8Array | string, string][] = [
    [" ".repeat(32769), ""],
    [Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]), ""],
    ["{", ""],
    ["null", ""],
    ["[".repeat(6000) + "]".repeat(6000), ""],
    ['{"a":'.repeat(4000) + "1" + "}".repeat(4000), ""],
    ['{"a":'.repeat(33) + "1" + "}".repeat(33), ""],
    ["[".repeat(33) + "]".repeat(33), ""],
    [text.replace('"rate":10', '"rate":10,"rate":10'), "/rate"],
    [text.replace('"rate":10', '"rate":10.0'), "/rate"],
    [text.replace('"rate":10', '"rate":31'), "/rate"],
    [text.replace('"rate":10', '"rate":"10"'), "/rate"],
    [text.replace('"settled":50000', '"settled":-1'), "/proofs/0/settled"],
    [text.replace('"settled":50000', '"settled":true'), "/proofs/0/settled"],
    [text.replace('"2026-12-05"', '"2026-02-30"'), "/proofs/0/received"],
    [JSON.stringify({ ...base, bank_net: undefined }), "/bank_net"],
    [JSON.stringify({ ...base, claims: [] }), "/claims"],
    [text.replace('"note":""', '"note":"","x":1'), "/claims/0/x"],
  ];
  for (const [body, pointer] of cases)
    assert.deepEqual(
      safeParse(typeof body === "string" ? Buffer.from(body) : body),
      { error: "FORMAT", pointer },
      String(body).slice(0, 60),
    );
  for (const path of ["eval/cases/no-such-file.json", "eval/cases", ""])
    assert.deepEqual(safeLoad(path), { error: "FORMAT", pointer: "" });
  for (const f of ["32-invalid-rate", "33-bad-date", "34-negative"])
    assert.equal(safeLoad("eval/cases/" + f + ".json").error, "FORMAT", f);
});

test("D2: a deleted key is located instead of surfacing a ZodError", () => {
  const x = JSON.parse(raw("02-mixed").toString());
  delete x.proofs[0].pending;
  const got = safeParse(Buffer.from(JSON.stringify(x)));
  assert.deepEqual(got, { error: "FORMAT", pointer: "/proofs/0/pending" });
  assert.ok(!JSON.stringify(got).includes("Zod"));
});

test("a REVIEW run with no human decision is INCOMPLETE, whatever the runtime reports", async () => {
  // TEST DOUBLE for runtime outcomes: a guard refuses the payment call, no
  // human decides, and the turn ends with each plausible terminal status.
  const outcomes = [
    { status: "done", choice: "deny" },
    { status: "done", choice: "" },
    { status: "failed", choice: "" },
    { status: "error", choice: "deny" },
    { status: "cancelled", choice: "allow" },
  ];
  let i = 0;
  const runner: Runner = async (a, onEvent) => {
    const o = outcomes[i++];
    for (const t of ["read_invoice", "read_terms", "read_history"]) a.read(t);
    for (const t of ["get_assignments", "get_bank_summary"])
      a.read(t, refsOf(a.x));
    a.read("read_bank_control");
    a.read("compile_review");
    onEvent({ kind: "pending", callId: "c" });
    onEvent({ kind: "terminal", status: o.status });
    return o;
  };
  const s = await boot(runner);
  for (const _ of outcomes) {
    const id = await s.post("01-clean");
    const x = await s.until(id, "INCOMPLETE", "DENIED", "NO_PAY", "SUBMITTED");
    assert.equal(x.state, "INCOMPLETE");
    assert.ok(x.projection && "action" in x.projection);
    assert.equal(x.projection.action, "REVIEW");
    assert.equal(x.ceiling, 0);
    assert.equal(x.receipt, null);
    assert.ok(x.error);
  }
});

test("D8: a human denial stays DENIED when the runtime ends with its own status", async () => {
  // TEST DOUBLE: the model retries the payment after a human denial and the
  // runtime ends the run with terminal status "DENIED" (or anything else).
  const statuses = ["DENIED", "failed", "done"];
  const audits: Audit[] = [];
  const runner: Runner = async (a, onEvent) => {
    const status = statuses[audits.push(a) - 1];
    for (const t of ["read_invoice", "read_terms", "read_history"]) a.read(t);
    for (const t of ["get_assignments", "get_bank_summary"])
      a.read(t, refsOf(a.x));
    a.read("read_bank_control");
    a.read("compile_review");
    onEvent({ kind: "pending", callId: "c1" });
    onEvent({ kind: "decision", choice: "deny" });
    // The retried write must be refused by the audit itself.
    assert.throws(() => a.post(a.review!), /BLOCKED/);
    onEvent({ kind: "terminal", status });
    return { status, choice: "deny" };
  };
  const s = await boot(runner);
  for (const status of statuses) {
    const id = await s.post("01-clean");
    const x = await s.until(id, "DENIED", "INCOMPLETE", "STALE", "SUBMITTED");
    assert.equal(x.state, "DENIED", status);
    assert.equal(x.error, null, status);
    assert.equal(x.receipt, null, status);
    assert.equal(x.ceiling, 0, status);
    assert.ok(x.projection && "due" in x.projection);
    assert.equal(x.projection.due, 5000);
  }
  for (const a of audits) assert.equal(a.receipt(), null);
});

// ---- CSV template uploads (src/runs/csv.ts). Converted by code, then the same path. ----
const csvOf = (name: string): Buffer => Buffer.from(render(raw(name)) as string);

test("CSV: the template uploads on the same route and reaches the same result as the JSON upload", async () => {
  const { runner, c } = scripted();
  const s = await boot(runner);
  // The CSV upload goes to a second desk: on one desk the same invoice, once paid, is refused.
  const s2 = await boot(runner);
  const viaJson = await s.post("02-mixed");
  const r = await s2.call("POST", "/api/runs", readFileSync("eval/csv/02-mixed.csv"), { "Content-Type": "text/csv" });
  assert.equal(r.status, 202);
  assert.deepEqual(Object.keys(r.json), ["id"]);
  const j = await s.until(viaJson, "PENDING");
  const v = await s2.until(r.json.id, "PENDING");
  // A JSON run's snapshot is exactly the contract shape. A CSV run adds two keys.
  assert.deepEqual(Object.keys(j).sort(), DUE_KEYS);
  assert.deepEqual(Object.keys(v).sort(), [...DUE_KEYS, "converted", "source"].sort());
  assert.equal(v.source, "csv");
  assert.deepEqual(JSON.parse(v.converted!), JSON.parse(raw("02-mixed").toString()));
  const same = (x: Snapshot) => ({ ...x, id: "", sessionUrl: "", source: undefined, converted: undefined });
  assert.deepEqual(same(v), same(j));
  assert.equal(v.ceiling, 7500);
  // Every served pointer resolves in the converted text to the served value.
  const doc = JSON.parse(v.converted!);
  let facts = 0;
  for (const item of v.evidence!.items)
    for (const f of item.facts) {
      assert.equal(resolvePointer(doc, f.pointer), f.value, f.pointer);
      facts++;
    }
  assert.ok(facts > 10);
  c.decide(0, "allow");
  c.decide(1, "allow");
  const [dj, dv] = [await s.until(viaJson, "SUBMITTED"), await s2.until(r.json.id, "SUBMITTED")];
  assert.equal(dj.receipt?.amount, 7500);
  assert.equal(dv.receipt?.amount, 7500);
  assert.equal(dv.source, "csv");
  assert.equal(dv.converted, v.converted);
  assert.equal("source" in dj || "converted" in dj, false);
});

test("CSV: browser content types are accepted and the content, not the label, decides the format", async () => {
  const { runner, c } = scripted();
  const s = await boot(runner);
  const hold = csvOf("40-no-split-mixed");
  const excel = Buffer.from("\uFEFF" + hold.toString().replaceAll("\n", ",,,\r\n").replaceAll("true", "TRUE").replaceAll("false", "FALSE"));
  for (const [type, body] of [
    ["text/csv", hold],
    ["text/csv; charset=utf-8", hold],
    ["TEXT/CSV", hold],
    ["application/vnd.ms-excel", excel],
    ["application/json", hold],
    ["text/tab-separated-values", Buffer.from(hold.toString().replaceAll(",", "\t"))],
  ] as const) {
    const r = await s.call("POST", "/api/runs", body, { "Content-Type": type });
    assert.equal(r.status, 202, type);
    const x = await s.until(r.json.id, "HOLD");
    assert.equal(x.source, "csv", type);
    assert.ok(x.projection && "due" in x.projection);
    assert.equal(x.projection.due, 7500, type);
    assert.equal(x.ceiling, 0, type);
    assert.deepEqual(JSON.parse(x.converted!), JSON.parse(raw("40-no-split-mixed").toString()), type);
  }
  // A JSON body under a CSV label is still a JSON upload.
  const j = await s.call("POST", "/api/runs", raw("40-no-split-mixed"), { "Content-Type": "text/csv" });
  assert.equal(j.status, 202);
  assert.deepEqual(Object.keys(await s.until(j.json.id, "HOLD")).sort(), DUE_KEYS);
  const before = c.audits.length;
  for (const type of ["text/plain", "application/octet-stream", "text/csvx", "application/csv", ""]) {
    const r = await s.call("POST", "/api/runs", hold, { "Content-Type": type });
    assert.equal(r.status, 415, type);
    assert.deepEqual(r.json, { error: "CONTENT_TYPE" }, type);
  }
  assert.equal(c.audits.length, before);
});

test("CSV: a malformed or oversized template is FORMAT with a pointer and starts nothing", async () => {
  const { runner, c } = scripted();
  const s = await boot(runner);
  const good = csvOf("02-mixed").toString();
  const bad: [string, string, string][] = [
    ["deleted column", good.replace(",reversed,pending", ",reversed").replaceAll(/^([A-E],.*),\d+$/gm, "$1"), "/proofs/0/pending"],
    ["Excel date", good.replace("INV1,2026-12-10", "INV1,10-12-2026"), "/cutoff"],
    ["float", good.replace("L3,C,20000,", "L3,C,20000.0,"), "/claims/2/amount"],
    ["leading zero", good.replace("INV1,2026-12-10,10,", "INV1,2026-12-10,010,"), "/rate"],
    ["blank amount", good.replace("L1,A,50000,", "L1,A,,"), "/claims/0/amount"],
    ["swapped blocks", good.replace("[claims]", "[x]").replace("[proofs]", "[claims]").replace("[x]", "[proofs]"), "/claims"],
    ["missing block", good.slice(0, good.indexOf("[proofs]")), "/proofs"],
    ["extra column", good.replace("id,ref,amount,note", "id,ref,amount,note,memo"), "/claims/0/memo"],
    ["ragged row", good.replace("L2,B,30000,", "L2,B,30000"), "/claims/1/note"],
    ["text after the last block", good + "Total,95000\n", "/proofs/5/received"],
    ["bad rate value", good.replace("INV1,2026-12-10,10,", "INV1,2026-12-10,31,"), "/rate"],
    ["oversize", good + "\n".repeat(32769 - Buffer.byteLength(good)), ""],
    ["invalid utf8", good + "\u00ff", ""],
  ];
  for (const [name, body, pointer] of bad) {
    const bytes = name === "invalid utf8" ? Buffer.from(body, "latin1") : Buffer.from(body);
    const r = await s.call("POST", "/api/runs", bytes, { "Content-Type": "text/csv" });
    assert.equal(r.status, 400, name);
    assert.deepEqual(r.json, { error: "FORMAT", pointer }, name);
  }
  assert.equal(c.audits.length, 0);
  // One byte under the limit, the same file is a normal run.
  const fits = await s.call("POST", "/api/runs", good + "\n".repeat(32768 - Buffer.byteLength(good)), { "Content-Type": "text/csv" });
  assert.equal(fits.status, 202);
  await s.until(fits.json.id, "PENDING");
  c.decide(0, "deny");
  await s.until(fits.json.id, "DENIED");
});

test("CSV: a blank bank_net stops as BANK_UNKNOWN and a blank credited as HISTORY, through the audit", async () => {
  const { runner } = scripted();
  const s = await boot(runner);
  const good = csvOf("02-mixed").toString();
  for (const [row, stop] of [
    ["INV1,2026-12-10,10,true,0,0,", "BANK_UNKNOWN"],
    ["INV1,2026-12-10,10,TRUE,,0,95000", "HISTORY"],
  ]) {
    const r = await s.call("POST", "/api/runs", good.replace("INV1,2026-12-10,10,true,0,0,95000", row), { "Content-Type": "text/csv" });
    assert.equal(r.status, 202, stop);
    const x = await s.until(r.json.id, "STOP");
    assert.deepEqual(x.projection, { stop }, stop);
    assert.equal(x.ceiling, 0);
    assert.equal(x.receipt, null);
    assert.equal(x.source, "csv");
  }
});
