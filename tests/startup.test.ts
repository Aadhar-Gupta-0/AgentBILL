import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { runtime } from "../src/runtime.ts";

// A fresh Windows checkout once spent the whole readiness budget loading the 57 MB TrueForge
// bundle, so the log stayed empty and the error said nothing useful. These stand-ins check that
// a slow or dead runtime fails with a diagnosis instead of a bare "startup failed".

const stub = (body: string) => {
  const dir = mkdtempSync(join(tmpdir(), "ab-startup-"));
  const file = join(dir, "cli.mjs");
  writeFileSync(file, body);
  return { file, done: () => rmSync(dir, { recursive: true, force: true }) };
};

test("a runtime that never answers fails at the deadline with elapsed time and log tail", async () => {
  const s = stub('console.log("loading bundle"); setInterval(() => {}, 1000);');
  try {
    await assert.rejects(runtime(true, { cli: s.file, timeoutMs: 1500 }), (e: Error) => {
      assert.match(e.message, /not ready after \d+ s/);
      assert.match(e.message, /FORGE_STARTUP_MS/);
      assert.match(e.message, /loading bundle/);
      return true;
    });
  } finally {
    s.done();
  }
});

test("a runtime that exits during startup fails at once with its exit code", async () => {
  const s = stub('console.error("boom: port in use"); process.exit(3);');
  const t0 = Date.now();
  try {
    await assert.rejects(runtime(true, { cli: s.file, timeoutMs: 60_000 }), (e: Error) => {
      assert.match(e.message, /exited with code 3/);
      assert.match(e.message, /boom: port in use/);
      return true;
    });
    assert.ok(Date.now() - t0 < 20_000, "did not wait for the deadline");
  } finally {
    s.done();
  }
});

test("an empty log is reported as still loading, not hidden", async () => {
  const s = stub("setInterval(() => {}, 1000);");
  try {
    await assert.rejects(runtime(true, { cli: s.file, timeoutMs: 1200 }), /log is empty/);
  } finally {
    s.done();
  }
});
