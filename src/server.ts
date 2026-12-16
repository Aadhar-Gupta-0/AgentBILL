import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { readFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { FormatError, LIMIT, receive } from "./runs/intake.ts";
import { Runs } from "./runs/store.ts";
import type { Model } from "./runs/forge-runner.ts";
// Re-check against later evidence (additive). Pure code, no model, no TrueForge session.
import { randomUUID } from "node:crypto";
import { recheck, renderMarkdown } from "./recheck.ts";
import { UPLOAD_LIMIT, parseUpload } from "./runs/recheck.ts";
import { monthOverview } from "./month-view.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};
const HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
const RUN_ID = /^\/api\/runs\/([0-9a-f-]{36})$/;
const VERIFY = /^\/api\/runs\/([0-9a-f-]{36})\/verify$/;
// Uploads: invoice JSON, or the CSV template. Browsers label a .csv file
// text/csv or application/vnd.ms-excel. The content, not the label, decides
// which it is (src/runs/intake.ts).
const UPLOAD =
  /^(application\/json|text\/csv|application\/vnd\.ms-excel|text\/tab-separated-values)\s*(;|$)/i;
// Dispute pack for a finished run: start, answer the agent's question, download the letter.
const PACK = /^\/api\/runs\/([0-9a-f-]{36})\/dispute-pack(\/answer|\/letter)?$/;
const PACK_STATUS = { NOT_FOUND: 404, UNAVAILABLE: 501, PACK_RUNNING: 409, NOT_FINISHED: 409, NOTHING_TO_DISPUTE: 409 };
const RECHECK_ID = /^\/api\/recheck\/([0-9a-f-]{36})(\.md)?$/;

// Loopback-only desk API. POST /api/runs starts an investigation. The dispute-pack
// routes start the pack agent for a finished run and carry the controller's answer to
// its question; they move no money. There is deliberately no approval or payment route
// here: authorization happens in the native TrueForge session.
export function createApp(o: { runs: Runs; desk?: string }): Server {
  const root = resolve(o.desk ?? "desk");
  const send = (
    res: ServerResponse,
    status: number,
    body: unknown,
    extra: Record<string, string> = {},
  ) => {
    const text = typeof body === "string" ? body : JSON.stringify(body);
    res.writeHead(status, {
      ...HEADERS,
      "Content-Type":
        typeof body === "string"
          ? "text/plain; charset=utf-8"
          : "application/json; charset=utf-8",
      ...extra,
    });
    res.end(text);
  };
  // Same-origin, loopback callers only. Blocks other sites and DNS rebinding.
  const local = (req: IncomingMessage, port: number) => {
    const host = req.headers.host;
    if (
      !host ||
      !["127.0.0.1:" + port, "localhost:" + port, "[::1]:" + port].includes(
        host,
      )
    )
      return false;
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== "http://" + host) return false;
    const site = req.headers["sec-fetch-site"];
    return site === undefined || site === "same-origin" || site === "none";
  };
  async function body(
    req: IncomingMessage,
    max = LIMIT,
    hard = 1 << 20,
  ): Promise<Buffer | null> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > hard) {
        req.destroy();
        return null;
      }
      if (size <= max) chunks.push(chunk);
    }
    return size > max ? null : Buffer.concat(chunks);
  }
  // ---- Re-check against later evidence (additive) -------------------------------------
  // POST takes the later evidence files as one JSON array of
  // { name, text, invoice? }. Each text is validated like an invoice upload,
  // with the same 32,768-byte limit per file. The re-check reads the runs this
  // server holds and the ledger's receipt rows. It writes nothing but a report.
  const reports = new Map<string, { markdown: string; [k: string]: unknown }>();
  function runRecheck(bytes: Buffer): { id: string } | { pointer: string } {
    const files = parseUpload(bytes);
    if (!Array.isArray(files)) return files;
    const scope = o.runs.recheckScope();
    const report = recheck({
      runs: scope.runs,
      receipts: scope.receipts,
      evidence: files,
    });
    const notes = [
      "Scope: the runs this server has held since it started.",
      `Runs still in flight and left out: ${scope.open}.`,
      `Receipts posted before this server started and left out: ${scope.earlier}.`,
    ];
    const id = randomUUID();
    reports.set(id, {
      id,
      open_runs: scope.open,
      earlier_receipts: scope.earlier,
      report,
      markdown: renderMarkdown(report, notes),
    });
    for (const old of reports.keys()) {
      if (reports.size <= 16) break;
      reports.delete(old);
    }
    return { id };
  }
  // -------------------------------------------------------------------------
  async function file(path: string, res: ServerResponse) {
    let rel: string;
    try {
      rel = decodeURIComponent(path === "/" ? "/index.html" : path);
    } catch {
      return send(res, 400, "Bad request");
    }
    const target = resolve(root, "." + rel);
    const type = TYPES[extname(target).toLowerCase()];
    if (
      !type ||
      rel.includes("\0") ||
      rel.split(/[\\/]/).some((s) => s.startsWith(".")) ||
      !target.startsWith(root + sep)
    )
      return send(res, 404, "Not found");
    try {
      const data = await readFile(target);
      res.writeHead(200, { ...HEADERS, "Content-Type": type });
      res.end(data);
    } catch {
      send(
        res,
        404,
        rel === "/index.html"
          ? "Desk files are not present. The API is available at /api/runs."
          : "Not found",
      );
    }
  }
  const server = createServer(async (req, res) => {
    // Consume any unread request body before answering, so a refusal is
    // delivered cleanly instead of resetting the connection.
    const reply = async (
      status: number,
      payload: unknown,
      extra?: Record<string, string>,
    ) => {
      if (!req.readableEnded) await body(req).catch(() => null);
      send(res, status, payload, extra);
    };
    try {
      const addr = server.address();
      const port = addr && typeof addr !== "string" ? addr.port : 0;
      if (!local(req, port)) return reply(403, { error: "FORBIDDEN" });
      const path = (req.url ?? "/").split("?")[0];
      if (path === "/api/runs") {
        if (req.method !== "POST")
          return reply(405, { error: "METHOD" }, { Allow: "POST" });
        if (!UPLOAD.test(req.headers["content-type"] ?? ""))
          return reply(415, { error: "CONTENT_TYPE" });
        const bytes = await body(req);
        if (!bytes) return reply(400, { error: "FORMAT", pointer: "" });
        let up;
        try {
          up = receive(bytes);
        } catch (err) {
          if (err instanceof FormatError)
            return reply(400, { error: "FORMAT", pointer: err.pointer });
          throw err;
        }
        const id = o.runs.start(
          up.invoice,
          up.source === "csv" ? up.converted : undefined,
        );
        return id
          ? reply(202, { id })
          : reply(429, { error: "BUSY" }, { "Retry-After": "5" });
      }
      // ---- Re-check against later evidence (additive) ----
      if (path === "/api/recheck") {
        if (req.method !== "POST")
          return reply(405, { error: "METHOD" }, { Allow: "POST" });
        if (
          !/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? "")
        )
          return reply(415, { error: "CONTENT_TYPE" });
        const bytes = await body(req, UPLOAD_LIMIT, 4 * UPLOAD_LIMIT);
        if (!bytes) return reply(400, { error: "FORMAT", pointer: "" });
        const made = runRecheck(bytes);
        return "id" in made
          ? reply(201, made)
          : reply(400, { error: "FORMAT", pointer: made.pointer });
      }
      const hit = RECHECK_ID.exec(path);
      if (hit) {
        if (req.method !== "GET")
          return reply(405, { error: "METHOD" }, { Allow: "GET" });
        const found = reports.get(hit[1]);
        if (!found) return reply(404, { error: "NOT_FOUND" });
        // "<id>.md" is the same report as a markdown download.
        return hit[2]
          ? reply(200, found.markdown, {
              "Content-Type": "text/markdown; charset=utf-8",
              "Content-Disposition": `attachment; filename="recheck-${hit[1]}.md"`,
            })
          : reply(200, found);
      }
      // ---------------------------------------
      // ---- Month overview: read-only, computed by code from the month folder ----
      if (path === "/api/month") {
        if (req.method !== "GET")
          return reply(405, { error: "METHOD" }, { Allow: "GET" });
        return reply(200, monthOverview());
      }
      // ---- Verify audit: read-only checks against code that did not compute the result ----
      const v = VERIFY.exec(path);
      if (v) {
        if (req.method !== "GET")
          return reply(405, { error: "METHOD" }, { Allow: "GET" });
        const out = o.runs.verify(v[1]);
        return out ? reply(200, out) : reply(404, { error: "NOT_FOUND" });
      }
      const m = RUN_ID.exec(path);
      if (m) {
        if (req.method !== "GET")
          return reply(405, { error: "METHOD" }, { Allow: "GET" });
        const snap = o.runs.snapshot(m[1]);
        return snap ? reply(200, snap) : reply(404, { error: "NOT_FOUND" });
      }
      // ---- dispute pack (src/pack-job.ts, src/pack-forge.ts) ----
      const k = PACK.exec(path);
      if (k) {
        const [, id, sub] = k;
        if (sub === "/letter") {
          if (req.method !== "GET")
            return reply(405, { error: "METHOD" }, { Allow: "GET" });
          const pack = o.runs.snapshot(id)?.pack;
          if (!pack?.letter) return reply(404, { error: "NOT_FOUND" });
          return reply(200, pack.letter, {
            "Content-Type": "text/markdown; charset=utf-8",
            "Content-Disposition": `attachment; filename="dispute-${id.slice(0, 8)}.md"`,
          });
        }
        if (req.method !== "POST")
          return reply(405, { error: "METHOD" }, { Allow: "POST" });
        if (!sub) {
          const started = o.runs.startPack(id);
          return started.ok
            ? reply(202, { id, pack: "RUNNING" })
            : reply(PACK_STATUS[started.code], { error: started.code, message: started.message });
        }
        if (!/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? ""))
          return reply(415, { error: "CONTENT_TYPE" });
        const bytes = await body(req);
        let a: { question?: unknown; answer?: unknown } | null = null;
        try {
          a = bytes && JSON.parse(bytes.toString("utf8"));
        } catch {}
        const text = typeof a?.answer === "string" ? a.answer.trim() : "";
        if (!a || typeof a !== "object" || typeof a.question !== "string" || !text || text.length > 500)
          return reply(400, { error: "FORMAT" });
        return o.runs.answerPack(id, a.question, text)
          ? reply(200, { ok: true })
          : reply(409, { error: "NO_QUESTION" });
      }
      if (path.startsWith("/api/")) return reply(404, { error: "NOT_FOUND" });
      if (req.method !== "GET" && req.method !== "HEAD")
        return reply(405, "Method not allowed", { Allow: "GET" });
      return await file(path, res);
    } catch (err) {
      console.error("Desk request failed:", String(err).slice(0, 300));
      if (!res.headersSent) send(res, 500, { error: "INTERNAL" });
      else res.end();
    }
  });
  return server;
}

// npm run desk (live, approved provider from .env) · npm run desk:fixture
if (import.meta.main) {
  const fixture = process.argv.includes("--fixture");
  const {
    MODEL_BASE_URL: url,
    MODEL_ID: id,
    MODEL_API_KEY: key,
    MODEL_PARAMS: rawParams,
  } = process.env;
  if (!fixture && (!url || !id || !key))
    throw Error(
      "Set MODEL_BASE_URL, MODEL_ID and MODEL_API_KEY in .env for npm run desk. npm run desk:fixture uses the deterministic protocol provider.",
    );
  if (!fixture && new URL(url!).protocol !== "https:")
    throw Error("Live provider must use HTTPS");
  // Same handling as src/main.ts so desk and terminal runs share settings:
  // optional provider parameters, e.g. {"maxTokens":2048,"temperature":0}.
  let params: Model["params"];
  if (rawParams) {
    params = JSON.parse(rawParams);
    if (!params || typeof params !== "object" || Array.isArray(params))
      throw Error("MODEL_PARAMS must be a JSON object");
  }
  const port = Number(process.env.DESK_PORT ?? 4173);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error("DESK_PORT must be an integer from 1024 to 65535");
  mkdirSync(".state", { recursive: true });
  const { runtime } = await import("./runtime.ts");
  const { forgeRunner } = await import("./runs/forge-runner.ts");
  const { forgePacker } = await import("./pack-forge.ts");
  // One warm runtime is started before any upload is accepted.
  const rt = await runtime(fixture);
  // The scripted provider is a protocol aid, loaded only on explicit request.
  const fake = fixture
    ? await (await import("../tests/provider.ts")).provider()
    : undefined;
  const model: Model = fake
    ? { url: fake.url, id: "fixture", key: "fixture" }
    : { url: url!, id: id!, key: key!, params };
  const runs = new Runs({
    runner: forgeRunner(rt.client, model, rt.baseUrl),
    packer: forgePacker(rt.client, model, rt.baseUrl),
    mode: fixture ? "fixture" : "live",
    // Test-mode payments are kept apart from the live desk's payment memory.
    ledger: fixture ? ".state/desk-ledger-fixture.db" : ".state/desk-ledger.db",
    baseUrl: rt.baseUrl,
  });
  const app = createApp({ runs });
  app.listen(port, "127.0.0.1", () =>
    console.log(
      fixture
        ? "AGENTBILL DESK / PROTOCOL FIXTURE (not a model result)"
        : "AGENTBILL DESK / LIVE",
      "http://127.0.0.1:" + port,
    ),
  );
  let closing = false;
  const stop = () => {
    if (closing) return;
    closing = true;
    app.close();
    app.closeAllConnections();
    fake?.server.closeAllConnections();
    fake?.server.close();
    runs.close();
    rt.close();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
