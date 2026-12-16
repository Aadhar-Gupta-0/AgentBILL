// GST and TDS on the commission due. A working for the controller, not a decision: the
// mock payment and its approval stay at the fee before tax, and nothing in src/policy.ts
// or src/audit.ts reads these figures.
//
// Rates as checked in December 2026. They are fixed here, not read from the invoice:
// - TDS: 2% on commission or brokerage, once payments to the payee pass ₹20,000 in the
//   financial year (Income-tax Act, 2025, section 393(1); section 194H of the 1961 Act
//   until 31 March 2026). 20% if the payee has given no PAN: not modelled.
// - GST: 18% on recovery-agent services. When the recipient is a banking company, financial
//   institution or NBFC the recipient pays it under reverse charge (Notification 13/2017
//   Central Tax (Rate)), so it is not added to what the agency is paid. Assumed here.
// - TDS is worked on the fee without GST.
export const TDS_RATE = 2;
export const TDS_THRESHOLD = 20000;
export const GST_RATE = 18;
export type Tax = {
  /** The commission due, before tax: the projection's `due`. */
  fee: number;
  tds_rate: number;
  /** Withheld from the agency and deposited with the government. */
  tds: number;
  /** This invoice alone is not over the yearly threshold, so TDS depends on the year's total. */
  tds_below_threshold: boolean;
  gst_rate: number;
  /** Paid by the recipient to the government under reverse charge. */
  gst: number;
  /** fee − tds */
  to_agency: number;
  /** fee + gst: what the commission costs the payer in all. */
  total_cost: number;
};
// Whole rupees, half up, as the fee itself is rounded.
const pct = (amount: number, rate: number) =>
  Math.floor((amount * rate + 50) / 100);
export function taxOn(fee: number, paid = 0): Tax {
  const tds = pct(fee, TDS_RATE),
    gst = pct(fee, GST_RATE);
  return {
    fee,
    tds_rate: TDS_RATE,
    tds,
    tds_below_threshold: fee + paid <= TDS_THRESHOLD,
    gst_rate: GST_RATE,
    gst,
    to_agency: fee - tds,
    total_cost: fee + gst,
  };
}
