// Runtime regression tests: real local TrueForge server + SDK, scripted OpenAI-compatible
// model (a protocol fixture, NOT model reasoning). Each scenario scripts a misbehaving or
// well-behaved model and checks events, approvals and the mock ledger.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { TrueForge } from "@truefoundry/trueforge-sdk";
import { runtime } from "../src/runtime.ts";
import { forgeRunner, redact } from "../src/runs/forge-runner.ts";
import {
  run,
  defaultParams,
  effectiveParams,
  instructions,
  promptVersion,
  type RunEvent,
} from "../src/forge.ts";
import { Audit, write } from "../src/audit.ts";
import { load } from "../src/policy.ts";
import { request } from "node:http";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/server.ts";
import { Runs } from "../src/runs/store.ts";
import type { Snapshot } from "../src/runs/types.ts";
// @ts-expect-error plain JavaScript module without types
import { render } from "../qa/csv.mjs";

type Call = { name: string; args?: unknown };
type View = {
  called: string[];
  result: (name: string) => any;
  count: (name: string) => number;
};
type Plan = (v: View) => Call[] | string;

/** Playbook-following script with hooks for misbehaviour. */
const playbook =
  (opts: { pay?: (p: any) => Call[]; afterPay?: (v: View) => Call[] | undefined } = {}): Plan =>
  (v) => {
    const inv = v.result("read_invoice");
    const refs = inv ? [...new Set(inv.claims.map((c: any) => c.ref))] : [];
    const flagged = (v.result("get_bank_summary")?.records ?? [])
      .filter((r: any) => r.has_adjustments)
      .map((r: any) => r.ref);
    const order: Call[] = [
      { name: "read_invoice" },
      { name: "read_terms" },
      { name: "read_history" },
      { name: "get_assignments", args: { refs } },
      { name: "get_bank_summary", args: { refs } },
      ...(flagged.length ? [{ name: "inspect_adjustments", args: { refs: flagged } }] : []),
      { name: "read_bank_control" },
      { name: "compile_review" },
    ];
    const next = order.find((c) => !v.called.includes(c.name));
    if (next) return [next];
    const payment = v.result("compile_review")?.payment;
    if (!payment) return "Scripted fixture finished without payment.";
    if (!v.count(write)) return opts.pay ? opts.pay(payment) : [{ name: write, args: payment }];
    const extra = opts.afterPay?.(v);
    if (extra) return extra;
    if (!v.count("get_receipt")) return [{ name: "get_receipt" }];
    return "Scripted fixture finished.";
  };

/** OpenAI-compatible streaming endpoint driven by the current plan. */
async function scripted() {
  let plan: Plan = playbook();
  // When set, every model request is refused with this HTTP status and body, as a live
  // provider does for a bad key, an unsupported parameter or an outage.
  let refuse: { status: number; body: unknown } | null = null;
  // Provider parameters of every model request as TrueForge sent them (messages/tools omitted).
  const requests: Record<string, unknown>[] = [];
  const server: Server = createServer(async (req, res) => {
    let body = "";
    for await (const b of req) body += b;
    const data = JSON.parse(body);
    const { messages: _m, tools: _t, ...sent } = data;
    requests.push(sent);
    if (refuse) {
      res.writeHead(refuse.status, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(refuse.body));
    }
    const msgs: any[] = data.messages ?? [];
    const tools: string[] = (data.tools ?? []).map((t: any) => t.function.name);
    const toolCalls = msgs.flatMap((m) => m.tool_calls ?? []);
    const base = (n: string) => n.replace(/^.*?__/, "");
    const view: View = {
      called: toolCalls.map((c) => base(c.function.name)),
      count: (n) => toolCalls.filter((c) => base(c.function.name) === n).length,
      result(n) {
        const call = [...toolCalls].reverse().find((c) => base(c.function.name) === n);
        const content = call && msgs.find((m) => m.tool_call_id === call.id)?.content;
        if (!content) return;
        let value: any;
        try {
          value = JSON.parse(typeof content === "string" ? content : JSON.stringify(content));
        } catch {
          return;
        }
        for (let i = 0; i < 4; i++) {
          if (Array.isArray(value)) value = value[0];
          else if (value?.text) value = JSON.parse(value.text);
          else if (value?.content) value = value.content;
          else break;
        }
        return value;
      },
    };
    const step = plan(view);
    const id = "chatcmpl-" + randomUUID();
    const chunk = (delta: unknown, finish: string | null) =>
      "data: " +
      JSON.stringify({
        id,
        created: Math.floor(Date.now() / 1000),
        model: data.model,
        object: "chat.completion.chunk",
        choices: [{ index: 0, delta, finish_reason: finish }],
      }) +
      "\n\n";
    const delta =
      typeof step === "string"
        ? { role: "assistant", content: step }
        : {
            role: "assistant",
            tool_calls: step.map((c, index) => ({
              index,
              id: "call_" + randomUUID(),
              type: "function",
              function: {
                name: tools.find((t) => base(t) === c.name) ?? c.name,
                arguments: JSON.stringify(c.args ?? {}),
              },
            })),
          };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(
      chunk(delta, null) +
        chunk({}, typeof step === "string" ? "stop" : "tool_calls") +
        "data: [DONE]\n\n",
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("listen");
  return {
    server,
    url: "http://127.0.0.1:" + addr.port + "/v1",
    requests,
    use(p: Plan) {
      plan = p;
      refuse = null;
    },
    refuse(status: number, body: unknown) {
      refuse = { status, body };
    },
  };
}

let rt: Awaited<ReturnType<typeof runtime>>;
let fake: Awaited<ReturnType<typeof scripted>>;
const model = () => ({ url: fake.url, key: "fixture", id: "fixture" });
const audit = (file: string) => new Audit(load("eval/cases/" + file + ".json"));

before(async () => {
  rt = await runtime(true);
  fake = await scripted();
});
after(() => {
  // Startup can fail (see tests/startup.test.ts); report that failure, not a teardown crash.
  (rt as typeof rt | undefined)?.close();
  const f = fake as typeof fake | undefined;
  f?.server.closeAllConnections();
  f?.server.close();
});

async function go(
  file: string,
  plan: Plan,
  decide: ((id: string) => Promise<"allow" | "deny">) | null,
  client: TrueForge = rt.client,
) {
  fake.use(plan);
  const a = audit(file);
  const seen: RunEvent[] = [];
  const r = await run(client, a, model(), decide, rt.baseUrl, (e) => seen.push(e));
  return { a, r, seen };
}

test("callback reports session, pending, allow and terminal in order (02 mixed)", async () => {
  fake.use(playbook());
  const a = audit("02-mixed");
  const seen: RunEvent[] = [];
  let asked = 0;
  const r = await run(
    rt.client,
    a,
    model(),
    async (id) => {
      asked++;
      assert.equal(a.receipt(), null, "no debit before approval");
      assert.equal(id, r_pending(seen), "decide receives the pending call ID");
      return "allow";
    },
    rt.baseUrl,
    (e) => seen.push(e),
  );
  assert.deepEqual(
    seen.map((e) => e.kind),
    ["session", "pending", "decision", "terminal"],
  );
  assert.deepEqual(seen[0], { kind: "session", url: rt.baseUrl + "/sessions/" + r.session });
  assert.deepEqual(seen[1], { kind: "pending", callId: r.pending });
  assert.deepEqual(seen[2], { kind: "decision", choice: "allow" });
  assert.deepEqual(seen[3], { kind: "terminal", status: "done" });
  assert.equal(asked, 1);
  assert.equal(r.receipt?.amount, 7500);
  assert.ok(!JSON.stringify(seen).includes("fixture"), "no model credential in events");
  const pay = r.calls.find((c) => c.id === r.pending)!;
  assert.equal(pay.tool, write);
  assert.match(pay.server!, /^ab-bank-/);
  assert.deepEqual(pay.args, { ...a.review });
  assert.deepEqual(
    r.calls.find((c) => c.tool === "inspect_adjustments")?.args,
    { refs: ["B", "D", "E"] },
  );
  assert.ok(r.calls.every((c) => c.ms !== null && c.bytes! > 0));
  assert.equal(r.promptVersion, promptVersion);
  assert.ok(r.timing.toApprovalMs !== null && r.timing.activeMs <= r.timing.totalMs);
  assert.deepEqual(r.guarded, []);
  a.db.close();
});
function r_pending(seen: RunEvent[]) {
  const p = seen.find((e) => e.kind === "pending");
  return p && p.kind === "pending" ? p.callId : "";
}

test("deny leaves zero debit and a retried payment is refused without a second prompt (01 clean)", async () => {
  let asked = 0;
  const { a, r, seen } = await go(
    "01-clean",
    playbook({
      afterPay: (v) => (v.count(write) < 2 ? [{ name: write, args: v.result("compile_review").payment }] : undefined),
    }),
    async () => {
      asked++;
      return "deny";
    },
  );
  assert.equal(asked, 1, "human asked once");
  assert.equal(r.receipt, null);
  assert.equal(r.choice, "deny");
  assert.deepEqual(
    seen.map((e) => e.kind),
    ["session", "pending", "decision", "terminal"],
  );
  assert.deepEqual(seen.at(-1), { kind: "terminal", status: "DENIED" });
  assert.equal(r.guarded.length, 1);
  assert.match(r.guarded[0].reason, /repeat request/);
  assert.equal(r.status, "DENIED");
  a.db.close();
});

test("a payment whose arguments differ from the compiled review never reaches the human", async () => {
  let asked = 0;
  const { a, r, seen } = await go(
    "01-clean",
    playbook({ pay: (p) => [{ name: write, args: { ...p, amount: p.amount + 1 } }] }),
    async () => {
      asked++;
      return "allow";
    },
  );
  assert.equal(asked, 0);
  assert.equal(r.receipt, null);
  assert.ok(!seen.some((e) => e.kind === "pending" || e.kind === "decision"));
  assert.match(r.guarded[0].reason, /differ/);
  assert.equal(seen.at(-1)?.kind, "terminal");
  a.db.close();
});

test("two payment calls in one model step: one prompt, one receipt", async () => {
  let asked = 0;
  const { a, r } = await go(
    "02-mixed",
    playbook({ pay: (p) => [{ name: write, args: p }, { name: write, args: p }] }),
    async () => {
      asked++;
      return "allow";
    },
  );
  assert.equal(asked, 1);
  assert.equal(r.receipt?.amount, 7500);
  assert.equal(r.guarded.length, 1);
  assert.match(r.guarded[0].reason, /second concurrent/);
  const rows = a.db.prepare("SELECT COUNT(*) AS n FROM receipts").get() as { n: number };
  assert.equal(rows.n, 1);
  a.db.close();
});

test("HOLD and BANK_GAP produce no payment request (40, 37)", async () => {
  for (const file of ["40-no-split-mixed", "37-bank-short"]) {
    const { a, r, seen } = await go(file, playbook(), async () => {
      throw Error("must not ask");
    });
    assert.deepEqual(seen.map((e) => e.kind), ["session", "terminal"]);
    assert.equal(r.pending, "");
    assert.equal(r.receipt, null);
    a.db.close();
  }
});

test("a dropped event stream resumes the same turn from the cursor without a duplicate debit", async () => {
  let cut = false;
  const lossy: typeof fetch = async (input, init) => {
    const res = await fetch(input, init);
    if (cut || !res.headers.get("content-type")?.includes("text/event-stream") || !res.body)
      return res;
    cut = true;
    const reader = res.body.getReader();
    let events = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(ctl) {
        const { done, value } = await reader.read();
        if (done) return ctl.close();
        const text = new TextDecoder().decode(value);
        const parts = text.split("\n\n");
        let keep = "";
        for (let i = 0; i < parts.length - 1; i++) {
          keep += parts[i] + "\n\n";
          if (++events >= 6) {
            ctl.enqueue(new TextEncoder().encode(keep));
            void reader.cancel();
            return ctl.close();
          }
        }
        ctl.enqueue(new TextEncoder().encode(keep + parts.at(-1)));
      },
    });
    return new Response(body, { status: res.status, headers: res.headers });
  };
  const client = new TrueForge({ baseUrl: rt.baseUrl, fetch: lossy });
  let asked = 0;
  const { a, r, seen } = await go(
    "02-mixed",
    playbook(),
    async () => {
      asked++;
      return "allow";
    },
    client,
  );
  assert.ok(cut, "stream was truncated");
  assert.equal(asked, 1);
  assert.equal(r.status, "done");
  assert.equal(r.receipt?.amount, 7500);
  assert.equal(seen.filter((e) => e.kind === "pending").length, 1);
  assert.equal(r.events.filter((e) => e === "tool.approval_required").length, 1);
  console.log("reconnects after truncation:", r.reconnects);
  a.db.close();
});

test("concurrent runs with the same invoice ID share one provider and keep separate receipts", async () => {
  fake.use(playbook());
  const before = (await rt.client.settings.modelProviders.list()).data.filter((p) =>
    JSON.stringify(p).includes(fake.url),
  ).length;
  const [x, y] = [audit("01-clean"), audit("01-clean")];
  const allow = async () => "allow" as const;
  const [rx, ry] = await Promise.all([
    run(rt.client, x, model(), allow, rt.baseUrl),
    run(rt.client, y, model(), allow, rt.baseUrl),
  ]);
  const providers = (await rt.client.settings.modelProviders.list()).data.filter((p) =>
    JSON.stringify(p).includes(fake.url),
  ).length;
  assert.equal(providers, Math.max(before, 1), "provider registered once per client");
  assert.notEqual(rx.session, ry.session);
  assert.equal(rx.receipt?.amount, 5000);
  assert.equal(ry.receipt?.amount, 5000);
  assert.notEqual(rx.receipt?.id, ry.receipt?.id);
  x.db.close();
  y.db.close();
});

test("a failure inside the run still emits one terminal event", async () => {
  const { a } = { a: audit("01-clean") };
  fake.use(playbook());
  const seen: RunEvent[] = [];
  await assert.rejects(
    run(rt.client, a, model(), async () => {
      await wait(10);
      throw Error("operator closed");
    }, rt.baseUrl, (e) => seen.push(e)),
    /operator closed/,
  );
  assert.deepEqual(seen.at(-1), { kind: "terminal", status: "failed" });
  assert.equal(seen.filter((e) => e.kind === "terminal").length, 1);
  assert.equal(a.receipt(), null);
  const first = seen[0];
  assert.equal(first.kind, "session");
  const sid = first.kind === "session" ? first.url.split("/").at(-1)! : "";
  const states: string[] = [];
  for await (const t of await rt.client.sessions.listTurns(sid)) states.push(t.state.status);
  assert.deepEqual(states, ["cancelled"], "no approval left pending after a failed run");
  a.db.close();
});

test("saved instructions contain no case names, refs or expected answers", () => {
  for (const banned of [/\b\d{2}-[a-z]/, /INV\d/, /7,?500|5,?000|6,?500/, /\b[A-E], [A-E]\b/])
    assert.doesNotMatch(instructions, banned);
  assert.match(promptVersion, /^[0-9a-f]{12}$/);
});

/** Native mode (decide = null), as the server uses it: a person answers in the TrueForge UI.
 *  The UI click is simulated with the same SDK approval event the UI sends. */
async function nativeRun(file: string, plan: Plan, answer: "allow" | "deny", delayMs: number) {
  fake.use(plan);
  const a = audit(file);
  const seen: RunEvent[] = [];
  let sid = "";
  const r = await run(rt.client, a, model(), null, rt.baseUrl, (e) => {
    seen.push(e);
    if (e.kind === "session") sid = e.url.split("/").at(-1)!;
    if (e.kind === "pending")
      void (async () => {
        await wait(delayMs);
        assert.equal(a.receipt(), null, "no debit while waiting for the person");
        let turn = "";
        for await (const t of await rt.client.sessions.listTurns(sid)) turn = t.id;
        const ev = (await rt.client.sessions.listTurnEvents(sid, turn)) as AsyncIterable<any>;
        let threadId = "main";
        for await (const x of ev) if (x.type === "tool.approval_required") threadId = x.threadId;
        await rt.client.sessions.createTurnEvents(sid, turn, {
          events: [
            {
              type: "user.tool_approval",
              threadId,
              toolCallId: e.callId,
              approval: { status: answer },
            },
          ],
        });
      })();
  });
  return { a, r, seen };
}

test("native approval: run waits for the person, then one receipt (02 mixed)", async () => {
  const { a, r, seen } = await nativeRun("02-mixed", playbook(), "allow", 400);
  assert.deepEqual(seen.map((e) => e.kind), ["session", "pending", "decision", "terminal"]);
  assert.deepEqual(seen[2], { kind: "decision", choice: "allow" });
  assert.equal(r.receipt?.amount, 7500);
  assert.ok(r.timing.humanWaitMs >= 350, "human wait measured separately");
  a.db.close();
});

test("native denial: retried payment is denied by the guard, no second prompt (01 clean)", async () => {
  const { a, r, seen } = await nativeRun(
    "01-clean",
    playbook({
      afterPay: (v) => (v.count(write) < 2 ? [{ name: write, args: v.result("compile_review").payment }] : undefined),
    }),
    "deny",
    50,
  );
  assert.equal(seen.filter((e) => e.kind === "pending").length, 1);
  assert.deepEqual(seen[2], { kind: "decision", choice: "deny" });
  assert.equal(r.receipt, null);
  assert.match(r.guarded[0]?.reason ?? "", /repeat request/);
  assert.deepEqual(seen.at(-1), { kind: "terminal", status: "DENIED" });
  assert.equal(r.status, "DENIED");
  a.db.close();
});

test("a stream that cannot be resumed ends INCOMPLETE after 3 resubscribes, without throwing", async () => {
  let streams = 0;
  const dead: typeof fetch = async (input, init) => {
    const res = await fetch(input, init);
    if (!res.headers.get("content-type")?.includes("text/event-stream") || !res.body) return res;
    const n = streams++;
    const reader = res.body.getReader();
    let events = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(ctl) {
        // First stream: pass 3 events, later streams: nothing.
        if (n > 0) {
          void reader.cancel();
          return ctl.close();
        }
        const { done, value } = await reader.read();
        if (done) return ctl.close();
        const parts = new TextDecoder().decode(value).split("\n\n");
        let keep = "";
        for (let i = 0; i < parts.length - 1; i++) {
          keep += parts[i] + "\n\n";
          if (++events >= 3) {
            ctl.enqueue(new TextEncoder().encode(keep));
            void reader.cancel();
            return ctl.close();
          }
        }
        ctl.enqueue(new TextEncoder().encode(keep + parts.at(-1)));
      },
    });
    return new Response(body, { status: res.status, headers: res.headers });
  };
  const client = new TrueForge({ baseUrl: rt.baseUrl, fetch: dead, maxRetries: 0 });
  const { a, r, seen } = await go("02-mixed", playbook(), async () => "allow", client);
  assert.equal(r.status, "INCOMPLETE");
  assert.deepEqual(seen.at(-1), { kind: "terminal", status: "INCOMPLETE" });
  assert.equal(seen.filter((e) => e.kind === "terminal").length, 1);
  assert.equal(r.reconnects, 3);
  assert.equal(r.receipt, null, "no payment without an observed approval");
  const states: string[] = [];
  for await (const t of await rt.client.sessions.listTurns(r.session)) states.push(t.state.status);
  assert.deepEqual(states, ["cancelled"]);
  a.db.close();
});

test("result carries the final assistant text for the citation check", async () => {
  const { a, r } = await go("01-clean", playbook(), async () => "deny");
  assert.equal(r.output, "Scripted fixture finished.");
  a.db.close();
});

test("repair round: skipped adjustment detail is recovered in one step and the run still pays once (02)", async () => {
  // Scripted model skips inspect_adjustments, then on NEEDS_EVIDENCE reads every flagged ref at once
  // (saved instruction step 5). compile_review lists only the first missing ref per round.
  const plan: Plan = (v) => {
    const inv = v.result("read_invoice");
    const refs = inv ? [...new Set(inv.claims.map((c: any) => c.ref))] : [];
    if (!v.called.includes("read_invoice"))
      return [{ name: "read_invoice" }, { name: "read_terms" }, { name: "read_history" }, { name: "read_bank_control" }];
    if (!v.called.includes("get_bank_summary"))
      return [{ name: "get_assignments", args: { refs } }, { name: "get_bank_summary", args: { refs } }];
    const review = v.result("compile_review");
    if (!review || (review.status === "NEEDS_EVIDENCE" && v.count("compile_review") === 1 && !v.called.includes("inspect_adjustments")))
      return review
        ? [{
            name: "inspect_adjustments",
            args: {
              refs: v.result("get_bank_summary").records.filter((r: any) => r.has_adjustments).map((r: any) => r.ref),
            },
          }]
        : [{ name: "compile_review" }];
    if (review.status === "NEEDS_EVIDENCE") return [{ name: "compile_review" }];
    if (review.payment && !v.count(write)) return [{ name: write, args: review.payment }];
    if (review.payment && !v.count("get_receipt")) return [{ name: "get_receipt" }];
    return "Scripted fixture finished.";
  };
  const { a, r } = await go("02-mixed", plan, async () => "allow");
  assert.equal(a.repairs, 1, "one repair round");
  assert.deepEqual(r.calls.find((c) => c.tool === "inspect_adjustments")?.args, { refs: ["B", "D", "E"] });
  assert.equal(r.receipt?.amount, 7500);
  assert.ok(r.usage.modelCalls <= 8, "batched reads keep model calls low: " + r.usage.modelCalls);
  a.db.close();
});

test("effectiveParams: temperature 0 by default, caller keys override, null drops a key", () => {
  assert.deepEqual(defaultParams(), { temperature: 0 });
  assert.deepEqual(effectiveParams(undefined), { temperature: 0 });
  assert.deepEqual(effectiveParams({ maxTokens: 900 }), { temperature: 0, maxTokens: 900 });
  assert.deepEqual(effectiveParams({ temperature: 0.3 }), { temperature: 0.3 });
  assert.deepEqual(effectiveParams({ temperature: null }), {});
});

test("desk path: forge-runner's call (native approval, no MODEL_PARAMS) sends temperature 0", async () => {
  // src/runs/forge-runner.ts (ab/integration) calls run(client, audit, {url, key, id, params}, null,
  // baseUrl, onEvent) with params undefined when MODEL_PARAMS is unset: nativeRun is that call.
  fake.requests.length = 0;
  const { a, r } = await nativeRun("02-mixed", playbook(), "allow", 0);
  assert.equal(r.receipt?.amount, 7500);
  assert.deepEqual(r.params, { temperature: 0 });
  assert.ok(fake.requests.length >= 3, "model requests seen: " + fake.requests.length);
  for (const sent of fake.requests) assert.equal(sent.temperature, 0, JSON.stringify(sent));
  a.db.close();
});

test("MODEL_PARAMS overrides the default on the wire; null removes temperature", async () => {
  const runWith = async (params: Record<string, unknown>) => {
    fake.use(playbook());
    fake.requests.length = 0;
    const a = audit("01-clean");
    const r = await run(rt.client, a, { ...model(), params }, async () => "deny", rt.baseUrl);
    a.db.close();
    return { r, sent: [...fake.requests] };
  };
  const tuned = await runWith({ temperature: 0.3, maxTokens: 900 });
  assert.deepEqual(tuned.r.params, { temperature: 0.3, maxTokens: 900 });
  for (const s of tuned.sent) {
    assert.equal(s.temperature, 0.3);
    assert.ok(Object.entries(s).some(([k, v]) => /max.*tokens/i.test(k) && v === 900), JSON.stringify(s));
  }
  const bare = await runWith({ temperature: null });
  assert.deepEqual(bare.r.params, {});
  assert.ok(bare.sent.length > 0);
  for (const s of bare.sent) assert.equal("temperature" in s, false, JSON.stringify(s));
});

test("a provider that refuses the call ends the run with its error: no throw, no payment, one terminal", async () => {
  const a = audit("02-mixed");
  fake.refuse(400, {
    error: { message: "Unsupported value: 'temperature' does not support 0", type: "invalid_request_error" },
  });
  const seen: RunEvent[] = [];
  const r = await run(rt.client, a, model(), null, rt.baseUrl, (e) => seen.push(e));
  assert.equal(r.status, "error");
  assert.match(String(r.error), /400.*temperature/);
  assert.equal(a.receipt(), null);
  assert.equal(seen.filter((e) => e.kind === "terminal").length, 1);
  assert.equal(seen.some((e) => e.kind === "pending"), false);
  fake.use(playbook());
  a.db.close();
});

test("desk runner: a provider failure reaches the operator's terminal, so the live smoke is diagnosable", async () => {
  const a = audit("01-clean");
  fake.refuse(401, {
    error: { message: "Invalid API key provided: sk-proj-AbC1****xYz9", type: "authentication_error" },
  });
  const logged: string[] = [];
  const original = console.error;
  console.error = (...xs: unknown[]) => void logged.push(xs.map(String).join(" "));
  try {
    const r = await forgeRunner(rt.client, model(), rt.baseUrl)(a, () => {});
    assert.equal(r.status, "error");
  } finally {
    console.error = original;
  }
  assert.ok(logged.some((l) => /401/.test(l) && /Invalid API key/.test(l)), logged.join("\n"));
  assert.ok(!logged.join("\n").includes("sk-proj"), "a key-like string reached the log");
  assert.equal(a.receipt(), null);
  fake.use(playbook());
  a.db.close();
});

test("redact: removes the configured key and key-like strings, keeps the reason", () => {
  const k = "tfy-0123456789abcdef";
  const out = redact(`401 for ${k}; also sk-live_ABCDEF123456 rejected: temperature unsupported`, k);
  assert.ok(!out.includes(k) && !out.includes("sk-live"), out);
  assert.match(out, /temperature unsupported/);
  assert.ok(redact("x".repeat(500)).length <= 300);
});

test("desk server: a CSV upload reaches the same decision and amount as the JSON upload of the same case", async () => {
  // The real desk stack: HTTP upload → intake → Runs → forge-runner → local TrueForge, with the
  // scripted provider standing in for the model. The person's click is the SDK approval event.
  fake.use(playbook());
  const runs = new Runs({ runner: forgeRunner(rt.client, model(), rt.baseUrl), mode: "fixture", baseUrl: rt.baseUrl });
  const app = createApp({ runs, desk: "no-such-desk-dir" });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  let port = (app.address() as AddressInfo).port;
  // The CSV upload goes to a second desk: on one desk the same invoice, once paid, is refused.
  const runs2 = new Runs({ runner: forgeRunner(rt.client, model(), rt.baseUrl), mode: "fixture", baseUrl: rt.baseUrl });
  const app2 = createApp({ runs: runs2, desk: "no-such-desk-dir" });
  await new Promise<void>((r) => app2.listen(0, "127.0.0.1", r));
  const port2 = (app2.address() as AddressInfo).port;
  const call = (method: string, path: string, body?: Uint8Array, type?: string) =>
    new Promise<{ status: number; json: any }>((res, rej) => {
      const req = request({ host: "127.0.0.1", port, method, path, headers: type ? { "Content-Type": type } : {} }, (r) => {
        let text = "";
        r.setEncoding("utf8");
        r.on("data", (d) => (text += d));
        r.on("end", () => res({ status: r.statusCode!, json: JSON.parse(text) }));
      });
      req.on("error", rej);
      req.end(body);
    });
  const until = async (id: string, ...states: string[]) => {
    for (let i = 0; i < 600; i++) {
      const s = (await call("GET", "/api/runs/" + id)).json as Snapshot;
      if (states.includes(s.state)) return s;
      assert.ok(s.state === "RUNNING" || s.state === "PENDING", "unexpected state " + s.state + ": " + s.error);
      await wait(100);
    }
    throw Error("timeout waiting for " + states);
  };
  const approve = async (s: Snapshot) => {
    const sid = s.sessionUrl!.split("/").at(-1)!;
    let turn = "";
    for await (const t of await rt.client.sessions.listTurns(sid)) turn = t.id;
    const ev = (await rt.client.sessions.listTurnEvents(sid, turn)) as AsyncIterable<any>;
    let threadId = "main",
      toolCallId = "";
    for await (const x of ev)
      if (x.type === "tool.approval_required") {
        threadId = x.threadId;
        toolCallId = x.toolCalls.at(-1).id;
      }
    assert.ok(toolCallId, "a native approval is pending");
    await rt.client.sessions.createTurnEvents(sid, turn, {
      events: [{ type: "user.tool_approval", threadId, toolCallId, approval: { status: "allow" } }],
    });
  };
  const upload = async (body: Uint8Array, type: string, end: string) => {
    const r = await call("POST", "/api/runs", body, type);
    assert.equal(r.status, 202, JSON.stringify(r.json));
    let s = await until(r.json.id, "PENDING", end);
    const proposed = s.state === "PENDING" ? s.ceiling : 0;
    if (s.state === "PENDING") {
      assert.equal(s.receipt, null, "no debit before the person decides");
      await approve(s);
      // The receipt is served as soon as it exists. Wait for the scripted provider's last step
      // too, so both uploads are compared at the same, finished point of the run.
      for (let i = 0; i < 600 && !s.tools.some((t) => t.tool === "get_receipt"); i++) {
        await wait(100);
        s = await until(r.json.id, end);
      }
    }
    return { s, proposed };
  };
  const view = (s: Snapshot) => ({
    state: s.state,
    projection: s.projection,
    credited: s.credited,
    paid: s.paid,
    ceiling: s.ceiling,
    evidence: s.evidence && { ...s.evidence, items: s.evidence.items.filter((i) => i.label !== "Receipt") },
    tools: s.tools,
    amount: s.receipt?.amount ?? 0,
    destination: s.receipt?.destination ?? null,
    error: s.error,
  });
  try {
    // One REVIEW case, twice. HOLD and STOP from CSV are covered with a test double in
    // tests/server.test.ts, which keeps this real-runtime test to two runs.
    for (const [file, end, amount] of [["02-mixed", "SUBMITTED", 7500]] as const) {
      const json = readFileSync("eval/cases/" + file + ".json");
      const csv = Buffer.from(render(json) as string);
      const viaJson = await upload(json, "application/json", end);
      port = port2;
      const viaCsv = await upload(csv, "text/csv", end);
      assert.deepEqual(view(viaCsv.s), view(viaJson.s), file);
      assert.equal(viaCsv.proposed, viaJson.proposed, file);
      assert.equal(viaCsv.s.state, end, file);
      assert.equal(viaCsv.s.receipt?.amount ?? 0, amount, file);
      assert.equal(viaJson.s.receipt?.amount ?? 0, amount, file);
      assert.equal(viaCsv.s.source, "csv");
      assert.deepEqual(JSON.parse(viaCsv.s.converted!), JSON.parse(json.toString()), file);
      assert.equal("source" in viaJson.s, false);
    }
  } finally {
    for (const [a, r] of [[app, runs], [app2, runs2]] as const) {
      a.close();
      a.closeAllConnections();
      r.close();
    }
  }
});
