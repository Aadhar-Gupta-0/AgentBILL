// Shell around src/monthend.ts: turns uploaded bytes and the mock ledger into
// the plain data the pure re-check takes. The ledger is opened read-only and
// closed again; nothing here can write a receipt.
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { EvidenceFile, LedgerReceipt } from "../monthend.ts";
import { safeParse } from "./intake.ts";

/** One later evidence file, validated exactly like an invoice upload. */
export function evidenceFile(
  name: string,
  bytes: Uint8Array,
  for_invoice: string | null = null,
): EvidenceFile {
  return { name, for_invoice, loaded: safeParse(bytes) };
}

/** Whole-request limit for a month-end upload, and the most files in one. */
export const UPLOAD_LIMIT = 1 << 20;
export const UPLOAD_FILES = 64;

/**
 * The month-end upload envelope: a JSON array of { name, text, invoice? }.
 * `text` is the later evidence file exactly as it is on disk, so duplicate
 * keys and non-integer numbers are still caught by safeParse. A bad envelope
 * returns the pointer of the first fault. A bad file inside a good envelope
 * is not an error here: it comes back as an unusable evidence file.
 */
export function parseUpload(
  bytes: Uint8Array,
): EvidenceFile[] | { pointer: string } {
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(bytes));
  } catch {
    return { pointer: "" };
  }
  if (!Array.isArray(data) || data.length > UPLOAD_FILES)
    return { pointer: "" };
  const out: EvidenceFile[] = [];
  for (let i = 0; i < data.length; i++) {
    const f = data[i] as Record<string, unknown> | null;
    if (!f || typeof f !== "object" || Array.isArray(f))
      return { pointer: "/" + i };
    const extra = Object.keys(f).find(
      (k) => !["name", "text", "invoice"].includes(k),
    );
    if (extra !== undefined)
      return {
        pointer: `/${i}/` + extra.replaceAll("~", "~0").replaceAll("/", "~1"),
      };
    if (
      typeof f.name !== "string" ||
      !f.name.length ||
      [...f.name].length > 200
    )
      return { pointer: `/${i}/name` };
    if (typeof f.text !== "string") return { pointer: `/${i}/text` };
    if (
      f.invoice !== undefined &&
      f.invoice !== null &&
      (typeof f.invoice !== "string" || [...f.invoice].length > 200)
    )
      return { pointer: `/${i}/invoice` };
    out.push(
      evidenceFile(
        f.name,
        Buffer.from(f.text, "utf8"),
        typeof f.invoice === "string" && f.invoice ? f.invoice : null,
      ),
    );
  }
  return out;
}

const COLUMNS = "run, invoice, id, amount, destination, posted";
const row = (r: Record<string, unknown>): LedgerReceipt => ({
  run: String(r.run),
  invoice: String(r.invoice),
  id: String(r.id),
  amount: Number(r.amount),
  destination: String(r.destination),
  posted: String(r.posted),
});

/** Every receipt row an open ledger connection can see. SELECT only. */
export function receiptsOf(db: DatabaseSync): LedgerReceipt[] {
  return db
    .prepare(`SELECT ${COLUMNS} FROM receipts ORDER BY posted, id`)
    .all()
    .map((r) => row(r as Record<string, unknown>));
}

/** Every receipt in a ledger file, through a read-only connection. */
export function readLedger(path: string): LedgerReceipt[] {
  if (path === ":memory:" || !existsSync(path)) return [];
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const has = db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='receipts'",
      )
      .get();
    return has ? receiptsOf(db) : [];
  } finally {
    db.close();
  }
}
