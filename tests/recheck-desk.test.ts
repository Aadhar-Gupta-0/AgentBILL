// Re-check against later evidence: the store records, the two API routes and the desk view.
// The runner here is a labeled test double. Nothing in this file is a model
// result or a TrueForge session.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/server.ts";
import { Runs } from "../src/runs/store.ts";
import { LIMIT, safeLoad } from "../src/runs/intake.ts";
import { refsOf } from "../src/policy.ts";
import { digestOf, recheck } from "../src/recheck.ts";
import type { Runner } from "../src/runs/types.ts";
import { gather } from "../qa/recheck.ts";
import { renderRecheck } from "../desk/recheck-view.js";

const raw = (name: string) => readFileSync("eval/cases/" + name + ".json");
const invoice = (name: string) => safeLoad("eval/cases/" + name + ".json").invoice!;

// TEST DOUBLE. Reads every record, compiles, and answers the approval from a
// table keyed by invoice id (default allow). `hold` keeps a run in flight.
function scripted(o: { deny?: string[]; hold?: string[] } = {}) {
  const release: (() => void)[] = [];
  const runner: Runner = async (a, onEvent) => {
    if (o.hold?.includes(a.x.invoice))
      await new Promise<void>((r) => release.push(r));
    a.read("read_invoice");
    for (const t of ["read_terms", "read_history"]) a.read(t);
    const all = refsOf(a.x);
    for (const t of ["get_assignments", "get_bank_summary"]) a.read(t, all);
    const flags = a.x.proofs
      .filter((p) => all.includes(p.ref) && (p.pending || p.reversed))
      .map((p) => p.ref);
    if (flags.length) a.read("inspect_adjustments", flags);
    a.read("read_bank_control");
    const res = a.read("compile_review") as { payment?: unknown };
    let choice = "";
    if (res.payment) {
      onEvent({ kind: "pending", callId: "call" });
      choice = o.deny?.includes(a.x.invoice) ? "deny" : "allow";
      onEvent({ kind: "decision", choice: choice as "allow" | "deny" });
      if (choice === "allow") a.post(a.review!);
    }
    onEvent({ kind: "terminal", status: "done" });
    return { status: "done", choice };
  };
  return { runner, release };
}
const settle = async (runs: Runs, id: string) => {
  for (let i = 0; i < 400; i++) {
    const s = runs.snapshot(id)!;
    if (s.state !== "RUNNING" && s.state !== "PENDING") return s;
    await wait(2);
  }
  throw Error("run did not finish");
};
// The same invoice under another id, so one store can hold several.
const renamed = (name: string, id: string) => ({ ...invoice(name), invoice: id });

const open: (() => void)[] = [];
after(() => open.forEach((f) => f()));

/* ---------- store ---------- */

test("the store keeps input, digest, result, decision and receipt for each finished run", async () => {
  const { runner } = scripted({ deny: ["DENY"] });
  const runs = new Runs({ runner, mode: "fixture" });
  open.push(() => runs.close());
  const paid = runs.start(invoice("02-mixed"))!;
  const denied = runs.start(renamed("01-clean", "DENY"))!;
  const held = runs.start(renamed("13-no-split", "HELD"))!;
  for (const id of [paid, denied, held]) await settle(runs, id);
  const scope = runs.recheckScope();
  assert.deepEqual([scope.open, scope.earlier, scope.runs.length], [0, 0, 3]);
  const by = (id: string) => scope.runs.find((r) => r.id === id)!;
  assert.deepEqual(by(paid).input, invoice("02-mixed"));
  assert.equal(by(paid).digest, digestOf(invoice("02-mixed")));
  assert.equal(by(paid).decision, "approved");
  // Case 02 by hand (rubric section 3): due 7,500, dispute 7,500.
  assert.deepEqual(
    [(by(paid).result as any).due, (by(paid).result as any).dispute, (by(paid).result as any).action],
    [7500, 7500, "REVIEW"],
  );
  assert.equal(by(denied).decision, "denied");
  assert.equal(by(held).decision, "none");
  assert.equal((by(held).result as any).action, "HOLD");
  // One receipt, filed under the paid run's ledger key, for exactly the due.
  assert.equal(scope.receipts.length, 1);
  assert.deepEqual(
    [scope.receipts[0].run, scope.receipts[0].invoice, scope.receipts[0].amount, scope.receipts[0].destination],
    [by(paid).ledger, "INV1", 7500, "MOCK_4821"],
  );
  assert.equal(runs.snapshot(paid)!.receipt!.id, scope.receipts[0].id);
  // The records are detached copies: changing one changes nothing in the store.
  by(paid).input.claims[0].amount = 1;
  (by(paid).result as any).due = 1;
  scope.receipts[0].amount = 1;
  const again = runs.recheckScope();
  assert.equal(again.runs.find((r) => r.id === paid)!.input.claims[0].amount, 50000);
  assert.equal((again.runs.find((r) => r.id === paid)!.result as any).due, 7500);
  assert.equal(again.receipts[0].amount, 7500);
  assert.equal(recheck({ ...again, evidence: [] }).tieout.ok, true);
});

test("runs in flight are left out and counted, and records survive eviction", async () => {
  const { runner, release } = scripted({ hold: ["SLOW"] });
  const runs = new Runs({ runner, mode: "fixture", maxKept: 2 });
  open.push(() => runs.close());
  const first = runs.start(renamed("01-clean", "ONE"))!;
  await settle(runs, first);
  const slow = runs.start(renamed("01-clean", "SLOW"))!;
  await wait(5);
  assert.deepEqual([runs.recheckScope().open, runs.recheckScope().runs.map((r) => r.input.invoice)], [1, ["ONE"]]);
  // A third start evicts the first, finished run from the live store.
  const third = runs.start(renamed("01-clean", "THREE"))!;
  await settle(runs, third);
  assert.equal(runs.snapshot(first), null);
  release[0]();
  await settle(runs, slow);
  const scope = runs.recheckScope();
  assert.deepEqual(scope.runs.map((r) => r.input.invoice).sort(), ["ONE", "SLOW", "THREE"]);
  assert.equal(scope.receipts.length, 3);
  const report = recheck({ ...scope, evidence: [] });
  assert.deepEqual([report.summary.in_scope, report.summary.tieout], [3, "PASS"]);
});

test("a shared ledger file is read back, and receipts from before the store are left out", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ab-recheck-"));
  const path = join(dir, "ledger.db");
  const old = new DatabaseSync(path);
  old.exec(
    "CREATE TABLE receipts(run TEXT PRIMARY KEY, invoice TEXT, digest TEXT UNIQUE, id TEXT UNIQUE, amount INTEGER, destination TEXT, posted TEXT)",
  );
  old.prepare("INSERT INTO receipts VALUES(?,?,?,?,?,?,?)").run("old-run", "OLD1", "d", "OLD-RCPT", 123, "MOCK_4821", "2020-01-01T00:00:00.000Z");
  old.close();
  const { runner } = scripted();
  const runs = new Runs({ runner, mode: "fixture", ledger: path });
  try {
    await wait(3); // the new receipt must sort after the store's start time
    const id = runs.start(invoice("01-clean"))!;
    await settle(runs, id);
    const scope = runs.recheckScope();
    assert.equal(scope.earlier, 1);
    assert.deepEqual(scope.receipts.map((r) => [r.invoice, r.amount]), [["INV1", 5000]]);
    assert.equal(recheck({ ...scope, evidence: [] }).tieout.ok, true);
  } finally {
    runs.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

/* ---------- API ---------- */

async function boot(runner: Runner) {
  const runs = new Runs({ runner, mode: "fixture" });
  const app = createApp({ runs, desk: "desk" });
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
    new Promise<{ status: number; json: any; text: string; headers: Record<string, unknown> }>((res, rej) => {
      const req = request(
        {
          host: "127.0.0.1",
          port,
          method,
          path,
          headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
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
            res({ status: r.statusCode!, json, text, headers: r.headers });
          });
        },
      );
      req.on("error", rej);
      req.end(body);
    });
  const start = async (bytes: Uint8Array | string) => {
    const r = await call("POST", "/api/runs", bytes);
    assert.equal(r.status, 202);
    await settle(runs, r.json.id);
    return r.json.id as string;
  };
  const recheckApi = async (files: unknown) => {
    const made = await call("POST", "/api/recheck", JSON.stringify(files));
    assert.equal(made.status, 201, made.text);
    assert.deepEqual(Object.keys(made.json), ["id"]);
    const got = await call("GET", "/api/recheck/" + made.json.id);
    assert.equal(got.status, 200);
    return got.json;
  };
  return { call, start, recheckApi, runs };
}
const edited = (name: string, edit: (x: any) => void) => {
  const x = JSON.parse(raw(name).toString("utf8"));
  edit(x);
  return JSON.stringify(x);
};

test("POST /api/recheck re-checks the server's runs and GET returns the report", async () => {
  const s = await boot(scripted().runner);
  const run = await s.start(raw("02-mixed"));
  // Ref A bounces after the 7,500 was paid: the fee on A, 5,000, is the clawback.
  const body = await s.recheckApi([
    { name: "inv1-december.json", text: edited("02-mixed", (x) => { x.proofs[0].reversed = 50000; x.bank_net = 45000; }) },
  ]);
  assert.deepEqual(Object.keys(body).sort(), ["earlier_receipts", "id", "markdown", "open_runs", "report"]);
  assert.deepEqual([body.open_runs, body.earlier_receipts], [0, 0]);
  const line = body.report.invoices[0];
  assert.deepEqual(
    [line.invoice, line.run, line.status, line.posted, line.clawback, line.topup],
    ["INV1", run, "CHANGED", 7500, 5000, 0],
  );
  assert.deepEqual(line.rows.map((c: any) => [c.ref, c.old.reason, c.old.fee, c.new.reason, c.new.fee]), [["A", "FULL", 5000, "REVERSED", 0]]);
  assert.deepEqual(
    [body.report.summary.clawback_total, body.report.summary.topup_total, body.report.summary.tieout],
    [5000, 0, "PASS"],
  );
  assert.match(body.markdown, /\| Clawback candidates, total \| ₹5,000 \|/);
  assert.match(body.markdown, /Scope: the runs this server has held since it started\./);
  // The same report as a markdown download.
  const md = await s.call("GET", "/api/recheck/" + body.id + ".md");
  assert.equal(md.status, 200);
  assert.match(String(md.headers["content-type"]), /^text\/markdown/);
  assert.match(String(md.headers["content-disposition"]), /^attachment; filename="recheck-[0-9a-f-]{36}\.md"$/);
  assert.equal(md.text, body.markdown);
  // The re-check wrote nothing: still one receipt, for the original amount.
  const scope = s.runs.recheckScope();
  assert.deepEqual(scope.receipts.map((r) => r.amount), [7500]);
  assert.equal(s.runs.snapshot(run)!.state, "SUBMITTED");
});

test("a pending payment that clears is a top-up, and an empty upload still ties the ledger", async () => {
  const s = await boot(scripted().runner);
  await s.start(raw("02-mixed"));
  // D's pending 15,000 clears: fee 2,500 → 4,000, earned 9,000, due 9,000.
  const body = await s.recheckApi([
    { name: "later.json", text: edited("02-mixed", (x) => { x.proofs[3].settled = 40000; x.proofs[3].pending = 0; x.bank_net = 110000; }) },
  ]);
  assert.deepEqual([body.report.invoices[0].clawback, body.report.invoices[0].topup], [0, 1500]);
  const none = await s.recheckApi([]);
  assert.deepEqual(
    [none.report.invoices[0].status, none.report.invoices[0].reason, none.report.summary.not_rechecked, none.report.summary.tieout],
    ["NOT_RECHECKED", "NO_EVIDENCE", 1, "PASS"],
  );
});

test("unusable files are reported in the report, not as a failed request", async () => {
  const s = await boot(scripted().runner);
  await s.start(raw("02-mixed"));
  const body = await s.recheckApi([
    { name: "broken.json", text: "{ nope" },
    { name: "too-big.json", text: raw("02-mixed").toString("utf8") + " ".repeat(LIMIT) },
    { name: "other.json", text: edited("02-mixed", (x) => void (x.invoice = "INV9")) },
    { name: "rate.json", text: edited("02-mixed", (x) => void (x.rate = 12)), invoice: "INV1" },
  ]);
  assert.deepEqual(
    body.report.evidence_problems.map((p: any) => [p.file, p.code, p.pointer, p.invoice]),
    [
      ["broken.json", "FORMAT", "", null],
      ["other.json", "UNKNOWN_INVOICE", "/invoice", "INV9"],
      ["too-big.json", "FORMAT", "", null],
      ["rate.json", "IMMUTABLE_CHANGED", "/rate", "INV1"],
    ],
  );
  const line = body.report.invoices[0];
  assert.deepEqual([line.status, line.pointer, line.clawback, line.later], ["MISMATCHED", "/rate", null, null]);
});

test("the re-check routes refuse bad requests the way the run routes do", async () => {
  const s = await boot(scripted().runner);
  const post = (body: string, headers?: Record<string, string>) => s.call("POST", "/api/recheck", body, headers);
  assert.equal((await s.call("GET", "/api/recheck")).status, 405);
  assert.equal((await post("[]", { "Content-Type": "text/plain" })).status, 415);
  assert.deepEqual((await post("{}")).json, { error: "FORMAT", pointer: "" });
  assert.deepEqual((await post('[{"name":"a"}]')).json, { error: "FORMAT", pointer: "/0/text" });
  assert.equal((await post("[")).status, 400);
  // More than 1 MiB in one request.
  const big = await post(JSON.stringify([{ name: "a", text: "x".repeat((1 << 20) + 1) }]));
  assert.deepEqual([big.status, big.json], [400, { error: "FORMAT", pointer: "" }]);
  assert.equal((await post("[]", { Origin: "http://evil.example" })).status, 403);
  assert.equal((await s.call("GET", "/api/recheck/00000000-0000-0000-0000-000000000000")).status, 404);
  assert.equal((await s.call("GET", "/api/recheck/00000000-0000-0000-0000-000000000000.md")).status, 404);
  const made = await post("[]");
  assert.equal(made.status, 201);
  assert.equal((await s.call("POST", "/api/recheck/" + made.json.id, "[]")).status, 405);
  // The audit upload keeps its own, smaller limit.
  assert.equal((await s.call("POST", "/api/runs", Buffer.alloc(LIMIT + 1, 32))).status, 400);
});

test("the desk serves the re-check page under the same policy", async () => {
  const s = await boot(scripted().runner);
  for (const [path, type] of [
    ["/recheck.html", "text/html"],
    ["/recheck.js", "text/javascript"],
    ["/recheck-view.js", "text/javascript"],
    ["/recheck.css", "text/css"],
  ]) {
    const r = await s.call("GET", path);
    assert.equal(r.status, 200, path);
    assert.ok(String(r.headers["content-type"]).startsWith(type), path);
    assert.match(String(r.headers["content-security-policy"]), /default-src 'self'/);
  }
  const page = (await s.call("GET", "/recheck.html")).text;
  // No inline script or style: the page must run under default-src 'self'.
  assert.ok(!/<script(?![^>]*\ssrc=)[^>]*>/.test(page) && !/<style|style="/.test(page));
  assert.match((await s.call("GET", "/")).text, /href="\.\/recheck\.html"/);
});

/* ---------- desk view ---------- */

let made: El[] = [];
class El {
  kids: (El | string)[] = [];
  attrs: Record<string, string> = {};
  className = "";
  style = { setProperty() {} };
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
  addEventListener() {}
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
function draw(data: unknown) {
  made = [];
  const root = new El("div");
  renderRecheck(root as any, data);
  return root;
}
const has = (root: El, cls: string) => root.all((e) => e.className.split(" ").includes(cls));
const fixture = () => {
  const { input } = gather({ runs: "qa/recheck/runs", evidence: "qa/recheck/evidence" });
  return { id: "x", open_runs: 0, earlier_receipts: 0, report: recheck(input), markdown: "" };
};

test("the view shows the served totals and one row per invoice", () => {
  const root = draw(fixture());
  const tiles = has(root, "step").map((t) => t.text);
  assert.deepEqual(tiles, [
    "Invoices in scope 8 5 re-checked · 2 not re-checked · 1 mismatched",
    "Re-checked 5 1 unchanged · 4 changed",
    "Clawback candidates ₹5,000 paid for more than is now earned",
    "Top-up candidates ₹7,500 payable on the next invoice",
  ]);
  const rows = has(root, "rc-invoices")[0].all((e) => e.tag === "tbody")[0].kids as El[];
  assert.deepEqual(
    rows.map((r) => r.text),
    [
      "RC-01 approved ₹7,500 REVIEW · due ₹7,500 REVIEW · due ₹2,500 Changed ₹5,000 ₹0",
      "RC-02 approved ₹7,500 REVIEW · due ₹7,500 REVIEW · due ₹9,000 Changed ₹0 ₹1,500",
      "RC-03 approved ₹5,000 REVIEW · due ₹5,000 REVIEW · due ₹5,000 Unchanged ₹0 ₹0 Same result.",
      "RC-04 approved ₹0 REVIEW · due ₹5,000 — Not re-checked — — No later evidence was supplied. Not assumed unchanged.",
      "RC-05 none ₹0 HOLD · due ₹4,200 REVIEW · due ₹6,000 Changed ₹0 ₹6,000",
      "RC-06 denied ₹0 REVIEW · due ₹4,000 NO_PAY · due ₹0 Changed ₹0 ₹0 Denied: nothing was paid, so nothing to claw back.",
      "RC-07 approved ₹6,000 REVIEW · due ₹6,000 — Evidence does not match — — The later file changes a field that cannot change after the fact at /claims/0/amount.",
      "RC-08 approved ₹16,000 REVIEW · due ₹8,000 — Not re-checked — — No later evidence was supplied. Not assumed unchanged.",
    ],
  );
  assert.match(has(root, "rc-working")[0].text, /R1-A FULL ₹5,000 REVERSED ₹0 −₹5,000/);
  assert.match(has(root, "rc-dups")[0].text, /X-77 is billed on 2 invoices\. Paid first: RC-07/);
  assert.match(has(root, "rc-tieout")[0].text, /Does not tie out\. Receipts written: 6\. Approvals given: 6\./);
  assert.match(has(root, "rc-tieout")[0].text, /APPROVED_NO_RECEIPT RC-04 5000/);
  assert.match(has(root, "rc-problems")[0].text, /RC-04-later\.json .* \/invoice RC-40/);
  assert.match(root.text, /Nothing here is paid or recovered, and no model was used/);
});

test("the view says so when there is nothing to show", () => {
  assert.match(draw(null).text, /No report yet/);
  assert.match(draw({ report: {} }).text, /No report yet/);
  const empty = draw({ id: "x", open_runs: 2, earlier_receipts: 3, report: recheck({ runs: [], receipts: [], evidence: [] }) });
  assert.match(empty.text, /The server holds no finished runs/);
  assert.match(empty.text, /Runs still in flight and left out: 2\. Receipts from before this server started and left out: 3\./);
  assert.match(empty.text, /Ties out\. Receipts written: 0\. Approvals given: 0\./);
});

test("uploaded file names and served strings render as text, never as elements", () => {
  const evil = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  const data = fixture();
  data.report.evidence_problems[0].file = evil;
  data.report.invoices[0].evidence!.file = evil;
  data.report.invoices[0].working.push(evil);
  data.report.tieout.findings[0].detail = evil;
  const root = draw(data);
  assert.ok(!made.some((e) => ["img", "script", "iframe"].includes(e.tag)));
  assert.ok(root.text.includes("<img src=x"));
});
