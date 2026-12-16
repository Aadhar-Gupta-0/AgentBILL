// DEVELOPMENT STUB ONLY. Serves desk/ and imitates shared interface v1 so the desk can be
// built and smoke-tested before Worker 2's server lands. Every snapshot is mode "fixture":
// the tool trail is scripted, nothing here is a model run, a judge result or a payment.
//   node desk/test/serve.ts [port]            → http://localhost:4173
//   GET /api/runs/design-02-mixed             → team/samples/02-mixed.json verbatim
//   POST /__dev/<id>/<allow|deny|incomplete|stale|down|up>   drive a run from the terminal
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, extname, normalize } from "node:path";
import { randomUUID } from "node:crypto";
import { solve, refsOf, type Invoice } from "../../src/policy.ts";
import { explain } from "../../src/evidence.ts";
import { taxOn } from "../../src/tax.ts";
import { FormatError, receive } from "../../src/runs/intake.ts";

const root = join(import.meta.dirname, "..");
const samples = join(root, "..", "team", "samples");
const port = Number(process.argv[2] ?? 4173);
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain" };
type Run = { x: Invoice; polls: number; forced?: string; receipt?: object; converted?: string };
const runs = new Map<string, Run>();
let down = false;

function snapshot(id: string, r: Run) {
  const p = solve(r.x), refs = refsOf(r.x);
  const flags = r.x.proofs.filter((b) => b.pending || b.reversed).map((b) => b.ref).filter((f) => refs.includes(f));
  const script = [
    { tool: "read_invoice", refs: [] }, { tool: "read_terms", refs: [] },
    { tool: "get_assignments", refs }, { tool: "get_bank_summary", refs },
    ...(flags.length ? [{ tool: "inspect_adjustments", refs: flags }] : []),
    { tool: "read_bank_control", refs: [] }, { tool: "read_history", refs: [] }, { tool: "compile_review", refs: [] },
  ];
  // As the real server: a CSV upload adds its source and the JSON text code converted it to.
  const csv = r.converted === undefined ? {} : { source: "csv", converted: r.converted };
  const base = { id, invoice: r.x.invoice, mode: "fixture", sessionUrl: null, credited: r.x.credited, paid: r.x.paid, receipt: null, error: null, ...csv };
  if (r.polls < script.length && !r.forced)
    return { ...base, state: "RUNNING", projection: null, ceiling: null, evidence: null, tools: script.slice(0, r.polls) };
  const state = r.forced ?? ("stop" in p ? "STOP" : p.action === "REVIEW" ? "PENDING" : p.action);
  const done = { ...base, projection: p, evidence: explain(r.x, p), tools: script, state, ceiling: state === "PENDING" && "due" in p ? p.due : 0,
    ...("due" in p && p.due > 0 ? { tax: taxOn(p.due, r.x.paid ?? 0) } : {}) };
  if (state === "SUBMITTED") return { ...done, receipt: r.receipt };
  if (state === "INCOMPLETE") return { ...done, projection: null, evidence: null, ceiling: 0, tools: script.slice(0, 4), error: "get_bank_summary did not respond (dev stub)" };
  if (state === "STALE") return { ...done, error: "Source revision changed after review (dev stub)" };
  return done;
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const json = (code: number, body: unknown) => res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
  const dev = /^\/__dev\/([^/]+)\/(\w+)$/.exec(url.pathname);
  if (dev && req.method === "POST") {
    const [, id, what] = dev, r = runs.get(id);
    if (what === "down" || what === "up") { down = what === "down"; return json(200, { down }); }
    if (!r) return json(404, { error: "unknown run" });
    const p = solve(r.x);
    if (what === "allow" && "due" in p) { r.forced = "SUBMITTED"; r.receipt = { id: "FIXTURE-" + id.slice(0, 8).toUpperCase(), amount: p.due, destination: "MOCK_4821" }; }
    else r.forced = { deny: "DENIED", incomplete: "INCOMPLETE", stale: "STALE" }[what] ?? r.forced;
    return json(200, { state: r.forced });
  }
  if (down) return res.destroy();
  if (url.pathname === "/api/runs" && req.method === "POST") {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    // The product intake itself: JSON, or the CSV template converted by code.
    try {
      const up = receive(Buffer.concat(chunks));
      const id = randomUUID();
      runs.set(id, { x: up.invoice, polls: 0, converted: up.source === "csv" ? up.converted : undefined });
      return json(202, { id });
    } catch (e) {
      return json(400, { error: "FORMAT", pointer: e instanceof FormatError ? e.pointer : "" });
    }
  }
  const get = /^\/api\/runs\/([^/]+)$/.exec(url.pathname);
  if (get) {
    const id = decodeURIComponent(get[1]), design = join(samples, id.replace(/^design-/, "") + ".json");
    if (/^design-[\w-]+$/.test(id) && existsSync(design)) return json(200, JSON.parse(readFileSync(design, "utf8")));
    const r = runs.get(id);
    if (!r) return json(404, { error: "NOT_FOUND" });
    r.polls++;
    return json(200, snapshot(id, r));
  }
  const rel = normalize(url.pathname === "/" ? "/index.html" : url.pathname);
  const file = join(root, rel);
  if (!file.startsWith(root) || rel.startsWith("/test") || !existsSync(file)) return res.writeHead(404).end("Not found");
  // Same policy as the real server, so anything inline that would be blocked there fails here too.
  res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-store", "content-security-policy": "default-src 'self'" }).end(readFileSync(file));
}).listen(port, "127.0.0.1", () => console.log(`AgentBill desk · DEV STUB (fixture only) · http://localhost:${port}`));
