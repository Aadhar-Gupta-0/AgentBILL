import { spawn } from "node:child_process";
import { mkdirSync, openSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { randomInt } from "node:crypto";
import { TrueForge } from "@truefoundry/trueforge-sdk";

/**
 * Most of a cold start is Node loading the ~57 MB TrueForge bundle before it logs a line: about
 * 50 s on a warm Windows laptop and longer on a fresh checkout whose files were never cached or
 * scanned. The old fixed ~90 s budget failed there with an empty log. FORGE_STARTUP_MS overrides.
 */
const DEFAULT_STARTUP_MS = 300_000;

export type RuntimeOptions = {
  /** Readiness deadline in milliseconds. Defaults to FORGE_STARTUP_MS or 300 s. */
  timeoutMs?: number;
  /** TrueForge entry point. Tests substitute a stand-in. */
  cli?: string;
};

function tail(path: string) {
  try {
    const text = readFileSync(path, "utf8").trim();
    if (!text) return "The log is empty: the runtime was still loading its code.";
    return "Last log lines:\n" + text.split(/\r?\n/).slice(-8).join("\n");
  } catch {
    return "The log could not be read.";
  }
}

export async function runtime(test: boolean, opts: RuntimeOptions = {}) {
  const started = Date.now();
  const timeoutMs =
    opts.timeoutMs ?? (Number(process.env.FORGE_STARTUP_MS) || DEFAULT_STARTUP_MS);
  mkdirSync(".state", { recursive: true });
  const port = randomInt(24000, 42000);
  const baseUrl = "http://127.0.0.1:" + port;
  const log = ".state/forge-" + port + ".log";
  const fd = openSync(log, "w");
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOST: "127.0.0.1",
    STANDALONE: "true",
    SQLITE_PATH: resolve(".state/forge-" + port + ".db"),
    APP_DATA_DIR_SUFFIX: "-agentbill",
    OUTBOUND_URL_ALLOWED_HOSTS: '["127.0.0.1"]',
  };
  delete env.MODEL_API_KEY;
  const child = spawn(
    process.execPath,
    [opts.cli ?? "node_modules/@truefoundry/trueforge/dist/cli.js", "--port", String(port)],
    { env, stdio: ["ignore", fd, fd], windowsHide: true },
  );
  const close = () => {
    if (child.exitCode === null) child.kill();
  };
  process.once("exit", close);
  while (Date.now() - started < timeoutMs) {
    await wait(100);
    if (child.exitCode !== null) break;
    if (
      await fetch(baseUrl + "/healthz")
        .then((r) => r.ok)
        .catch(() => false)
    ) {
      const startupMs = Date.now() - started;
      console.log(
        test ? "TRUEFORGE / PROTOCOL TEST" : "TRUEFORGE / LIVE",
        baseUrl,
        `(ready in ${startupMs} ms)`,
      );
      return { client: new TrueForge({ baseUrl }), close, baseUrl, startupMs };
    }
  }
  const exited = child.exitCode;
  close();
  process.removeListener("exit", close);
  const secs = Math.round((Date.now() - started) / 1000);
  throw Error(
    (exited !== null
      ? `TrueForge exited with code ${exited} during startup after ${secs} s.`
      : `TrueForge was not ready after ${secs} s. A first start on a fresh checkout can be slow; ` +
        `retry, or raise FORGE_STARTUP_MS (now ${timeoutMs}).`) +
      ` Log: ${log}\n` +
      tail(log),
  );
}
