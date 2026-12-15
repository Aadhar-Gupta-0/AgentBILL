// Deterministic protocol fixture for the dispute-pack agent. Never used in live mode and never
// model reasoning: it follows the pack agent's steps, with hooks for scripted misbehaviour.
import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";

export type Call = { name: string; args?: unknown };
export type PackSeen = {
  /** Tool names offered to the model in this request. */
  tools: string[];
  /** Base names of tools already called, in order. */
  called: string[];
  count: (name: string) => number;
  /** Parsed result of the latest call to a tool; the raw text when it is not JSON. */
  result: (name: string, nth?: number) => any;
  /** Run id named in the user message. */
  runId: string;
};
export type PackPlan = (v: PackSeen) => Call[] | string;

export const ALL = "Include all questioned lines (Recommended)";
const base = (n: string) => n.replace(/^.*?__/, "");

/** The well-behaved script. Options let a test bend single steps. */
export const packScript =
  (o: {
    note?: string;
    tone?: string;
    /** Replace the lines the script would submit. */
    lines?: (kept: string[], review: any) => string[];
    /** Extra keys for submit_pack. */
    extra?: Record<string, unknown>;
    /** Text to end with instead of the relayed table. `%TABLE%` is replaced by the table. */
    final?: string;
    skipQuestion?: boolean;
  } = {}): PackPlan =>
  (v) => {
    if (!v.count("read_review")) return [{ name: "read_review", args: { run_id: v.runId } }];
    const review = v.result("read_review");
    if (!review?.exceptions) return "Scripted pack fixture: the review could not be read.";
    const refs: string[] = review.exceptions.map((e: any) => e.ref);
    const need = o.skipQuestion ? 0 : review.state === "DENIED" ? 2 : 1;
    const asked = v.count("ask_user_question");
    if (asked < need)
      return [
        asked === 0
          ? {
              name: "ask_user_question",
              args: {
                question:
                  "Which questioned lines should the dispute letter include? " +
                  review.exceptions.map((e: any) => `${e.ref} (${e.reason})`).join(", "),
                options: [ALL, ...(refs.length <= 4 ? refs.map((r) => "Leave out " + r) : [])],
              },
            }
          : {
              name: "ask_user_question",
              args: {
                question: "Why was the payment request denied?",
                options: ["Waiting for the vendor's corrected invoice", "Dispute must be settled first", "Evidence still under review"],
              },
            },
      ];
    if (!v.result("submit_pack")?.accepted) {
      if (v.count("submit_pack") >= 4) return "Scripted pack fixture: submission was refused.";
      const answer = String(v.result("ask_user_question", 0) ?? "");
      const m = /^leave out\s+(.+?)\.?$/i.exec(answer.trim());
      const out = m ? m[1].split(/\s*,\s*|\s+and\s+|\s+/) : [];
      const kept = refs.filter((r) => !out.includes(r));
      return [
        {
          name: "submit_pack",
          args: {
            lines: o.lines ? o.lines(kept, review) : kept,
            cover_note: o.note ?? "Our review does not support the fees on the references listed below. Please see the calculation for each one.",
            tone: o.tone ?? "neutral",
            ...o.extra,
          },
        },
      ];
    }
    if (!v.count("get_openui_instructions")) return [{ name: "get_openui_instructions" }];
    const table = "```openui\n" + v.result("submit_pack").table + "\n```";
    return (o.final ?? "The dispute pack is ready for your review.\n\n%TABLE%").replace("%TABLE%", table);
  };

/** One model reply (OpenAI streaming format) for a chat-completions request body. */
export function packReply(data: any, plan: PackPlan = packScript()): string {
  const msgs: any[] = data.messages ?? [];
  const tools: string[] = (data.tools ?? []).map((t: any) => t.function.name);
  const toolCalls = msgs.flatMap((m) => m.tool_calls ?? []);
  const user = msgs.filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
  const seen: PackSeen = {
    tools,
    called: toolCalls.map((c) => base(c.function.name)),
    count: (n) => toolCalls.filter((c) => base(c.function.name) === n).length,
    runId: /audit run ([A-Za-z0-9_-]{1,64})/.exec(user)?.[1] ?? "",
    result(n, nth) {
      const all = toolCalls.filter((c) => base(c.function.name) === n);
      const call = nth === undefined ? all.at(-1) : all[nth];
      const content = call && msgs.find((m) => m.tool_call_id === call.id)?.content;
      if (content === undefined || content === null) return;
      let value: any = content;
      for (let i = 0; i < 5; i++) {
        if (typeof value === "string") {
          try {
            value = JSON.parse(value);
          } catch {
            return value;
          }
        } else if (Array.isArray(value)) value = value[0];
        else if (typeof value?.text === "string") value = value.text;
        else if (value?.content) value = value.content;
        else break;
      }
      return value;
    },
  };
  const step = plan(seen);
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
  return chunk(delta, null) + chunk({}, typeof step === "string" ? "stop" : "tool_calls") + "data: [DONE]\n\n";
}
/** True when a model request comes from the dispute-pack agent (it is offered read_review). */
export const isPackRequest = (data: any) =>
  (data.tools ?? []).some((t: any) => base(t.function?.name ?? "") === "read_review");

/** Standalone scripted provider for pack tests. `use` swaps the plan; `tools` records offers. */
export async function packProvider() {
  let plan: PackPlan = packScript();
  const offered: string[][] = [];
  const server: Server = createServer(async (req, res) => {
    let body = "";
    for await (const b of req) body += b;
    const data = JSON.parse(body);
    offered.push((data.tools ?? []).map((t: any) => t.function.name));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(packReply(data, plan));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("listen");
  return {
    server,
    url: "http://127.0.0.1:" + addr.port + "/v1",
    offered,
    use(p: PackPlan) {
      plan = p;
      offered.length = 0;
    },
  };
}
