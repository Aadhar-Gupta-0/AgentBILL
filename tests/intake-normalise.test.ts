// The fixed normalisers of the intake grounding check (src/intake/normalise.ts). Offline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readBoolean, readDate, readInteger, readRate, readUnknown } from "../src/intake/normalise.ts";

const value = <T>(r: { ok: boolean; value?: T }) => (r.ok ? r.value : undefined);

test("whole rupees: currency marks, Indian and Western grouping, .00", () => {
  for (const [quote, n] of [
    ["150000", 150000],
    ["1,50,000", 150000],
    ["150,000", 150000],
    ["12,34,567", 1234567],
    ["1,234,567", 1234567],
    ["₹1,50,000", 150000],
    ["₹ 95,000.00", 95000],
    ["Rs. 1,052", 1052],
    ["Rs 2,500/-", 2500],
    ["INR 62,348.0", 62348],
    ["40000 rupees", 40000],
    ["0", 0],
    ["₹0.00", 0],
    ["  7,500 ", 7500],
  ] as const)
    assert.equal(value(readInteger(quote)), n, quote);
});

test("whole rupees: paise, signs, words and broken grouping are rejected, never rounded", () => {
  for (const quote of [
    "1,234.50",
    "1234.5",
    "0.99",
    "95,000.000",
    "-500",
    "(500)",
    "+500",
    "1.5 lakh",
    "5 lakh",
    "50k",
    "1,5000",
    "15,00,00",
    "1 50 000",
    "50,000 and 30,000",
    "Amount: 50,000",
    "fifty thousand",
    "1e5",
    "٥٠٠",
  ]) {
    const r = readInteger(quote);
    assert.equal(r.ok, false, quote);
    assert.equal(r.ok ? undefined : r.candidates, undefined, quote + " offers no reading");
  }
});

test('"nil", "-" and "none" may mean zero or unknown: offered as a candidate, never decided', () => {
  for (const quote of ["Nil", "NIL", "-", "—", "none"]) {
    const n = readInteger(quote);
    assert.equal(n.ok, false, quote);
    assert.deepEqual(n.ok ? null : n.candidates, [0], quote);
    const u = readUnknown(quote);
    assert.equal(u.ok, false, quote);
    assert.deepEqual(u.ok ? null : u.candidates, [null], quote);
  }
});

test("unknown phrases are an explicit list", () => {
  for (const quote of ["Not available", "unknown", "N/A", "not provided", "Unconfirmed.", "(not known)"])
    assert.equal(readUnknown(quote).ok, true, quote);
  for (const quote of ["0", "available", "known", "see attachment", "pending"]) {
    const r = readUnknown(quote);
    assert.equal(r.ok, false, quote);
    assert.equal(r.ok ? undefined : r.candidates, undefined, quote);
  }
});

test("rates: whole percentages only", () => {
  assert.equal(value(readRate("10%")), 10);
  assert.equal(value(readRate("10 %")), 10);
  assert.equal(value(readRate("15 per cent")), 15);
  assert.equal(value(readRate("7 percent")), 7);
  assert.equal(value(readRate("12.00%")), 12);
  assert.equal(value(readRate("30")), 30);
  for (const quote of ["12.5%", "ten percent", "10% of 500", "%"]) assert.equal(readRate(quote).ok, false, quote);
});

test("dates: unambiguous forms become ISO", () => {
  for (const [quote, iso] of [
    ["2026-12-05", "2026-12-05"],
    ["2026/12/05", "2026-12-05"],
    ["5 December 2026", "2026-12-05"],
    ["05 Dec 2026", "2026-12-05"],
    ["05-Dec-2026", "2026-12-05"],
    ["5th Dec, 2026", "2026-12-05"],
    ["December 5, 2026", "2026-12-05"],
    ["Dec 5 2026", "2026-12-05"],
    ["Sept 3, 2026", "2026-09-03"],
    ["Saturday, 5 December 2026", "2026-12-05"],
    ["25/12/2026", "2026-12-25"],
    ["12/25/2026", "2026-12-25"],
    ["25.12.2026", "2026-12-25"],
    ["05/05/2026", "2026-05-05"],
    ["29 Feb 2028", "2028-02-29"],
  ] as const)
    assert.equal(value(readDate(quote)), iso, quote);
});

test("dates: day/month order that reads both ways is ambiguous with both readings, never guessed", () => {
  const r = readDate("03/04/2026");
  assert.equal(r.ok, false);
  assert.deepEqual(r.ok ? [] : r.candidates, ["2026-04-03", "2026-03-04"]);
  const dashed = readDate("01-02-2026");
  assert.deepEqual(dashed.ok ? [] : dashed.candidates, ["2026-02-01", "2026-01-02"]);
});

test("dates: two-digit years are not assumed; impossible dates and other shapes are rejected", () => {
  const short = readDate("05-Dec-26");
  assert.equal(short.ok, false);
  assert.deepEqual(short.ok ? [] : short.candidates, ["2026-12-05"]);
  assert.equal(readDate("25/12/26").ok, false);
  for (const quote of ["30 Feb 2026", "29 Feb 2026", "2026-13-01", "31/04/2026", "32 Dec 2026", "December 2026", "5 Decembruary 2026", "tomorrow", "20261205", "5/12"]) {
    const r = readDate(quote);
    assert.equal(r.ok, false, quote);
    assert.equal(r.ok ? undefined : r.candidates, undefined, quote);
  }
});

test("booleans: explicit phrases only", () => {
  for (const quote of ["Yes", "allowed", "Permitted.", "TRUE", "is allowed"]) assert.equal(value(readBoolean(quote)), true, quote);
  for (const quote of ["No", "not allowed", "Not permitted", "false", "prohibited"]) assert.equal(value(readBoolean(quote)), false, quote);
  for (const quote of ["maybe", "subject to approval", "ok", "1", ""]) assert.equal(readBoolean(quote).ok, false, quote);
});
