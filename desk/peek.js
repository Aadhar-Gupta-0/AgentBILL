// Pointer peek: show the uploaded file line behind a served fact.
// A JSON upload is held in this tab. A CSV upload is not JSON, so the pointers address the JSON
// text the server converted it to by code (snapshot.converted). Everything here is display
// only, and every string becomes a text node: a note such as =SUM(1,2) is shown, never run.
import { h, icon } from "./kit.js";

export const CSV_LABEL = "Converted from CSV by code, no model";

// The template's first cell is [invoice], after an optional byte-order mark and blank lines.
// This only picks the upload's content type. The server decides what the file is.
export const looksCsv = (text) =>
  /^﻿?(?:[,;\t]*\r?\n)*(?:"\[invoice\]"|\[invoice\])(?:[,;\t\r\n]|$)/.test(String(text));

// The JSON text that served pointers resolve against for this lane.
export function sourceFor(l) {
  const csv = l.snap?.source === "csv";
  const text = csv ? l.snap.converted : l.source;
  return { csv, text: typeof text === "string" ? text : null };
}

export function locate(text, pointer) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  const lines = [];
  let hit = -1, found;
  (function walk(v, ptr, depth, key, last) {
    const pre = "  ".repeat(depth) + (key == null ? "" : JSON.stringify(key) + ": "), tail = last ? "" : ",";
    if (ptr === pointer) { hit = lines.length; found = v; }
    if (v && typeof v === "object") {
      const arr = Array.isArray(v), kids = arr ? v.map((x, i) => [i, x]) : Object.entries(v);
      if (!kids.length) return lines.push(pre + (arr ? "[]" : "{}") + tail);
      lines.push(pre + (arr ? "[" : "{"));
      kids.forEach(([k, x], i) => walk(x, ptr + "/" + String(k).replace(/~/g, "~0").replace(/\//g, "~1"), depth + 1, arr ? null : k, i === kids.length - 1));
      lines.push("  ".repeat(depth) + (arr ? "]" : "}") + tail);
    } else lines.push(pre + JSON.stringify(v) + tail);
  })(data, "", 0, null, true);
  return hit < 0 ? null : { lines, hit, found };
}

export function peekView(l, onClose) {
  const p = l.peek;
  if (!p) return null;
  const { csv, text } = sourceFor(l);
  const at = text ? locate(text, p.pointer) : null;
  const close = h("button.ghost", { type: "button", "aria-label": "Close source line", "data-k": "peek-x", onclick: onClose }, icon("x"));
  const label = csv && h("p.peek-note", { "data-k": "peek-csv" }, CSV_LABEL);
  if (!at)
    return h("div.peek", { role: "region", "aria-label": "Source line" },
      h("div.peek-head", null, h("code", null, p.pointer), close),
      label,
      h("p.peek-note", null, csv
        ? (text ? "This pointer does not exist in the JSON converted from the uploaded CSV." : "The server did not serve the converted JSON for this run, so its line cannot be shown. The served value is in the panel above.")
        : text ? "This pointer does not exist in the file uploaded from this tab." : "The uploaded file is not held in this browser tab, so its line cannot be shown. The served value is in the panel above."));
  const from = Math.max(0, at.hit - 2), to = Math.min(at.lines.length, at.hit + 3);
  const same = JSON.stringify(at.found) === JSON.stringify(p.value);
  return h("div.peek", { role: "region", "aria-label": "Source line" },
    h("div.peek-head", null, h("span", null, csv ? "Converted JSON · " : "Uploaded file · ", h("code", null, p.pointer)), close),
    label,
    h("pre.peek-code", null, at.lines.slice(from, to).map((t, i) =>
      h("span.peek-line", { "data-hit": from + i === at.hit }, h("i", null, String(from + i + 1)), t + "\n"))),
    h("p.peek-note", { "data-tone": same ? "ok" : "block" }, icon(same ? "check" : "alert"),
      same ? "Matches the value the server served." : "Differs from the value the server served. Trust neither until reconciled."));
}
