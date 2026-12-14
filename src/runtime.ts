import { spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { randomInt } from "node:crypto";
import { TrueForge } from "@truefoundry/trueforge-sdk";
export async function runtime(test: boolean) {
  const started = Date.now();
  mkdirSync(".state", { recursive: true });
  const port = randomInt(24000, 42000);
  const baseUrl = "http://127.0.0.1:" + port;
  const fd = openSync(".state/forge-" + port + ".log", "w");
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
    ["node_modules/@truefoundry/trueforge/dist/cli.js", "--port", String(port)],
    { env, stdio: ["ignore", fd, fd], windowsHide: true },
  );
  const close = () => {
    if (child.exitCode === null) child.kill();
  };
  process.once("exit", close);
  for (let i = 0; i < 900; i++) {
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
  close();
  throw Error(
    "TrueForge startup failed. Inspect .state/forge-" + port + ".log",
  );
}
