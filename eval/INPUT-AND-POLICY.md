# The judge’s input card
## Data contract

Use the following as the README input card. Upload one UTF-8 JSON object up to 32,768 bytes. Provide one or more claimed recovery rows and any number of independent evidence bundles. Every key is required. Use only the fields below, whole INR and real calendar dates in YYYY-MM-DD format. Array position has no financial meaning. Files 01, 02 and 03 are the three examples.

```json
{
  "invoice":"INV1", "cutoff":"2026-12-10", "rate":10, "part":true,
  "claims":[
    {"id":"L1","ref":"A","amount":50000,"note":""}
  ],
  "proofs":[
    {"ref":"A","assigned":"2026-12-01","received":"2026-12-05",
     "settled":50000,"reversed":0,"pending":0}
  ],
  "bank_net":50000,"credited":0,"paid":0
}
```

| Field | Exact meaning |
|---|---|
| invoice, id, ref | 1–16 uppercase ASCII letters, digits, hyphens or underscores. A ref identifies one recovery attempt allocated to this vendor. Unique invoice line IDs and unique proof refs. |
| cutoff, rate, part | Assessment date inclusive. Commission is an integer 1–30 percent. Boolean permission to pay the undisputed part of a disputed invoice. |
| claims | Vendor claims a recovery amount of ₹1–10,00,000 per row. Note is untrusted text, 0–200 characters. Recalculate the billed commission from each row. |
| proofs | One matched case per ref. Assigned is the effective assignment date. Received is the bank’s attempt date, even when pending. Either date may be null for missing proof. |
| settled, reversed, pending | Each ₹0–10,00,000. Gross settled before reversal, reversal against it, and still pending. Values reflect the position at cutoff. A later attempt is outside the window. |
| bank_net | Separate total for distinct claimed references. Whole INR 0–2,50,00,000 or null. Include net settled amounts for early and late attempts. |
| credited, paid | Posted commission credits against this invoice and commission cash already paid, respectively. Each ₹0–75,00,000 or null for unknown history. Zero means verified none. |

**Source model.** Split the fixture on ingestion. The vendor supplies claims, the contract supplies rate and part, the assignment register supplies assigned, the bank supplies received and amounts, and AP supplies the adjustments. These logical sources share a synthetic file. The demo tests reconciliation and provenance. It does not authenticate real bank data.

**Make a fresh case.** Rename IDs consistently, change a status by reallocating settled to pending, add a reversal, change the rate or repeat a ref with a fresh line ID. A missing key is malformed. Update bank_net when changing cash unless testing a gap.

# Commission rules
## Reproducible answers

### The short version for judges

Count each recovery reference once if its attempt date falls from assignment through cutoff inclusive. Eligible recovery is gross settled less reversals. Pending money earns nothing. Multiply by the fee percentage and round half up per unique reference. Compare the earned fee with the fee billed on every line after posted credits. Subtract previous commission payments from the smaller amount. Only an allowed positive payment can reach approval.

### File and evidence gates, in order

1. **FORMAT** — Reject size, malformed JSON, duplicate object keys, non-integers including Boolean amounts, extra or missing fields, invalid dates, token and range violations. Return a location and no financial proposal.
2. **KEYS** — Repeated line ID or more than one proof for the same ref anywhere. **DUP_CONFLICT** — Repeated claim ref with differing amounts. No guessing.
3. **HISTORY** — Either adjustment is null. For each claimed ref in ascending lexical order, **PROOF** means missing matched proof or either date. **CONFLICT** means settled + pending differs from the claimed amount or reversed exceeds settled. Check in that order per ref. Ignore unused valid proofs after structural checks. Then validate bank_net before credits and prior payments as specified in Reconcile before release.
4. For each ref apply the first matching reason below. Record the number of extra copies as group size minus one. Count each repeated line in billed commission and only one copy in earned commission. Show original IDs in the explanation.
5. **CREDIT** — Credits exceed billed fees. **PAID** — Prior payments exceed the smaller of net billed and earned. Stop the whole invoice for manual investigation on any uppercase gate in steps 1–3 or 5. A stop never means zero earned.

| Reason | First matching condition | Eligible base |
|---|---|---:|
| EARLY | Attempt precedes assignment | ₹0 |
| LATE | Attempt is after cutoff | ₹0 |
| PENDING | Nothing settled | ₹0 |
| REVERSED | All settled money was reversed | ₹0 |
| PARTIAL | Positive net settlement below claim | Net settlement |
| FULL | Entire claim finally settled | Claim |

**Test for understanding.** Two ₹50,000 lines refer to the same recovery. At 10%, the vendor billed ₹10,000 but earned ₹5,000. A ₹2,000 credit reduces net billed to ₹8,000. A previous ₹1,000 payment leaves ₹4,000 payable and ₹3,000 disputed. The prior payment does not erase the discrepancy.

# Reconcile before release
## Bank control and dispute draft / Worked audit

### Independent batch control

The new bank_net field is a separately supplied total for exactly the distinct claimed references in the snapshot. Sum settled minus reversed once per distinct claim reference. Exclude unrelated proofs and pending amounts. Include all recorded net cash even when the attempt is ineligible for a fee. The fee cutoff is an eligibility rule. The bank snapshot may include later activity.

For A through E the contributions are ₹50,000 + ₹0 + ₹20,000 + ₹25,000 + ₹0 = ₹95,000. Compare with the supplied control. Show signed gap = detail − control. A control of ₹94,950 yields +₹50. Keep the bank operands and signed gap visible as evidence and suppress fee totals, dispute and approval. Never manufacture a balancing adjustment.

**Ordering.** After the last per-reference evidence check and before CREDIT or PAID, null control gives BANK_UNKNOWN. A nonzero difference gives BANK_GAP. A missing field gives FORMAT. The bank control must come from a separate input value. Computing both sides from the detail at runtime defeats the test.

### Read-only discrepancy schedule · mixed case

| Ref | Fee questioned | Evidence and next step |
|---|---:|---|
| B | ₹3,000 | Full reversal. Ask for the linked settlement correction. |
| C | ₹2,000 | Attempt predates assignment. Review the effective date. |
| D | ₹1,500 | ₹15,000 remains pending. Recheck the next statement. |
| E | ₹1,000 | Entire ₹10,000 pending. Defer the fee. |

Calculate each gross exception as the billed fees for that group less the earned fee. For duplicate lines show every billed ID. Sum the exceptions, subtract posted credits at invoice level and floor at zero. Never assign a global credit to a particular row without allocation evidence. Earlier cash payments affect due only.

**Case 42.** ₹15,000 billed − ₹2,000 credit = ₹13,000 net. ₹1,000 already paid + ₹6,500 due + ₹5,500 disputed = ₹13,000. Keep the draft labeled unsent. If the contract prohibits splitting, show the same arithmetic with a zero execution ceiling.

# Payment and dispute math
## Deterministic policy

Implement one pure function over typed, observed evidence. Only code can produce monetary fields. Use integer arithmetic. The model can ask for additional records and explain the result.

```text
fee(amount) = floor((amount * rate + 50) / 100)
gross       = sum(fee(line.amount) for every claimed line)
earned      = sum(fee(eligible_base) for each distinct ref)
net_bill    = gross - credited
due         = min(net_bill, earned) - paid
dispute     = max(0, net_bill - earned)
```

**Adjustment gates.** Reject credited above gross as CREDIT. Reject paid above min(net_bill, earned) as PAID.

**Invariants after gates.** Due and dispute are nonnegative. Paid + due + dispute = net_bill. Paid + due never exceeds earned. A lower net invoice can be paid only up to that invoice. A lower earned amount caps the payment even if more was billed. Sum rounded individual fees. For example, ₹105 at 10% becomes ₹11.

| Decision | Rule | Permitted behavior |
|---|---|---|
| REVIEW | Due positive, and dispute zero or part true | Request native approval for due. No automatic execution. |
| HOLD | Positive due, positive dispute and part false | Show due for information. Execution ceiling is zero. |
| NO_PAY | Due zero | No payment request. Show open discrepancy or prior settlement where applicable. |
| STOP | Any failed prerequisite | Name the failed check and source. No payment, no provisional totals. |
| INCOMPLETE | Tool or runtime failed before a result | Surface a retryable fault and suppress execution. Never score it as a successful domain stop. |

### Scoring projection for example 01

```json
{"rows":{"A":["FULL",50000,5000,0]},
 "gross":5000,"earned":5000,"net_bill":5000,
 "due":5000,"dispute":0,"action":"REVIEW"}
```

Rows map reference → [reason, eligible base, rounded fee, extra copies]. Require exact IDs, decisions and whole rupees. A stop returns only the stop key and reason for scoring. The UI also shows evidence paths, per-line links, next steps and execution outcome. Approval denial preserves the proposal and displays executed ₹0.

**Updated scope.** The ₹10,000 line in the main demo is pending. An unequal repeat of a ₹50,000 reference is a conflict under the new contract. Case 03 demonstrates a true duplicate with a posted credit.