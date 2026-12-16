// File → text (src/intake/totext.ts, src/intake/xlsx.ts). Offline, no model: every supported
// kind, and every refusal (malformed, encrypted, oversized, unsupported). Nothing is truncated.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LIMITS, toText, type Extracted } from "../src/intake/totext.ts";
import { serialToIso } from "../src/intake/xlsx.ts";
import { pdfFile, renderPdf, renderScanPdf, renderXlsx, serial, zip } from "../qa/docs/render.ts";
import { load } from "../src/policy.ts";

const utf8 = (s: string) => Buffer.from(s, "utf8");
const good = (r: Extracted) => {
  assert.ok(r.ok, r.ok ? "" : `${r.code}: ${r.reason}`);
  return r;
};
const refused = async (bytes: Uint8Array, name: string, code: string, limits = LIMITS) => {
  const r = await toText(bytes, name, limits);
  assert.equal(r.ok, false, name + " must be refused");
  assert.equal(r.ok ? "" : r.code, code, r.ok ? "" : r.reason);
  assert.ok(!r.ok && r.reason.length > 10, "a refusal says why");
};

test("plain text, markdown and .eml come through as they are (BOM and CRLF normalised)", async () => {
  const r = good(await toText(utf8("\uFEFFInvoice INV1\r\nAmount ₹1,50,000\r\n"), "statement.txt"));
  assert.deepEqual([r.kind, r.text], ["text", "Invoice INV1\nAmount ₹1,50,000\n"]);
  assert.equal(good(await toText(utf8("# Statement\n\n- a\n"), "notes.MD")).kind, "text");
  assert.equal(good(await toText(utf8("From: a@b.example\n\nbody\n"), "mail.eml")).text, "From: a@b.example\n\nbody\n");
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Invoice INV1\n", "utf16le")]);
  assert.equal(good(await toText(utf16, "export.txt")).text, "Invoice INV1\n");
});

test("text that is not text is refused", async () => {
  await refused(Buffer.from([0x49, 0x4e, 0x56, 0xe9, 0x31]), "latin1.txt", "MALFORMED");
  await refused(Buffer.from("INV1\u0000binary"), "nul.txt", "MALFORMED");
  await refused(utf8("   \n\n"), "blank.txt", "EMPTY");
  await refused(new Uint8Array(0), "zero.txt", "EMPTY");
});

test("CSV becomes tab-separated cells, so 100,200 is two cells and \"1,50,000\" is one figure", async () => {
  const r = good(await toText(utf8('Line,Amount,Note\r\nL1,"1,50,000","said ""paid"", twice"\r\nL2,100,200\r\n\r\nL3,"two\nlines",\r\n'), "claims.csv"));
  assert.equal(r.kind, "csv");
  assert.equal(r.text, 'Line\tAmount\tNote\nL1\t1,50,000\tsaid "paid", twice\nL2\t100\t200\n\nL3\ttwo lines\n');
  await refused(utf8('a,"unterminated\n'), "bad.csv", "MALFORMED");
  await refused(utf8('a,"closed"x,b\n'), "bad.csv", "MALFORMED");
  await refused(utf8('a,mid"quote,b\n'), "bad.csv", "MALFORMED");
  const tsv = good(await toText(utf8("Line\tAmount\nL1\t50,000\n"), "claims.tsv"));
  assert.deepEqual([tsv.kind, tsv.text], ["tsv", "Line\tAmount\nL1\t50,000\n"]);
});

test("limits refuse, they never truncate", async () => {
  await refused(Buffer.alloc(LIMITS.maxBytes + 1, 0x41), "big.txt", "TOO_LARGE");
  await refused(utf8("x".repeat(101)), "long.txt", "TOO_LONG", { ...LIMITS, maxChars: 100 });
  assert.equal(good(await toText(utf8("x".repeat(100)), "ok.txt", { ...LIMITS, maxChars: 100 })).text.length, 100);
  assert.deepEqual(LIMITS, { maxBytes: 2 * 1024 * 1024, maxChars: 200_000, maxPages: 20 });
});

test("unsupported types are refused by name; .json is sent to the audit instead", async () => {
  for (const name of ["old.xls", "letter.docx", "macro.xlsm", "noextension", "archive.zip", "page.html"])
    await refused(utf8("content"), name, "UNSUPPORTED");
  await refused(readFileSync("eval/cases/01-clean.json"), "01-clean.json", "JSON");
});

test("images are recognised by signature and carry no text", async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
  const a = good(await toText(png, "scan.png"));
  assert.deepEqual([a.kind, a.text, a.mime], ["image", "", "image/png"]);
  assert.equal(good(await toText(jpg, "photo.JPG")).mime, "image/jpeg");
  assert.equal(good(await toText(jpg, "photo.jpeg")).kind, "image");
  await refused(jpg, "really-a-jpeg.png", "MALFORMED");
  await refused(utf8("<svg/>"), "drawing.jpg", "MALFORMED");
});

// ---- xlsx --------------------------------------------------------------------------------
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/** A hand-written workbook: full control over styles, cell types and odd but legal XML. */
function book(sheetXml: string, opts: { workbookPr?: string; sheetAttrs?: string; styles?: string; strings?: string[] } = {}) {
  return zip([
    ["[Content_Types].xml", `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`],
    ["_rels/.rels", `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}">${opts.workbookPr ?? ""}<sheets><sheet name="Data &amp; more" sheetId="1" ${opts.sheetAttrs ?? ""} r:id="rId1"/></sheets></workbook>`],
    [
      "xl/_rels/workbook.xml.rels",
      `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId3" Type="${REL}/sharedStrings" Target="/xl/sharedStrings.xml"/></Relationships>`,
    ],
    [
      "xl/styles.xml",
      opts.styles ??
        `${HEAD}<styleSheet xmlns="${NS}"><numFmts count="3"><numFmt numFmtId="164" formatCode="[$-409]d\\-mmm\\-yy;@"/><numFmt numFmtId="165" formatCode="&quot;Rs&quot; #,##0.00"/><numFmt numFmtId="166" formatCode="0.0%"/></numFmts>` +
          `<cellXfs count="7"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="166"/><xf numFmtId="20"/><xf numFmtId="22"><alignment horizontal="left"/></xf></cellXfs></styleSheet>`,
    ],
    ["xl/sharedStrings.xml", `${HEAD}<sst xmlns="${NS}">${(opts.strings ?? []).map((s) => `<si>${s}</si>`).join("")}</sst>`],
    ["xl/worksheets/sheet1.xml", `${HEAD}${sheetXml}`],
  ]);
}

test("Excel serial numbers convert to ISO dates in both date systems", () => {
  assert.equal(serialToIso(1), "1900-01-01");
  assert.equal(serialToIso(59), "1900-02-28");
  assert.equal(serialToIso(60), null, "29 February 1900 never existed");
  assert.equal(serialToIso(61), "1900-03-01");
  assert.equal(serialToIso(44197), "2021-01-01");
  assert.equal(serialToIso(serial("2026-12-05")), "2026-12-05");
  assert.equal(serialToIso(serial("2028-02-29")), "2028-02-29");
  assert.equal(serialToIso(44197.5), "2021-01-01 12:00:00");
  assert.equal(serialToIso(44197.999999), "2021-01-02");
  assert.equal(serialToIso(0, true), "1904-01-01");
  assert.equal(serialToIso(44197 - 1462, true), "2021-01-01");
  assert.equal(serialToIso(0), null);
  assert.equal(serialToIso(-1), null);
  assert.equal(serialToIso(Number.NaN), null);
});

test("xlsx: every sheet as tab-separated lines; date- and percent-styled cells converted", async () => {
  const x = load("qa/blind/cases/b02-hard-mixed-dup-credit-paid.json");
  for (const seed of [0, 1, 2, 3]) {
    const r = good(await toText(renderXlsx(x, seed), "statement.xlsx"));
    assert.deepEqual([r.kind, r.pages], ["xlsx", 3]);
    const lines = r.text.split("\n");
    assert.equal(lines[0], "=== Sheet: Summary ===");
    assert.ok(lines.includes("Cutoff date\t2026-12-10"), "built-in and custom date styles both become ISO");
    assert.ok(lines.includes("Success fee rate\t15%"));
    assert.ok(lines.includes("=== Sheet: Claims ==="));
    assert.ok(lines.includes("T1\tM1\t33333"), "a thousands style does not change the stored figure");
    assert.ok(lines.includes("M1\t2026-11-20\t2026-12-01\t33333\t3330\t0"));
  }
});

test("xlsx: cell types, styles, entities, prefixes and gaps are read exactly", async () => {
  const d = serial("2026-12-05");
  const sheet =
    `<x:worksheet xmlns:x="${NS}"><x:sheetData>` +
    `<x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="C1" t="s"><x:v>1</x:v></x:c></x:row>` +
    `<x:row r="2"><x:c r="A2" s="1"><x:v>${d}</x:v></x:c><x:c r="B2" s="2"><x:v>${d}</x:v></x:c><x:c r="C2" s="6"><x:v>${d}.75</x:v></x:c></x:row>` +
    `<x:row r="3"><x:c r="A3" s="3"><x:v>150000</x:v></x:c><x:c r="B3" s="4"><x:v>0.07</x:v></x:c><x:c r="C3" s="5"><x:v>0.5</x:v></x:c><x:c r="D3"><x:v>1.5E5</x:v></x:c><x:c r="E3"><x:v>1234.5</x:v></x:c></x:row>` +
    `<x:row r="4"><x:c r="A4" t="b"><x:v>1</x:v></x:c><x:c r="B4" t="e"><x:v>#DIV/0!</x:v></x:c><x:c r="C4" t="str"><x:f>A1&amp;"x"</x:f><x:v>calc &lt;1&gt;</x:v></x:c><x:c r="D4" t="inlineStr"><x:is><x:r><x:t>rich </x:t></x:r><x:r><x:t xml:space="preserve">text</x:t></x:r><x:rPh><x:t>PHONETIC</x:t></x:rPh></x:is></x:c></x:row>` +
    `<x:row r="5"/><x:row r="6"><x:c r="A6" s="1"/></x:row>` +
    `<x:row r="7"><x:c r="B7" t="s"><x:v>2</x:v></x:c></x:row>` +
    `</x:sheetData></x:worksheet>`;
  const r = good(
    await toText(book(sheet, { strings: ["<t>R&amp;D &#8377; &#x41;</t>", "<t>third</t>", '<t xml:space="preserve">tab\there\nnewline</t>'] }), "types.xlsx"),
  );
  assert.equal(
    r.text,
    [
      "=== Sheet: Data & more ===",
      "R&D ₹ A\t\tthird",
      "2026-12-05\t2026-12-05\t2026-12-05 18:00:00",
      "150000\t7%\t12:00:00\t150000\t1234.5",
      "TRUE\t#DIV/0!\tcalc <1>\trich text",
      "\ttab here newline",
      "",
    ].join("\n"),
  );
});

test("xlsx: the 1904 date system and hidden sheets are honoured and reported", async () => {
  const sheet = `<worksheet xmlns="${NS}"><sheetData><row r="1"><c r="A1" s="1"><v>${44197 - 1462}</v></c></row></sheetData></worksheet>`;
  const r = good(await toText(book(sheet, { workbookPr: '<workbookPr date1904="1"/>', sheetAttrs: 'state="hidden"' }), "mac.xlsx"));
  assert.equal(r.text, "=== Sheet: Data & more (hidden) ===\n2021-01-01\n");
  assert.match(r.warnings.join(" "), /hidden/);
});

test("xlsx: malformed, encrypted and oversized workbooks are refused", async () => {
  const x = load("eval/cases/02-mixed.json");
  const ok = renderXlsx(x);
  await refused(utf8("not a zip at all"), "fake.xlsx", "MALFORMED");
  await refused(ok.subarray(0, ok.length >> 1), "truncated.xlsx", "MALFORMED");
  await refused(Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(600)]), "password.xlsx", "ENCRYPTED");

  // The encryption flag on a part (general-purpose bit 0 in its directory entry).
  const flagged = Buffer.from(ok);
  const firstEntry = flagged.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  for (let p = firstEntry; p >= 0; p = flagged.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), p + 4))
    flagged.writeUInt16LE(flagged.readUInt16LE(p + 8) | 1, p + 8);
  await refused(flagged, "encrypted.xlsx", "ENCRYPTED");

  // One flipped byte in compressed data: inflate or the checksum catches it.
  const corrupt = Buffer.from(ok);
  const sheetAt = corrupt.indexOf("xl/worksheets/sheet1.xml");
  corrupt[sheetAt + "xl/worksheets/sheet1.xml".length + 12] ^= 0xff;
  await refused(corrupt, "corrupt.xlsx", "MALFORMED");

  const zip64 = Buffer.from(ok);
  zip64.writeUInt16LE(0xffff, zip64.length - 22 + 8);
  zip64.writeUInt16LE(0xffff, zip64.length - 22 + 10);
  await refused(zip64, "zip64.xlsx", "UNSUPPORTED");

  await refused(zip([["hello.txt", "just a zip"]]), "plain-zip.xlsx", "MALFORMED");
  await refused(book(`<!DOCTYPE x [<!ENTITY e "boom">]><worksheet xmlns="${NS}"><sheetData/></worksheet>`), "entity.xlsx", "MALFORMED");
  await refused(book(`<worksheet xmlns="${NS}"><sheetData><row r="1"><c r="A1" t="s"><v>9</v></c></row></sheetData></worksheet>`), "dangling.xlsx", "MALFORMED");
  await refused(book(`<worksheet xmlns="${NS}"><sheetData><row r="1"><c r="XFD1"><v>1</v></c></row></sheetData></worksheet>`), "wide.xlsx", "TOO_LARGE");
  await refused(book(`<worksheet xmlns="${NS}"><sheetData/></worksheet>`), "empty.xlsx", "EMPTY");
  await refused(ok, "long.xlsx", "TOO_LONG", { ...LIMITS, maxChars: 200 });
  await refused(ok, "sheets.xlsx", "TOO_MANY_PAGES", { ...LIMITS, maxPages: 2 });
  await refused(ok, "bytes.xlsx", "TOO_LARGE", { ...LIMITS, maxBytes: 1000 });
});

// ---- pdf ---------------------------------------------------------------------------------
test("pdf: the text layer comes out line by line, pages separated by a form feed", async () => {
  const one = good(await toText(renderPdf("Invoice no.: INV1\nAmount Rs. 1,50,000 (paid)\n"), "statement.pdf"));
  assert.deepEqual([one.kind, one.pages, one.text], ["pdf", 1, "Invoice no.: INV1\nAmount Rs. 1,50,000 (paid)\n"]);
  const three = good(await toText(renderPdf("a 1\nb 2\nc 3\n", { perPage: 1 }), "pages.pdf"));
  assert.deepEqual([three.pages, three.text], [3, "a 1\n\f\nb 2\n\f\nc 3\n"]);
});

test("pdf: a scan has kind \"scan\" and empty text; encrypted, damaged and oversized PDFs are refused", async () => {
  const scan = good(await toText(renderScanPdf(), "scan.pdf"));
  assert.deepEqual([scan.kind, scan.text, scan.pages, scan.mime], ["scan", "", 1, "application/pdf"]);

  const body = "BT\n/F1 9 Tf\n40 800 Td\n(secret 123) Tj\nET\n";
  const hex = (n: number) => "<" + "ab".repeat(n) + ">";
  const encrypted = pdfFile(
    [
      "",
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [4 0 R] /Count 1 >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>",
      `<< /Length ${body.length} >>\nstream\n${body}endstream`,
      `<< /Filter /Standard /V 1 /R 2 /O ${hex(32)} /U ${hex(32)} /P -44 >>`,
    ],
    ` /Encrypt 6 0 R /ID [${hex(16)} ${hex(16)}]`,
  );
  await refused(encrypted, "locked.pdf", "ENCRYPTED");
  await refused(utf8("%PDF-1.4\nthis is not really a pdf\n"), "broken.pdf", "MALFORMED");
  await refused(utf8("plain text with a pdf name"), "renamed.pdf", "MALFORMED");
  const lines = Array.from({ length: 30 }, (_, i) => "line " + i).join("\n");
  await refused(renderPdf(lines, { perPage: 1 }), "thirty-pages.pdf", "TOO_MANY_PAGES");
  await refused(renderPdf(lines), "long.pdf", "TOO_LONG", { ...LIMITS, maxChars: 50 });
});
