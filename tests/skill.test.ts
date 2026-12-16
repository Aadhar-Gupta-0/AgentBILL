import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TrueForge } from "@truefoundry/trueforge-sdk";
import { audit, scan, summarize, tools, FLAG_RULE } from "../src/month.ts";
import {
  SKILL_NAME,
  monthInstructions,
  monthPrompt,
  playbook,
  quotedFlags,
  skillCheck,
  skillSource,
} from "../src/month-run.ts";

const MD = readFileSync("skills/agentbill-month-end/SKILL.md", "utf8");
const body = MD.split(/^---$/m)[2] ?? "";
const rows = (section: string) => {
  const part = body.split(/^## /m).find((s) => s.startsWith(section)) ?? "";
  return [...part.matchAll(/^\| ([A-Z_]+) \|/gm)].map((m) => m[1]);
};

test("skill: SKILL.md names the skill, says when to use it, and holds no figures", () => {
  assert.match(MD, /^---\nname: agentbill-month-end\ndescription: \S.+\n---\n/);
  assert.equal(MD.match(/^name: (.+)$/m)?.[1], SKILL_NAME);
  // Every figure comes from code. A digit in the playbook would be a figure or threshold of its own.
  assert.doesNotMatch(body, /[0-9]/);
});

test("skill: the playbook covers every flag, status and stop code that code can produce", () => {
  assert.deepEqual(Object.keys(playbook()).sort(), ["CLEAN", "ESCALATE", "WATCH"]);
  for (const f of ["ESCALATE", "WATCH", "CLEAN"]) assert.ok(FLAG_RULE.includes(f), f);
  assert.deepEqual(rows("Invoice statuses").sort(), ["HOLD", "NO_PAY", "REVIEW", "STOP"]);
  const policy = readFileSync("src/policy.ts", "utf8");
  const codes = new Set(["FORMAT", ...[...policy.matchAll(/stop: "([A-Z_]+)"|return "([A-Z_]+)"/g)].map((m) => m[1] ?? m[2])]);
  assert.ok(codes.has("BANK_GAP") && codes.has("KEYS") && codes.size >= 10, [...codes].join(","));
  assert.deepEqual(rows("Who to ask").sort(), [...codes].sort());
});

test("skill: the prompt adds one read step only when the playbook is attached", () => {
  assert.equal(monthPrompt(false), monthInstructions);
  const p = monthPrompt(true);
  assert.match(p, /4\. Read the agentbill-month-end skill with exactly one exec call that prints its whole SKILL\.md \(cat\)\. Make no other exec call/);
  assert.match(p, /5\. Report under 320 words:/);
  assert.match(p, /the Action and Ask lines the playbook asks for, copied verbatim/);
  assert.match(p, /Never call list_invoices, month_summary or exec/);
  for (const t of tools) assert.ok(p.includes(t), t);
  assert.match(p, /Never do arithmetic/);
});

const caps = (enabled: boolean) =>
  ({
    server: { getCapabilities: async () => ({ data: { skill: enabled ? { enabled } : { enabled, reason: "no sandbox provider" } } }) },
  }) as unknown as TrueForge;
const fetchWith = (status: number | Error, seen: string[] = []) =>
  (async (url: string) => {
    seen.push(url);
    if (status instanceof Error) throw status;
    return new Response("", { status });
  }) as unknown as typeof fetch;

test("skill: attached only when TrueForge has skills and SKILL.md is public", async () => {
  const src = skillSource({});
  assert.deepEqual(src, { url: "https://github.com/Aadhar-Gupta-0/AgentBILL", ref: "main", path: "skills/agentbill-month-end" });
  const seen: string[] = [];
  assert.deepEqual(await skillCheck(caps(true), src, fetchWith(200, seen)), { ok: true });
  assert.deepEqual(seen, ["https://raw.githubusercontent.com/Aadhar-Gupta-0/AgentBILL/main/skills/agentbill-month-end/SKILL.md"]);

  const off = await skillCheck(caps(false), src, fetchWith(200));
  assert.equal(off.ok, false);
  assert.match(!off.ok ? off.reason : "", /skills are off here: no sandbox provider/);

  // A private repo answers 404 to anonymous requests: the sandbox's git clone would fail the same way.
  const hidden = await skillCheck(caps(true), src, fetchWith(404));
  assert.match(!hidden.ok ? hidden.reason : "", /not public at .+ \(main\): HTTP 404/);
  assert.equal((await skillCheck(caps(true), src, fetchWith(new Error("offline")))).ok, false);

  for (const bad of [
    { ...src, url: "https://example.com/a/b" },
    { ...src, url: "http://github.com/a/b" },
    { ...src, ref: "../main" },
    { ...src, path: "skills/../x" },
    { ...src, ref: "main;rm" },
  ]) {
    const none: string[] = [];
    assert.equal((await skillCheck(caps(true), bad, fetchWith(200, none))).ok, false, JSON.stringify(bad));
    assert.deepEqual(none, [], "refused before any request");
  }

  const custom = skillSource({ AGENTBILL_SKILL_REPO: "https://github.com/o/r.git", AGENTBILL_SKILL_REF: "finale" });
  const seen2: string[] = [];
  assert.equal((await skillCheck(caps(true), custom, fetchWith(200, seen2))).ok, true);
  assert.deepEqual(seen2, ["https://raw.githubusercontent.com/o/r/finale/skills/agentbill-month-end/SKILL.md"]);
});

test("skill: the run check finds each flag's action quoted verbatim in the report", () => {
  const { agencies } = summarize(scan("eval/month/2026-12").map(audit));
  const a = playbook();
  // Markdown emphasis and line wrapping do not count as changes; rewording does.
  const all = `agency-a CLEAN\nAction: **${a.CLEAN}**\nagency-b WATCH\nAction: ${a.WATCH.replace(" each", "\neach")}\nagency-c ESCALATE\nAction: ${a.ESCALATE}`;
  assert.deepEqual(quotedFlags(all, agencies), { flags: ["CLEAN", "ESCALATE", "WATCH"], quoted: ["CLEAN", "ESCALATE", "WATCH"] });
  const reworded = all.replace(a.ESCALATE, "Escalate this agency.");
  assert.deepEqual(quotedFlags(reworded, agencies).quoted, ["CLEAN", "WATCH"]);
});
