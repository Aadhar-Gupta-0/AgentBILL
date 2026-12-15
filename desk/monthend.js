// Month-end re-check page. Uploads later evidence files to POST /api/month-end, reads the
// report back from GET /api/month-end/:id and hands it to the view. It never touches a run,
// an approval or the ledger, and it computes no money.
import { h, icon, num } from "./kit.js";
import { renderMonthEnd } from "./monthend-view.js";

const MAX_BYTES = 32768; // per file, the same limit as an invoice upload
const MAX_FILES = 64;
const MAX_TOTAL = 1 << 20; // whole request
const $ = (id) => document.getElementById(id);
const root = document.documentElement;
let files = []; // {name, size, text, note:[tone, text]}
let busy = false, error = null, data = null;

async function take(list) {
  error = null;
  for (const f of [...(list ?? [])]) {
    if (files.length >= MAX_FILES) { error = `At most ${MAX_FILES} files in one re-check.`; break; }
    const item = { name: f.name, size: f.size, text: null, note: ["ok", `${num(f.size)} bytes`] };
    // An oversized file is not sent. The server would refuse it the same way.
    if (f.size > MAX_BYTES) item.note = ["bad", `${num(f.size)} bytes. The limit is ${num(MAX_BYTES)} per file. Not sent.`];
    else {
      item.text = await f.text();
      try {
        const x = JSON.parse(item.text);
        item.note = ["ok", typeof x?.invoice === "string" ? `Names invoice ${x.invoice} · ${num(f.size)} bytes` : `${num(f.size)} bytes · no invoice id found, the server will report it`];
      } catch { item.note = ["warn", "Not valid JSON. It is sent anyway, and the server reports it as unusable."]; }
    }
    files = files.filter((x) => x.name !== item.name).concat(item);
  }
  paint();
}

async function run() {
  if (busy) return;
  const body = JSON.stringify(files.filter((f) => f.text !== null).map((f) => ({ name: f.name, text: f.text })));
  if (new TextEncoder().encode(body).length > MAX_TOTAL) { error = "These files are more than 1 MiB together. Send fewer at once."; return paint(); }
  busy = true; error = null; paint();
  try {
    const res = await fetch("/api/month-end", { method: "POST", headers: { "content-type": "application/json" }, body });
    const made = await res.json().catch(() => null);
    if (!res.ok || typeof made?.id !== "string") throw Error(`The server answered ${res.status}${made?.error ? " " + made.error : ""}${made?.pointer ? " at " + made.pointer : ""}. No report was made.`);
    const got = await fetch("/api/month-end/" + encodeURIComponent(made.id), { cache: "no-store" });
    if (!got.ok) throw Error(`The report could not be read back (HTTP ${got.status}).`);
    data = await got.json();
    history.replaceState(null, "", "#" + made.id);
  } catch (e) {
    error = e instanceof TypeError ? "Could not reach the AgentBill server. No report was made." : e.message;
  }
  busy = false; paint();
}

// A report id in the URL is shown again after a reload, while the server still holds it.
async function restore() {
  const id = location.hash.slice(1);
  if (!/^[0-9a-f-]{36}$/.test(id)) return;
  try {
    const got = await fetch("/api/month-end/" + id, { cache: "no-store" });
    if (got.ok) data = await got.json();
    else error = "The server no longer holds that report. Run the re-check again.";
  } catch { error = "Could not reach the AgentBill server."; }
  paint();
}

function paint() {
  const input = h("input.visually-hidden", { type: "file", accept: ".json,application/json", multiple: true, id: "me-file", "data-k": "me-file", onchange: (e) => take(e.target.files) });
  const zone = h("label.drop", { for: "me-file", "data-filled": files.length > 0 },
    icon(files.length ? "doc" : "upload"),
    h("span.drop-name", null, files.length ? `${files.length} later evidence file${files.length === 1 ? "" : "s"} chosen` : "Drop the later evidence files here"),
    h("span.drop-sub", null, "or choose files · same format as an invoice, up to 32,768 bytes each · matched by the invoice id inside"));
  for (const type of ["dragenter", "dragover"]) zone.addEventListener(type, (e) => { e.preventDefault(); zone.dataset.over = "1"; });
  for (const type of ["dragleave", "drop"]) zone.addEventListener(type, (e) => { e.preventDefault(); delete zone.dataset.over; });
  zone.addEventListener("drop", (e) => take(e.dataTransfer?.files));
  $("me-intake").replaceChildren(
    input, zone,
    files.length ? h("ul.checks", null, files.map((f) =>
      h("li", { "data-tone": f.note[0] }, icon(f.note[0] === "ok" ? "check" : "alert"), h("b", null, f.name), " · " + f.note[1]))) : "",
    error ? h("p.lane-error", { role: "alert" }, icon("alert"), error) : "",
    h("div.me-actions", null,
      h("button.btn", { type: "button", "data-primary": true, "data-k": "me-run", disabled: busy, onclick: run }, busy ? "Re-checking…" : files.length ? "Run the re-check" : "Run with no later evidence"),
      files.length ? h("button.ghost", { type: "button", "data-k": "me-clear", onclick: () => { files = []; error = null; paint(); } }, icon("x"), "Clear files") : "",
      data?.id ? h("a.btn.me-download", { href: "/api/month-end/" + encodeURIComponent(data.id) + ".md", download: `month-end-${data.id}.md`, "data-k": "me-download" }, icon("doc"), "Download the markdown report") : ""));
  renderMonthEnd($("me-report"), data);
}

$("theme").setAttribute("aria-checked", String(root.dataset.theme === "paper"));
$("theme").addEventListener("click", () => {
  const paper = root.dataset.theme !== "paper";
  if (paper) root.dataset.theme = "paper"; else delete root.dataset.theme;
  $("theme").setAttribute("aria-checked", String(paper));
  try { localStorage.setItem("agentbill.theme", paper ? "paper" : "carbon"); } catch {}
});
// A file dropped outside the zone must not navigate the tab away.
for (const type of ["dragover", "drop"]) window.addEventListener(type, (e) => e.preventDefault());
paint();
restore();
