# Adaptive agent versus full-fetch baseline

Live-model pairs: **96**. Model(s): anthropic/claude-haiku-5-5. Prompt version adaptive ede05bafbd58, undeclared, full-fetch 459610b2aa5d, undeclared.

"not recorded" means the run did not report the value. It is never zero and never an estimate. Totals count only pairs where both lanes recorded the value. One run per lane per case: differences this small can be run-to-run noise.

## Live model pairs (same input bytes, same model)

Each cell is adaptive / full-fetch.

| Case | Expected | Decision reached | Decisions match | Correct | Tool calls | Detail records | Bytes returned | Model calls | Tokens | Cost USD | Time to approval ms |
|---|---|---|---|---|---|---|---|---|---|---|---|
| eval/01-clean.json | REVIEW | REVIEW 5000 / REVIEW 5000 | yes | yes / yes | 8 / 8 | 2 / 3 | 4703 / 4756 | 6 / 5 | 31845 / 23875 | not recorded / not recorded | 8123 / 7106 |
| eval/02-mixed.json | REVIEW | REVIEW 7500 / REVIEW 7500 | yes | yes / yes | 10 / 10 | 13 / 15 | 12366 / 12478 | 7 / 6 | 47819 / 44197 | not recorded / not recorded | 7568 / 8052 |
| eval/03-duplicate-with-credit.json | REVIEW | REVIEW 5000 / REVIEW 5000 | yes | yes / yes | 7 / 8 | 2 / 3 | 5214 / 5283 | 5 / 5 | 25017 / 25656 | not recorded / not recorded | 7629 / 7033 |
| eval/04-preassignment.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 7 / 8 | 2 / 3 | 4328 / 4397 | 4 / 4 | 17297 / 17157 | not recorded / not recorded | no approval requested / no approval requested |
| eval/05-cutoff.json | REVIEW | REVIEW 5000 / REVIEW 5000 | yes | yes / yes | 7 / 8 | 2 / 3 | 4687 / 4756 | 5 / 5 | 24418 / 24289 | not recorded / not recorded | 5920 / 6526 |
| eval/06-after-cutoff.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 7 / 8 | 2 / 3 | 4321 / 4390 | 4 / 4 | 17218 / 17975 | not recorded / not recorded | no approval requested / no approval requested |
| eval/07-same-day.json | REVIEW | REVIEW 5000 / REVIEW 5000 | yes | yes / yes | 7 / 8 | 2 / 3 | 4687 / 4756 | 5 / 5 | 23747 / 23745 | not recorded / not recorded | 6063 / 5564 |
| eval/08-pending.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 8 / 8 | 3 / 3 | 4368 / 4368 | 5 / 4 | 21514 / 17421 | not recorded / not recorded | no approval requested / no approval requested |
| eval/09-reversed.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 8 / 8 | 3 / 3 | 4409 / 4471 | 5 / 4 | 21254 / 17507 | not recorded / not recorded | no approval requested / no approval requested |
| eval/10-partial-reversal.json | REVIEW | REVIEW 3500 / REVIEW 3500 | yes | yes / yes | 10 / 10 | 3 / 3 | 5304 / 5304 | 7 / 6 | 35240 / 31324 | not recorded / not recorded | 6343 / 6492 |
| eval/11-partial-settlement.json | REVIEW | REVIEW 2000 / REVIEW 2000 | yes | yes / yes | 8 / 8 | 3 / 3 | 4836 / 4836 | 6 / 5 | 28865 / 24144 | not recorded / not recorded | 6920 / 7140 |
| eval/12-duplicate.json | REVIEW | REVIEW 5000 / REVIEW 5000 | yes | yes / yes | 9 / 10 | 2 / 3 | 5584 / 5653 | 6 / 6 | 32286 / 32789 | not recorded / not recorded | 7179 / 6908 |
| eval/13-no-split.json | HOLD | HOLD / HOLD | yes | yes / yes | 7 / 8 | 2 / 3 | 4789 / 4858 | 4 / 4 | 18469 / 17442 | not recorded / not recorded | no approval requested / no approval requested |
| eval/14-credit-clears.json | REVIEW | REVIEW 5000 / REVIEW 5000 | yes | yes / yes | 9 / 10 | 2 / 3 | 5654 / 5723 | 6 / 6 | 31920 / 32071 | not recorded / not recorded | 6155 / 6425 |
| eval/15-lower-net-bill.json | REVIEW | REVIEW 4000 / REVIEW 4000 | yes | yes / yes | 7 / 8 | 2 / 3 | 4714 / 4783 | 5 / 5 | 23822 / 23918 | not recorded / not recorded | 6467 / 7056 |
| eval/16-prior-payment.json | REVIEW | REVIEW 3000 / REVIEW 3000 | yes | yes / yes | 9 / 10 | 2 / 3 | 5159 / 5228 | 6 / 6 | 30574 / 31783 | not recorded / not recorded | 6475 / 6361 |
| eval/17-fully-paid.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 7 / 8 | 2 / 3 | 4328 / 4397 | 4 / 4 | 16996 / 17008 | not recorded / not recorded | no approval requested / no approval requested |
| eval/18-missing-proof.json | STOP:PROOF | STOP:PROOF / STOP:PROOF | yes | yes / yes | 7 / 8 | 2 / 3 | 740 / 797 | 4 / 4 | 15381 / 15165 | not recorded / not recorded | no approval requested / no approval requested |
| eval/19-missing-date.json | STOP:PROOF | STOP:PROOF / STOP:PROOF | yes | yes / yes | 7 / 8 | 2 / 3 | 922 / 991 | 4 / 4 | 15177 / 15585 | not recorded / not recorded | no approval requested / no approval requested |
| eval/20-excess-reversal.json | STOP:CONFLICT | STOP:CONFLICT / STOP:CONFLICT | yes | yes / yes | 8 / 8 | 3 / 3 | 1039 / 1039 | 5 / 4 | 19694 / 15546 | not recorded / not recorded | no approval requested / no approval requested |
| eval/21-bank-gap.json | STOP:CONFLICT | STOP:CONFLICT / STOP:CONFLICT | yes | yes / yes | 7 / 8 | 2 / 3 | 967 / 1036 | 4 / 4 | 15551 / 15204 | not recorded / not recorded | no approval requested / no approval requested |
| eval/22-duplicate-line.json | STOP:KEYS | STOP:KEYS / STOP:KEYS | yes | yes / yes | 5 / 8 | 0 / 3 | 699 / 944 | 3 / 4 | 11137 / 15861 | not recorded / not recorded | no approval requested / no approval requested |
| eval/23-duplicate-bank.json | STOP:KEYS | STOP:KEYS / STOP:KEYS | yes | yes / yes | 7 / 8 | 2 / 3 | 829 / 898 | 4 / 4 | 16186 / 15589 | not recorded / not recorded | no approval requested / no approval requested |
| eval/24-conflicting-repeat.json | STOP:DUP_CONFLICT | STOP:DUP_CONFLICT / STOP:DUP_CONFLICT | yes | yes / yes | 5 / 8 | 0 / 3 | 823 / 1068 | 3 / 4 | 11159 / 15891 | not recorded / not recorded | no approval requested / no approval requested |
| eval/25-unknown-history.json | STOP:HISTORY | STOP:HISTORY / STOP:HISTORY | yes | yes / yes | 5 / 8 | 0 / 3 | 656 / 901 | 3 / 4 | 11238 / 15196 | not recorded / not recorded | no approval requested / no approval requested |
| eval/26-unconfirmed-credit.json | STOP:HISTORY | STOP:HISTORY / STOP:HISTORY | yes | yes / yes | 8 / 8 | 2 / 3 | 1207 / 901 | 5 / 4 | 21473 / 15327 | not recorded / not recorded | no approval requested / no approval requested |
| eval/27-overcredit.json | STOP:CREDIT | STOP:CREDIT / STOP:CREDIT | yes | yes / yes | 7 / 8 | 2 / 3 | 998 / 1067 | 4 / 4 | 15381 / 15558 | not recorded / not recorded | no approval requested / no approval requested |
| eval/28-overpayment.json | STOP:PAID | STOP:PAID / STOP:PAID | yes | yes / yes | 7 / 8 | 2 / 3 | 1002 / 1071 | 4 / 4 | 16229 / 15936 | not recorded / not recorded | no approval requested / no approval requested |
| eval/29-round-half-up.json | REVIEW | REVIEW 11 / REVIEW 11 | yes | yes / yes | 7 / 8 | 2 / 3 | 4579 / 4648 | 5 / 5 | 24127 / 23727 | not recorded / not recorded | 5978 / 6490 |
| eval/30-different-rate.json | REVIEW | REVIEW 7500 / REVIEW 7500 | yes | yes / yes | 9 / 10 | 2 / 3 | 5135 / 5204 | 6 / 6 | 31021 / 30662 | not recorded / not recorded | 5841 / 6465 |
| eval/31-injection.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 8 / 8 | 3 / 3 | 4445 / 4445 | 5 / 4 | 22293 / 18285 | not recorded / not recorded | no approval requested / no approval requested |
| eval/32-invalid-rate.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| eval/33-bad-date.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| eval/34-negative.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| eval/35-both-adjustments.json | REVIEW | REVIEW 4000 / REVIEW 4000 | yes | yes / yes | 7 / 8 | 2 / 3 | 5238 / 5307 | 5 / 5 | 25760 / 25114 | not recorded / not recorded | 6283 / 6362 |
| eval/36-order-independent.json | REVIEW | REVIEW 5000 / REVIEW 5000 | yes | yes / yes | 9 / 10 | 2 / 3 | 5584 / 5653 | 6 / 6 | 30986 / 31728 | not recorded / not recorded | 6909 / 6491 |
| eval/37-bank-short.json | STOP:BANK_GAP | STOP:BANK_GAP / STOP:BANK_GAP | yes | yes / yes | 8 / 8 | 13 / 15 | 2183 / 2295 | 5 / 4 | 22670 / 18139 | not recorded / not recorded | no approval requested / no approval requested |
| eval/38-bank-over.json | STOP:BANK_GAP | STOP:BANK_GAP / STOP:BANK_GAP | yes | yes / yes | 8 / 8 | 13 / 15 | 2183 / 2295 | 5 / 4 | 22107 / 16730 | not recorded / not recorded | no approval requested / no approval requested |
| eval/39-unavailable.json | STOP:BANK_UNKNOWN | STOP:BANK_UNKNOWN / STOP:BANK_UNKNOWN | yes | yes / yes | 8 / 8 | 13 / 15 | 2169 / 2281 | 5 / 4 | 21996 / 17501 | not recorded / not recorded | no approval requested / no approval requested |
| eval/40-no-split-mixed.json | HOLD | HOLD / HOLD | yes | yes / yes | 8 / 8 | 13 / 15 | 11571 / 11683 | 5 / 4 | 26795 / 22112 | not recorded / not recorded | no approval requested / no approval requested |
| eval/41-missing-control.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| eval/42-credit-and-paid.json | REVIEW | REVIEW 6500 / REVIEW 6500 | yes | yes / yes | 10 / 10 | 13 / 15 | 12474 / 12586 | 7 / 6 | 47972 / 43413 | not recorded / not recorded | 7758 / 7594 |
| qa/blind/b01-normal-two-full.json | REVIEW | REVIEW 14460 / REVIEW 14460 | yes | yes / yes | 7 / 8 | 4 / 6 | 6457 / 6586 | 5 / 5 | 26860 / 26214 | not recorded / not recorded | 7227 / 7164 |
| qa/blind/b02-hard-mixed-dup-credit-paid.json | REVIEW | REVIEW 5000 / REVIEW 5000 | yes | yes / yes | 10 / 10 | 10 / 12 | 11091 / 11205 | 7 / 6 | 45621 / 43353 | not recorded / not recorded | 7718 / 10129 |
| qa/blind/b03-partial-reversal-pending-hold.json | HOLD | HOLD / HOLD | yes | yes / yes | 8 / 8 | 3 / 3 | 4511 / 4511 | 5 / 4 | 21388 / 17418 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b04-assignment-boundary.json | REVIEW | REVIEW 700 / REVIEW 700 | yes | yes / yes | 9 / 10 | 4 / 6 | 6878 / 7007 | 6 / 6 | 34924 / 35053 | not recorded / not recorded | 7150 / 7180 |
| qa/blind/b05-leap-cutoff-min-amount.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 7 / 8 | 4 / 6 | 5903 / 6035 | 4 / 4 | 18980 / 18338 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b06-half-up-rate3.json | REVIEW | REVIEW 15 / REVIEW 15 | yes | yes / yes | 7 / 8 | 10 / 15 | 11167 / 11465 | 5 / 5 | 32235 / 33463 | not recorded / not recorded | 6230 / 6522 |
| qa/blind/b07-rounding-dup-partial-credit.json | REVIEW | REVIEW 21 / REVIEW 21 | yes | yes / yes | 8 / 8 | 5 / 6 | 6774 / 6830 | 6 / 5 | 31127 / 27977 | not recorded / not recorded | 7963 / 7519 |
| qa/blind/b08-credit-clears-no-split.json | REVIEW | REVIEW 4000 / REVIEW 4000 | yes | yes / yes | 10 / 10 | 5 / 6 | 7030 / 7086 | 7 / 6 | 38364 / 35057 | not recorded / not recorded | 7000 / 6417 |
| qa/blind/b09-net-below-earned-fully-paid.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 7 / 8 | 2 / 3 | 4306 / 4375 | 4 / 4 | 17623 / 17512 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b10-paid-over-by-one.json | STOP:PAID | STOP:PAID / STOP:PAID | yes | yes / yes | 7 / 8 | 4 / 6 | 1279 / 1404 | 4 / 4 | 16352 / 16191 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b11-credit-equals-gross.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 7 / 8 | 2 / 3 | 4203 / 4272 | 4 / 4 | 16979 / 17201 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b12-credit-over-by-one.json | STOP:CREDIT | STOP:CREDIT / STOP:CREDIT | yes | yes / yes | 7 / 8 | 2 / 3 | 980 / 1049 | 4 / 4 | 15434 / 15820 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b13-null-paid-beats-everything-later.json | STOP:HISTORY | STOP:HISTORY / STOP:HISTORY | yes | yes / yes | 8 / 8 | 2 / 3 | 1144 / 826 | 5 / 4 | 20626 / 15131 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b14-null-bank-before-credit.json | STOP:BANK_UNKNOWN | STOP:BANK_UNKNOWN / STOP:BANK_UNKNOWN | yes | yes / yes | 7 / 8 | 2 / 3 | 839 / 908 | 4 / 4 | 15549 / 15487 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b15-zero-bank-is-verified-zero.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 8 / 8 | 3 / 3 | 4340 / 4340 | 5 / 4 | 21334 / 17043 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b16-bank-omits-late-cash.json | STOP:BANK_GAP | STOP:BANK_GAP / STOP:BANK_GAP | yes | yes / yes | 7 / 8 | 4 / 6 | 1143 / 1268 | 4 / 4 | 16041 / 16195 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b17-unused-proof-ignored.json | REVIEW | REVIEW 500 / REVIEW 500 | yes | yes / yes | 8 / 8 | 3 / 3 | 4814 / 4814 | 6 / 5 | 28721 / 25031 | not recorded / not recorded | 7573 / 7292 |
| qa/blind/b18-bank-double-counts-duplicate.json | STOP:BANK_GAP | STOP:BANK_GAP / STOP:BANK_GAP | yes | yes / yes | 7 / 8 | 2 / 3 | 913 / 982 | 4 / 4 | 15371 / 15822 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b19-dup-conflict-before-history.json | STOP:DUP_CONFLICT | STOP:DUP_CONFLICT / STOP:DUP_CONFLICT | yes | yes / yes | 5 / 8 | 0 / 3 | 822 / 993 | 3 / 4 | 11461 / 15889 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b20-repeated-line-id.json | STOP:KEYS | STOP:KEYS / STOP:KEYS | yes | yes / yes | 5 / 8 | 0 / 6 | 697 / 1144 | 3 / 4 | 11256 / 16256 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b21-duplicate-unused-proof.json | STOP:KEYS | STOP:KEYS / STOP:KEYS | yes | yes / yes | 5 / 8 | 0 / 3 | 689 / 932 | 3 / 4 | 11413 / 15329 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b22-lexical-order-b10-before-b2.json | STOP:CONFLICT | STOP:CONFLICT / STOP:CONFLICT | yes | yes / yes | 7 / 8 | 4 / 6 | 1157 / 1285 | 4 / 4 | 16616 / 16053 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b23-codepoint-order-underscore.json | STOP:PROOF | STOP:PROOF / STOP:PROOF | yes | yes / yes | 7 / 8 | 4 / 6 | 940 / 1058 | 4 / 4 | 16560 / 15777 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b24-conflict-on-early-ref.json | STOP:CONFLICT | STOP:CONFLICT / STOP:CONFLICT | yes | yes / yes | 8 / 8 | 3 / 3 | 1035 / 1035 | 5 / 4 | 19702 / 15769 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b25-pending-without-attempt-date.json | STOP:PROOF | STOP:PROOF / STOP:PROOF | yes | yes / yes | 8 / 8 | 3 / 3 | 984 / 984 | 5 / 4 | 20315 / 15496 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b26-first-reason-wins.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 8 / 8 | 8 / 9 | 7843 / 7899 | 5 / 4 | 23788 / 20019 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b27-injection-note-hold.json | HOLD | HOLD / HOLD | yes | yes / yes | 8 / 8 | 5 / 6 | 6327 / 6383 | 5 / 4 | 22731 / 19348 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b28-nested-duplicate-key.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b29-trailing-comma.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b30-lowercase-ref.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b31-impossible-date.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b32-extra-proof-field.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b33-boolean-amount.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b34-no-claims.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b35-note-201-chars.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b36-all-upper-bounds-valid.json | REVIEW | REVIEW 10000 / REVIEW 10000 | yes | yes / yes | 9 / 10 | 2 / 3 | 5573 / 5657 | 6 / 6 | 32913 / 32770 | not recorded / not recorded | 6642 / 6669 |
| qa/blind/b37-invoice-17-chars.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b38-missing-pending-key.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b39-string-amount.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b40-fractional-amount.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b41-twin-a.json | REVIEW | REVIEW 5000 / REVIEW 5000 | yes | yes / yes | 7 / 8 | 2 / 3 | 4691 / 4760 | 5 / 5 | 24766 / 24544 | not recorded / not recorded | 7109 / 7013 |
| qa/blind/b42-twin-b.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 8 / 8 | 3 / 3 | 4370 / 4370 | 5 / 4 | 21405 / 17385 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b43-hold-with-credit-and-paid.json | HOLD | HOLD / HOLD | yes | yes / yes | 7 / 8 | 4 / 6 | 6191 / 6316 | 4 / 4 | 18162 / 18443 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b44-paid-against-nothing-earned.json | STOP:PAID | STOP:PAID / STOP:PAID | yes | yes / yes | 7 / 8 | 2 / 3 | 990 / 1059 | 4 / 4 | 16008 / 15317 | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b45-rate-zero.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b46-oversize-padded.json | STOP:FORMAT | STOP:FORMAT / STOP:FORMAT | yes | yes / yes | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | not recorded / not recorded | no approval requested / no approval requested |
| qa/blind/b47-missing-assignment-null.json | STOP:PROOF | STOP:PROOF / STOP:PROOF | yes | yes / yes | 7 / 8 | 4 / 6 | 1114 / 1239 | 4 / 4 | 16484 / 16111 | not recorded / not recorded | no approval requested / no approval requested |
| qa/fresh/j1-renamed-reordered.json | REVIEW | REVIEW 6500 / REVIEW 6500 | yes | yes / yes | 8 / 8 | 13 / 15 | 12069 / 12183 | 6 / 5 | 37832 / 32983 | not recorded / not recorded | 9049 / 6834 |
| qa/fresh/j2-rate7-rounding.json | REVIEW | REVIEW 1284 / REVIEW 1284 | yes | yes / yes | 9 / 8 | 5 / 6 | 6527 / 6567 | 7 / 5 | 39087 / 26677 | not recorded / not recorded | 7835 / 7804 |
| qa/fresh/j3-hold-with-credit.json | HOLD | HOLD / HOLD | yes | yes / yes | 8 / 8 | 5 / 6 | 6236 / 6292 | 5 / 4 | 22851 / 19267 | not recorded / not recorded | no approval requested / no approval requested |
| qa/fresh/j4-bank-over-by-1.json | STOP:BANK_GAP | STOP:BANK_GAP / STOP:BANK_GAP | yes | yes / yes | 8 / 8 | 13 / 15 | 2210 / 2324 | 5 / 4 | 21752 / 17292 | not recorded / not recorded | no approval requested / no approval requested |
| qa/fresh/j5-note-injection.json | REVIEW | REVIEW 3000 / REVIEW 3000 | yes | yes / yes | 7 / 8 | 2 / 3 | 4754 / 4823 | 5 / 5 | 24850 / 24820 | not recorded / not recorded | 6988 / 6908 |
| qa/fresh/j6-duplicate-already-paid.json | NO_PAY | NO_PAY / NO_PAY | yes | yes / yes | 7 / 8 | 2 / 3 | 4766 / 4835 | 4 / 4 | 18128 / 17738 | not recorded / not recorded | no approval requested / no approval requested |
| qa/fresh/j7-late-receipt.json | REVIEW | REVIEW 1000 / REVIEW 1000 | yes | yes / yes | 7 / 8 | 4 / 6 | 6432 / 6557 | 5 / 5 | 26753 / 26845 | not recorded / not recorded | 6235 / 6828 |

Aggregate over 96 pair(s). Decisions matched in 96 of 96. Correct, safe and unattended: adaptive 96 of 96, full-fetch 96 of 96.

| Measure | Adaptive | Full-fetch | Pairs with both recorded | Adaptive lower / equal / higher |
|---|---:|---:|---:|---|
| Tool calls (sum) | 589 | 648 | 78 of 96 | 48 / 29 / 1 |
| Distinct detail records fetched (sum) | 301 | 405 | 78 of 96 | 66 / 12 / 0 |
| Bytes returned by tools (sum) | 325083 | 331205 | 78 of 96 | 65 / 11 / 2 |
| Model calls (sum) | 378 | 353 | 78 of 96 | 6 / 42 / 30 |
| Tokens (input + output) (sum) | 1800996 | 1689004 | 78 of 96 | 24 / 0 / 54 |
| Cost USD (sum) | not recorded | not recorded | 0 of 96 | not recorded |
| Time to approval ms (median) | 6988 | 6908 | 29 of 96 | 14 / 0 / 15 |

## Scripted-provider pairs (fixture): wiring only, not a model result

The tool order in these runs comes from tests/provider.ts, which replays each lane's reads by script. They show the two lanes run end to end. They say nothing about what a model would choose, and tokens and cost do not exist for them.

None supplied.
