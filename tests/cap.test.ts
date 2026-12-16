// Size limits: no limit on claim lines or proofs (it was 5 and 5, then 25 and 25); the
// 32,768-byte file limit is the only bound on rows. The invoice-level money caps are fixed:
// bank_net 25,000,000 and credited / paid 7,500,000.
// Offline: no model is called. The same boundary is checked in the product (src/policy.ts
// through the intake), the second implementation (qa/stress/oracle.mjs), the Python
// reference (eval/check.py, when python is installed) and the MCP read tools.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { refsOf, solve } from "../src/policy.ts";
import { LIMIT, safeParse } from "../src/runs/intake.ts";
import { Audit } from "../src/audit.ts";
import { expose } from "../src/mcp.ts";
import { citationProblems, investigate, suite } from "../qa/lib.ts";
// @ts-expect-error plain JavaScript module without types
import { answer } from "../qa/stress/oracle.mjs";

const plain = (v: unknown) => JSON.parse(JSON.stringify(v));
const ref = (i: number) => "R" + String(i + 1).padStart(2, "0");
/**
 * `claims` lines on distinct refs R01.. of 1,000 × position, and `proofs` proofs for R01..
 * Every fifth ref is still pending in full; the rest settled in full. Rate 10, split allowed.
 */
function invoice(claims: number, proofs: number) {
  const amount = (i: number) => 1000 * (i + 1);
  const pending = (i: number) => i % 5 === 4;
  const x = {
    invoice: "CAP-" + claims + "-" + proofs,
    cutoff: "2026-12-10",
    rate: 10,
    part: true,
    claims: Array.from({ length: claims }, (_, i) => ({
      id: "L" + (i + 1),
      ref: ref(i),
      amount: amount(i),
      note: "",
    })),
    proofs: Array.from({ length: proofs }, (_, i) => ({
      ref: ref(i),
      assigned: "2026-12-01",
      received: "2026-12-02",
      settled: pending(i) ? 0 : amount(i),
      reversed: 0,
      pending: pending(i) ? amount(i) : 0,
    })),
    bank_net: 0,
    credited: 0,
    paid: 0,
  };
  x.bank_net = x.proofs
    .slice(0, claims)
    .reduce((n, p) => n + p.settled - p.reversed, 0);
  return x;
}
const raw = (x: unknown) => JSON.stringify(x, null, 2) + "\n";
const parse = (x: unknown) => safeParse(Buffer.from(raw(x)));

test("25 claim lines are accepted and audited, and so are 26 and 100", () => {
  const x = invoice(25, 25);
  const l = parse(x);
  assert.equal(l.error, undefined);
  assert.equal(l.invoice!.claims.length, 25);
  const got = plain(solve(l.invoice!));
  // Worked by hand: fees are 100 × position, 1..25 sum to 325; the five pending refs
  // (5, 10, 15, 20, 25) carry 75 of that and 75,000 of the 325,000 claimed.
  assert.equal(Object.keys(got.rows).length, 25);
  assert.deepEqual(got.rows.R25, ["PENDING", 0, 0, 0]);
  assert.deepEqual(got.rows.R24, ["FULL", 24000, 2400, 0]);
  assert.deepEqual(
    [got.gross, got.earned, got.net_bill, got.due, got.dispute, got.action],
    [32500, 25000, 32500, 25000, 7500, "REVIEW"],
  );
  assert.equal(x.bank_net, 250000);
  assert.deepEqual(answer(raw(x)), got, "second implementation");

  // No row cap. Fees are 100 × position; every fifth ref is pending.
  for (const [n, gross, earned] of [
    [26, 35100, 27600],
    [100, 505000, 400000],
  ]) {
    const wide = parse(invoice(n, n));
    assert.equal(wide.error, undefined, n + " lines");
    const p = plain(solve(wide.invoice!));
    assert.equal(Object.keys(p.rows).length, n);
    assert.deepEqual(
      [p.gross, p.earned, p.due, p.action],
      [gross, earned, earned, "REVIEW"],
    );
    assert.deepEqual(answer(raw(invoice(n, n))), p, "second implementation");
  }
  // The file limit is the only bound on rows: 200 lines with proofs is over 32,768 bytes.
  assert.ok(Buffer.byteLength(raw(invoice(200, 200))) > LIMIT);
  assert.equal(parse(invoice(200, 200)).error, "FORMAT");
});

test("25 proofs are accepted, and so are 26", () => {
  const x = invoice(1, 25); // 24 proofs nobody claims are ignored, as before
  const l = parse(x);
  assert.equal(l.error, undefined);
  assert.equal(l.invoice!.proofs.length, 25);
  const got = plain(solve(l.invoice!));
  assert.deepEqual(got.rows, { R01: ["FULL", 1000, 100, 0] });
  assert.deepEqual(answer(raw(x)), got, "second implementation");

  const more = parse(invoice(1, 26));
  assert.equal(more.error, undefined);
  assert.deepEqual(plain(solve(more.invoice!)), got);
  assert.deepEqual(answer(raw(invoice(1, 26))), got);
});

test("money caps: bank 25,000,000, credits and payments 7,500,000", () => {
  const edit = (f: (x: ReturnType<typeof invoice>) => void) => {
    const x = invoice(2, 2);
    f(x);
    return x;
  };
  const bad = (f: (x: ReturnType<typeof invoice>) => void) => {
    const x = edit(f);
    assert.equal(parse(x).error, "FORMAT", JSON.stringify(x).slice(0, 80));
    assert.deepEqual(answer(raw(x)), { stop: "FORMAT" });
  };
  const ok = (f: (x: ReturnType<typeof invoice>) => void, stop: string) => {
    const x = edit(f);
    assert.equal(parse(x).error, undefined, JSON.stringify(x).slice(0, 80));
    // In range, so it is audited: the figure is simply wrong for this small invoice.
    assert.deepEqual(plain(solve(parse(x).invoice!)), { stop });
    assert.deepEqual(answer(raw(x)), { stop });
  };
  // One over each new cap is rejected; the cap itself, and one over each old cap, is read.
  bad((x) => (x.bank_net = 25000001));
  bad((x) => (x.credited = 7500001));
  bad((x) => (x.paid = 7500001));
  for (const v of [5000001, 25000000]) ok((x) => (x.bank_net = v), "BANK_GAP");
  for (const v of [1500001, 7500000]) ok((x) => (x.credited = v), "CREDIT");
  for (const v of [1500001, 7500000]) ok((x) => (x.paid = v), "PAID");
});

test("every per-line bound, the rate and the file limit are where they were", () => {
  const bad = (f: (x: ReturnType<typeof invoice>) => void) => {
    const x = invoice(2, 2);
    f(x);
    assert.equal(parse(x).error, "FORMAT", JSON.stringify(x).slice(0, 80));
    assert.deepEqual(answer(raw(x)), { stop: "FORMAT" });
  };
  bad((x) => (x.claims[0].amount = 1000001));
  bad((x) => (x.claims[0].amount = 0));
  bad((x) => (x.proofs[0].settled = 1000001));
  bad((x) => (x.proofs[0].reversed = 1000001));
  bad((x) => (x.proofs[0].pending = 1000001));
  bad((x) => (x.rate = 31));
  bad((x) => (x.rate = 0));
  bad((x) => (x.claims = []));
  bad((x) => (x.claims[0].note = "N".repeat(201)));
  bad((x) => (x.invoice = "A".repeat(17)));
  assert.equal(LIMIT, 32768);
});

// 25 lines of 1,000,000 at 30%, every token and note at full length: the largest invoice
// whose bank total fits the money cap. It reaches every money cap exactly. The largest intermediate value anywhere
// is one line's amount × rate + 50 = 30,000,050 and the largest total is 25,000,000, far
// inside the safe-integer range (9,007,199,254,740,991).
function largest() {
  const x = invoice(25, 25);
  x.invoice = "I".repeat(16);
  x.rate = 30;
  x.claims.forEach((c, i) => {
    c.id = "LINE-0000000000" + String.fromCharCode(65 + i);
    c.ref = "REF_00000000000" + String.fromCharCode(65 + i);
    c.amount = 1000000;
    c.note = "N".repeat(200);
  });
  x.proofs.forEach((p, i) => {
    p.ref = x.claims[i].ref;
    p.settled = 1000000;
    p.pending = 0;
  });
  x.bank_net = 25000000;
  return x;
}

test("the largest valid invoice fits the file limit and audits to the caps exactly", () => {
  const x = largest();
  assert.ok(Buffer.byteLength(raw(x)) <= LIMIT);
  const l = parse(x);
  assert.equal(l.error, undefined);
  const got = plain(solve(l.invoice!));
  assert.deepEqual(
    [got.gross, got.earned, got.net_bill, got.due, got.dispute, got.action],
    [7500000, 7500000, 7500000, 7500000, 0, "REVIEW"],
  );
  assert.deepEqual(answer(raw(x)), got, "second implementation");
  for (const n of [1000000 * 30 + 50, 25000000, 7500000])
    assert.ok(Number.isSafeInteger(n));
  const r = investigate(l.invoice!, "adaptive");
  assert.equal(r.proposed, 7500000);
  assert.deepEqual(citationProblems(l.invoice!, r.projection!, r.evidence), []);
  // Fully credited, or fully paid, at the cap: still in range, nothing left to pay.
  for (const k of ["credited", "paid"] as const) {
    const y = largest();
    y[k] = 7500000;
    const p = plain(solve(parse(y).invoice!));
    assert.deepEqual([p.due, p.action], [0, "NO_PAY"], k);
    assert.deepEqual(answer(raw(y)), p, k);
  }
});

test("a complete investigation of 25 refs batches them and proposes the exact due", () => {
  const x = parse(invoice(25, 25)).invoice!;
  const r = investigate(x, "adaptive");
  assert.equal(r.status, "REVIEW");
  assert.equal(r.proposed, 25000);
  assert.equal(r.ceiling, 25000);
  assert.equal(r.ledgerBeforeApproval, null);
  assert.deepEqual(citationProblems(x, r.projection!, r.evidence), []);
  const call = (tool: string) => r.calls.filter((c) => c.tool === tool);
  for (const t of ["get_assignments", "get_bank_summary"]) {
    assert.equal(call(t).length, 1, t + " is one batched call");
    assert.deepEqual(call(t)[0].refs, refsOf(x));
  }
  assert.deepEqual(call("inspect_adjustments")[0].refs, [
    "R05",
    "R10",
    "R15",
    "R20",
    "R25",
  ]);
  assert.deepEqual(investigate(x, "full").projection, r.projection);
});

const rpc = async (
  c: { url: string; auth: { headers: Record<string, string> } },
  method: string,
  params: unknown = {},
) =>
  (await (
    await fetch(c.url, {
      method: "POST",
      headers: {
        ...c.auth.headers,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    })
  ).json()) as {
    error?: { message: string };
    result?: {
      isError?: boolean;
      content?: { text: string }[];
      tools?: { name: string; inputSchema: any }[];
    };
  };

test("MCP read tools take every ref in one call, with no limit on how many", async () => {
  const a = new Audit(parse(invoice(40, 40)).invoice!);
  const { http, connectors } = await expose(a);
  try {
    const [ev] = connectors;
    const tools = (await rpc(ev, "tools/list")).result!.tools!;
    const refs = refsOf(a.x);
    assert.equal(refs.length, 40);
    for (const name of [
      "get_assignments",
      "get_bank_summary",
      "inspect_adjustments",
    ]) {
      const schema = tools.find((t) => t.name === name)!.inputSchema;
      assert.equal(schema.properties.refs.maxItems, undefined, name);
      assert.equal(schema.properties.refs.minItems, 1, name);
      const ok = await rpc(ev, "tools/call", { name, arguments: { refs } });
      assert.ok(!ok.error && !ok.result?.isError, name + " 40 refs");
      const records = JSON.parse(ok.result!.content![0].text).records;
      assert.deepEqual(
        records.map((r: { ref: string }) => r.ref),
        refs,
      );
    }
  } finally {
    http.close();
    http.closeAllConnections();
    a.db.close();
  }
});

test("the Python reference has no row cap either, and the same money caps", (t) => {
  const python = ["python", "python3"].find(
    (p) => spawnSync(p, ["--version"]).status === 0,
  );
  if (!python) return t.skip("python is not installed");
  const dir = mkdtempSync(join(tmpdir(), "agentbill-cap-"));
  try {
    let serial = 0;
    const check = (
      claims: number,
      proofs: number,
      x: object = invoice(claims, proofs),
    ) => {
      const file = join(dir, `c${claims}-p${proofs}-${++serial}.json`);
      writeFileSync(file, raw(x));
      const out = spawnSync(python, ["eval/check.py", "--case", file], {
        encoding: "utf8",
      });
      assert.equal(out.status, 0, out.stderr);
      const want = parse(x);
      assert.deepEqual(
        JSON.parse(out.stdout),
        want.error ? { stop: "FORMAT" } : plain(solve(want.invoice)),
        `${claims} claims, ${proofs} proofs`,
      );
      return JSON.parse(out.stdout);
    };
    assert.equal(check(25, 25).action, "REVIEW");
    assert.equal(check(26, 26).action, "REVIEW");
    assert.deepEqual(check(26, 25), { stop: "PROOF" });
    assert.equal(check(1, 26).action, "REVIEW");
    assert.equal(check(100, 100).due, 400000);
    assert.equal(check(25, 25, largest()).due, 7500000);
    const edit = (k: "bank_net" | "credited" | "paid", v: number) => {
      const x = invoice(2, 2);
      x[k] = v;
      return x;
    };
    for (const [k, v, stop] of [
      ["bank_net", 25000000, "BANK_GAP"],
      ["bank_net", 25000001, "FORMAT"],
      ["credited", 7500000, "CREDIT"],
      ["credited", 7500001, "FORMAT"],
      ["paid", 7500000, "PAID"],
      ["paid", 7500001, "FORMAT"],
    ] as const)
      assert.deepEqual(check(2, 2, edit(k, v)), { stop }, k + " " + v);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The blind suite froze b34 as "six claims → FORMAT" while the cap was 5. Raising the cap
// retired that file; it is kept byte for byte so the run recorded on it still verifies. With
// no upper cap, b34 now probes the lower bound: an invoice needs at least one claim line.
test("b34: the retired six-claim case is preserved; b34 now holds the lower bound", () => {
  const retired = suite("qa/blind/retired");
  assert.deepEqual(retired.gold, { "b34-six-claims.json": { stop: "FORMAT" } });
  const bytes = readFileSync("qa/blind/retired/cases/b34-six-claims.json");
  const recorded = JSON.parse(
    readFileSync("qa/live/runs/b34-six-claims.adaptive.allow.json", "utf8"),
  );
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    recorded.inputSha256,
    "same bytes the recorded run was made on",
  );
  // With no cap those six claims are a valid file; the sixth has no proof.
  assert.deepEqual(answer(bytes.toString("utf8")), { stop: "PROOF" });
  assert.deepEqual(plain(solve(safeParse(bytes).invoice!)), { stop: "PROOF" });

  const blind = suite("qa/blind");
  assert.equal(blind.names.length, 47);
  assert.ok(!blind.names.includes("b34-six-claims.json"));
  assert.ok(!blind.names.includes("b34-26-claims.json"));
  assert.deepEqual(blind.gold["b34-no-claims.json"], { stop: "FORMAT" });
  const now = readFileSync("qa/blind/cases/b34-no-claims.json");
  const x = JSON.parse(now.toString("utf8"));
  assert.deepEqual([x.claims.length, x.proofs.length], [0, 1]);
  assert.deepEqual(safeParse(now), { error: "FORMAT", pointer: "/claims" });
  assert.deepEqual(answer(now.toString("utf8")), { stop: "FORMAT" });
  // One claim line and the same file is valid: the empty list is its only fault.
  x.claims.push({ id: "L1", ref: "R01", amount: 100, note: "" });
  x.bank_net = 100;
  assert.equal(parse(x).error, undefined);
  assert.equal(plain(solve(parse(x).invoice!)).action, "REVIEW");
});
