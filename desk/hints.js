// "Where do I find this?" notes for the guided invoice form (desk/form.js).
// Fixed text, no model involved, so a hint cannot invent anything. These are general guidance on
// where lenders usually keep these records; they have not been checked with a real lender.

const CONTRACT = "Your contract or rate card with this agency.";
const AGENCY = "The agency's invoice or its recovery statement.";

export const HINTS = {
  invoice: AGENCY,
  rate: CONTRACT,
  cutoff: CONTRACT,
  part: CONTRACT,
  id: AGENCY,
  ref: AGENCY,
  amount: AGENCY,
  note: AGENCY,
  assigned: "Your allocation file or loan management system: the day this account was handed to this agency.",
  received: "Your bank statement or collections report: the day the borrower's payment was made.",
  settled: "Your bank statement: money that actually reached your account for this loan.",
  reversed: "Your bank statement or returns report: cleared money later taken back, such as a bounced auto-debit or returned cheque.",
  pending: "Your collections report: money promised or in transit that has not cleared.",
  bank_net: "The bank's settlement summary for these loans. Take it from the bank's own report, not by adding up the rows above; it is the independent check.",
  credited: "Credit notes against this invoice in your accounts payable ledger. Enter 0 only after checking there are none.",
  paid: "Payments to this agency against this invoice in accounts payable. Enter 0 only after checking.",
};
