/* Proves the fax history says what the server sent, and that its file is safe
 * to open.
 *
 * docs/FAX-ROUND-3.md, section C. Three things here can cost somebody money or
 * worse, and each has its checks:
 *
 *   a figure the server did NOT send shown as 0 - on a bill that reads as
 *   "nothing was charged";
 *
 *   a figure rounded on its way to the screen - a page costs well under a
 *   cent, and "$0.01" beside a charge of $0.007 is a different charge;
 *
 *   a cell in the downloaded file that a spreadsheet runs as a formula. A fax
 *   number starts with "+", and the far end's number and the failure reason
 *   are not ours to choose.
 *
 * Run by `npm run test:core`, which compiles the source fresh. To run it alone:
 *   npx esbuild src/lib/fax-ledger.ts --bundle --platform=node --format=cjs --outfile=tests/fax-ledger.build.cjs
 *   node tests/fax-ledger-test.cjs
 */

const {
  LEDGER_PAGE_SIZE,
  LEDGER_EXPORT_PAGE_SIZE,
  LEDGER_CSV_HEAD,
  currentMonthRange,
  defaultLedgerFilters,
  ledgerRangeProblem,
  ledgerBody,
  readLedger,
  ledgerPageCount,
  ledgerTime,
  ledgerDay,
  ledgerMoney,
  ledgerView,
  ledgerCountText,
  ledgerScopeText,
  seesWholeLedger,
  ledgerCsv,
  ledgerCsvFileName,
  collectLedger,
} = require('./fax-ledger.build.cjs');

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

/* --- the range and the request --- */

check('the current month, in UTC', currentMonthRange(new Date(Date.UTC(2026, 9, 2, 12))), { from: '2026-10-01', to: '2026-10-31' });
check('February of a leap year', currentMonthRange(new Date(Date.UTC(2028, 1, 10))), { from: '2028-02-01', to: '2028-02-29' });
check('late on the last evening in a western time zone it is already next month in UTC',
  currentMonthRange(new Date('2026-09-30T23:30:00-05:00')), { from: '2026-10-01', to: '2026-10-31' });
check('December ends on the 31st and does not roll into the next year', currentMonthRange(new Date(Date.UTC(2026, 11, 15))), { from: '2026-12-01', to: '2026-12-31' });

const FILTERS = defaultLedgerFilters(new Date(Date.UTC(2026, 9, 2)));
check('the filters start on the current month with nothing narrowed', FILTERS, { from: '2026-10-01', to: '2026-10-31', line: '', direction: 'all', status: 'all' });
check('a good range has no problem', ledgerRangeProblem(FILTERS), null);
check('one day is a range', ledgerRangeProblem({ from: '2026-10-02', to: '2026-10-02' }), null);
check('the first day after the last is said', ledgerRangeProblem({ from: '2026-10-05', to: '2026-10-01' }), 'The first day is after the last day.');
check('an empty day is said', ledgerRangeProblem({ from: '', to: '2026-10-01' }), 'Choose a first and a last day.');
check('a day that does not exist is not a day', ledgerRangeProblem({ from: '2026-02-30', to: '2026-03-01' }), 'Choose a first and a last day.');

check('page size is the table\'s own', LEDGER_PAGE_SIZE, 25);
check('the file asks for the most the endpoint gives', LEDGER_EXPORT_PAGE_SIZE, 200);
check('nothing narrowed sends only the days and the page', ledgerBody(FILTERS), { from: '2026-10-01', to: '2026-10-31', page: 1, limit: 25 });
check('every filter is sent under the contract\'s name',
  ledgerBody({ ...FILTERS, line: '+12125550100', direction: 'outbound', status: 'failed' }, 3),
  { from: '2026-10-01', to: '2026-10-31', line: '+12125550100', direction: 'outbound', status: 'failed', page: 3, limit: 25 });
check('a page below one is page one', ledgerBody(FILTERS, 0).page, 1);

/* --- reading the answer --- */

const ROW = {
  fax_id: 'fax-1', created_at: '2026-10-02T14:05:09.000Z', finished_at: '2026-10-02T14:06:40.000Z',
  did_number: '+12125550100', user_uuid: 'u-1', user_name: 'Ada Lovelace',
  direction: 'outbound', remote_number: '+14155551000', status: 'delivered', failure_reason: null,
  pages: 5, settled_pages: 3, allowance_pages: 2, charged_pages: 1, rate: 0.007, cost: 0.007, refunded: false,
};
const envelope = (result) => ({ data: { status: true, data: { result } } });
const ANSWER = envelope({ from: '2026-10-01', to: '2026-10-31', total: 61, page: 2, limit: 25, rows: [ROW] });
const read = readLedger(ANSWER);
check('the range, total and page are the server\'s', [read.from, read.to, read.total, read.page, read.limit], ['2026-10-01', '2026-10-31', 61, 2, 25]);
check('a row is read field for field', read.rows[0], {
  faxId: 'fax-1', createdAt: '2026-10-02T14:05:09.000Z', finishedAt: '2026-10-02T14:06:40.000Z',
  didNumber: '+12125550100', userUuid: 'u-1', userName: 'Ada Lovelace',
  direction: 'outbound', remoteNumber: '+14155551000', status: 'delivered', failureReason: null,
  pages: 5, settledPages: 3, allowancePages: 2, chargedPages: 1, rate: 0.007, cost: 0.007, refunded: false,
});
check('no answer is null, not an empty history', readLedger(undefined), null);
check('an answer with no rows field is null', readLedger(envelope({ total: 3 })), null);
check('an empty list is an empty history', readLedger(envelope({ total: 0, rows: [] })).rows, []);
check('no scope sent is no scope', read.scope, null);
check('a scope sent is read', [readLedger(envelope({ rows: [], scope: 'own' })).scope, readLedger(envelope({ rows: [], scope: 'company' })).scope], ['own', 'company']);

const BARE = readLedger(envelope({ rows: [{ fax_id: 'fax-2', did_number: '+12125550100', direction: 'inbound', status: 'received' }] })).rows[0];
check('figures that were not sent are null, never 0',
  [BARE.pages, BARE.settledPages, BARE.allowancePages, BARE.chargedPages, BARE.rate, BARE.cost, BARE.refunded],
  [null, null, null, null, null, null, null]);
const ZERO = readLedger(envelope({ rows: [{ fax_id: 'fax-3', pages: 0, charged_pages: 0, rate: 0, cost: 0, refunded: 0 }] })).rows[0];
check('a real 0 stays 0', [ZERO.pages, ZERO.chargedPages, ZERO.rate, ZERO.cost, ZERO.refunded], [0, 0, 0, 0, 0]);
check('figures sent as text are read as figures', readLedger(envelope({ rows: [{ pages: '4', cost: '0.028' }] })).rows[0].cost, 0.028);
check('an empty string is not 0', readLedger(envelope({ rows: [{ pages: '', cost: '' }] })).rows[0].cost, null);

check('the table\'s pages come from the server\'s total', ledgerPageCount(read), 3);
check('no total, no page count', ledgerPageCount(readLedger(envelope({ rows: [] }))), null);
check('nothing at all still has one page', ledgerPageCount(readLedger(envelope({ total: 0, rows: [] }))), 1);

/* --- the words --- */

check('a time is printed in UTC', ledgerTime('2026-10-02T14:05:09.000Z'), '2 Oct 2026, 14:05');
check('whatever zone it arrived in', ledgerTime('2026-09-30T21:30:00-05:00'), '1 Oct 2026, 02:30');
check('no time is null', [ledgerTime(null), ledgerTime('not a date')], [null, null]);
check('a day', ledgerDay('2026-10-01'), '1 Oct 2026');

check('money is the server\'s own digits', [ledgerMoney(0.007), ledgerMoney(0.035), ledgerMoney(0.0214)], ['$0.007', '$0.035', '$0.0214']);
check('whole dollars and tenths get their cents', [ledgerMoney(1), ledgerMoney(0.5), ledgerMoney(12.34)], ['$1.00', '$0.50', '$12.34']);
check('0 sent is $0.00, a figure', ledgerMoney(0), '$0.00');
check('nothing sent is no figure at all', ledgerMoney(null), null);
check('a very small rate is not rounded away or printed as 5e-7', ledgerMoney(0.0000005), '$0.0000005');
check('a credit keeps its sign', ledgerMoney(-0.014), '-$0.014');

const view = ledgerView(read.rows[0]);
check('a sent fax, in words', [view.created, view.line, view.person, view.direction, view.remoteLabel, view.remote, view.status, view.tone],
  ['2 Oct 2026, 14:05', '+12125550100', 'Ada Lovelace', 'Sent', 'To', '+14155551000', 'Delivered', 'ok']);
check('its pages and money as sent', [view.pages, view.settledPages, view.allowancePages, view.chargedPages, view.rate, view.cost, view.refunded],
  ['5', '3', '2', '1', '$0.007', '$0.007', 'No']);

const bareView = ledgerView(BARE);
check('a received fax is From', [bareView.direction, bareView.remoteLabel, bareView.status], ['Received', 'From', 'Received']);
check('what was not sent is said in words',
  [bareView.created, bareView.finished, bareView.person, bareView.remote, bareView.pages, bareView.settledPages, bareView.allowancePages, bareView.chargedPages, bareView.rate, bareView.cost, bareView.refunded],
  ['Not recorded', 'Not finished', 'Nobody', 'Not recorded', 'Not reported', 'Not settled', 'Not recorded', 'Not recorded', 'Not set', 'Not set', 'Not recorded']);
check('and none of those words is a figure', [bareView.pages, bareView.rate, bareView.cost].some((word) => /\d/.test(word)), false);

const failedView = ledgerView({ ...read.rows[0], status: 'failed', failureReason: 'receiver_call_dropped', refunded: true });
check('a failed fax says why, and that it was given back', [failedView.status, failedView.tone, failedView.failure, failedView.refunded], ['Failed', 'bad', 'receiver_call_dropped', 'Yes']);
check('a refund sent as an amount is printed as one', ledgerView({ ...read.rows[0], refunded: 0.014 }).refunded, '$0.014');
check('a fax on its way is in progress', [ledgerView({ ...read.rows[0], status: 'sending' }).status, ledgerView({ ...read.rows[0], status: 'sending' }).tone], ['In progress', 'wait']);
check('a status this page has not met is printed as it came', ledgerView({ ...read.rows[0], status: 'cancelled' }).status, 'Cancelled');
check('thousands are grouped', ledgerView({ ...read.rows[0], pages: 1200 }).pages, '1,200');

check('where in the range this page is', ledgerCountText(read), 'Faxes 26 to 26 of 61');
check('the first page', ledgerCountText({ ...read, page: 1, rows: Array(25).fill(read.rows[0]) }), 'Faxes 1 to 25 of 61');
check('one fax', ledgerCountText({ ...read, total: 1, page: 1 }), 'Fax 1 to 1 of 1');
check('none', ledgerCountText({ ...read, total: 0, rows: [] }), 'No faxes');
check('no total sent: only what is on the page is claimed', ledgerCountText({ ...read, total: null }), '1 fax on this page');

check('who may buy numbers sees the company', ledgerScopeText(seesWholeLedger(read, true)), 'Every fax line on this account.');
check('anybody else is told they see their own', ledgerScopeText(seesWholeLedger(read, false)), 'Your own fax lines only. Somebody who may buy numbers for the company sees every line.');
check('the server\'s word wins over the page\'s guess', [seesWholeLedger({ ...read, scope: 'own' }, true), seesWholeLedger({ ...read, scope: 'company' }, false)], [false, true]);

/* --- the file --- */

const BOM = '﻿';
const csv = ledgerCsv([read.rows[0]]);
check('the file starts with a byte-order mark', csv.charCodeAt(0), 0xfeff);
check('lines end CRLF, the last one too', csv.endsWith('\r\n') && csv.split('\r\n').length === 3, true);
const [head, line] = csv.slice(1).split('\r\n');
check('the head is the contract\'s field names', head, LEDGER_CSV_HEAD.join(','));
check('the head has every field of a row', LEDGER_CSV_HEAD.length, 17);
/* A phone number - a + and digits - is written as it is: it cannot call
   anything, and an apostrophe in front of it shows in the spreadsheet and
   breaks the file when it is imported again (lib/csv-download.ts). */
check('a row: phone numbers as they are, figures as figures',
  line,
  "fax-1,2026-10-02T14:05:09.000Z,2026-10-02T14:06:40.000Z,+12125550100,Ada Lovelace,u-1,outbound,+14155551000,delivered,,5,3,2,1,0.007,0.007,no");

const cellsOf = (row) => ledgerCsv([{ ...read.rows[0], ...row }]).slice(1).split('\r\n')[1];
check('a cell starting with = is made text', cellsOf({ userName: '=HYPERLINK("http://evil.example","x")' }).includes(`"'=HYPERLINK(""http://evil.example"",""x"")"`), true);
check('a cell starting with + is made text', cellsOf({ remoteNumber: '+1+cmd|\' /C calc\'!A0' }).includes("'+1+cmd|' /C calc'!A0"), true);
check('a cell starting with - is made text', cellsOf({ failureReason: '-2+3' }).includes(",'-2+3,"), true);
check('a cell starting with @ is made text', cellsOf({ userName: '@SUM(A1:A9)' }).includes(",'@SUM(A1:A9),"), true);
check('a tab or carriage return in front does not get a formula past', [cellsOf({ userName: '\t=1+1' }).includes("'\t=1+1"), cellsOf({ userName: '\r=1+1' }).includes(`"'\r=1+1"`)], [true, true]);
check('no cell of a hostile row begins with a formula character',
  ledgerCsv([{ ...read.rows[0], faxId: '=1', didNumber: '+1+1', userName: '@x', userUuid: '-u', remoteNumber: '=2', status: '+s', failureReason: '@f', direction: '-d' }])
    .slice(1).split('\r\n')[1].split(',').filter((cell) => /^"?[=+\-@]/.test(cell)),
  []);
check('a + followed by anything that is not a plain number is still made text', [cellsOf({ didNumber: '+1 (212) 555-0100' }).includes(",'+1 (212) 555-0100,"), cellsOf({ didNumber: '+1212555 0100x' }).includes(",'+1212555 0100x,")], [true, true]);
check('a figure that is negative stays a figure', cellsOf({ cost: -0.014 }).includes(',-0.014,'), true);
check('a comma or a quote is quoted', cellsOf({ userName: 'Lovelace, Ada "the first"' }).includes('"Lovelace, Ada ""the first"""'), true);
check('a line break stays inside its cell', cellsOf({ failureReason: 'line one\nline two' }).includes('"line one\nline two"'), true);
check('what was not sent is an empty cell', ledgerCsv([BARE]).slice(1).split('\r\n')[1], "fax-2,,,+12125550100,,,inbound,,received,,,,,,,,");
check('a refund as yes, no or an amount', [cellsOf({ refunded: true }).endsWith(',yes'), cellsOf({ refunded: 0.014 }).endsWith(',0.014'), cellsOf({ refunded: null }).endsWith(',')], [true, true, true]);
check('the file is named for its range', ledgerCsvFileName(FILTERS), 'fax-history_2026-10-01_2026-10-31.csv');
check('BOM constant', BOM.length, 1);

/* --- every page, for the file --- */

const makeRows = (count, offset = 0) => Array.from({ length: count }, (_, i) => ({ ...ROW, fax_id: `fax-${offset + i}` }));
const server = (all, { totalSaid } = {}) => {
  const asked = [];
  return {
    asked,
    fetchPage: async (body) => {
      asked.push(body);
      const start = (body.page - 1) * body.limit;
      return envelope({ from: body.from, to: body.to, total: totalSaid ?? all.length, page: body.page, limit: body.limit, rows: all.slice(start, start + body.limit) });
    },
  };
};

(async () => {
  let s = server(makeRows(450));
  let out = await collectLedger({ ...FILTERS, line: '+12125550100', status: 'failed' }, s.fetchPage);
  check('all 450 rows of three pages', [out.rows.length, out.truncated, s.asked.length], [450, false, 3]);
  check('asked 200 at a time, with the filters, from page 1', s.asked.map((b) => [b.page, b.limit, b.line, b.status]), [[1, 200, '+12125550100', 'failed'], [2, 200, '+12125550100', 'failed'], [3, 200, '+12125550100', 'failed']]);

  s = server(makeRows(400));
  out = await collectLedger(FILTERS, s.fetchPage);
  check('exactly two full pages stops at the total, without asking for an empty third', [out.rows.length, s.asked.length], [400, 2]);

  s = server([]);
  out = await collectLedger(FILTERS, s.fetchPage);
  check('an empty range is an empty file, asked for once', [out.rows.length, out.truncated, s.asked.length], [0, false, 1]);

  /* A server whose total is wrong cannot keep the browser asking for ever. */
  const endless = { asked: 0, fetchPage: async (body) => { endless.asked += 1; return envelope({ total: 999999, page: body.page, limit: body.limit, rows: makeRows(200, body.page * 1000) }); } };
  out = await collectLedger(FILTERS, endless.fetchPage, 4);
  check('it stops at the page limit and says it stopped short', [out.rows.length, out.truncated, endless.asked], [800, true, 4]);

  /* A fax arrives between two pages and pushes a row onto the next one. */
  const shifting = { fetchPage: async (body) => envelope({ total: 201, page: body.page, limit: body.limit, rows: body.page === 1 ? makeRows(200) : [{ ...ROW, fax_id: 'fax-199' }, { ...ROW, fax_id: 'fax-200' }] }) };
  out = await collectLedger(FILTERS, shifting.fetchPage);
  check('a row seen on two pages is in the file once', out.rows.length, 201);

  let threw = null;
  try {
    await collectLedger(FILTERS, async () => ({ data: { success: false } }));
  } catch (error) {
    threw = error.message;
  }
  check('an unreadable page makes no file rather than a short one', threw, 'The fax history could not be read.');

  console.log(`fax-ledger: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})();
