import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { Audit, reads, write, payment } from "./audit.ts";
import { MAX_ROWS } from "./policy.ts";
const help = [
  "Invoice lines with untrusted notes. Group by ref. Check for key conflicts.",
  "Commission rate, split permission and inclusive cutoff.",
  "Prior commission payments and credits. Null means unknown.",
  "Look up assignment dates by distinct refs.",
  "Look up bank settlements and adjustment flags by distinct refs.",
  "Resolve pending and reversed amounts for flagged refs only.",
  "Independent bank total across all claimed refs.",
  "Verify observed evidence. Returns missing reads or authoritative projection and exact payment if permitted.",
  "Read receipt for this run without moving money.",
];
const text = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
});
export async function expose(a: Audit) {
  const tokens = [
    randomBytes(32).toString("hex"),
    randomBytes(32).toString("hex"),
  ];
  const http = createServer(async (req, res) => {
    const bank = req.url === "/bank";
    // This server is POST-only JSON. 405 tells an MCP client there is no
    // SSE stream to open, without revealing or accepting anything.
    if (req.method === "GET" && (bank || req.url === "/evidence")) {
      res.writeHead(405, { Allow: "POST" }).end();
      return;
    }
    if (
      req.method !== "POST" ||
      (!bank && req.url !== "/evidence") ||
      req.headers.origin ||
      req.headers.authorization !== "Bearer " + tokens[Number(bank)]
    ) {
      res.writeHead(403).end();
      return;
    }
    const server = new McpServer({
      name: bank ? "ab-bank" : "ab-evidence",
      version: "2.0.0",
    });
    if (bank)
      server.registerTool(
        write,
        {
          description:
            "Post exactly the approved simulated payment once. Never retry a denial.",
          inputSchema: payment,
          annotations: {
            readOnlyHint: false,
            destructiveHint: true,
            idempotentHint: true,
            openWorldHint: false,
          },
        },
        (args) => text(a.post(args)),
      );
    else
      reads.forEach((name, i) => {
        const shape =
          i >= 3 && i <= 5
            ? { refs: z.array(z.string()).min(1).max(MAX_ROWS) }
            : {};
        server.registerTool(
          name,
          {
            description: help[i],
            inputSchema: z.strictObject(shape),
            annotations: { readOnlyHint: true, openWorldHint: false },
          },
          (args) => text(a.read(name, (args as { refs?: string[] }).refs)),
        );
      });
    try {
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on("close", () => {
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const addr = http.address();
  if (!addr || typeof addr === "string") throw Error("listen");
  return {
    http,
    connectors: tokens.map((token, i) => ({
      name: i ? "ab-bank" : "ab-evidence",
      description: i ? "Mock bank" : "Read-only evidence",
      type: "remote" as const,
      url: "http://127.0.0.1:" + addr.port + (i ? "/bank" : "/evidence"),
      auth: {
        type: "header" as const,
        headers: { Authorization: "Bearer " + token },
      },
    })),
  };
}
