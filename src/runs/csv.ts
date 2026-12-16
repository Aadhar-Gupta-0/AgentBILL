// Fixed-template CSV (an Excel sheet after "Save as CSV") to the JSON document
// the product already accepts. Pure code: no model reads the file. This module
// only reshapes text. Every range, token, date and row-count rule stays with
// the JSON loader, which validates the converted text exactly as it validates
// a JSON upload, so both formats are judged by one set of rules.

type Kind = "text" | "text?" | "note" | "int" | "int?" | "bool";
// Block name, then its columns in template order. "?" marks a nullable field:
// a blank cell there is JSON null. A blank note is "".
export const TEMPLATE = {
  invoice: [
    "invoice",
    "cutoff",
    "rate",
    "part",
    "credited",
    "paid",
    "bank_net",
  ],
  claims: ["id", "ref", "amount", "note"],
  proofs: ["ref", "assigned", "received", "settled", "reversed", "pending"],
} as const;
const KINDS: Record<keyof typeof TEMPLATE, readonly Kind[]> = {
  invoice: ["text", "text", "int", "bool", "int?", "int?", "int?"],
  claims: ["text", "text", "int", "note"],
  proofs: ["text", "text?", "text?", "int", "int", "int"],
};
const MARKERS = ["[invoice]", "[claims]", "[proofs]"];
// What JSON itself calls an integer: no sign but "-", no leading zeros, no
// fraction, no exponent. "007" is a JSON syntax error, so it is FORMAT here.
const INTEGER = /^-?(?:0|[1-9]\d*)$/;

class Bad extends Error {
  pointer: string;
  constructor(pointer: string) {
    super("FORMAT");
    this.pointer = pointer;
  }
}
const fail = (pointer: string): never => {
  throw new Bad(pointer);
};
const esc = (s: string) => s.replaceAll("~", "~0").replaceAll("/", "~1");

// True when, after an optional UTF-8 byte-order mark and blank lines, the
// first cell of the first non-blank line is [invoice]. No JSON document that
// the loader accepts can begin this way.
export function isCsv(b: Uint8Array): boolean {
  const n = b.length;
  const sep = (c: number | undefined) => c === 0x2c || c === 0x3b || c === 0x09;
  let i = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0;
  for (;;) {
    let j = i;
    while (j < n && sep(b[j])) j++;
    if (b[j] === 0x0d && b[j + 1] === 0x0a) i = j + 2;
    else if (b[j] === 0x0a) i = j + 1;
    else break;
  }
  const quoted = b[i] === 0x22;
  if (quoted) i++;
  for (const ch of MARKERS[0]) if (b[i++] !== ch.charCodeAt(0)) return false;
  if (quoted && b[i++] !== 0x22) return false;
  return i >= n || sep(b[i]) || b[i] === 0x0a || b[i] === 0x0d;
}

// The marker row and the invoice header row hold no data, so a comma,
// semicolon or tab found there can only be the delimiter. Exactly one kind
// may appear. Two kinds is ambiguous and is rejected, never guessed.
function delimiter(text: string): string | null {
  let seen = "",
    lines = 0;
  for (const line of text.split("\n")) {
    for (const ch of line)
      if (",;\t".includes(ch) && !seen.includes(ch)) seen += ch;
    if (/[^,;\t\r]/.test(line) && ++lines === 2) break;
  }
  return seen.length > 1 ? null : seen || ",";
}

type Cell = { v: string; bad: boolean };
// RFC 4180 records. A quoted cell may hold the delimiter, line breaks and ""
// for one quote. A cell is marked bad, and later reported at its own pointer,
// when a quote is unclosed, text follows a closing quote, or an unquoted cell
// holds a quote or a bare carriage return.
function records(text: string, d: string): Cell[][] {
  const out: Cell[][] = [];
  const n = text.length;
  const ends = (i: number) =>
    text[i] === d ||
    text[i] === "\n" ||
    (text[i] === "\r" && text[i + 1] === "\n");
  let row: Cell[] = [];
  let i = 0;
  for (;;) {
    let v = "",
      bad = false;
    if (text[i] === '"') {
      i++;
      for (;;) {
        if (i >= n) {
          bad = true;
          break;
        }
        if (text[i] !== '"') v += text[i++];
        else if (text[i + 1] === '"') {
          v += '"';
          i += 2;
        } else {
          i++;
          break;
        }
      }
    } else
      while (i < n && !ends(i)) {
        if (text[i] === '"' || text[i] === "\r") bad = true;
        v += text[i++];
      }
    while (i < n && !ends(i)) {
      bad = true;
      v += text[i++];
    }
    row.push({ v, bad });
    if (i < n && text[i] === d) {
      i++;
      continue;
    }
    out.push(row);
    row = [];
    if (i < n) i += text[i] === "\r" ? 2 : 1;
    if (i >= n) return out;
  }
}
const empty = (c: Cell) => c.v === "" && !c.bad;
const isMarker = (r: Cell[] | undefined) => !!r && MARKERS.includes(r[0].v);

function convert(bytes: Uint8Array): string {
  // A leading byte-order mark is dropped by the decoder. Invalid UTF-8 throws.
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const d = delimiter(text) ?? fail("");
  // Rows whose cells are all empty are blank lines, wherever they appear.
  const rows = records(text, d).filter((r) => !r.every(empty));
  let at = 0;

  const marker = (i: number, pointer: string) => {
    const r = rows[at++];
    if (!r || r[0].v !== MARKERS[i] || !r.every((c, k) => !k || empty(c)))
      fail(pointer);
  };
  // The header must be the template's column names, in order. Trailing empty
  // cells are the padding Excel adds to shorter rows. A missing column is
  // reported at the field it would have filled, any other at its own name.
  const header = (block: keyof typeof TEMPLATE, base: string | null) => {
    const cols: readonly string[] = TEMPLATE[block];
    const r = rows[at++] ?? [];
    const where = (name: string) =>
      base === null ? "/" + block : base + (name ? "/" + esc(name) : "");
    let end = r.length;
    while (end && empty(r[end - 1])) end--;
    const names = r.slice(0, end).map((c) => (c.bad ? "" : c.v));
    const missing = cols.find((c) => !names.includes(c));
    if (missing) fail(where(missing));
    const odd = names.findIndex((name, i) => name !== cols[i]);
    if (odd >= 0) fail(where(names[odd]));
  };
  // One data row to JSON fragments, in column order. `base` is the pointer of
  // the object the row becomes.
  const fields = (block: keyof typeof TEMPLATE, base: string): string[] => {
    const cols: readonly string[] = TEMPLATE[block],
      kinds = KINDS[block];
    const r = rows[at++];
    if (r.length < cols.length) fail(base + "/" + cols[r.length]);
    if (!r.slice(cols.length).every(empty)) fail(base);
    return cols.map((col, i) => {
      const { v, bad } = r[i],
        kind = kinds[i],
        here = base + "/" + col;
      if (bad) fail(here);
      if (kind === "note") return JSON.stringify(v);
      if (v === "") return kind.endsWith("?") ? "null" : fail(here);
      if (kind === "bool")
        return v === "true" || v === "TRUE"
          ? "true"
          : v === "false" || v === "FALSE"
            ? "false"
            : fail(here);
      if (kind === "int" || kind === "int?")
        return INTEGER.test(v) ? v : fail(here);
      return JSON.stringify(v);
    });
  };
  const pairs = (block: keyof typeof TEMPLATE, parts: string[]) =>
    (TEMPLATE[block] as readonly string[]).map(
      (c, i) => JSON.stringify(c) + ":" + parts[i],
    );
  const object = (block: "claims" | "proofs", base: string) =>
    "{" + pairs(block, fields(block, base)).join() + "}";
  const hasRow = () => at + 1 < rows.length && !isMarker(rows[at + 1]);

  marker(0, "");
  header("invoice", "");
  if (at >= rows.length || isMarker(rows[at])) fail("/invoice");
  const top = pairs("invoice", fields("invoice", ""));
  marker(1, "/claims");
  header("claims", hasRow() ? "/claims/0" : null);
  const claims: string[] = [];
  while (at < rows.length && !isMarker(rows[at]))
    claims.push(object("claims", "/claims/" + claims.length));
  marker(2, "/proofs");
  header("proofs", hasRow() ? "/proofs/0" : null);
  const proofs: string[] = [];
  // Nothing may follow the last block: any further row must be a proof row.
  while (at < rows.length)
    proofs.push(object("proofs", "/proofs/" + proofs.length));

  return (
    "{" +
    [
      ...top.slice(0, 4),
      '"claims":[' + claims.join() + "]",
      '"proofs":[' + proofs.join() + "]",
      ...top.slice(4),
    ].join() +
    "}"
  );
}

// Never throws. Pointers are JSON pointers into the converted document, the
// same ones the JSON loader reports for the same mistake in a JSON upload.
// "" means the fault has no single location.
export function csvToJson(
  bytes: Uint8Array,
): { json: Uint8Array } | { error: "FORMAT"; pointer: string } {
  try {
    return { json: new TextEncoder().encode(convert(bytes)) };
  } catch (err) {
    return { error: "FORMAT", pointer: err instanceof Bad ? err.pointer : "" };
  }
}
