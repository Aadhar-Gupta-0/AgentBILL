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
// Draft ref for the invoice-level credit line. Parentheses and lower case
// cannot occur in a real reference token.
export const INVOICE_LEVEL = "(invoice)";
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
  const ids = (ref: string): Fact[] =>
    x.claims.flatMap((c, j) =>
      c.ref === ref ? [{ pointer: "/claims/" + j + "/id", value: c.id }] : [],
    );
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
              : // No proof row exists, so there is nothing truthful to cite
                // under /proofs. The claim facts and the formula carry it.
                []),
          ],
        );
        break;
      }
    }
    return result;
  }
  const cash: Fact[] = [];
  const timing: Fact[] = [];
  const nets: number[] = [];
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
    timing.push(f("assigned"), f("received"));
    nets.push(net);
    if (!p.rows) continue;
    const [reason, base, earned] = p.rows[ref];
    const group = x.claims.flatMap((c, j) =>
      c.ref === ref ? [claims[j]] : [],
    );
    const charged =
      group.length * Math.floor((group[0].value * x.rate + 50) / 100);
    // The contractual condition that produced this reason, in rule order.
    const rule: Record<string, string> = {
      EARLY: `Attempt ${b.received} precedes assignment ${b.assigned}, so nothing is eligible.`,
      LATE: `Attempt ${b.received} is after cutoff ${x.cutoff}, so nothing is eligible.`,
      PENDING: `Attempt is inside ${b.assigned} to ${x.cutoff} but nothing has settled and ${b.pending} is pending.`,
      REVERSED: `Attempt is inside ${b.assigned} to ${x.cutoff} but all settled money was reversed.`,
      PARTIAL: `Attempt is inside ${b.assigned} to ${x.cutoff}. Net settlement is below the claim.`,
      FULL: `Attempt is inside ${b.assigned} to ${x.cutoff}. The claim settled in full.`,
    };
    item(
      ref,
      reason,
      `${rule[reason]} Cash ${b.settled} − ${b.reversed} = ${net}. Eligible ${base} × ${x.rate}% rounded = ${earned}. Billed ${charged} across ${group.length} line(s).`,
      [
        ...group,
        ...ids(ref),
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
  const sum = (a: number[], total: number) => `${a.join(" + ")} = ${total}`;
  const rows = refs.map((r) => p.rows![r]);
  const fee = (a: number) => Math.floor((a * x.rate + 50) / 100);
  const net = p.net_bill!,
    due = p.due!,
    dispute = p.dispute!;
  const questioned = result.draft.reduce((n, d) => n + d.questioned, 0);
  // One invoice-level credit line, never allocated to a reference. It is
  // capped so the unsent draft always sums to the disputed amount.
  if (x.credited && questioned)
    result.draft.push({
      ref: INVOICE_LEVEL,
      questioned: -Math.min(x.credited, questioned),
      reason: "CREDIT",
    });
  item(
    null,
    "Reported recoveries",
    `Vendor claims across ${claims.length} line(s): ${sum(
      claims.map((c) => c.value),
      claims.reduce((n, c) => n + c.value, 0),
    )}`,
    claims,
  );
  item(
    null,
    "Billed commission",
    `Fee per line at ${x.rate}% rounded half up: ${sum(
      claims.map((c) => fee(c.value)),
      p.gross!,
    )}`,
    [...claims, root("rate")],
  );
  item(
    null,
    "Bank-confirmed cash",
    `Settled − reversed once per distinct reference: ${sum(nets, detail)}`,
    cash,
  );
  item(
    null,
    "Eligible recoveries",
    `Net cash for attempts from assignment through cutoff ${x.cutoff}: ${sum(
      rows.map((r) => r[1]),
      rows.reduce((n, r) => n + r[1], 0),
    )}`,
    [...cash, ...timing, root("cutoff")],
  );
  item(
    null,
    "Earned commission",
    `Eligible base × ${x.rate}% rounded half up per reference: ${sum(
      rows.map((r) => r[2]),
      p.earned!,
    )}`,
    [...cash, ...timing, root("cutoff"), root("rate")],
  );
  item(
    null,
    "Posted credit",
    `Billed ${p.gross} − posted credit ${x.credited} = net bill ${net}`,
    [root("credited"), root("rate"), ...claims],
  );
  item(
    null,
    "Prior payment",
    `${x.paid} of commission already paid against this invoice`,
    [root("paid")],
  );
  item(
    null,
    "Amount due",
    `min(net bill ${net}, earned ${p.earned}) − prior payment ${x.paid} = ${due}`,
    [root("credited"), root("paid"), root("rate")],
  );
  item(
    null,
    "Discrepancy",
    `max(0, net bill ${net} − earned ${p.earned}) = ${dispute}. Questioned fees ${questioned} − invoice-level credit ${x.credited}, floored at zero.`,
    [root("credited"), root("rate"), ...claims],
  );
  item(
    null,
    "Execution ceiling",
    p.action === "REVIEW"
      ? `Due ${due} with ${dispute ? "split permitted" : "nothing disputed"}: at most ${due} may move after native approval.`
      : p.action === "HOLD"
        ? `Due ${due} with ${dispute} disputed and split not permitted: ceiling 0.`
        : `Nothing due: ceiling 0.`,
    [root("part"), root("paid"), root("credited")],
  );
  item(
    null,
    "Invoice balance",
    `Gross ${p.gross} − credits ${x.credited} = ${p.net_bill}. Earned ${p.earned} across distinct references. Prior ${x.paid} + due ${p.due} + disputed ${p.dispute} = ${p.net_bill}.`,
    [root("credited"), root("paid"), root("part"), root("rate"), ...claims],
  );
  return result;
}
