# CSV template

A second input format for the same audit. `src/runs/csv.ts` converts the file to the invoice JSON by code, and the converted text then goes through the unchanged JSON loader (`src/runs/intake.ts`). No model reads the file. Synthetic data only.

```csv
[invoice]
invoice,cutoff,rate,part,credited,paid,bank_net
INV1,2026-12-10,10,true,0,0,95000

[claims]
id,ref,amount,note
L1,A,50000,
L2,B,30000,

[proofs]
ref,assigned,received,settled,reversed,pending
A,2026-12-01,2026-12-05,50000,0,0
B,2026-12-01,2026-12-05,30000,30000,0
```

`template.csv` is the empty form with one example row per block. `01-clean.csv`, `02-mixed.csv` and `03-duplicate-with-credit.csv` are the same documents as `eval/cases/` of those names. To render any valid JSON case:

```text
node qa/csv.mjs eval/cases/02-mixed.json                    prints the CSV
node qa/csv.mjs eval/cases/02-mixed.json my-case.csv        writes it (UTF-8, LF)
```

It refuses a case the product intake rejects.

## Rules

Every violation is `FORMAT` with a JSON pointer into the converted document, such as `/rate`, `/claims/2/amount` or `/proofs/0/pending`. It is the pointer a JSON upload reports for the same mistake.

| Part | Rule |
|---|---|
| Blocks | `[invoice]`, `[claims]`, `[proofs]`, each once, in that order, each marker alone in the first cell of its row. `[invoice]` has exactly one data row. `[proofs]` may have none. Nothing may follow the last proof row. |
| Header rows | Exactly the column names above, in that order. A missing, extra, repeated, misspelled or reordered column is rejected. |
| Rows | One cell per column. A short row or a row with an extra cell is rejected. |
| Blank lines | Ignored anywhere. A line of only delimiters is a blank line. |
| Excel padding | Empty cells after the last column are ignored on any row. A trailing cell that holds anything is rejected. |
| Blank cells | `credited`, `paid`, `bank_net`, `assigned`, `received`: blank means unknown (JSON `null`), which the audit stops on. It is never zero. `note`: blank means no note. Any other blank cell is rejected. |
| Numbers | Plain integers only: `0`, `50000`. Rejected: `100.0`, `1e3`, `1,000`, `+5`, a space, a leading zero such as `007`. |
| `part` | `true` or `false`. Excel's `TRUE` and `FALSE` are accepted. Nothing else is. |
| Dates | `YYYY-MM-DD` text. A date Excel has reformatted (`10-12-2026`, `12/10/2026`) is rejected at that field. Format date cells as text before saving. |
| Quoting | RFC 4180. A cell with a delimiter, a quote or a line break is quoted, and `""` is one quote. A note may hold anything the JSON schema allows. |
| Delimiter | Comma. A semicolon or tab file is accepted when the `[invoice]` row and its header row use that one delimiter only. A mix is rejected. |
| Encoding | UTF-8. A leading byte-order mark is accepted. Lines end in CRLF or LF. |
| Size | The uploaded file may be at most 32,768 bytes, checked before conversion. The converted JSON must also fit the loader's limit. |
| Limits | Row counts, amount ranges, token and date rules are the JSON schema's (`src/policy.ts`). The converter has none of its own. |
| Formulas | A cell that starts with `=`, `+`, `-` or `@` is plain text here. Nothing evaluates it. Excel may evaluate it if the file is opened there. |

Excel can change a cell before it saves: it drops the leading zero of a reference such as `007` and turns `1E5` into a number. The converter sees only the saved text and cannot detect that. Format reference and date columns as text.
