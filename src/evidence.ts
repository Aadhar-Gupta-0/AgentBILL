import { refsOf, type Invoice, type solve } from "./policy.ts";

type Fact = { pointer: string; value: string | number | boolean | null };
export type Explanation = {
  bankGap: number | null;
  items: {
    ref: string | null;
    label: string;
    formula: string;
    facts: Fact[];
  }[];
  draft: { ref: string; questioned: number; reason: string }[];
  nextStep: string;
};
const remedy: Record<string, string> = {
  FORMAT: "Correct the input structure and resubmit.",
  KEYS: "Resolve the duplicate line ID or proof reference.",
  DUP_CONFLICT: "Request the correct amount for the repeated reference.",
  HISTORY: "Confirm both posted credits and earlier commission payments.",
  PROOF: "Request the missing assignment or settlement evidence.",
  CONFLICT: "Reconcile the claimed amount, settlement and reversal.",
  BANK_UNKNOWN: "Request a confirmed bank control total.",
  BANK_GAP: "Resolve the bank difference before certifying fees.",
  CREDIT: "Reconcile credits exceeding the billed fee.",
  PAID: "Review earlier payments before another release.",
};
// Call only after Audit.compile has established the evidence gates.
export function explain(x: Invoice, p: ReturnType<typeof solve>): Explanation {
  const result: Explanation = {
    bankGap: null,
    items: [],
    draft: [],
    nextStep: p.stop
      ? remedy[p.stop]
      : p.action === "HOLD"
        ? "Resolve the disputed fee before payment."
        : p.action === "NO_PAY"
          ? "No further payment. Review any remaining discrepancy."
          : "Review the verified amount in TrueForge.",
  };
  const root = (
    k: "credited" | "paid" | "bank_net" | "cutoff" | "rate" | "part",
  ): Fact => ({ pointer: "/" + k, value: x[k] });
  const item = (
    ref: string | null,
    label: string,
    formula: string,
    facts: Fact[],
  ) => result.items.push({ ref, label, formula, facts });
  const claims = x.claims.map((c, i) => ({
    pointer: "/claims/" + i + "/amount",
    value: c.amount,
  }));
  const refs = refsOf(x);
  if (
    p.stop &&
    !["BANK_GAP", "BANK_UNKNOWN", "CREDIT", "PAID"].includes(p.stop)
  ) {
    if (p.stop === "HISTORY")
      item(null, p.stop, result.nextStep, [root("credited"), root("paid")]);
    if (p.stop === "KEYS" || p.stop === "DUP_CONFLICT") {
      const ids = x.claims.map((c, i) => ({
        pointer: "/claims/" + i + "/id",
        value: c.id,
      }));
      const proofs = x.proofs.map((v, i) => ({
        pointer: "/proofs/" + i + "/ref",
        value: v.ref,
      }));
      item(
        null,
        p.stop,
        result.nextStep,
        p.stop === "KEYS"
          ? new Set(ids.map((i) => i.value)).size < ids.length
            ? ids
            : proofs
          : x.claims.flatMap((c, i) => [
              { pointer: "/claims/" + i + "/ref", value: c.ref },
              claims[i],
            ]),
      );
    }
    if (p.stop === "PROOF" || p.stop === "CONFLICT") {
      for (const ref of refs) {
        const i = x.proofs.findIndex((v) => v.ref === ref),
          b = x.proofs[i],
          j = x.claims.findIndex((c) => c.ref === ref);
        const missing = !b?.assigned || !b.received;
        if (
          !missing &&
          b.settled + b.pending === x.claims[j].amount &&
          b.reversed <= b.settled
        )
          continue;
        const keys = missing
          ? (["assigned", "received"] as const)
          : (["settled", "pending", "reversed"] as const);
        item(
          ref,
          p.stop,
          b ? result.nextStep : "No matching record in /proofs.",
          [
            claims[j],
            { pointer: "/claims/" + j + "/ref", value: ref },
            ...(b
              ? keys.map((k) => ({
                  pointer: "/proofs/" + i + "/" + k,
                  value: b[k],
                }))
              : []),
          ],
        );
        break;
      }
    }
    return result;
  }
  const cash: Fact[] = [];
  let detail = 0;
  for (const ref of refs) {
    const i = x.proofs.findIndex((v) => v.ref === ref),
      b = x.proofs[i];
    const f = (k: keyof typeof b): Fact => ({
      pointer: "/proofs/" + i + "/" + k,
      value: b[k],
    });
    const net = b.settled - b.reversed;
    detail += net;
    cash.push(f("settled"), f("reversed"));
    if (!p.rows) continue;
    const [reason, base, earned] = p.rows[ref];
    const group = x.claims.flatMap((c, j) =>
      c.ref === ref ? [claims[j]] : [],
    );
    const charged =
      group.length * Math.floor((group[0].value * x.rate + 50) / 100);
    item(
      ref,
      reason,
      `Cash ${b.settled} − ${b.reversed} = ${net}. Eligible ${base} × ${x.rate}% rounded = ${earned}. Billed ${charged} across ${group.length} line(s).`,
      [
        ...group,
        f("ref"),
        f("assigned"),
        f("received"),
        f("settled"),
        f("reversed"),
        f("pending"),
        root("cutoff"),
        root("rate"),
      ],
    );
    if (charged > earned)
      result.draft.push({
        ref,
        questioned: charged - earned,
        reason: group.length > 1 ? "REPEAT + " + reason : reason,
      });
  }
  result.bankGap = x.bank_net === null ? null : detail - x.bank_net;
  item(
    null,
    "Bank control",
    x.bank_net === null
      ? "Batch total unavailable"
      : `${detail} − ${x.bank_net} = ${result.bankGap}`,
    [...cash, root("bank_net")],
  );
  if (p.stop) {
    if (["CREDIT", "PAID"].includes(p.stop))
      item(null, p.stop, result.nextStep, [root("credited"), root("paid")]);
    return result;
  }
  item(
    null,
    "Invoice balance",
    `Gross ${p.gross} − credits ${x.credited} = ${p.net_bill}. Earned ${p.earned} across distinct references. Prior ${x.paid} + due ${p.due} + disputed ${p.dispute} = ${p.net_bill}.`,
    [root("credited"), root("paid"), root("part"), root("rate"), ...claims],
  );
  return result;
}
