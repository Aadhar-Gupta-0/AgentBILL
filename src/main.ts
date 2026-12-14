import { runtime } from "./runtime.ts";
import { run } from "./forge.ts";
import { load } from "./policy.ts";
import { Audit } from "./audit.ts";
import { mkdirSync } from "node:fs";
import { createInterface } from "node:readline/promises";
const fixture = process.argv.includes("--fixture");
const native = process.argv.includes("--ui");
const file =
  process.argv.slice(2).find((a) => !a.startsWith("--")) ??
  "eval/cases/02-mixed.json";
const { MODEL_BASE_URL: url, MODEL_ID: id, MODEL_API_KEY: key } = process.env;
if (!fixture && (!url || !id || !key))
  throw Error(
    "Set MODEL_BASE_URL, MODEL_ID and MODEL_API_KEY in .env for live mode. npm run demo uses a deterministic test provider.",
  );
if (!fixture && new URL(url!).protocol !== "https:")
  throw Error("Live provider must use HTTPS");
mkdirSync(".state", { recursive: true });
const audit = new Audit(load(file), ".state/mock-bank.db");
const rt = await runtime(fixture);
const fake = fixture
  ? await (await import("../tests/provider.ts")).provider()
  : undefined;
const cli = createInterface({ input: process.stdin, output: process.stdout });
try {
  const model = fake
    ? { url: fake.url, id: "fixture", key: "fixture" }
    : { url: url!, id: id!, key: key! };
  const r = await run(
    rt.client,
    audit,
    model,
    native
      ? null
      : async () => {
          const ans = await cli.question(
            "Simulated payment only. Enter ALLOW to approve this TrueForge request, anything else to deny: ",
          );
          return ans.trim() === "ALLOW" ? "allow" : "deny";
        },
    rt.baseUrl,
  );
  console.log(
    "Session result",
    r.status,
    "Decision",
    r.choice,
    "Compiled",
    audit.last,
    "Mock receipt",
    r.receipt,
  );
  if (
    r.status !== "done" ||
    !audit.last ||
    (audit.review && !r.receipt && r.choice !== "deny")
  ) {
    console.error("INCOMPLETE: Check the native turn and ledger.");
    process.exitCode = 1;
  }
  if (process.stdin.isTTY)
    await cli.question("Press Enter to close the temporary TrueForge server.");
} finally {
  cli.close();
  rt.close();
  fake?.server.closeAllConnections();
  fake?.server.close();
  audit.db.close();
}
