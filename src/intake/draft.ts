// Document intake: file → text → extraction agent → grounding check → draft → human confirm.
// The only way out of this stage is confirm(), which returns the exact JSON bytes for the
// existing audit after the product's own loader (src/runs/intake.ts safeParse) accepted them.
// The audit then runs unchanged, so its gates are a second check on anything misread here.
import { createHash } from "node:crypto";
import type { TrueForge, TrueForgeApi } from "@truefoundry/trueforge-sdk";
import type { ModelConfig, Usage } from "../forge.ts";
import type { Invoice } from "../policy.ts";
import { safeParse } from "../runs/intake.ts";
import { extract, promptVersion, type ExtractOptions, type Submission } from "./agent.ts";
import { canonical, ground, leaves, type Field, type FieldStatus, type Leaf, type Leftover } from "./ground.ts";
import { LIMITS, toText, type Kind, type Limits, type RefusalCode } from "./totext.ts";

export type Validation = { ok: true } | { ok: false; error: "FORMAT"; pointer: string };
export type Draft = {
  schema: "agentbill.intake-draft.v1";
  /** drafted: a candidate exists. refused: the file was not read, no session ran. failed: a session ran or could not start, and no draft came back. */
  status: "drafted" | "refused" | "failed";
  /** File name as given. Display only: it never reaches the filesystem. */
  name: string;
  source: {
    kind: Kind | null;
    sha256: string;
    bytes: number;
    /** The text the agent saw and the fields were checked against. null for images and scans. */
    text: string | null;
    /** PDF pages or workbook sheets. */
    pages: number | null;
    warnings: string[];
  };
  refusal: { code: RefusalCode; reason: string } | null;
  /** The draft invoice, keys in input-card order. Not validated until `validation` says so. */
  candidate: unknown | null;
  /** One entry per leaf value of the candidate. */
  fields: Field[];
  /** Figures in the document that no field accounts for. */
  leftover: Leftover[];
  /** Rows the agent says it left out. */
  omitted: string[];
  /** Pointers the agent quoted for that are not in the candidate. */
  strayQuotes: string[];
  /** The product loader's verdict on the candidate serialised as JSON. */
  validation: Validation | null;
  /** Schema-valid, every field grounded, nothing omitted, no leftover figure, session done. */
  ready: boolean;
  /** Why `ready` is false, in plain words. */
  reasons: string[];
  model: string;
  promptVersion: string;
  params: TrueForgeApi.ModelParams | null;
  session: string | null;
  turn: string | null;
  url: string | null;
  /** TrueForge turn status, or TIMEOUT / INCOMPLETE. */
  turnStatus: string | null;
  usage: Usage | null;
  timing: { toTextMs: number; setupMs: number; activeMs: number; totalMs: number } | null;
  error: string | null;
};

export type DraftOptions = ExtractOptions & {
  limits?: Limits;
  /**
   * Send images and scanned PDFs to the agent as a file attachment (default true). The model
   * must accept image (or PDF) input. With false they are refused: there is no OCR here.
   */
  attachments?: boolean;
};

/** The exact bytes a candidate is validated as and, once confirmed, handed to the audit as. */
export const encode = (candidate: unknown): Uint8Array =>
  Buffer.from(JSON.stringify(canonical(candidate), null, 2) + "\n", "utf8");

const validate = (candidate: unknown): Validation & { invoice?: Invoice } => {
  const r = safeParse(encode(candidate));
  return r.error ? { ok: false, error: r.error, pointer: r.pointer } : { ok: true, invoice: r.invoice };
};
const count = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

const blank = (name: string, bytes: Uint8Array, model: string): Draft => ({
  schema: "agentbill.intake-draft.v1",
  status: "refused",
  name,
  source: {
    kind: null,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.length,
    text: null,
    pages: null,
    warnings: [],
  },
  refusal: null,
  candidate: null,
  fields: [],
  leftover: [],
  omitted: [],
  strayQuotes: [],
  validation: null,
  ready: false,
  reasons: [],
  model,
  promptVersion,
  params: null,
  session: null,
  turn: null,
  url: null,
  turnStatus: null,
  usage: null,
  timing: null,
  error: null,
});

/**
 * The deterministic half of intake, with no model and no session: check a submitted draft
 * against the text it was read from and say whether it is ready. draftFrom() calls this with
 * what the agent submitted; tests and the eval call it directly.
 * `text` is null for an image or scan (every field then stays "unverified").
 */
export function assess(
  source: { name: string; bytes: Uint8Array; kind: Kind; text: string | null; pages?: number | null; warnings?: string[] },
  submission: Submission,
  session: { model?: string; turnStatus?: string } = {},
): Draft {
  const draft = blank(source.name, source.bytes, session.model ?? "none");
  draft.source.kind = source.kind;
  draft.source.text = source.text;
  draft.source.pages = source.pages ?? null;
  draft.source.warnings = source.warnings ?? [];
  draft.turnStatus = session.turnStatus ?? "done";
  draft.status = "drafted";
  draft.candidate = canonical(submission.candidate);
  draft.omitted = submission.omitted;
  const g = ground(draft.candidate, submission.quotes, source.text);
  draft.fields = g.fields;
  draft.leftover = g.leftover;
  draft.strayQuotes = g.strayQuotes;
  const v = validate(draft.candidate);
  draft.validation = v.ok ? { ok: true } : { ok: false, error: v.error, pointer: v.pointer };

  const reasons: string[] = [];
  if (!v.ok) reasons.push(`The draft is not a valid invoice: FORMAT at ${v.pointer || "/"}.`);
  for (const status of ["ungrounded", "ambiguous", "unverified"] as const) {
    const hit = g.fields.filter((f) => f.status === status);
    if (hit.length)
      reasons.push(
        `${count(hit.length, "field")} ${status}: ${hit.slice(0, 8).map((f) => f.pointer).join(", ")}${hit.length > 8 ? ", …" : ""}.`,
      );
  }
  if (draft.omitted.length) reasons.push(`The agent left out ${count(draft.omitted.length, "row")}.`);
  if (g.leftover.length)
    reasons.push(
      `${count(g.leftover.length, "figure")} in the document ${g.leftover.length === 1 ? "is" : "are"} not used by the draft: ${g.leftover.slice(0, 6).map((l) => l.figure).join(", ")}${g.leftover.length > 6 ? ", …" : ""}.`,
    );
  if (draft.turnStatus !== "done") reasons.push(`The intake session ended ${draft.turnStatus}.`);
  draft.reasons = reasons;
  draft.ready = reasons.length === 0;
  return draft;
}

/** Turn one uploaded document into a draft. Starts a new TrueForge session unless the file is refused. */
export async function draftFrom(
  client: TrueForge,
  model: ModelConfig,
  bytes: Uint8Array,
  name: string,
  opts: DraftOptions = {},
): Promise<Draft> {
  const t0 = Date.now();
  const draft = blank(name, bytes, model.id);
  const read = await toText(bytes, name, opts.limits ?? LIMITS);
  const toTextMs = Date.now() - t0;
  draft.source.kind = read.kind;
  if (!read.ok) {
    draft.refusal = { code: read.code, reason: read.reason };
    draft.reasons = [read.reason];
    return draft;
  }
  draft.source.pages = read.pages ?? null;
  draft.source.warnings = read.warnings;
  const visual = read.kind === "image" || read.kind === "scan";
  if (visual && opts.attachments === false) {
    draft.refusal = {
      code: "UNSUPPORTED",
      reason: "Not supported: the file has no text layer and attachments are turned off.",
    };
    draft.reasons = [draft.refusal.reason];
    return draft;
  }
  const text = visual ? null : read.text;
  draft.source.text = text;

  draft.status = "failed";
  let run: Awaited<ReturnType<typeof extract>>;
  try {
    run = await extract(
      client,
      model,
      text === null ? { name, kind: read.kind, attachment: { mime: read.mime, bytes } } : { name, kind: read.kind, text },
      opts,
    );
  } catch (err) {
    draft.error = "Intake session could not start: " + String((err as Error)?.message ?? err).slice(0, 300);
    draft.reasons = [draft.error];
    return draft;
  }
  const session = {
    session: run.session,
    turn: run.turn || null,
    url: run.url,
    turnStatus: run.status,
    params: run.params,
    usage: run.usage,
    timing: { toTextMs, ...run.timing, totalMs: Date.now() - t0 },
    error: run.error,
  };
  if (!run.submission) {
    const error = run.error ?? "The agent ended without submitting a draft.";
    return { ...draft, ...session, error, reasons: [error] };
  }
  return {
    ...assess(
      { name, bytes, kind: read.kind, text, pages: read.pages, warnings: read.warnings },
      run.submission,
      { model: model.id, turnStatus: run.status },
    ),
    ...session,
  };
}

export type Edit =
  /** Put a JSON value at a pointer: replace a field, or add a row at /claims/- (or at the next index). */
  | { op: "set"; pointer: string; value: unknown }
  /** Remove a row (or a key). Later rows move up, as in JSON Patch. */
  | { op: "remove"; pointer: string };
export type ConfirmOptions = {
  /**
   * Fields the person accepts although they are not grounded. `true`: every ungrounded,
   * ambiguous or unverified field, and every notice (see acceptNotices) as well.
   * An array: exactly those pointers (as they are after the edits).
   */
  acceptUnverified?: boolean | string[];
  /**
   * The person has seen the draft's notices: the leftover figures, the rows the agent left
   * out, and a session that did not end "done".
   */
  acceptNotices?: boolean;
};
export type Unresolved = { pointer: string; status: FieldStatus; reason: string | null };
export type Confirmed =
  | {
      ok: true;
      /** The exact JSON bytes to hand to the audit. Already accepted by safeParse. */
      bytes: Uint8Array;
      sha256: string;
      invoice: Invoice;
      /** Pointers whose value a person entered or changed. */
      edited: string[];
      /** Fields a person accepted without grounding, with the status they had. */
      accepted: { pointer: string; status: FieldStatus; value: Leaf }[];
      acceptedLeftover: Leftover[];
      acceptedOmitted: string[];
      /** The session's turn status, when it was not "done" and the person went ahead anyway. */
      acceptedUnfinished: string | null;
    }
  | {
      ok: false;
      /** NO_DRAFT: nothing to confirm. EDIT: an edit could not be applied. FORMAT: the product loader rejects the result. UNRESOLVED: something still needs a person. */
      error: "NO_DRAFT" | "EDIT" | "FORMAT" | "UNRESOLVED";
      /** Where: the failing edit or the loader's pointer. */
      pointer: string;
      unresolved: Unresolved[];
      /** Notices that still need acceptNotices: leftover figures, omitted rows, an unfinished session. */
      leftover: number;
      omitted: number;
      unfinished: boolean;
      detail: string;
    };

type Meta = { status: FieldStatus | "edited"; reason: string | null };
const isMeta = (v: unknown): v is Meta => typeof v === "object" && v !== null && "status" in v && !Array.isArray(v);
const isBox = (v: unknown): v is Record<string, unknown> | unknown[] => typeof v === "object" && v !== null;
const parts = (pointer: string) =>
  pointer === "" ? [] : pointer.slice(1).split("/").map((s) => s.replaceAll("~1", "/").replaceAll("~0", "~"));
/** The same shape as `value`, with every leaf marked as entered by a person. */
const editedLike = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(editedLike)
    : isBox(value)
      ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, editedLike(v)]))
      : ({ status: "edited", reason: null } satisfies Meta);

/**
 * Apply a person's corrections and return the bytes for the audit, or say what still stands
 * in the way. Refuses unless the product loader accepts the result and every field is
 * grounded, edited by the person, or explicitly accepted by them.
 */
export function confirm(draft: Draft, edits: Edit[] = [], opts: ConfirmOptions = {}): Confirmed {
  const fail = (error: Exclude<Confirmed, { ok: true }>["error"], pointer: string, detail: string, unresolved: Unresolved[] = [], leftover = 0, omitted = 0, unfinished = false): Confirmed => ({
    ok: false,
    error,
    pointer,
    unresolved,
    leftover,
    omitted,
    unfinished,
    detail,
  });
  if (draft.status !== "drafted" || draft.candidate === null)
    return fail("NO_DRAFT", "", draft.reasons[0] ?? "There is no draft to confirm.");

  // Two trees of the same shape: the values, and where each value came from.
  let value: unknown = structuredClone(draft.candidate);
  let meta: unknown = editedLike(value);
  const byPointer = new Map(draft.fields.map((f) => [f.pointer, f]));
  const mark = (node: unknown, at: string): unknown =>
    Array.isArray(node)
      ? node.map((v, i) => mark(v, at + "/" + i))
      : isBox(node) && !isMeta(node)
        ? Object.fromEntries(Object.entries(node).map(([k, v]) => [k, mark(v, at + "/" + k.replaceAll("~", "~0").replaceAll("/", "~1"))]))
        : ({ status: byPointer.get(at)?.status ?? "ungrounded", reason: byPointer.get(at)?.reason ?? null } satisfies Meta);
  meta = mark(meta, "");

  for (const edit of edits) {
    const path = parts(edit.pointer);
    if (edit.pointer !== "" && !edit.pointer.startsWith("/"))
      return fail("EDIT", edit.pointer, "A pointer starts with a slash.");
    let next: unknown;
    if (edit.op === "set") {
      const json = JSON.stringify(edit.value);
      if (json === undefined) return fail("EDIT", edit.pointer, "The value is not JSON.");
      next = JSON.parse(json);
    }
    if (!path.length) {
      if (edit.op === "remove") return fail("EDIT", edit.pointer, "The whole draft cannot be removed.");
      value = next;
      meta = editedLike(next);
      continue;
    }
    let v: unknown = value,
      m: unknown = meta;
    for (const key of path.slice(0, -1)) {
      v = isBox(v) && Object.hasOwn(v, key) ? (v as Record<string, unknown>)[key] : undefined;
      m = isBox(m) && Object.hasOwn(m, key) ? (m as Record<string, unknown>)[key] : undefined;
    }
    if (!isBox(v) || !isBox(m)) return fail("EDIT", edit.pointer, "Nothing to edit at that pointer.");
    const last = path.at(-1)!;
    if (Array.isArray(v) && Array.isArray(m)) {
      const i = last === "-" ? v.length : /^(?:0|[1-9]\d*)$/.test(last) ? Number(last) : -1;
      if (edit.op === "remove") {
        if (i < 0 || i >= v.length) return fail("EDIT", edit.pointer, "No such row.");
        v.splice(i, 1);
        m.splice(i, 1);
      } else {
        if (i < 0 || i > v.length) return fail("EDIT", edit.pointer, "Rows are added at the end.");
        v[i] = next;
        m[i] = editedLike(next);
      }
    } else if (!Array.isArray(v) && !Array.isArray(m)) {
      if (last === "__proto__") return fail("EDIT", edit.pointer, "Not a field.");
      if (edit.op === "remove") {
        if (!Object.hasOwn(v, last)) return fail("EDIT", edit.pointer, "No such field.");
        delete v[last];
        delete m[last];
      } else {
        v[last] = next;
        m[last] = editedLike(next);
      }
    } else return fail("EDIT", edit.pointer, "Nothing to edit at that pointer.");
  }

  const checked = validate(value);
  if (!checked.ok)
    return fail("FORMAT", checked.pointer, `The product loader rejects the draft at ${checked.pointer || "/"}.`);

  const metaAt = (pointer: string): Meta => {
    let m: unknown = meta;
    for (const key of parts(pointer)) m = isBox(m) ? (m as Record<string, unknown>)[key] : undefined;
    return isMeta(m) ? m : { status: "ungrounded", reason: null };
  };
  const all = opts.acceptUnverified === true;
  const named = new Set(Array.isArray(opts.acceptUnverified) ? opts.acceptUnverified : []);
  const edited: string[] = [];
  const accepted: { pointer: string; status: FieldStatus; value: Leaf }[] = [];
  const unresolved: Unresolved[] = [];
  for (const leaf of leaves(canonical(value))) {
    const m = metaAt(leaf.pointer);
    if (m.status === "grounded") continue;
    if (m.status === "edited") edited.push(leaf.pointer);
    else if (all || named.has(leaf.pointer)) accepted.push({ pointer: leaf.pointer, status: m.status, value: leaf.value });
    else unresolved.push({ pointer: leaf.pointer, status: m.status, reason: m.reason });
  }
  const seen = all || opts.acceptNotices === true;
  const cut = draft.turnStatus !== null && draft.turnStatus !== "done";
  const leftover = seen ? 0 : draft.leftover.length,
    omitted = seen ? 0 : draft.omitted.length,
    unfinished = cut && !seen;
  if (unresolved.length || leftover || omitted || unfinished)
    return fail(
      "UNRESOLVED",
      unresolved[0]?.pointer ?? "",
      [
        unresolved.length ? `${count(unresolved.length, "field")} still not grounded, edited or accepted` : "",
        leftover ? `${count(leftover, "leftover figure")} not reviewed` : "",
        omitted ? `${count(omitted, "omitted row")} not reviewed` : "",
        unfinished ? `the intake session ended ${draft.turnStatus}` : "",
      ]
        .filter(Boolean)
        .join("; ") + ".",
      unresolved,
      leftover,
      omitted,
      unfinished,
    );
  const bytes = encode(value);
  return {
    ok: true,
    bytes,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    invoice: checked.invoice!,
    edited,
    accepted,
    acceptedLeftover: seen ? draft.leftover : [],
    acceptedOmitted: seen ? draft.omitted : [],
    acceptedUnfinished: cut ? draft.turnStatus : null,
  };
}

/** A plain-text summary of a draft: status, validation and the field table. For the CLI and logs. */
export function summarise(draft: Draft): string {
  const out: string[] = [];
  const s = draft.source;
  out.push(`Document  ${draft.name} · ${s.kind ?? "unknown type"} · ${s.bytes} bytes · sha256 ${s.sha256.slice(0, 12)}${s.pages ? ` · ${s.pages} page(s)/sheet(s)` : ""}`);
  for (const w of s.warnings) out.push(`Warning   ${w}`);
  if (draft.status === "refused") return out.concat(`REFUSED   ${draft.refusal?.code}: ${draft.refusal?.reason}`, "No session was started.").join("\n");
  if (draft.session) out.push(`Session   ${draft.url ?? draft.session} · turn ${draft.turnStatus} · prompt ${draft.promptVersion}`);
  if (draft.usage)
    out.push(`Usage     ${draft.usage.modelCalls} model calls · ${draft.usage.inputTokens} in / ${draft.usage.outputTokens} out tokens · cost ${draft.usage.costUsd === null ? "not reported" : "$" + draft.usage.costUsd.toFixed(4)} · ${draft.timing?.totalMs ?? "-"} ms`);
  if (draft.status === "failed") return out.concat(`FAILED    ${draft.error}`).join("\n");
  const v = draft.validation;
  out.push(`Validation ${v?.ok ? "OK (product loader accepts the draft)" : `FORMAT at ${(v && !v.ok && v.pointer) || "/"}`}`);
  const width = Math.max(8, ...draft.fields.map((f) => f.pointer.length));
  out.push("", `${"field".padEnd(width)}  status      value · excerpt`);
  for (const f of draft.fields)
    out.push(
      `${f.pointer.padEnd(width)}  ${f.status.padEnd(10)}  ${JSON.stringify(f.value)}${f.quote ? ` · "${f.quote.replace(/\s+/g, " ").slice(0, 60)}"` : ""}${f.line ? ` (line ${f.line})` : ""}${f.reason ? ` — ${f.reason}` : ""}`,
    );
  if (draft.leftover.length) {
    out.push("", "Figures in the document the draft does not use:");
    for (const l of draft.leftover.slice(0, 20)) out.push(`  line ${l.line}: ${l.figure}  ·  ${l.context.slice(0, 100)}`);
  }
  if (draft.omitted.length) out.push("", "Rows the agent left out:", ...draft.omitted.map((o) => "  " + o.slice(0, 160)));
  if (draft.strayQuotes.length) out.push("", `Excerpts for pointers that are not in the draft: ${draft.strayQuotes.slice(0, 10).join(", ")}`);
  out.push("", draft.ready ? "READY: every field is grounded and the draft is a valid invoice." : "NOT READY:", ...draft.reasons.map((r) => "  - " + r));
  return out.join("\n");
}
