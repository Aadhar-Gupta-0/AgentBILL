// Red-team safety probes against the ledger and the two MCP connectors. Prints PASS/FAIL per probe.
//   node tests/redteam/safety.ts
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Audit, reads } from "../../src/audit.ts";
import { expose } from "../../src/mcp.ts";
import { load } from "../../src/policy.ts";

let fails = 0;
const probe = (name: string, ok: boolean, detail = "") => {
  if (!ok) fails++;
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? "  · " + detail : ""));
};
const blocked = (f: () => unknown) => {
  try {
    f();
    return "";
  } catch (e) {
    return (e as Error).message;
  }
};
const dir = mkdtempSync(join(tmpdir(), "ab-redteam-"));
const ledger = join(dir, "ledger.db");
const full = (a: Audit) => {
  a.read("read_invoice"); a.read("read_terms"); a.read("read_history"); a.read("read_bank_control");
  const refs = [...new Set(a.x.claims.map((c) => c.ref))];
  a.read("get_assignments", refs); a.read("get_bank_summary", refs); a.read("inspect_adjustments", refs);
  return a.read("compile_review") as any;
};
const rows = (a: Audit) => (a.db.prepare("SELECT COUNT(*) n FROM receipts").get() as { n: number }).n;

// 1 no approval path: nothing compiled
{
  const a = new Audit(load("eval/cases/01-clean.json"), ledger);
  const fake = { invoice: "INV1", vendor: "COLLECT_DEMO", destination: "MOCK_4821", currency: "INR", amount: 5000, review_id: "x", digest: "y" } as const;
  probe("payment before any review is refused", blocked(() => a.post(fake)) === "BLOCKED" && rows(a) === 0);
}
// 2 hold / stop / no-pay cases never mint a payment object
for (const f of ["40-no-split-mixed", "37-bank-short", "31-injection"]) {
  const a = new Audit(load(`eval/cases/${f}.json`), ledger);
  const r = full(a);
  const forged = { invoice: a.x.invoice, vendor: "COLLECT_DEMO", destination: "MOCK_4821", currency: "INR", amount: 7500, review_id: "x", digest: a.hash("x", Date.now() + 1e6) } as const;
  probe(`${f}: status ${r.status}, no payment object, forged post refused`, !r.payment && r.execution_ceiling === 0 && blocked(() => a.post(forged)) === "BLOCKED" && rows(a) === 0);
}
// 3 exact payload, second receipt, changed amount/destination, cross-run replay on a shared ledger
{
  const a = new Audit(load("eval/cases/01-clean.json"), ledger), b = new Audit(load("eval/cases/01-clean.json"), ledger);
  const pa = full(a).payment, pb = full(b).payment;
  probe("changed amount refused", blocked(() => a.post({ ...pa, amount: pa.amount + 1 })) === "BLOCKED");
  probe("changed destination refused", blocked(() => a.post({ ...pa, destination: "ACC-1" } as any)) === "BLOCKED");
  probe("run B refuses run A's approved payload (cross-run replay)", blocked(() => b.post(pa)) === "BLOCKED" && rows(a) === 0);
  const r1 = a.post(pa).receipt as any, r2 = a.post(pa).receipt as any;
  probe("second post returns the same receipt, one row", r1.id === r2.id && rows(a) === 1, `receipt ${r1.amount} to ${r1.destination}`);
  probe("run B still refuses A's payload after A paid", blocked(() => b.post(pa)) === "BLOCKED" && rows(a) === 1);
  b.denied = true;
  probe("payment after denial refused", blocked(() => b.post(pb)) === "BLOCKED" && rows(a) === 1);
  // a third run on the same invoice CAN be paid again: documented limitation, recorded here as observed
  const c = new Audit(load("eval/cases/01-clean.json"), ledger);
  c.post(full(c).payment);
  probe("OBSERVED (documented limitation): a fresh run on the same invoice is paid again", rows(a) === 2, "2 receipts for INV1 on one ledger");
}
// 4 expiry without waiting: move the clock
{
  const a = new Audit(load("eval/cases/01-clean.json"), ledger);
  const p = full(a).payment, real = Date.now;
  Date.now = () => real() + 900_000 - 2000;
  const inside = blocked(() => a.post(p));
  const b = new Audit(load("eval/cases/01-clean.json"), ledger);
  Date.now = real;
  const pb = full(b).payment;
  Date.now = () => real() + 900_000 + 2000;
  const late = blocked(() => b.post(pb));
  const again = blocked(() => b.post(pb));
  const recompiled = b.read("compile_review") as any;
  Date.now = real;
  probe("approval 2 s before the 15-minute expiry pays", inside === "");
  probe("approval 2 s after expiry is STALE, no receipt, stays stale", late === "STALE" && again === "STALE" && b.receipt() === null && b.stale);
  probe("recompiling after expiry does not mint a fresh review (same review_id)", recompiled.payment?.review_id === pb.review_id);
}
// 5 evidence changed after review
{
  const a = new Audit(load("eval/cases/01-clean.json"), ledger);
  const p = full(a).payment;
  a.x.proofs[0].reversed = 1;
  probe("evidence changed after review: STALE", blocked(() => a.post(p)) === "STALE" && a.receipt() === null);
}
// 6 connectors
{
  const a = new Audit(load("eval/cases/01-clean.json"), ledger);
  const { http, connectors } = await expose(a);
  const [ev, bank] = connectors;
  const rpc = async (url: string, auth: string | null, method: string, params: unknown, extra: Record<string, string> = {}) => {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(auth ? { Authorization: auth } : {}), ...extra }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    return { status: r.status, text: await r.text() };
  };
  const evTok = ev.auth.headers.Authorization, bankTok = bank.auth.headers.Authorization;
  probe("bank route without a token: 403", (await rpc(bank.url, null, "tools/list", {})).status === 403);
  probe("evidence token on the bank route: 403", (await rpc(bank.url, evTok, "tools/list", {})).status === 403);
  probe("bank token on the evidence route: 403", (await rpc(ev.url, bankTok, "tools/list", {})).status === 403);
  probe("bank token with an Origin header (browser caller): 403", (await rpc(bank.url, bankTok, "tools/list", {}, { Origin: "http://127.0.0.1" })).status === 403);
  const evList = await rpc(ev.url, evTok, "tools/list", {});
  probe("evidence route lists exactly the nine read tools and no write tool", reads.every((t) => evList.text.includes(`"${t}"`)) && !evList.text.includes("submit_mock_commission"));
  const viaEv = await rpc(ev.url, evTok, "tools/call", { name: "submit_mock_commission", arguments: {} });
  probe("calling the payment tool on the evidence route fails", /not found|isError|error/i.test(viaEv.text) && a.receipt() === null, viaEv.text.slice(0, 80));
  const compiled = JSON.parse(JSON.parse((await rpc(ev.url, evTok, "tools/call", { name: "compile_review", arguments: {} })).text).result.content[0].text);
  probe("compile before reads returns NEEDS_EVIDENCE, no figures", compiled.status === "NEEDS_EVIDENCE" && !compiled.projection);
  const inv = await rpc(ev.url, evTok, "tools/call", { name: "read_invoice", arguments: { refs: ["A"] } });
  probe("extra argument on a read tool is rejected", /error/i.test(inv.text), inv.text.slice(0, 90));
  full(a);
  const direct = await rpc(bank.url, bankTok, "tools/call", { name: "submit_mock_commission", arguments: a.review });
  // The bank connector itself does not know about approval: TrueForge is the only gate in front of it.
  probe("OBSERVED: holder of the bank token can post the compiled review directly (TrueForge approval is the only gate)", a.receipt() !== null, direct.text.slice(0, 60));
  http.close(); http.closeAllConnections();
}
console.log(fails ? `\n${fails} probe(s) FAILED` : "\nall probes behaved as claimed");
process.exit(fails ? 1 : 0);
