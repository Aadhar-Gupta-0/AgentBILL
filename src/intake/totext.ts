// File → text, deterministically and without a model. Anything that cannot be read exactly
// (unknown type, wrong signature, malformed, encrypted, over a limit) is refused with a reason.
// Nothing is ever truncated to fit.
// PDF text comes from unpdf 3.1.0 (MIT licence; it bundles Mozilla PDF.js, Apache-2.0, see
// node_modules/unpdf/dist/licenses). Pure JavaScript, no install script, loaded on first PDF.
import { readXlsx, Refused } from "./xlsx.ts";

export type Kind = "text" | "csv" | "tsv" | "xlsx" | "pdf" | "scan" | "image";
export type Limits = {
  /** Largest file accepted, in bytes. */
  maxBytes: number;
  /** Largest extracted text accepted, in UTF-16 code units. */
  maxChars: number;
  /** Most PDF pages or workbook sheets accepted. */
  maxPages: number;
};
export const LIMITS: Limits = { maxBytes: 2 * 1024 * 1024, maxChars: 200_000, maxPages: 20 };

export type RefusalCode =
  | "EMPTY"
  | "TOO_LARGE"
  | "TOO_LONG"
  | "TOO_MANY_PAGES"
  | "UNSUPPORTED"
  | "MALFORMED"
  | "ENCRYPTED"
  /** A .json file is the product's native input and goes straight to the audit. */
  | "JSON";
export type Extracted =
  | {
      ok: true;
      kind: Kind;
      /** "" for kind "image" and "scan": there is no text layer to read. */
      text: string;
      /** PDF pages or workbook sheets. */
      pages?: number;
      /** MIME type of the original bytes. */
      mime: string;
      warnings: string[];
    }
  | { ok: false; kind: Kind | null; code: RefusalCode; reason: string };

const TYPES: Record<string, { kind: Kind; mime: string }> = {
  txt: { kind: "text", mime: "text/plain" },
  text: { kind: "text", mime: "text/plain" },
  md: { kind: "text", mime: "text/markdown" },
  markdown: { kind: "text", mime: "text/markdown" },
  eml: { kind: "text", mime: "message/rfc822" },
  csv: { kind: "csv", mime: "text/csv" },
  tsv: { kind: "tsv", mime: "text/tab-separated-values" },
  xlsx: { kind: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  pdf: { kind: "pdf", mime: "application/pdf" },
  png: { kind: "image", mime: "image/png" },
  jpg: { kind: "image", mime: "image/jpeg" },
  jpeg: { kind: "image", mime: "image/jpeg" },
};
export const SUPPORTED = Object.keys(TYPES).map((e) => "." + e);

const starts = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v);
const refuse = (kind: Kind | null, code: RefusalCode, reason: string): Extracted => ({
  ok: false,
  kind,
  code,
  reason,
});

function decodeText(bytes: Uint8Array): string | null {
  try {
    if (starts(bytes, [0xff, 0xfe])) return new TextDecoder("utf-16le", { fatal: true }).decode(bytes);
    if (starts(bytes, [0xfe, 0xff])) return new TextDecoder("utf-16be", { fatal: true }).decode(bytes);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * RFC 4180 CSV → one line per record, cells separated by tabs, quotes removed. Raw CSV cannot
 * be checked figure by figure: 100,200 is two cells or one grouped number. null: malformed.
 */
function csvCells(text: string): string | null {
  const lines: string[] = [];
  let row: string[] = [],
    cell = "",
    quoted = false,
    closed = false;
  const endCell = () => {
    row.push(cell.replace(/[\t\r\n\f\v]/g, " "));
    cell = "";
    closed = false;
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') (cell += '"'), i++;
      else (quoted = false), (closed = true);
    } else if (ch === ",") endCell();
    else if (ch === "\n") {
      endCell();
      lines.push(row.join("\t"));
      row = [];
    } else if (closed) return null;
    else if (ch === '"') {
      if (cell !== "") return null;
      quoted = true;
    } else cell += ch;
  }
  if (quoted) return null;
  if (cell !== "" || row.length || closed) {
    endCell();
    lines.push(row.join("\t"));
  }
  return lines.map((l) => l.replace(/\t+$/, "")).join("\n") + "\n";
}

async function readPdf(bytes: Uint8Array, limits: Limits): Promise<Extracted> {
  const kind = "pdf" as const,
    mime = TYPES.pdf.mime;
  if (!starts(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]))
    return refuse(kind, "MALFORMED", "The file does not start with a PDF header.");
  const { getDocumentProxy } = await import("unpdf");
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    // PDF.js takes ownership of the buffer it is given: hand it a copy.
    pdf = await getDocumentProxy(new Uint8Array(bytes), {
      verbosity: 0,
      stopAtErrors: true,
    });
  } catch (err) {
    const name = (err as { name?: string }).name;
    return name === "PasswordException"
      ? refuse(kind, "ENCRYPTED", "The PDF is password-protected.")
      : refuse(kind, "MALFORMED", "The PDF could not be parsed.");
  }
  try {
    const info = (await pdf.getMetadata().catch(() => null))?.info as
      { EncryptFilterName?: unknown; IsXFAPresent?: unknown } | undefined;
    if (info?.EncryptFilterName) return refuse(kind, "ENCRYPTED", "The PDF is encrypted.");
    if (pdf.numPages > limits.maxPages)
      return refuse(kind, "TOO_MANY_PAGES", `The PDF has ${pdf.numPages} pages; the limit is ${limits.maxPages}.`);
    const pages: string[] = [];
    const blank: number[] = [];
    let chars = 0;
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      let text = "";
      for (const item of content.items)
        if ("str" in item) text += item.str + (item.hasEOL ? "\n" : "");
      text = text.replace(/[^\S\n]+\n/g, "\n").replace(/\n+$/, "");
      if (!text.trim()) blank.push(n);
      chars += text.length + 1;
      if (chars > limits.maxChars)
        return refuse(kind, "TOO_LONG", `The PDF text is longer than ${limits.maxChars} characters.`);
      pages.push(text);
    }
    if (blank.length === pdf.numPages)
      return { ok: true, kind: "scan", text: "", pages: pdf.numPages, mime, warnings: ["The PDF has no text layer."] };
    return {
      ok: true,
      kind,
      // A form feed separates pages: no page numbers are added to the text.
      text: pages.join("\n\f\n") + "\n",
      pages: pdf.numPages,
      mime,
      warnings: blank.length
        ? [`No text on page ${blank.join(", ")}: anything shown only as an image there was not read.`]
        : [],
    };
  } catch {
    return refuse(kind, "MALFORMED", "The PDF text could not be extracted.");
  } finally {
    await pdf.loadingTask.destroy().catch(() => {});
  }
}

/**
 * The text of an uploaded document, chosen by file extension and checked against the file's
 * signature. `name` is used only for its extension.
 */
export async function toText(bytes: Uint8Array, name: string, limits: Limits = LIMITS): Promise<Extracted> {
  const ext = /\.([A-Za-z0-9]{1,8})$/.exec(name.trim())?.[1].toLowerCase() ?? "";
  if (ext === "json")
    return refuse(null, "JSON", "A .json invoice is the native input: send it to the audit directly.");
  const type = TYPES[ext];
  if (!type)
    return refuse(
      null,
      "UNSUPPORTED",
      `${ext ? "." + ext : "A file without an extension"} is not supported. Supported: ${SUPPORTED.join(" ")}.`,
    );
  const { kind, mime } = type;
  if (!bytes.length) return refuse(kind, "EMPTY", "The file is empty.");
  if (bytes.length > limits.maxBytes)
    return refuse(kind, "TOO_LARGE", `The file is ${bytes.length} bytes; the limit is ${limits.maxBytes}.`);

  if (kind === "image") {
    const png = starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      jpg = starts(bytes, [0xff, 0xd8, 0xff]);
    if (ext === "png" ? !png : !jpg)
      return refuse(kind, "MALFORMED", `The file is not a ${ext === "png" ? "PNG" : "JPEG"} image.`);
    return { ok: true, kind, text: "", mime, warnings: ["An image has no text layer."] };
  }
  if (kind === "pdf") return readPdf(bytes, limits);
  if (kind === "xlsx")
    try {
      const book = readXlsx(bytes, limits.maxChars, limits.maxPages);
      if (!book.text.replace(/^=== Sheet: .*$/gm, "").trim())
        return refuse(kind, "EMPTY", "The workbook has no cell values.");
      return { ok: true, kind, text: book.text, pages: book.sheets, mime, warnings: book.warnings };
    } catch (err) {
      if (err instanceof Refused) return refuse(kind, err.code, err.message);
      return refuse(kind, "MALFORMED", "The workbook could not be read.");
    }

  const decoded = decodeText(bytes);
  if (decoded === null) return refuse(kind, "MALFORMED", "The file is not valid UTF-8 (or UTF-16 with a byte-order mark).");
  let text = decoded.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  // Control characters other than tab, line feed and form feed mean this is not a text file.
  if (/[\u0000-\u0008\u000B\u000E-\u001F\u007F]/.test(text))
    return refuse(kind, "MALFORMED", "The file contains control characters: it is not plain text.");
  if (kind === "csv") {
    const cells = csvCells(text);
    if (cells === null) return refuse(kind, "MALFORMED", "The CSV has an unbalanced or misplaced quote.");
    text = cells;
  }
  if (!text.trim()) return refuse(kind, "EMPTY", "The file has no text.");
  if (text.length > limits.maxChars)
    return refuse(kind, "TOO_LONG", `The text is ${text.length} characters; the limit is ${limits.maxChars}.`);
  return { ok: true, kind, text, mime, warnings: [] };
}
