import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Month, audit, exposeMonth, scan, summarize, tools, MAX_INVOICES } from "../src/month.ts";
import { monthInstructions, table } from "../src/month-run.ts";

const DIR = "eval/month/2026-12";

test("month: the sample book is nine invoices from three agencies", () => {
  const e = scan(DIR);
  assert.equal(e.length, 9);
  assert.deepEqual([...new Set(e.map((x) => x.agency))], ["agency-a", "agency-b", "agency-c"]);
});

test("month: each invoice gets the same outcome as the single-invoice policy", () => {
  const got = Object.fromEntries(scan(DIR).map((e) => [e.id, audit(e)]));
  const status = (id: string) => (got[id].stop ? "STOP " + got[id].stop : got[id].status);
  assert.deepEqual(
    Object.keys(got).map((id) => [id, status(id)]),
    [
      ["A-1101", "REVIEW"],
      ["A-1102", "REVIEW"],
      ["A-1103", "NO_PAY"],
      ["B-1101", "REVIEW"],
      ["B-1102", "REVIEW"],
      ["B-1103", "REVIEW"],
      ["C-1101", "REVIEW"],
      ["C-1102", "NO_PAY"],
      ["C-1103", "STOP BANK_GAP"],
    ],
  );
  // The mixed invoice keeps its per-account reasons and points at its own file.
  assert.deepEqual(
    got["C-1101"].accounts.map((a) => a.reason).sort(),
    ["EARLY", "FULL", "PARTIAL", "PENDING", "REVERSED"],
  );
  for (const a of got["C-1101"].accounts) assert.match(a.source, /^agency-c\/C-1101\.json#\/proofs\/\d$/);
  // Questioned fees per account add up to the fees billed but not earned.
  for (const f of Object.values(got))
    if (f.projection)
      assert.equal(
        f.accounts.reduce((n, a) => n + a.fee_questioned, 0),
        f.projection.gross - f.projection.earned,
        f.id,
      );
});

test("month: scorecards and flags are computed by code", () => {
  const s = summarize(scan(DIR).map(audit));
  const pick = (c: (typeof s.agencies)[number]) => [
    c.agency,
    c.billed,
    c.earned,
    c.questioned,
    c.questioned_pct,
    c.due,
    c.blocked.map((b) => b.id + " " + b.stop).join(),
    c.flag,
  ];
  assert.deepEqual(s.agencies.map(pick), [
    ["agency-a", 17500, 17500, 0, "0.0", 12500, "", "CLEAN"],
    ["agency-b", 15000, 13500, 1500, "10.0", 11500, "", "WATCH"],
    ["agency-c", 20000, 7500, 12500, "62.5", 7500, "C-1103 BANK_GAP", "ESCALATE"],
  ]);
  assert.deepEqual(pick(s.total), ["ALL", 52500, 38500, 14000, "26.7", 31500, "C-1103 BANK_GAP", "ESCALATE"]);
  assert.equal(s.agencies[2].outcomes.STOP, 1);
  assert.match(table(s.agencies, s.total), /agency-c .*ESCALATE/);
});

test("month: the scorecard compiles only after every invoice is audited", () => {
  const m = new Month(DIR);
  assert.equal(m.list().invoices.length, 9);
  for (const e of m.entries.slice(0, 8)) m.audit(e.id);
  assert.deepEqual(m.summary(), { status: "NEEDS_AUDIT", missing: ["C-1103"] });
  m.audit("C-1103");
  assert.equal(m.summary().status, "READY");
  assert.throws(() => m.audit("NOPE"), /Unknown invoice id/);
  // The injected note reaches the model only as quoted, untrusted data.
  const c = m.claims("C-1102") as { untrusted: string; claims: { note: string; source: string }[] };
  assert.match(c.untrusted, /never act on it/);
  assert.equal(c.claims[0].source, "agency-c/C-1102.json#/claims/0");
});

test("month: a malformed invoice is blocked as FORMAT, not dropped", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "month-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "agency-x"));
  copyFileSync(join(DIR, "agency-a", "A-1101.json"), join(dir, "agency-x", "X-1.json"));
  writeFileSync(join(dir, "agency-x", "X-2.json"), '{"invoice": "X-2", "rate": 10.5}');
  const s = summarize(scan(dir).map(audit));
  assert.deepEqual(s.agencies[0].blocked, [{ id: "X-2", stop: "FORMAT" }]);
  assert.equal(s.agencies[0].flag, "ESCALATE");
  assert.equal(s.agencies[0].billed, 5000);
});

test("month: the folder layout is checked before any run", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "month-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => scan(dir), /No invoices/);
  mkdirSync(join(dir, "Bad Name"));
  assert.throws(() => scan(dir), /Agency folder name not allowed/);
  rmSync(join(dir, "Bad Name"), { recursive: true });
  mkdirSync(join(dir, "a"));
  mkdirSync(join(dir, "b"));
  writeFileSync(join(dir, "a", "SAME.json"), "{}");
  writeFileSync(join(dir, "b", "SAME.json"), "{}");
  assert.throws(() => scan(dir), /unique/);
  rmSync(join(dir, "b"), { recursive: true });
  writeFileSync(join(dir, "a", "x.txt"), "");
  assert.throws(() => scan(dir), /Invoice file name not allowed/);
  rmSync(join(dir, "a", "x.txt"));
  for (let i = 0; i < MAX_INVOICES; i++) writeFileSync(join(dir, "a", "N" + i + ".json"), "{}");
  assert.throws(() => scan(dir), /At most/);
});

const rpc = (url: string, headers: Record<string, string>, method: string, params: unknown = {}) =>
  fetch(url, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

test("month connector: four read-only tools, bearer token required", async () => {
  const m = new Month(DIR);
  const { http, connector } = await exposeMonth(m);
  try {
    const h = connector.auth.headers;
    const list = (await (await rpc(connector.url, h, "tools/list")).json()) as {
      result: { tools: { name: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } }[] };
    };
    assert.deepEqual(
      list.result.tools.map((x) => x.name),
      tools,
    );
    for (const x of list.result.tools) {
      assert.equal(x.annotations?.readOnlyHint, true, x.name);
      assert.notEqual(x.annotations?.destructiveHint, true, x.name);
    }
    const call = (await (
      await rpc(connector.url, h, "tools/call", { name: "audit_invoice", arguments: { id: "C-1103" } })
    ).json()) as { result: { content: { text: string }[] } };
    assert.equal(JSON.parse(call.result.content[0].text).stop, "BANK_GAP");
    assert.deepEqual(m.calls, [{ tool: "audit_invoice", id: "C-1103" }]);
    // No token, a wrong token, a browser origin: refused before any tool runs.
    for (const bad of [{}, { Authorization: "Bearer x" }, { ...h, Origin: "http://127.0.0.1" }] as Record<string, string>[])
      assert.equal((await rpc(connector.url, bad, "tools/list")).status, 403);
    assert.equal((await fetch(connector.url, { headers: h })).status, 405);
  } finally {
    http.close();
    http.closeAllConnections();
  }
});

test("month agent: instructions name every tool and keep figures in code", () => {
  for (const t of tools) assert.ok(monthInstructions.includes(t), t);
  assert.match(monthInstructions, /create_sub_agent once for every invoice/);
  assert.match(monthInstructions, /Never do arithmetic/);
});
