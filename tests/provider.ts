// Deterministic protocol fixture. Never used in live mode.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { write } from "../src/audit.ts";
import { isPackRequest, packReply } from "./pack-provider.ts";
import type { Lane } from "../src/forge.ts";
/**
 * lane picks the scripted tool order: "adaptive" follows the product playbook, "full-fetch"
 * reads every source for every claimed ref before compile_review.
 * Either way this is a script, not a model: it measures wiring, never model behaviour.
 * systemPrompts collects the system text of each request so tests can check which saved
 * instruction TrueForge actually sent.
 */
export async function provider(lane: Lane = "adaptive") {
  const systemPrompts: string[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const b of req) body += b;
    const data = JSON.parse(body);
    if (!data.messages) {
      console.log("unsupported test endpoint", req.url);
      res.writeHead(400).end();
      return;
    }
    // The dispute-pack agent has its own script (tests/pack-provider.ts).
    if (isPackRequest(data)) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(packReply(data));
      return;
    }
    const messages = data.messages;
    const sys = messages.find((m: any) => m.role === "system")?.content;
    systemPrompts.push(typeof sys === "string" ? sys : JSON.stringify(sys ?? null));
    const tools: string[] = (data.tools || []).map((t: any) => t.function.name);
    const names = messages
      .flatMap((m: any) => m.tool_calls || [])
      .map((c: any) => c.function.name);
    function prior(name: string) {
      const call = messages
        .flatMap((m: any) => m.tool_calls || [])
        .find((c: any) => c.function.name.endsWith(name));
      if (!call) return;
      const result = messages.find(
        (m: any) => m.tool_call_id === call.id,
      )?.content;
      if (!result) return;
      let value = JSON.parse(result);
      for (let i = 0; i < 4; i++) {
        if (Array.isArray(value)) value = value[0];
        else if (value?.text) value = JSON.parse(value.text);
        else if (value?.content) value = value.content;
        else break;
      }
      return value;
    }
    let next = "",
      args = {};
    try {
      const invoice = prior("read_invoice");
      const refs = invoice
        ? [...new Set(invoice.claims.map((c: any) => c.ref))]
        : [];
      const summary = prior("get_bank_summary");
      const flagged =
        summary?.records
          .filter((r: any) => r.has_adjustments)
          .map((r: any) => r.ref) || [];
      const order = [
        "read_invoice",
        "read_terms",
        "read_history",
        "get_assignments",
        "get_bank_summary",
        ...(flagged.length ? ["inspect_adjustments"] : []),
        "read_bank_control",
        "compile_review",
      ];
      if (prior("compile_review")?.payment) order.push(write, "get_receipt");
      next = order.find((n) => !names.some((s: string) => s.endsWith(n))) || "";
      if (next === write) args = prior("compile_review").payment;
      if (next === "inspect_adjustments") args = { refs: flagged };
      if (["get_bank_summary", "get_assignments"].includes(next))
        args = { refs };
      if (lane === "full-fetch") {
        // Fixed join: every source, every ref, before compile_review. No result is consulted.
        const made = messages
          .flatMap((m: any) => m.tool_calls || [])
          .map(
            (c: any) =>
              c.function.name + " " + JSON.stringify(JSON.parse(c.function.arguments || "{}")),
          );
        const plan: [string, object][] = [
          ["read_invoice", {}],
          ["read_terms", {}],
          ["read_history", {}],
          ["read_bank_control", {}],
          // An accepted invoice has one or more claims and each read tool takes any number of refs, so the
          // refs fit one call per source.
          ...["get_assignments", "get_bank_summary", "inspect_adjustments"].map(
            (n): [string, object] => [n, { refs }],
          ),
          ["compile_review", {}],
        ];
        // Only plan the per-ref reads once the invoice (and so the refs) has been read.
        const step = (invoice ? plan : plan.slice(0, 1)).find(
          ([n, a]) => !made.some((m: string) => m.endsWith(n + " " + JSON.stringify(a))),
        );
        if (step) [next, args] = step;
        else if (prior("compile_review")?.payment && !names.some((s: string) => s.endsWith(write))) {
          next = write;
          args = prior("compile_review").payment;
        } else if (
          prior("compile_review")?.payment &&
          !names.some((s: string) => s.endsWith("get_receipt"))
        )
          next = "get_receipt";
        else next = "";
      }
    } catch (e) {
      console.log(
        "test provider parse",
        String(e),
        JSON.stringify(messages.at(-1)).slice(0, 300),
      );
    }
    const name = tools.find((t) => t.endsWith(next));
    if (next && !name) console.log("Unavailable tool", next, tools);
    const id = "chatcmpl-" + randomUUID();
    const base = {
      id,
      created: Math.floor(Date.now() / 1000),
      model: data.model,
      object: "chat.completion.chunk",
    };
    const delta =
      next && name
        ? {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "call_" + randomUUID(),
                type: "function",
                function: { name, arguments: JSON.stringify(args) },
              },
            ],
          }
        : { role: "assistant", content: "Protocol fixture finished." };
    const chunk = (d: unknown, finish_reason: string | null) =>
      "data: " +
      JSON.stringify({
        ...base,
        choices: [{ index: 0, delta: d, finish_reason }],
      }) +
      "\n\n";
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(
      chunk(delta, null) +
        chunk({}, next && name ? "tool_calls" : "stop") +
        "data: [DONE]\n\n",
    );
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const a = server.address();
  if (!a || typeof a === "string") throw Error();
  return { server, url: "http://127.0.0.1:" + a.port + "/v1", lane, systemPrompts };
}
