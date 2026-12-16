import {
  closeSync,
  fstatSync,
  mkdtempSync,
  openSync,
  readSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { visit } from "jsonc-parser";
import { load, type Invoice } from "../policy.ts";
import { csvToJson, isCsv } from "./csv.ts";

export const LIMIT = 32768;
export class FormatError extends Error {
  pointer: string;
  constructor(pointer: string) {
    super("FORMAT");
    this.pointer = pointer;
  }
}
const esc = (s: string | number) =>
  String(s).replaceAll("~", "~0").replaceAll("/", "~1");
const pointer = (path: readonly PropertyKey[]) =>
  path.map((s) => "/" + esc(String(s))).join("");

// Best-effort location of a rejection that load() reports without a path:
// a duplicate object key or a number that is not a plain integer.
function scan(raw: string): string {
  type Frame = { keys?: Set<string>; at: string | number };
  const stack: Frame[] = [];
  const here = () => pointer(stack.map((f) => f.at));
  let found: string | undefined;
  const hit = (p: string) => (found ??= p);
  visit(raw, {
    onObjectBegin: () => {
      stack.push({ keys: new Set(), at: "" });
    },
    onArrayBegin: () => {
      stack.push({ at: 0 });
    },
    onObjectEnd: () => {
      stack.pop();
    },
    onArrayEnd: () => {
      stack.pop();
    },
    onSeparator: (ch) => {
      const top = stack.at(-1);
      if (ch === "," && top && !top.keys) top.at = Number(top.at) + 1;
    },
    onObjectProperty: (k) => {
      const top = stack.at(-1)!;
      top.at = k;
      if (top.keys!.has(k)) hit(here());
      top.keys!.add(k);
    },
    onLiteralValue: (v, o, len) => {
      if (typeof v === "number" && !/^-?\d+$/.test(raw.slice(o, o + len)))
        hit(here());
    },
  });
  return found ?? "";
}

function locate(bytes: Uint8Array, err: unknown): string {
  const e = err as {
    name?: string;
    issues?: { path: PropertyKey[]; code?: string; keys?: string[] }[];
  };
  if (e.name === "ZodError" && e.issues?.length) {
    const i = e.issues[0];
    return pointer(
      i.code === "unrecognized_keys" && i.keys?.length
        ? [...i.path, i.keys[0]]
        : i.path,
    );
  }
  if (bytes.length > LIMIT) return "";
  try {
    return scan(new TextDecoder("utf8", { fatal: true }).decode(bytes));
  } catch {
    return "";
  }
}
const isFormat = (err: unknown) => {
  const e = err as { name?: string; message?: string; code?: string };
  return (
    e.name === "ZodError" ||
    e.name === "SyntaxError" ||
    e.name === "RangeError" ||
    e.message === "FORMAT" ||
    e.code === "ERR_ENCODING_INVALID_ENCODED_DATA"
  );
};

export type Upload =
  | { invoice: Invoice; source: "json" }
  | { invoice: Invoice; source: "csv"; converted: string };
// Validate an upload with the product loader. The bytes go to a path the
// server chooses. No client-supplied name ever reaches the filesystem.
// A template CSV (src/runs/csv.ts) is first converted to JSON text by code,
// after the size check on the uploaded bytes, and then takes the same path.
export function receive(bytes: Uint8Array): Upload {
  if (bytes.length > LIMIT) throw new FormatError("");
  let converted: string | undefined;
  if (isCsv(bytes)) {
    const csv = csvToJson(bytes);
    if ("error" in csv) throw new FormatError(csv.pointer);
    bytes = csv.json;
    converted = new TextDecoder().decode(bytes);
  }
  const dir = mkdtempSync(join(tmpdir(), "agentbill-"));
  try {
    const file = join(dir, "input.json");
    writeFileSync(file, bytes, { flag: "wx", mode: 0o600 });
    const invoice = load(file);
    return converted === undefined
      ? { invoice, source: "json" }
      : { invoice, source: "csv", converted };
  } catch (err) {
    if (!isFormat(err)) throw err;
    throw new FormatError(locate(bytes, err));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export const intake = (bytes: Uint8Array): Invoice => receive(bytes).invoice;

export type Loaded =
  | { invoice: Invoice; error?: undefined }
  | { error: "FORMAT"; pointer: string; invoice?: undefined };
// Non-throwing loaders. Every rejection (size, UTF-8, malformed JSON,
// duplicate keys, non-integer numbers, missing or extra keys, token, date
// and range violations) comes back as { error: "FORMAT", pointer }. The
// pointer is "" when the fault has no single location.
export function safeParse(bytes: Uint8Array): Loaded {
  try {
    return { invoice: intake(bytes) };
  } catch (err) {
    return {
      error: "FORMAT",
      pointer: err instanceof FormatError ? err.pointer : "",
    };
  }
}
// For CLI callers such as src/main.ts. An unreadable or oversized file is
// reported as FORMAT with an empty pointer and at most LIMIT + 1 bytes are
// ever read.
export function safeLoad(path: string): Loaded {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    if (!fstatSync(fd).isFile()) return { error: "FORMAT", pointer: "" };
    const buf = Buffer.alloc(LIMIT + 1);
    let n = 0;
    for (;;) {
      const got = readSync(fd, buf, n, buf.length - n, null);
      if (!got) break;
      n += got;
      if (n > LIMIT) return { error: "FORMAT", pointer: "" };
    }
    return safeParse(buf.subarray(0, n));
  } catch {
    return { error: "FORMAT", pointer: "" };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
