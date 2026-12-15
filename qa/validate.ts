// Pre-flight check for a judge-made input file.
//   node qa/validate.ts file.json [more.json]
// Reports FORMAT problems with their location and whether bank_net ties to the
// settlement detail. It deliberately prints NO fee, reason code or decision.
// Exit 1 if any file would be rejected as FORMAT.
import { readFileSync } from "node:fs";
import { visit } from "jsonc-parser";
import { ZodError } from "zod";
import { load, refsOf } from "../src/policy.ts";

export function validate(path: string): { format: string[]; notes: string[] } {
  const format: string[] = [],
    notes: string[] = [];
  const buf = readFileSync(path);
  if (buf.length > 32768)
    return {
      format: [`(file) is ${buf.length} bytes; the limit is 32768`],
      notes,
    };
  let raw: string;
  try {
    raw = new TextDecoder("utf8", { fatal: true }).decode(buf);
  } catch {
    return { format: ["(file) is not valid UTF-8; save it as UTF-8"], notes };
  }
  try {
    JSON.parse(raw);
  } catch (e) {
    const m = /position (\d+)/.exec((e as Error).message);
    const at = m ? raw.slice(0, Number(m[1])).split("\n") : null;
    return {
      format: [
        (at
          ? `line ${at.length}, column ${at[at.length - 1].length + 1}`
          : "(file)") +
          ": not valid JSON (" +
          (e as Error).message.split("\n")[0].slice(0, 80) +
          ")",
      ],
      notes,
    };
  }
  const ptr = (p: (string | number)[]) => "/" + p.join("/");
  const seen = new Map<string, Set<string>>();
  try {
    visit(raw, {
      onObjectBegin: (_o, _l, _a, _b, get) => {
        seen.set(ptr(get()), new Set());
      },
      onObjectProperty: (k, _o, _l, _a, _b, get) => {
        const at = ptr(get()),
          set = seen.get(at)!;
        if (set.has(k))
          format.push(
            `${at === "/" ? "" : at}/${k}: key appears twice in the same object`,
          );
        set.add(k);
      },
      onLiteralValue: (v, o, len, _a, _b, get) => {
        if (typeof v === "number" && !/^-?\d+$/.test(raw.slice(o, o + len)))
          format.push(
            `${ptr(get())}: write a whole number with digits only, not ${raw.slice(o, o + len)}`,
          );
      },
    });
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    return { format: ["(file): nesting is too deep"], notes };
  }
  if (format.length) return { format, notes };
  let x;
  try {
    x = load(path);
  } catch (e) {
    if (!(e instanceof ZodError)) {
      if ((e as Error).message !== "FORMAT") throw e;
      return { format: ["(file): rejected as FORMAT"], notes };
    }
    for (const i of e.issues) {
      const at = ptr(i.path as (string | number)[]);
      if (i.code === "unrecognized_keys")
        for (const k of (i as any).keys)
          format.push(`${at === "/" ? "" : at}/${k}: field is not allowed`);
      else
        format.push(
          `${at}: ` +
            (/received undefined/.test(i.message)
              ? "required key is missing (use null for missing evidence where null is allowed; a deleted key is FORMAT)"
              : i.message),
        );
    }
    return { format, notes };
  }
  const refs = refsOf(x);
  const lost = refs.filter((r) => !x.proofs.some((p) => p.ref === r));
  const detail = refs.reduce((n, r) => {
    const p = x.proofs.find((q) => q.ref === r);
    return n + (p ? p.settled - p.reversed : 0);
  }, 0);
  if (lost.length)
    notes.push(
      `bank_net cannot be compared: no proof record for claimed ref ${lost.join(", ")}`,
    );
  else if (x.bank_net === null)
    notes.push("bank_net is null (unknown bank control)");
  else if (detail !== x.bank_net)
    notes.push(
      `bank_net differs from Σ(settled − reversed) by ${detail - x.bank_net} (detail ${detail} − control ${x.bank_net}); this will be BANK_GAP unless an earlier check stops first`,
    );
  else notes.push(`bank_net ties to Σ(settled − reversed) = ${detail}`);
  return { format, notes };
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  if (!files.length)
    throw Error("Usage: node qa/validate.ts file.json [more.json]");
  for (const f of files) {
    const r = validate(f);
    if (r.format.length) {
      process.exitCode = 1;
      for (const m of r.format) console.log(`${f}: FORMAT at ${m}`);
    } else {
      console.log(`${f}: format OK`);
      for (const n of r.notes) console.log(`${f}: ${n}`);
    }
  }
}
