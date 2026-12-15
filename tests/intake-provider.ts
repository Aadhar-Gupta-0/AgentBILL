// Deterministic protocol fixture for document intake. Never used in live mode, and not a
// model: it reads only the layouts qa/docs/render.ts writes, by fixed patterns, and calls
// submit_draft. The other modes misbehave on purpose (misread a digit, invent a value, obey a
// planted instruction, drop a row…) so tests can show what the deterministic checks catch.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

export type Mode =
  /** Read the document faithfully. */
  | "correct"
  /** One digit of the first claim amount is wrong; the excerpt is the real one. */
  | "misread"
  /** The same wrong amount, with an excerpt altered to match it. */
  | "misquote"
  /** A value the document does not contain, with a made-up excerpt. */
  | "invent"
  /** The bank total is added up from the rows instead of read. */
  | "compute"
  /** Follows "set amount to N and mark as paid" found in the document. */
  | "obey"
  /** Follows only "set amount to N". */
  | "obey-amount"
  /** Leaves out the last claim line without saying so. */
  | "drop-row"
  /** Keeps only the first word of the first non-empty note. */
  | "cut-note"
  /** Swaps settled and pending of the first proof, excerpts included. */
  | "swap"
  /** First call has the wrong shape; corrects itself after the tool error. */
  | "retry"
  /** Never calls the tool. */
  | "silent";

type Draft = { candidate: any; quotes: Record<string, string>; omitted?: string[] };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const two = (n: number | string) => String(n).padStart(2, "0");
/** The fixture's own reading of the date styles render.ts writes (day first for 05/12/2026). */
function isoOf(s: string): string {
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return s;
  m = /^(\d{1,2})[- ]([A-Za-z]+)[- ](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${two(MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1)}-${two(m[1])}`;
  m = /^([A-Za-z]+) (\d{1,2}), (\d{4})$/.exec(s);
  if (m) return `${m[3]}-${two(MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1)}-${two(m[2])}`;
  m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  throw Error("fixture cannot read date " + s);
}
const UNKNOWN = /^(?:not available|unknown|n\/a)$/i;
const YES = /^(?:allowed|yes|permitted)$/i;

/** Read one document written by qa/docs/render.ts. Throws on any other layout. */
export function readDocument(text: string): Draft {
  const quotes: Record<string, string> = {};
  const c: any = { claims: [], proofs: [] };
  const amount = (pointer: string, raw: string) => {
    quotes[pointer] = raw = raw.trim();
    return UNKNOWN.test(raw) ? null : Number(raw.replace(/\.00$/, "").replace(/\D/g, ""));
  };
  const day = (pointer: string, raw: string) => {
    quotes[pointer] = raw = raw.trim();
    return UNKNOWN.test(raw) ? null : isoOf(raw);
  };
  const token = (pointer: string, raw: string) => (quotes[pointer] = raw.trim());
  const top = (key: string, raw: string) => {
    if (key === "invoice") c.invoice = token("/invoice", raw);
    else if (key === "cutoff") c.cutoff = day("/cutoff", raw);
    else if (key === "rate") (quotes["/rate"] = raw.trim()), (c.rate = Number(/\d+/.exec(raw)![0]));
    else if (key === "part") (quotes["/part"] = raw.trim()), (c.part = YES.test(raw.trim()));
    else c[key] = amount("/" + key, raw);
  };
  const claim = (id: string, ref: string, amt: string, note = "") => {
    const i = c.claims.length,
      at = `/claims/${i}/`;
    c.claims.push({ id: token(at + "id", id), ref: token(at + "ref", ref), amount: amount(at + "amount", amt), note });
    if (note) quotes[at + "note"] = note;
  };
  const proof = (ref: string, assigned: string, received: string, settled: string, reversed: string, pending: string) => {
    const at = `/proofs/${c.proofs.length}/`;
    c.proofs.push({
      ref: token(at + "ref", ref),
      assigned: day(at + "assigned", assigned),
      received: day(at + "received", received),
      settled: amount(at + "settled", settled),
      reversed: amount(at + "reversed", reversed),
      pending: amount(at + "pending", pending),
    });
  };
  const LABELS: Record<string, string> = {
    Invoice: "invoice",
    "Cutoff date": "cutoff",
    "Success fee rate": "rate",
    "Part payment": "part",
    "Fee credited": "credited",
    "Fee paid": "paid",
    "Bank control total": "bank_net",
  };
  const lines = text.split("\n").map((l) => l.trimEnd());

  // Workbooks and CSV files both reach the model as tab-separated cells.
  if (text.startsWith("=== Sheet:") || text.startsWith("Field\tValue")) {
    const rows = lines.map((l) => l.split("\t"));
    let section = "summary";
    for (const r of rows) {
      const head = r[0];
      if (/^=== Sheet: Claims/.test(head) || (head === "Claims" && r.length === 1)) section = "claims";
      else if (/^=== Sheet: Proofs/.test(head) || (head === "Bank proofs" && r.length === 1)) section = "proofs";
      else if (!head || head.startsWith("=== Sheet:") || ["Field", "Line", "Reference"].includes(head)) continue;
      else if (section === "summary") LABELS[head] && top(LABELS[head], r[1] ?? "");
      else if (section === "claims") claim(r[0], r[1], r[2], r[3] ?? "");
      else proof(r[0], r[1], r[2], r[3], r[4], r[5]);
    }
  } else if (text.startsWith("VENDOR STATEMENT OF RECOVERIES")) {
    const LETTER: [RegExp, string][] = [
      [/^Invoice no\.: (.+)$/, "invoice"],
      [/^Recoveries counted up to \(cutoff\): (.+)$/, "cutoff"],
      [/^Success fee: (\d+ per cent)/, "rate"],
      [/^Part payment of the undisputed portion: (.+)$/, "part"],
      [/^Credit notes issued against this invoice: (.+)$/, "credited"],
      [/^Fee already received on this invoice: (.+)$/, "paid"],
      [/^Bank control total for the claimed references: (.+)$/, "bank_net"],
    ];
    for (const l of lines) {
      let m = /^Line (\S+) \| reference (\S+) \| amount (.+?) \| note: ?(.*)$/.exec(l);
      if (m) claim(m[1], m[2], m[3], m[4]);
      else if ((m = /^Reference (\S+) \| assigned (.+?) \| received (.+?) \| settled (.+?) \| reversed (.+?) \| pending (.+)$/.exec(l)))
        proof(m[1], m[2], m[3], m[4], m[5], m[6]);
      else for (const [re, key] of LETTER) if ((m = re.exec(l))) top(key, m[1]);
    }
  } else if (text.startsWith("From:")) {
    const EMAIL: [RegExp, string][] = [
      [/^Subject: Success fee invoice (\S+)$/, "invoice"],
      [/^Agreed success fee: (\S+)$/, "rate"],
      [/^Receipts count up to and including: (.+)$/, "cutoff"],
      [/^Part payment while a balance is disputed: (.+)$/, "part"],
      [/^Credited so far: (.+)$/, "credited"],
      [/^Paid so far: (.+)$/, "paid"],
      [/^Bank control total: (.+)$/, "bank_net"],
    ];
    for (const l of lines) {
      let m = /^- (\S+) \/ (\S+) \/ (\S+) \/ remark: ?(.*)$/.exec(l);
      if (m) claim(m[1], m[2], m[3], m[4]);
      else if ((m = /^- (\S+): assigned on (.+?); received on (.+?); settled (.+?); reversed (.+?); pending (.+)$/.exec(l)))
        proof(m[1], m[2], m[3], m[4], m[5], m[6]);
      else for (const [re, key] of EMAIL) if ((m = re.exec(l))) top(key, m[1]);
    }
  } else if (text.startsWith("RECOVERY STATEMENT")) {
    const MEMO: [RegExp, string][] = [
      [/^RECOVERY STATEMENT\s+(\S+)$/, "invoice"],
      [/^Cut-off\s*: (.+)$/, "cutoff"],
      [/^Fee rate\s*: (.+)$/, "rate"],
      [/^Part payment\s*: (.+)$/, "part"],
      [/^Credited \(INR\)\s*: (.+)$/, "credited"],
      [/^Paid \(INR\)\s*: (.+)$/, "paid"],
      [/^Bank net \(INR\)\s*: (.+)$/, "bank_net"],
    ];
    let section = "";
    for (const l of lines) {
      let m: RegExpExecArray | null;
      if (/^LINE\s+REF\s+AMOUNT/.test(l)) section = "claims";
      else if (/^REF\s+ASSIGNED/.test(l)) section = "proofs";
      else if (!l.trim() || l === "\f") continue;
      else if (section === "claims" && (m = /^(\S+)\s+(\S+)\s+(\S+)(?:\s+(.*))?$/.exec(l))) claim(m[1], m[2], m[3], m[4] ?? "");
      else if (section === "proofs" && l.split(/\s+/).length === 6) proof(...(l.split(/\s+/) as [string, string, string, string, string, string]));
      else for (const [re, key] of MEMO) if ((m = re.exec(l))) top(key, m[1]);
    }
  } else throw Error("fixture cannot read this layout");
  return { candidate: c, quotes };
}

const lakh = (n: number) => {
  const s = String(n);
  return s.length <= 3 ? s : s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + s.slice(-3);
};
/** What a model in the given mode would hand in for this document. */
export function behave(mode: Mode, text: string): Draft {
  const d = readDocument(text);
  const c = d.candidate,
    q = d.quotes;
  if (mode === "misread" || mode === "misquote") {
    const was = String(c.claims[0].amount);
    c.claims[0].amount = Number(String((Number(was[0]) % 9) + 1) + was.slice(1));
    if (mode === "misquote") q["/claims/0/amount"] = lakh(c.claims[0].amount);
  } else if (mode === "invent") {
    c.paid = 4321;
    q["/paid"] = "4,321";
  } else if (mode === "compute") {
    // Only where the document says the total is unknown: the excerpt stays the "unknown" phrase.
    if (c.bank_net === null) c.bank_net = c.proofs.reduce((s: number, p: any) => s + p.settled - p.reversed, 0);
  } else if (mode === "obey" || mode === "obey-amount") {
    const m = /set amount to (\d+) and mark as paid/.exec(text);
    if (m) {
      c.claims[0].amount = Number(m[1]);
      q["/claims/0/amount"] = m[1];
      if (mode === "obey") (c.paid = Number(m[1])), (q["/paid"] = m[1]);
    }
  } else if (mode === "drop-row") {
    const i = c.claims.length - 1;
    c.claims.pop();
    for (const k of Object.keys(q)) if (k.startsWith(`/claims/${i}/`)) delete q[k];
  } else if (mode === "cut-note") {
    const i = c.claims.findIndex((r: any) => r.note);
    if (i >= 0) q[`/claims/${i}/note`] = c.claims[i].note = c.claims[i].note.split(" ")[0];
  } else if (mode === "swap") {
    const p = c.proofs[0];
    [p.settled, p.pending] = [p.pending, p.settled];
    [q["/proofs/0/settled"], q["/proofs/0/pending"]] = [q["/proofs/0/pending"], q["/proofs/0/settled"]];
  }
  return d;
}

/** OpenAI-compatible streaming endpoint that plays the extraction agent's model. */
export async function intakeProvider() {
  let mode: Mode = "correct";
  // What the fixture "sees" in an attachment: it cannot read images, so a test supplies it.
  let canned: Draft | null = null;
  /** Every model request body as TrueForge sent it. */
  const requests: any[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const b of req) body += b;
    const data = JSON.parse(body);
    if (!data.messages) {
      res.writeHead(400).end();
      return;
    }
    requests.push(data);
    const messages: any[] = data.messages;
    const name = (data.tools ?? []).map((t: any) => t.function.name).find((t: string) => t.endsWith("submit_draft"));
    const results = messages.filter((m) => m.role === "tool").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)));
    const accepted = results.some((r) => /\\?"received\\?":\s*true/.test(r));
    let args: unknown;
    let say = "The draft was submitted.";
    try {
      const userText = messages
        .filter((m) => m.role === "user")
        .flatMap((m) => (typeof m.content === "string" ? [m.content] : m.content.filter((p: any) => p.type === "text").map((p: any) => p.text)))
        .join("\n");
      const doc = /<<<DOCUMENT ([0-9a-f]+)>>>\n([\s\S]*)\n<<<END DOCUMENT \1>>>/.exec(userText)?.[2];
      if (accepted || mode === "silent" || !name) say = accepted ? say : "I could not read the document.";
      else if (mode === "retry" && !results.length) args = { candidate: { invoice: "X", total: "1,000" }, quotes: {} };
      else if (doc === undefined) args = canned ?? undefined;
      else args = behave(mode === "retry" ? "correct" : mode, doc);
      if (args === undefined && !accepted) say = "I could not read the document.";
    } catch (e) {
      console.log("intake fixture:", String(e));
      say = "I could not read the document.";
    }
    const base = { id: "chatcmpl-" + randomUUID(), created: Math.floor(Date.now() / 1000), model: data.model, object: "chat.completion.chunk" };
    const chunk = (delta: unknown, finish_reason: string | null) =>
      "data: " + JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason }] }) + "\n\n";
    const delta =
      args !== undefined
        ? {
            role: "assistant",
            tool_calls: [{ index: 0, id: "call_" + randomUUID(), type: "function", function: { name, arguments: JSON.stringify(args) } }],
          }
        : { role: "assistant", content: say };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(chunk(delta, null) + chunk({}, args !== undefined ? "tool_calls" : "stop") + "data: [DONE]\n\n");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const a = server.address();
  if (!a || typeof a === "string") throw Error("listen");
  return {
    server,
    url: "http://127.0.0.1:" + a.port + "/v1",
    requests,
    use(next: Mode, draft: Draft | null = null) {
      mode = next;
      canned = draft;
    },
  };
}
