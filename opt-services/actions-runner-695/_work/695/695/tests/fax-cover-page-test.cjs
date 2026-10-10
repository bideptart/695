/* Proves the fax cover page says the right things and is counted as a page.
 *
 * docs/FAX-ROUND-3.md, section D. The cover page is made in the browser and
 * becomes the first page of the one PDF that is uploaded. Two files are under
 * test, and they answer different questions:
 *
 *   lib/fax-cover-page.ts - the rules: what the page says, which characters
 *   can be printed, how a long line is broken, that the cover is a page (in
 *   the count that is sent and so in what is charged), that it changes which
 *   fax this is, and that only an on/off choice is ever kept in the browser.
 *
 *   lib/fax-cover-pdf.ts - the drawing, run here for real: a PDF goes in, and
 *   what comes out has exactly one more page, the cover first and carrying the
 *   To, From and subject text, and every page of the original after it, in
 *   order. That last part is the security claim - a cover page cannot be used
 *   to send a document the person did not attach.
 *
 * Run by `npm run test:core`, which compiles both fresh into a scratch
 * directory and hands that directory to this file as its argument. The test
 * itself is run from here, in the repository, because it reads the finished
 * PDF back with the PDF library and needs node_modules to find it. To run it
 * alone:
 *   for n in fax-cover-page fax-cover-pdf; do npx esbuild src/lib/$n.ts --bundle --platform=node --format=cjs --outfile=/tmp/cover/$n.build.cjs; done
 *   node tests/fax-cover-page-test.cjs /tmp/cover
 */

const { join } = require('node:path');

const BUILT = process.argv[2] || __dirname;

const {
  COVER_NAME_MAX,
  COVER_SUBJECT_MAX,
  COVER_NOTE_MAX,
  COVER_FAILED_TEXT,
  COVER_PROTECTED_TEXT,
  coverTooLargeText,
  printable,
  unprintableIn,
  unprintableNotice,
  coverDate,
  coverPagesText,
  coverContent,
  wrapLines,
  pagesWithCover,
  coverPagesSummary,
  coverIdentity,
  coverChoiceKey,
  readCoverChoice,
  writeCoverChoice,
} = require(join(BUILT, 'fax-cover-page.build.cjs'));
const { addCoverPage, CoverPageError } = require(join(BUILT, 'fax-cover-pdf.build.cjs'));
const { PDFDocument, StandardFonts, PDFName, PDFArray, PDFRawStream, decodePDFRawStream } = require('pdf-lib');

let passed = 0;
let failed = 0;
const check = (what, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
  }
};

/* --- what can be printed --- */

check('ordinary text is printed as typed', printable('Dr. Müller — re: Ångström & "notes" £5'), 'Dr. Müller — re: Ångström & "notes" £5');
check('a character outside Western European becomes ?', printable('To 山田 and Ołga'), 'To ?? and O?ga');
check('an emoji is one ?, not two', printable('ok 👍'), 'ok ?');
check('line endings become one kind, tabs become spaces, other control characters go', printable('a\r\nb\rc\td\u0000e\u0007'), 'a\nb\nc de');
check('which characters cannot be printed, each once', unprintableIn('山田 Ołga 山'), ['山', '田', 'ł']);
check('nothing to say when everything can be printed', unprintableNotice({ toName: 'Grace', subject: 'Résumé', note: 'Hello' }), null);
check('it is said before sending, with the characters', unprintableNotice({ toName: '山田', subject: '', note: '' }),
  'A cover page is printed in Western European letters only. These characters will be printed as "?": 山 田');
check('one character, said in the singular', unprintableNotice({ toName: '', subject: 'Ołga', note: '' }),
  'A cover page is printed in Western European letters only. This character will be printed as "?": ł');

/* --- what the page says --- */

check('the date has its month as a word', coverDate(new Date(2026, 9, 2, 23, 30)), '2 October 2026');
check('the page count counts the cover', [coverPagesText(4), coverPagesText(1)], ['4 pages, including this cover page', '1 page, including this cover page']);

const DETAILS = {
  toName: 'Grace Hopper', toNumber: '+14155551000', fromName: 'Ada Lovelace', fromNumber: '+12125550100',
  subject: 'Signed contract', note: 'Please countersign and fax back.\nThank you.', date: new Date(2026, 9, 2), totalPages: 4,
};
check('everything on the page, top to bottom', coverContent(DETAILS), {
  title: 'FAX',
  rows: [
    { label: 'To', value: 'Grace Hopper · +14155551000' },
    { label: 'From', value: 'Ada Lovelace · +12125550100' },
    { label: 'Date', value: '2 October 2026' },
    { label: 'Subject', value: 'Signed contract' },
    { label: 'Pages', value: '4 pages, including this cover page' },
  ],
  note: 'Please countersign and fax back.\nThank you.',
});
const bare = coverContent({ ...DETAILS, toName: '', subject: '  ', note: '' });
check('with no name the number stands alone', bare.rows[0], { label: 'To', value: '+14155551000' });
check('no subject, no Subject row', bare.rows.map((row) => row.label), ['To', 'From', 'Date', 'Pages']);
check('no note, no note', bare.note, '');
check('a name cannot bring a second line with it', coverContent({ ...DETAILS, toName: 'Grace\nFrom: The Bank' }).rows[0].value, 'Grace From: The Bank · +14155551000');
check('what is typed is cut to the form\'s size', [
  coverContent({ ...DETAILS, toName: 'n'.repeat(500) }).rows[0].value.startsWith('n'.repeat(COVER_NAME_MAX) + ' ·'),
  coverContent({ ...DETAILS, subject: 's'.repeat(500) }).rows[3].value.length,
  coverContent({ ...DETAILS, note: 'x'.repeat(5000) }).note.length,
], [true, COVER_SUBJECT_MAX, COVER_NOTE_MAX]);

/* --- breaking a line --- */

const byLength = (line) => line.length;
check('a line that fits is one line', wrapLines('short line', 20, byLength), ['short line']);
check('broken at spaces', wrapLines('one two three four five', 9, byLength), ['one two', 'three', 'four five']);
check('line breaks are kept, and an empty line between paragraphs', wrapLines('first\n\nsecond', 20, byLength), ['first', '', 'second']);
check('a word wider than the line is broken where it must be', wrapLines('ref ABCDEFGHIJKL end', 5, byLength), ['ref', 'ABCDE', 'FGHIJ', 'KL', 'end']);
check('no empty lines left at the end', wrapLines('text\n\n\n', 20, byLength), ['text']);
check('nothing in, nothing out', wrapLines('', 20, byLength), []);

/* --- the cover is a page --- */

check('a cover adds one page', [pagesWithCover(3, true), pagesWithCover(3, false), pagesWithCover(1, true)], [4, 3, 2]);
check('pages that could not be counted stay uncounted', [pagesWithCover(null, true), pagesWithCover(undefined, true), pagesWithCover(0, true)], [null, null, null]);
check('the line under the file name', [coverPagesSummary(3), coverPagesSummary(1), coverPagesSummary(null)],
  ['3 pages + cover page = 4', '1 page + cover page = 2', 'page count unavailable + cover page']);

/* --- which fax it is --- */

const INPUT = { toName: 'Grace', subject: 'Contract', note: 'See attached.' };
check('no cover, nothing added to the document\'s identity', coverIdentity(false, INPUT), '');
check('the same cover twice is the same fax', coverIdentity(true, INPUT), coverIdentity(true, { ...INPUT }));
check('a cover makes it a different fax from none', coverIdentity(true, { toName: '', subject: '', note: '' }) !== '', true);
check('a changed subject is a different fax', coverIdentity(true, INPUT) === coverIdentity(true, { ...INPUT, subject: 'Contract v2' }), false);
check('a changed note is a different fax', coverIdentity(true, INPUT) === coverIdentity(true, { ...INPUT, note: 'See attached!' }), false);
check('spaces round a subject are not a change', coverIdentity(true, INPUT), coverIdentity(true, { ...INPUT, subject: '  Contract ' }));

/* --- remembering the choice --- */

const store = () => {
  const held = new Map();
  return { held, getItem: (k) => (held.has(k) ? held.get(k) : null), setItem: (k, v) => held.set(k, String(v)), removeItem: (k) => held.delete(k) };
};
const s = store();
check('off by default', readCoverChoice(s, 'user-1'), false);
writeCoverChoice(s, 'user-1', true);
check('on once turned on', readCoverChoice(s, 'user-1'), true);
check('per person: somebody else on the same browser is still off', readCoverChoice(s, 'user-2'), false);
check('only a flag is kept, under the person\'s own key', [...s.held.entries()], [[coverChoiceKey('user-1'), 'on']]);
writeCoverChoice(s, 'user-1', false);
check('turned off again, nothing is left behind', [readCoverChoice(s, 'user-1'), s.held.size], [false, 0]);
const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('denied'); } };
check('a store that cannot be read is off, and does not throw', readCoverChoice(broken, 'user-1'), false);
check('a store that cannot be written does not throw', (() => { writeCoverChoice(broken, 'user-1', true); writeCoverChoice(broken, 'user-1', false); return 'ok'; })(), 'ok');
check('no store at all is off', readCoverChoice(null, 'user-1'), false);

check('the three refusals each say nothing was sent', [COVER_FAILED_TEXT, COVER_PROTECTED_TEXT, coverTooLargeText('10MB')].every((text) => /nothing was sent/.test(text)), true);

/* --- the drawing, for real --- */

/* The text drawn on a page, read back out of its content streams. */
const pageText = (document, index) => {
  const page = document.getPage(index);
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => document.context.lookup(ref)) : [contents];
  let text = '';
  for (const stream of streams) {
    if (!(stream instanceof PDFRawStream)) continue;
    const operators = Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
    for (const match of operators.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) text += `${Buffer.from(match[1], 'hex').toString('latin1')}\n`;
  }
  return text;
};

const makePdf = async (pages, size = [612, 792]) => {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i += 1) {
    document.addPage(size).drawText(`Original page ${i}`, { x: 72, y: 700, size: 14, font });
  }
  return new File([await document.save()], 'contract.pdf', { type: 'application/pdf', lastModified: 1_700_000_000_000 });
};

const SEND = { toName: 'Grace Hopper', toNumber: '+14155551000', fromName: 'Ada Lovelace', fromNumber: '+12125550100', subject: 'Signed contract', note: 'Please countersign and fax back.', date: new Date(2026, 9, 2) };

(async () => {
  const original = await makePdf(3);
  const covered = await addCoverPage(original, SEND);
  check('the count that is sent is one more than the document had', covered.pages, 4);
  check('it is still a PDF, under the file\'s own name', [covered.file.name, covered.file.type, covered.file.lastModified], ['contract.pdf', 'application/pdf', 1_700_000_000_000]);

  const read = await PDFDocument.load(await covered.file.arrayBuffer());
  check('the uploaded document has one more page', read.getPageCount(), 4);
  const cover = pageText(read, 0);
  check('the first page is the cover: To, From and subject', [
    cover.includes('Grace Hopper · +14155551000'),
    cover.includes('Ada Lovelace · +12125550100'),
    cover.includes('Signed contract'),
    cover.includes('2 October 2026'),
    cover.includes('4 pages, including this cover page'),
    cover.includes('Please countersign and fax back.'),
  ], [true, true, true, true, true, true]);
  check('and every page of the original follows it, in order', [1, 2, 3].map((n) => pageText(read, n).trim()), ['Original page 1', 'Original page 2', 'Original page 3']);
  check('the cover carries no link, no attachment and nothing to run', [
    /* The library gives a new page an empty list of annotations. Empty is the point. */
    (read.getPage(0).node.Annots()?.size() ?? 0) === 0,
    read.catalog.get(PDFName.of('Names')) === undefined,
    read.catalog.get(PDFName.of('OpenAction')) === undefined,
    read.catalog.get(PDFName.of('AA')) === undefined,
  ], [true, true, true, true]);
  check('the original is not changed by it', (await PDFDocument.load(await original.arrayBuffer())).getPageCount(), 3);

  const a4 = await addCoverPage(await makePdf(1, [595.28, 841.89]), SEND);
  const a4Read = await PDFDocument.load(await a4.file.arrayBuffer());
  check('a document on A4 gets an A4 cover', [Math.round(a4Read.getPage(0).getSize().width), Math.round(a4Read.getPage(0).getSize().height)], [595, 842]);
  const wide = await addCoverPage(await makePdf(1, [1200, 300]), SEND);
  const wideRead = await PDFDocument.load(await wide.file.arrayBuffer());
  check('a document of an odd shape gets a Letter cover', [wideRead.getPage(0).getSize().width, wideRead.getPage(0).getSize().height], [612, 792]);
  check('and still has its own page after it', [wideRead.getPageCount(), wideRead.getPage(1).getSize().width], [2, 1200]);

  const foreign = await addCoverPage(await makePdf(1), { ...SEND, toName: '山田 Ołga', subject: 'Résumé 👍', note: '' });
  const foreignText = pageText(await PDFDocument.load(await foreign.file.arrayBuffer()), 0);
  check('text that cannot be printed does not stop the fax: it is printed with ?', [foreignText.includes('?? O?ga'), foreignText.includes('Résumé ?')], [true, true]);

  const long = await addCoverPage(await makePdf(1), { ...SEND, subject: 'S'.repeat(500), note: 'word '.repeat(400) });
  check('the longest subject and note still make one cover page', long.pages, 2);

  /* What somebody types is drawn as text, whatever it looks like. */
  const hostile = await addCoverPage(await makePdf(1), { ...SEND, subject: ') Tj ET /Evil Do (', note: '<script>alert(1)</script> \\ ( ) %' });
  const hostileRead = await PDFDocument.load(await hostile.file.arrayBuffer());
  check('PDF syntax typed into a field is printed, not obeyed', [hostileRead.getPageCount(), pageText(hostileRead, 0).includes(') Tj ET /Evil Do ('), pageText(hostileRead, 0).includes('<script>alert(1)</script> \\ ( ) %')], [2, true, true]);

  const notPdf = new File([Buffer.from('this is not a PDF at all')], 'notes.pdf', { type: 'application/pdf' });
  let said = null;
  try {
    await addCoverPage(notPdf, SEND);
  } catch (error) {
    said = [error instanceof CoverPageError, error.message];
  }
  check('a file that is not a PDF is refused with a sentence, not sent', said, [true, COVER_FAILED_TEXT]);

  /* The portal's own test fixture: a page tree that claims three pages and has none. */
  const hollow = new File([Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 3/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF')], 'hollow.pdf', { type: 'application/pdf' });
  said = null;
  try {
    await addCoverPage(hollow, SEND);
  } catch (error) {
    said = error.message;
  }
  check('a PDF with no real pages is refused too', said, COVER_FAILED_TEXT);

  console.log(`fax-cover-page: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
