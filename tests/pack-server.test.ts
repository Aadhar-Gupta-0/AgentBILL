// Dispute-pack API contract tests. The audit runner and the packer here are labeled test
// doubles: nothing in this file is a model result or a TrueForge session. The real agent runs
// in tests/pack-runtime.test.ts.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/server.ts";
import { Runs } from "../src/runs/store.ts";
import { refsOf, load, solve } from "../src/policy.ts";
import { explain } from "../src/evidence.ts";
import { ALL_LINES } from "../src/pack.ts";
import type { PackJob, Packer } from "../src/pack-job.ts";
import type { Runner, Snapshot } from "../src/runs/types.ts";

// TEST DOUBLE audit runner: reads everything, compiles, and decides as told.
const auditor =
  (choice: "allow" | "deny"): Runner =>
  async (a, onEvent) => {
    onEvent({ kind: "session", url: "http://127.0.0.1:9/sessions/audit" });
    for (const t of ["read_invoice", "read_terms", "read_history"]) a.read(t);
    const refs = refsOf(a.x);
    for (const t of ["get_assignments", "get_bank_summary"]) a.read(t, refs);
    const flags = a.x.proofs.filter((p) => refs.includes(p.ref) && (p.pending || p.reversed)).map((p) => p.ref);
    if (flags.length) a.read("inspect_adjustments", flags);
    a.read("read_bank_control");
    const res = a.read("compile_review") as { payment?: unknown };
    if (res.payment) {
      onEvent({ kind: "pending", callId: "call" });
      onEvent({ kind: "decision", choice });
      if (choice === "allow") a.post(a.review!);
    }
    onEvent({ kind: "terminal", status: "done" });
    return { status: "done", choice };
  };
// TEST DOUBLE packer: walks the job the way the TrueForge turn loop does.
function packing(o: { lines?: (kept: string[]) => string[]; note?: string } = {}) {
  const jobs: PackJob[] = [];
  const packer: Packer = async (job) => {
    jobs.push(job);
    job.sessionId = "pack-session";
    job.turnId = "pack-turn";
    const review = job.read(job.review.run_id);
    const refs = review.exceptions.map((e) => e.ref);
    const q = job.ask("Which questioned lines should the letter include?", [ALL_LINES, ...refs.map((r) => "Leave out " + r)]);
    const answer = (await q.answer) ?? "";
    job.answered(answer); // the real loop records the stream's echo
    const out = /^Leave out (.+)$/.exec(answer)?.[1].split(/[ ,]+/) ?? [];
    const kept = refs.filter((r) => !out.includes(r));
    try {
      job.submit({ lines: o.lines ? o.lines(kept) : kept, cover_note: o.note ?? "Please see the questioned references below.", tone: "neutral" });
      job.end("READY");
    } catch (e) {
      job.end("REJECTED", String(e).slice(0, 200));
    }
  };
  return { packer, jobs };
}

const open: (() => void)[] = [];
after(() => open.forEach((f) => f()));
async function boot(runner: Runner, packer?: Packer) {
  const runs = new Runs({ runner, packer, mode: "fixture" });
  const app = createApp({ runs, desk: "no-such-desk-dir" });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  const port = (app.address() as AddressInfo).port;
  open.push(() => {
    app.close();
    app.closeAllConnections();
    runs.close();
  });
  const call = (method: string, path: string, body?: string | Uint8Array, headers: Record<string, string> = {}) =>
    new Promise<{ status: number; json: any; text: string; headers: Record<string, unknown> }>((res, rej) => {
      const req = request(
        { host: "127.0.0.1", port, method, path, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers } },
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
  const snap = async (id: string) => (await call("GET", "/api/runs/" + id)).json as Snapshot;
  const finished = async (file: string, ...states: string[]) => {
    const r = await call("POST", "/api/runs", readFileSync(file));
    assert.equal(r.status, 202);
    for (let i = 0; i < 400; i++) {
      const s = await snap(r.json.id);
      if (states.includes(s.state)) return s;
      await wait(5);
    }
    throw Error("run did not reach " + states);
  };
  const pack = async (id: string, ...states: string[]) => {
    for (let i = 0; i < 400; i++) {
      const s = await snap(id);
      if (s.pack && states.includes(s.pack.state) && (s.pack.state !== "QUESTION" || s.pack.question)) return s.pack;
      await wait(5);
    }
    throw Error("pack did not reach " + states + ": " + JSON.stringify((await snap(id)).pack));
  };
  return { call, snap, finished, pack, runs };
}
const answer = (question: string, text: string) => JSON.stringify({ question, answer: text });

test("a finished run with a dispute: start, question to the desk, answer back, letter on the snapshot", async () => {
  const { packer, jobs } = packing();
  const s = await boot(auditor("allow"), packer);
  const run = await s.finished("eval/cases/02-mixed.json", "SUBMITTED");
  assert.ok(!("pack" in run), "no pack key before one is started");
  const started = await s.call("POST", `/api/runs/${run.id}/dispute-pack`);
  assert.equal(started.status, 202);
  assert.deepEqual(started.json, { id: run.id, pack: "RUNNING" });
  const asking = await s.pack(run.id, "QUESTION");
  assert.match(asking.question!.question, /Which questioned lines/);
  assert.equal(asking.question!.options[0], ALL_LINES);
  assert.equal(asking.letter, null);
  // A second start while one is in flight is refused, and so is an answer to another question.
  assert.equal((await s.call("POST", `/api/runs/${run.id}/dispute-pack`)).json.error, "PACK_RUNNING");
  assert.equal((await s.call("POST", `/api/runs/${run.id}/dispute-pack/answer`, answer("not-the-question", "x"))).status, 409);
  assert.equal((await s.call("POST", `/api/runs/${run.id}/dispute-pack/answer`, "{")).status, 400);
  assert.equal((await s.call("POST", `/api/runs/${run.id}/dispute-pack/answer`, answer(asking.question!.id, " "))).status, 400);
  assert.equal((await s.call("POST", `/api/runs/${run.id}/dispute-pack/answer`, answer(asking.question!.id, "x"), { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await s.call("GET", `/api/runs/${run.id}/dispute-pack/letter`)).status, 404, "no letter yet");
  const sent = await s.call("POST", `/api/runs/${run.id}/dispute-pack/answer`, answer(asking.question!.id, "Leave out B"));
  assert.deepEqual([sent.status, sent.json], [200, { ok: true }]);
  assert.equal((await s.call("POST", `/api/runs/${run.id}/dispute-pack/answer`, answer(asking.question!.id, "Leave out C"))).status, 409, "one answer per question");
  const ready = await s.pack(run.id, "READY");
  assert.deepEqual(ready.answers.map((a) => a.answer), ["Leave out B"]);
  assert.deepEqual(ready.selected, ["C", "D", "E"]);
  assert.deepEqual(ready.omitted, ["B"]);
  assert.equal(ready.total, 4500);
  assert.equal(ready.sessionId, "pack-session");
  assert.equal(ready.turnId, "pack-turn");
  assert.ok(ready.letter!.includes("| **Total disputed** | | **4500** |"));
  const file = await s.call("GET", `/api/runs/${run.id}/dispute-pack/letter`);
  assert.equal(file.status, 200);
  assert.equal(file.text, ready.letter);
  assert.match(String(file.headers["content-type"]), /^text\/markdown/);
  assert.match(String(file.headers["content-disposition"]), /^attachment; filename="dispute-[0-9a-f]{8}\.md"$/);
  // The audit run itself is untouched: same state, same single receipt.
  const afterPack = await s.snap(run.id);
  assert.equal(afterPack.state, "SUBMITTED");
  assert.deepEqual(afterPack.receipt, run.receipt);
  assert.deepEqual(afterPack.projection, run.projection);
  // The pack worked on a frozen copy, not on the audit.
  assert.ok(Object.isFrozen(jobs[0].review));
  assert.ok(!("audit" in jobs[0]) && !JSON.stringify(jobs[0].review).includes("digest"));
  // A finished pack can be prepared again; the new one replaces it.
  assert.equal((await s.call("POST", `/api/runs/${run.id}/dispute-pack`)).status, 202);
  const again = await s.pack(run.id, "QUESTION");
  await s.call("POST", `/api/runs/${run.id}/dispute-pack/answer`, answer(again.question!.id, ALL_LINES));
  assert.equal((await s.pack(run.id, "READY")).total, 7500);
});

test("letter rows and total equal the draft for held, denied and nothing-due runs", async () => {
  const { packer } = packing();
  for (const [file, choice, state] of [
    ["eval/cases/40-no-split-mixed.json", "allow", "HOLD"],
    ["eval/cases/02-mixed.json", "deny", "DENIED"],
    ["qa/blind/cases/b05-leap-cutoff-min-amount.json", "allow", "NO_PAY"],
    ["qa/blind/cases/b43-hold-with-credit-and-paid.json", "allow", "HOLD"],
    ["qa/blind/cases/b07-rounding-dup-partial-credit.json", "allow", "SUBMITTED"],
  ] as const) {
    const s = await boot(auditor(choice), packer);
    const run = await s.finished(file, state);
    assert.equal((await s.call("POST", `/api/runs/${run.id}/dispute-pack`)).status, 202, file);
    const q = await s.pack(run.id, "QUESTION");
    await s.call("POST", `/api/runs/${run.id}/dispute-pack/answer`, answer(q.question!.id, ALL_LINES));
    const pack = await s.pack(run.id, "READY");
    const x = load(file),
      p = solve(x);
    assert.deepEqual(pack.rows, explain(x, p).draft, file);
    assert.equal(pack.total, p.dispute, file);
    assert.equal(pack.total, (run.projection as any).dispute, file);
  }
});

test("nothing to dispute is refused before any pack session is created", async () => {
  const { packer, jobs } = packing();
  const s = await boot(auditor("allow"), packer);
  for (const file of ["eval/cases/01-clean.json", "eval/cases/21-bank-gap.json", "eval/cases/14-credit-clears.json"]) {
    const run = await s.finished(file, "SUBMITTED", "STOP", "NO_PAY", "HOLD");
    assert.ok(!(run.projection as any)?.dispute, file + " has no dispute");
    const r = await s.call("POST", `/api/runs/${run.id}/dispute-pack`);
    assert.equal(r.status, 409, file);
    assert.equal(r.json.error, "NOTHING_TO_DISPUTE", file);
    assert.match(r.json.message, /Nothing to dispute/);
    assert.ok(!("pack" in (await s.snap(run.id))), "no pack recorded");
  }
  assert.equal(jobs.length, 0, "the packer was never invoked");
  assert.equal((await s.call("POST", "/api/runs/00000000-0000-4000-8000-000000000000/dispute-pack")).status, 404);
  assert.equal((await s.call("GET", `/api/runs/00000000-0000-4000-8000-000000000000/dispute-pack`)).status, 405);
});

test("a run that is still open cannot have a pack", async () => {
  const { packer, jobs } = packing();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const slow: Runner = async (a, onEvent) => {
    await gate;
    return auditor("allow")(a, onEvent);
  };
  const s = await boot(slow, packer);
  const r = await s.call("POST", "/api/runs", readFileSync("eval/cases/02-mixed.json"));
  const refused = await s.call("POST", `/api/runs/${r.json.id}/dispute-pack`);
  assert.deepEqual([refused.status, refused.json.error], [409, "NOT_FINISHED"]);
  release();
  assert.equal(jobs.length, 0);
});

test("a rejected pack serves no letter, and a server without a pack agent says so", async () => {
  const bad = packing({ note: "We will pay 424242 tomorrow." });
  const s = await boot(auditor("allow"), bad.packer);
  const run = await s.finished("eval/cases/02-mixed.json", "SUBMITTED");
  await s.call("POST", `/api/runs/${run.id}/dispute-pack`);
  const q = await s.pack(run.id, "QUESTION");
  await s.call("POST", `/api/runs/${run.id}/dispute-pack/answer`, answer(q.question!.id, ALL_LINES));
  const pack = await s.pack(run.id, "REJECTED");
  assert.equal(pack.letter, null);
  assert.equal(pack.total, null);
  assert.equal(pack.rejections[0].code, "FIGURE_NOT_IN_REVIEW");
  assert.equal((await s.call("GET", `/api/runs/${run.id}/dispute-pack/letter`)).status, 404);
  const none = await boot(auditor("allow"));
  const run2 = await none.finished("eval/cases/02-mixed.json", "SUBMITTED");
  const r = await none.call("POST", `/api/runs/${run2.id}/dispute-pack`);
  assert.deepEqual([r.status, r.json.error], [501, "UNAVAILABLE"]);
});
