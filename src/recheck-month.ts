// The one place the re-check meets the month-end close (src/month.ts).
//
// The month-end close owns the month book: the folder layout
// month/<agency>/<INVOICE>.json, its file-name rules and size cap (scan), and the
// deterministic finding for one invoice (audit). The re-check repeats none of that.
// It asks this file for a scanned, audited book and adds only what the close does
// not do: comparing each invoice with LATER evidence.
//
// Only scan(), audit() and their two types are used. The month-end MCP server and
// the month-end agent (exposeMonth, src/month-run.ts) are never started or named
// here. src/month.ts is loaded when a month book is first asked for, so the pure
// core (src/recheck.ts), the server routes and a flat --runs folder never load it.
export type { Entry, Finding } from "./month.ts";
import type { Entry, Finding } from "./month.ts";

export type Booked = { entry: Entry; finding: Finding };

/** scan() a month book and audit() each invoice, exactly as the month-end close does. */
export async function book(dir: string): Promise<Booked[]> {
  const { scan, audit } = await import("./month.ts");
  return scan(dir).map((entry) => ({ entry, finding: audit(entry) }));
}

/** scan() a later copy of a month book: same layout, any subset of its invoices. */
export async function laterBook(dir: string): Promise<Entry[]> {
  return (await import("./month.ts")).scan(dir);
}
