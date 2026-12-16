// A small .xlsx reader on Node built-ins: ZIP central directory, raw inflate, and just enough
// SpreadsheetML to print every sheet's cells as tab-separated lines. It reads values, never
// formulas or macros, and refuses what it cannot read exactly (encrypted, ZIP64, malformed,
// oversized) instead of guessing.
import { crc32, inflateRawSync } from "node:zlib";

export class Refused extends Error {
  code: "MALFORMED" | "ENCRYPTED" | "TOO_LARGE" | "TOO_LONG" | "TOO_MANY_PAGES" | "UNSUPPORTED";
  constructor(code: Refused["code"], message: string) {
    super(message);
    this.code = code;
  }
}

const MAX_ENTRIES = 4096;
const MAX_PART = 8 * 1024 * 1024;
const MAX_INFLATED = 24 * 1024 * 1024;
const MAX_COLUMNS = 512;
const MAX_ROWS = 20_000;

type Entry = { flags: number; method: number; crc: number; csize: number; usize: number; offset: number };

/** ZIP central directory → entries by name. */
function directory(buf: Buffer): Map<string, Entry> {
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0xd0cf11e0)
    throw new Refused(
      "ENCRYPTED",
      "This is an OLE container: a password-protected workbook or a legacy .xls file. Save it as an unprotected .xlsx.",
    );
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50)
    throw new Refused("MALFORMED", "Not a ZIP container, so not an .xlsx workbook.");
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Refused("MALFORMED", "ZIP end record not found.");
  const count = buf.readUInt16LE(eocd + 10),
    size = buf.readUInt32LE(eocd + 12),
    start = buf.readUInt32LE(eocd + 16);
  if (buf.readUInt16LE(eocd + 4) || buf.readUInt16LE(eocd + 6) || buf.readUInt16LE(eocd + 8) !== count)
    throw new Refused("MALFORMED", "Multi-disk ZIP archives are not supported.");
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff)
    throw new Refused("UNSUPPORTED", "ZIP64 workbooks are not supported.");
  if (count > MAX_ENTRIES) throw new Refused("TOO_LARGE", "Too many parts in the workbook.");
  if (start + size > eocd) throw new Refused("MALFORMED", "ZIP directory is out of bounds.");
  const out = new Map<string, Entry>();
  let p = start;
  for (let i = 0; i < count; i++) {
    if (p + 46 > eocd || buf.readUInt32LE(p) !== 0x02014b50)
      throw new Refused("MALFORMED", "ZIP directory entry is damaged.");
    const n = buf.readUInt16LE(p + 28),
      e = buf.readUInt16LE(p + 30),
      c = buf.readUInt16LE(p + 32);
    if (p + 46 + n + e + c > eocd) throw new Refused("MALFORMED", "ZIP directory entry is damaged.");
    const name = buf.toString("utf8", p + 46, p + 46 + n);
    if (out.has(name)) throw new Refused("MALFORMED", "Duplicate part name in the workbook.");
    out.set(name, {
      flags: buf.readUInt16LE(p + 8),
      method: buf.readUInt16LE(p + 10),
      crc: buf.readUInt32LE(p + 16),
      csize: buf.readUInt32LE(p + 20),
      usize: buf.readUInt32LE(p + 24),
      offset: buf.readUInt32LE(p + 42),
    });
    p += 46 + n + e + c;
  }
  return out;
}

function reader(buf: Buffer) {
  const dir = directory(buf);
  let inflated = 0;
  return {
    has: (name: string) => dir.has(name),
    /** One part as UTF-8 text, size- and CRC-checked. */
    text(name: string): string {
      const e = dir.get(name);
      if (!e) throw new Refused("MALFORMED", `Workbook part ${name} is missing.`);
      if (e.flags & 1) throw new Refused("ENCRYPTED", "The workbook is encrypted.");
      if (e.usize > MAX_PART || (inflated += e.usize) > MAX_INFLATED)
        throw new Refused("TOO_LARGE", "The workbook is too large once unpacked.");
      const at = e.offset;
      if (at + 30 > buf.length || buf.readUInt32LE(at) !== 0x04034b50)
        throw new Refused("MALFORMED", "ZIP local header is damaged.");
      const from = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      if (from + e.csize > buf.length) throw new Refused("MALFORMED", "ZIP data is out of bounds.");
      const packed = buf.subarray(from, from + e.csize);
      let data: Buffer;
      if (e.method === 0) data = packed;
      else if (e.method === 8)
        try {
          data = inflateRawSync(packed, { maxOutputLength: e.usize + 1 });
        } catch {
          throw new Refused("MALFORMED", "Compressed data in the workbook is damaged.");
        }
      else throw new Refused("UNSUPPORTED", "Unsupported ZIP compression method.");
      if (data.length !== e.usize || crc32(data) >>> 0 !== e.crc)
        throw new Refused("MALFORMED", "Workbook part fails its size or checksum.");
      let xml: string;
      try {
        xml = new TextDecoder("utf8", { fatal: true }).decode(data);
      } catch {
        throw new Refused("MALFORMED", "Workbook part is not UTF-8.");
      }
      if (/<!DOCTYPE|<!ENTITY/i.test(xml))
        throw new Refused("MALFORMED", "Workbook XML declares a DOCTYPE or entity.");
      // Element names lose any namespace prefix (<x:c> → <c>) so one set of patterns reads both.
      return xml.replace(/<(\/?)[A-Za-z_][\w.-]*:/g, "<$1");
    },
  };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (all, e: string) => {
    if (e[0] !== "#") return ENTITIES[e] ?? all;
    const code = e[1] === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
const attr = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return m ? decode(m[1] ?? m[2]) : undefined;
};
/** Every <tag ...>inner</tag> or <tag .../> in order: [attributes, inner]. */
function* elements(xml: string, tag: string): Generator<[string, string]> {
  const re = new RegExp(`<${tag}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, "g");
  for (let m; (m = re.exec(xml)); ) yield [m[1], m[2] ?? ""];
}
/** Concatenated <t> runs of a string item; phonetic guides (<rPh>) are not cell text. */
const runs = (xml: string) =>
  [...elements(xml.replace(/<rPh[\s>][\s\S]*?<\/rPh>/g, ""), "t")].map(([, t]) => decode(t)).join("");

type Format = "general" | "date" | "time" | "percent";
const BUILTIN_DATE = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
const BUILTIN_TIME = new Set([18, 19, 20, 21, 45, 46, 47]);
function classify(id: number, code: string | undefined): Format {
  if (BUILTIN_DATE.has(id)) return "date";
  if (BUILTIN_TIME.has(id)) return "time";
  if (id === 9 || id === 10) return "percent";
  if (code === undefined) return "general";
  // Literal text, colour/condition/locale brackets and escaped characters are not format tokens.
  const bare = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").replace(/\\./g, "").replace(/_./g, "");
  if (/general/i.test(bare)) return "general";
  if (bare.includes("%")) return "percent";
  if (/[yd]/i.test(bare)) return "date";
  if (/[hs]/i.test(bare)) return "time";
  // A lone "m" is a month ("mmm", "mmmm") when nothing marks hours or seconds.
  if (/m/i.test(bare)) return "date";
  return "general";
}

const two = (n: number) => String(n).padStart(2, "0");
const clock = (seconds: number) =>
  `${two(Math.floor(seconds / 3600))}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
/** Excel serial number → ISO date (with a time when the serial has one). null: not convertible. */
export function serialToIso(serial: number, date1904 = false): string | null {
  if (!Number.isFinite(serial) || serial < 0) return null;
  let day = Math.floor(serial),
    seconds = Math.round((serial - day) * 86400);
  if (seconds === 86400) {
    day++;
    seconds = 0;
  }
  let epoch: number;
  if (date1904) epoch = Date.UTC(1904, 0, 1);
  // The 1900 system counts a 29 February 1900 that never existed (serial 60).
  else if (day === 60 || day < 1) return null;
  else epoch = day < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
  const d = new Date(epoch + day * 86400000);
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() > 9999) return null;
  const date = `${String(d.getUTCFullYear()).padStart(4, "0")}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
  return seconds ? `${date} ${clock(seconds)}` : date;
}

const plain = (v: string) => {
  if (/^-?\d+(?:\.\d+)?$/.test(v)) return v;
  const n = Number(v);
  return v.trim() !== "" && Number.isFinite(n) ? String(n) : v;
};
function number(v: string, format: Format, date1904: boolean): string {
  const n = Number(v);
  if (v.trim() === "" || !Number.isFinite(n)) return v;
  if (format === "date") return serialToIso(n, date1904) ?? plain(v);
  // A time-of-day style on a figure of one or more is not a time: print the stored value.
  if (format === "time") return n >= 0 && n < 1 ? clock(Math.round(n * 86400) % 86400) : plain(v);
  if (format === "percent") return String(Number((n * 100).toPrecision(12))) + "%";
  return plain(v);
}

const column = (ref: string): number => {
  const m = /^([A-Za-z]{1,3})\d+$/.exec(ref);
  if (!m) throw new Refused("MALFORMED", "Cell reference is damaged.");
  let n = 0;
  for (const ch of m[1].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};
const resolve = (base: string, target: string) => {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
};
const relsOf = (part: string) => {
  const i = part.lastIndexOf("/");
  return part.slice(0, i + 1) + "_rels/" + part.slice(i + 1) + ".rels";
};

export type Workbook = { text: string; sheets: number; warnings: string[] };

/**
 * Every worksheet as text: a "=== Sheet: name ===" line, then one line per non-empty row with
 * cells separated by tabs. Date-styled numbers become ISO dates, percent-styled numbers become
 * "12%", everything else is the stored value. Hidden sheets are included and labelled.
 */
export function readXlsx(bytes: Uint8Array, maxChars: number, maxSheets: number): Workbook {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const zip = reader(buf);
  if (zip.has("EncryptedPackage")) throw new Refused("ENCRYPTED", "The workbook is encrypted.");
  if (!zip.has("[Content_Types].xml"))
    throw new Refused("MALFORMED", "The ZIP container is not an .xlsx workbook.");
  let bookPart = "xl/workbook.xml";
  if (zip.has("_rels/.rels"))
    for (const [a] of elements(zip.text("_rels/.rels"), "Relationship"))
      if (attr(a, "Type")?.endsWith("/officeDocument")) bookPart = resolve("", attr(a, "Target") ?? "");
  const book = zip.text(bookPart);
  const date1904 = [...elements(book, "workbookPr")].some(([a]) => ["1", "true"].includes(attr(a, "date1904") ?? ""));
  const targets = new Map<string, { target: string; type: string }>();
  if (zip.has(relsOf(bookPart)))
    for (const [a] of elements(zip.text(relsOf(bookPart)), "Relationship"))
      targets.set(attr(a, "Id") ?? "", {
        target: resolve(bookPart, attr(a, "Target") ?? ""),
        type: attr(a, "Type") ?? "",
      });

  const shared: string[] = [];
  const stringsPart = [...targets.values()].find((t) => t.type.endsWith("/sharedStrings"))?.target;
  if (stringsPart && zip.has(stringsPart))
    for (const [, inner] of elements(zip.text(stringsPart), "si")) shared.push(runs(inner));

  const formats: Format[] = [];
  const stylesPart = [...targets.values()].find((t) => t.type.endsWith("/styles"))?.target;
  if (stylesPart && zip.has(stylesPart)) {
    const styles = zip.text(stylesPart);
    const codes = new Map<number, string>();
    for (const [a] of elements(styles, "numFmt"))
      codes.set(Number(attr(a, "numFmtId")), attr(a, "formatCode") ?? "");
    const xfs = /<cellXfs(?=[\s>])[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? "";
    for (const m of xfs.matchAll(/<xf(?=[\s/>])([^>]*)>/g)) {
      const id = Number(attr(m[1], "numFmtId") ?? 0);
      formats.push(classify(id, codes.get(id)));
    }
  }

  const warnings: string[] = [];
  const out: string[] = [];
  let chars = 0,
    rows = 0,
    sheets = 0;
  const push = (line: string) => {
    chars += line.length + 1;
    if (chars > maxChars)
      throw new Refused("TOO_LONG", `The workbook holds more than ${maxChars} characters of cell text.`);
    out.push(line);
  };
  for (const [a] of elements(book, "sheet")) {
    const name = (attr(a, "name") ?? "").replace(/\s+/g, " ").trim();
    const rel = targets.get(attr(a, "r:id") ?? "");
    if (!rel) throw new Refused("MALFORMED", `Sheet "${name}" has no part.`);
    if (!rel.type.endsWith("/worksheet")) {
      warnings.push(`Sheet "${name}" is not a worksheet and was skipped.`);
      continue;
    }
    if (++sheets > maxSheets)
      throw new Refused("TOO_MANY_PAGES", `The workbook has more than ${maxSheets} sheets.`);
    const hidden = (attr(a, "state") ?? "visible") !== "visible";
    if (hidden) warnings.push(`Sheet "${name}" is hidden in the workbook; its cells are included.`);
    if (out.length) push("");
    push(`=== Sheet: ${name}${hidden ? " (hidden)" : ""} ===`);
    const xml = zip.text(rel.target);
    for (const [, rowXml] of elements(xml, "row")) {
      const cells: string[] = [];
      let next = 0;
      for (const [c, inner] of elements(rowXml, "c")) {
        const ref = attr(c, "r");
        const col = ref === undefined ? next : column(ref);
        if (col >= MAX_COLUMNS) throw new Refused("TOO_LARGE", `Sheet "${name}" is wider than ${MAX_COLUMNS} columns.`);
        next = col + 1;
        const type = attr(c, "t") ?? "n";
        const raw = [...elements(inner, "v")][0]?.[1];
        let value = "";
        if (type === "inlineStr") value = runs([...elements(inner, "is")][0]?.[1] ?? "");
        else if (raw === undefined) value = "";
        else if (type === "s") {
          const s = shared[Number(raw)];
          if (s === undefined) throw new Refused("MALFORMED", "A cell points at a missing shared string.");
          value = s;
        } else if (type === "b") value = decode(raw) === "1" ? "TRUE" : "FALSE";
        else if (type === "n") {
          const style = attr(c, "s");
          value = number(decode(raw).trim(), style === undefined ? "general" : (formats[Number(style)] ?? "general"), date1904);
        } else value = decode(raw);
        // One character for one: a cell stays on its line and in its column.
        cells[col] = value.replace(/[\t\r\n\f\v]/g, " ");
      }
      if (!cells.some((v) => v !== undefined && v.trim() !== "")) continue;
      if (++rows > MAX_ROWS) throw new Refused("TOO_LARGE", `The workbook has more than ${MAX_ROWS} rows.`);
      push(Array.from(cells, (v) => v ?? "").join("\t"));
    }
  }
  if (!sheets) throw new Refused("MALFORMED", "The workbook has no worksheet.");
  return { text: out.join("\n") + "\n", sheets, warnings };
}
