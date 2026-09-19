/* Proves the fax composer counts a PDF's pages correctly, on real files.
 *
 * The count is what the server multiplies the fax rate by, so a wrong answer is
 * a wrong bill. The two directions are not symmetrical and the test says so:
 *
 *   counting HIGH charges for pages nobody sent - never acceptable;
 *   counting LOW under-charges and prints "1 page" on a twelve-page fax, which
 *     is the defect this replaced;
 *   answering "unknown" is acceptable, and the composer says so on screen.
 *
 * The fixtures are PDFs already in this repo, chosen to cover both shapes a
 * real fax arrives in: plainly written files whose page tree can be read as-is,
 * and PDF 1.5+ files that keep the page tree inside a compressed object stream
 * (everything a modern word processor produces).
 *
 * Rebuild the bundle before running:
 *   npx esbuild src/lib/pdf-page-count.ts --bundle --platform=node --format=cjs --outfile=tests/pdf-page-count.build.cjs
 */

const fs = require('fs');
const path = require('path');
const { readPdfPageCount } = require('./pdf-page-count.build.cjs');

const root = path.join(__dirname, '..');

/* file -> pages, as reported by pdfinfo. */
const FIXTURES = [
  ['AI-Features-Cost-Report.pdf', 4], //                              PDF 1.4, uncompressed
  ['docs/Call-Queue-and-Campaign-Audit-2026-09-08.pdf', 16], //       PDF 1.4, uncompressed
  ['docs/Inbound-Queue-with-Outbound-Campaign.pdf', 7], //            PDF 1.4, uncompressed
  ['docs/call-forwarding-review.pdf', 17], //                         PDF 1.7, object streams
  ['docs/call-queue-parity-specification.pdf', 38], //                PDF 1.7, object streams
  ['docs/call-queue-working-and-not-working.pdf', 12], //             PDF 1.7, object streams
  ['docs/campaign-return-calls.pdf', 13], //                          PDF 1.7, object streams
  ['docs/campaigns-working-and-not-working.pdf', 6], //               PDF 1.7, object streams
];

/* The library takes a File; node has the two methods it actually calls. */
const asFile = (bytes) => ({
  arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
});

let passed = 0;
let failed = 0;
const check = (what, actual, expected) => {
  if (actual === expected) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${what}\n  expected ${expected}\n  actual   ${actual}`);
  }
};

(async () => {
  for (const [file, expected] of FIXTURES) {
    const full = path.join(root, file);
    if (!fs.existsSync(full)) {
      console.error(`SKIP ${file} (missing)`);
      continue;
    }
    const got = await readPdfPageCount(asFile(fs.readFileSync(full)));
    check(file, got, expected);

    /* Said separately because it is the rule, not the number: a count that is
       too high bills somebody for pages they did not send. */
    if (got !== null && got > expected) {
      failed += 1;
      console.error(`FAIL ${file} counts HIGH (${got} > ${expected}) - this over-bills`);
    }
  }

  /* Anything that is not a PDF is unknown, not one page. */
  check('a non-PDF is unknown', await readPdfPageCount(asFile(Buffer.from('hello'))), null);
  check('an empty file is unknown', await readPdfPageCount(asFile(Buffer.alloc(0))), null);

  /* A PDF header with nothing behind it is unknown too - the old code would
     have had nothing to count and billed a page anyway. */
  check(
    'a truncated PDF is unknown',
    await readPdfPageCount(asFile(Buffer.from('%PDF-1.7\nnothing here'))),
    null,
  );

  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
