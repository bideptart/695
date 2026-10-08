/* Proves what is said about a fax line's monthly page allowance - on Billing,
 * in the composer before a fax is sent, and after it has gone.
 *
 * Every figure is the server's (POST /api/fax/usage, POST /api/fax/licence).
 * The cases that matter most are the ones where there is no figure: a line
 * with no allowance must say so in words and must never be drawn as "0 of 0"
 * or as a bar at nought, and a limit the server did not set must not be
 * applied from here.
 *
 * Rebuild the bundle before running:
 *   npx esbuild src/lib/fax-billing.ts --bundle --platform=node --format=cjs --outfile=tests/fax-billing.build.cjs
 */

const {
  ALLOWANCE_WARN_AT,
  allowanceState,
  readFaxUsage,
  usageLineFor,
  faxUsageRows,
  periodLabel,
  composerAllowance,
  sendAllowanceOf,
  faxSentAllowanceText,
  usageAfterSend,
  faxMoney,
  NO_ALLOWANCE_TEXT,
} = require('./fax-billing.build.cjs');

let passed = 0, failed = 0;
const check = (what, actual, expected) => {
  if (JSON.stringify(actual) === JSON.stringify(expected)) passed += 1;
  else { failed += 1; console.error(`FAIL ${what}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`); }
};

/* --- the allowance --- */
const a = allowanceState(250, 1000);
check('used, included, remaining', [a.used, a.included, a.remaining], [250, 1000, 750]);
check('a quarter used does not warn', a.shouldWarn, false);
check('the warning line is four fifths', ALLOWANCE_WARN_AT, 0.8);
check('just under four fifths does not warn', allowanceState(799, 1000).shouldWarn, false);
check('at four fifths it warns', allowanceState(800, 1000).shouldWarn, true);
/* The warning has to come BEFORE pages cost money, or it is just a bill. */
check('the warning comes while pages are still left', [allowanceState(801, 1000).shouldWarn, allowanceState(801, 1000).exhausted], [true, false]);
check('all used is exhausted', [allowanceState(1000, 1000).exhausted, allowanceState(1000, 1000).remaining], [true, 0]);
check('used cannot pass what is included', allowanceState(1200, 1000).used, 1000);
check('the server\'s remaining is the one used', allowanceState(100, 1000, 40).remaining, 40);
check('and a remaining of nought from the server is exhausted', allowanceState(100, 1000, 0).exhausted, true);
/* No allowance is not an allowance of nought. */
check('no allowance set: no state at all', allowanceState(10, null), null);
check('the catalogue\'s 0 is no allowance', allowanceState(10, 0), null);
check('a missing figure is no allowance', allowanceState(10, undefined), null);
check('usage not sent is none used, when there is an allowance', allowanceState(null, 500).remaining, 500);

/* --- reading POST /api/fax/usage --- */
const answer = (result) => ({ data: { success: true, data: { message: 'Success', result } } });
const USAGE = {
  period: '2026-10',
  included_pages: 1000,
  lines: [
    { did_number: '+16146359495', user_uuid: 'u-2', user_name: 'Grace Hopper', used: 250, remaining: 750, faxes: 12, pages: 250, charged_pages: 0, cost: 0 },
    { did_number: '+12125550100', user_uuid: 'u-1', user_name: 'Ada Lovelace', used: 850, remaining: 150, faxes: 40, pages: 850, charged_pages: 0, cost: 0 },
    { did_number: '+13105550144', user_uuid: 'u-3', user_name: 'Linus T', used: 1000, remaining: 0, faxes: 51, pages: 1040, charged_pages: 40, cost: 0.28 },
    { did_number: '+14155550199', user_uuid: null, user_name: null, used: 0, remaining: 1000, faxes: 0, pages: 0, charged_pages: 0, cost: 0 },
  ],
};
const usage = readFaxUsage(answer(USAGE));
check('the period and the allowance are read', [usage.period, usage.includedPages], ['2026-10', 1000]);
check('every line is read', usage.lines.length, 4);
check('a line, field for field', usage.lines[2], {
  didNumber: '+13105550144', userUuid: 'u-3', userName: 'Linus T', used: 1000, remaining: 0, faxes: 51, pages: 1040, chargedPages: 40, cost: 0.28,
});
check('no answer is no usage, not an empty one', readFaxUsage(undefined), null);
check('an answer with no lines is a real answer', readFaxUsage(answer({ period: '2026-10', included_pages: 1000, lines: [] })).lines, []);
check('a line with no number is dropped', readFaxUsage(answer({ ...USAGE, lines: [{ used: 3 }] })).lines, []);
check('a line is found by its digits', usageLineFor(usage, '1 (212) 555-0100').userName, 'Ada Lovelace');
check('an unknown line is not found', usageLineFor(usage, '+19995550000'), null);

check('a month reads as a month', periodLabel('2026-10'), 'October 2026');
check('anything else is "this month"', [periodLabel(''), periodLabel('2026-13'), periodLabel(null)], ['this month', 'this month', 'this month']);

/* --- the Billing section --- */
const rows = faxUsageRows(usage);
check('one row per line, in the server\'s order', rows.map((r) => r.didNumber), USAGE.lines.map((l) => l.did_number));
check('the person is named', rows[0].person, 'Grace Hopper');
check('pages used of pages included', rows[0].usedText, '250 of 1,000 included pages used');
check('the bar is the share used', rows[0].barPercent, 25);
check('below four fifths there is no warning', [rows[0].warning, rows[0].tone], [null, 'ok']);
check('nothing beyond the allowance is nothing said about it', rows[0].beyondText, null);
check('what was sent', rows[0].sentText, '12 faxes · 250 pages sent');

check('from four fifths there is a warning', rows[1].tone, 'warn');
check('saying how many are left before pages are charged', rows[1].warning, '150 pages left this month before pages are charged.');
check('the bar at 85', rows[1].barPercent, 85);

check('all used: the bar is full', [rows[2].barPercent, rows[2].tone], [100, 'full']);
check('and it says further pages are charged', rows[2].warning, 'All included pages are used. Further pages this month are charged per page.');
check('pages beyond the allowance, and what they cost', rows[2].beyondText, '40 pages beyond the allowance · $0.28');

check('a line nobody holds says so', [rows[3].person, rows[3].assigned], ['Nobody', false]);
check('none used is none used', rows[3].usedText, '0 of 1,000 included pages used');
check('one fax, one page', faxUsageRows(readFaxUsage(answer({ ...USAGE, lines: [{ ...USAGE.lines[0], faxes: 1, pages: 1 }] })))[0].sentText, '1 fax · 1 page sent');

/* No allowance set: words, no bar, no "0 of 0". */
const none = faxUsageRows(readFaxUsage(answer({ period: '2026-10', included_pages: null, lines: [
  { did_number: '+16146359495', user_uuid: 'u-2', user_name: 'Grace Hopper', used: 0, remaining: null, faxes: 3, pages: 9, charged_pages: 9, cost: 0.063 },
] })));
check('no allowance is said in words', none[0].usedText, NO_ALLOWANCE_TEXT);
check('the words carry no figure', /\d/.test(NO_ALLOWANCE_TEXT), false);
check('and there is no bar to read as "nothing used"', [none[0].barPercent, none[0].tone, none[0].warning], [null, 'none', null]);
check('its pages are charged, not "beyond" anything', none[0].beyondText, '9 pages charged · $0.063');
check('an allowance of 0 from the server is the same', faxUsageRows(readFaxUsage(answer({ ...USAGE, included_pages: 0 })))[0].usedText, NO_ALLOWANCE_TEXT);
check('no usage at all is no rows', faxUsageRows(null), []);

/* A cost the server did not send is said to be missing, never left off. */
check('charged pages with no cost do not read as free',
  faxUsageRows(readFaxUsage(answer({ ...USAGE, lines: [{ ...USAGE.lines[2], cost: null }] })))[0].beyondText,
  '40 pages beyond the allowance · cost not available yet');

/* --- money --- */
check('a fraction of a cent is kept', faxMoney(0.035), '$0.035');
check('whole cents print as cents', [faxMoney(0.28), faxMoney(2), faxMoney(10.5)], ['$0.28', '$2.00', '$10.50']);
check('four places at most', faxMoney(0.00704), '$0.007');
check('no figure is no figure', [faxMoney(null), faxMoney(undefined), faxMoney('')], [null, null, null]);

/* --- the composer --- */
const compose = (over) => composerAllowance({ usage, didNumber: '+12125550100', pages: null, maxPagesPerFax: 100, ...over });

check('before a document: what the line has left', compose({}),
  { lineText: '150 of 1,000 included pages left this month on this line.', faxText: null, refusal: null });
check('a fax inside the allowance', compose({ pages: 20 }).faxText, 'This fax is inside the allowance — nothing extra to pay.');
check('exactly what is left is still inside', compose({ pages: 150, maxPagesPerFax: null }).faxText, 'This fax is inside the allowance — nothing extra to pay.');
check('partly beyond: how many of its pages', compose({ pages: 160, maxPagesPerFax: null }).faxText, '10 of its 160 pages are beyond the allowance, charged per page.');
check('one page beyond is one page', compose({ pages: 151, maxPagesPerFax: null }).faxText, '1 of its 151 pages is beyond the allowance, charged per page.');
const spent = composerAllowance({ usage, didNumber: '+13105550144', pages: 5, maxPagesPerFax: 100 });
check('nothing left: said on the line', spent.lineText, 'No included pages left this month on this line (1,000 a month) — pages are charged per page.');
check('and every page of the fax is beyond it', spent.faxText, 'All 5 pages of this fax are beyond the allowance, charged per page.');

/* The page limit: refused in the composer, with the limit. */
const over = compose({ pages: 101 });
check('a document over the most one fax may carry is refused, with the limit', over.refusal,
  'This PDF has 101 pages. One fax can carry at most 100 pages, so this one cannot be sent. Split it and send it in parts.');
check('and nothing is said about what it would cost', over.faxText, null);
check('exactly the limit is allowed', compose({ pages: 100 }).refusal, null);
/* No limit from the server is no limit here. The portal holds none of its own. */
check('no limit set: nothing is refused', compose({ pages: 5000, maxPagesPerFax: null }).refusal, null);
check('nor for a limit of 0 or rubbish', [compose({ pages: 50, maxPagesPerFax: 0 }).refusal, compose({ pages: 50, maxPagesPerFax: undefined }).refusal], [null, null]);
check('the limit applies even when usage could not be read',
  composerAllowance({ usage: null, didNumber: '+12125550100', pages: 101, maxPagesPerFax: 100 }).refusal !== null, true);

/* A cover page is a page (docs/FAX-ROUND-3.md, D): `pages` is the document's
   and one more. It comes out of the allowance like any other, and it counts
   towards the limit - where the refusal says it is the cover that did it. */
check('a 100-page PDF with a cover page is over a limit of 100', compose({ pages: 101, withCover: true }).refusal,
  'With its cover page this fax has 101 pages. One fax can carry at most 100 pages, so this one cannot be sent. Send it without the cover page, or split it and send it in parts.');
check('a 99-page PDF with a cover page is exactly the limit', compose({ pages: 100, withCover: true }).refusal, null);
check('the cover page is counted in what the fax takes from the allowance',
  [compose({ pages: 150, maxPagesPerFax: null, withCover: true }).faxText, compose({ pages: 151, maxPagesPerFax: null, withCover: true }).faxText],
  ['This fax is inside the allowance — nothing extra to pay.', '1 of its 151 pages is beyond the allowance, charged per page.']);

/* What is not known is not said. */
check('no usage answer: nothing claimed about the allowance',
  composerAllowance({ usage: null, didNumber: '+12125550100', pages: 3, maxPagesPerFax: null }), { lineText: null, faxText: null, refusal: null });
check('a line the answer does not have: nothing claimed',
  composerAllowance({ usage, didNumber: '+19995550000', pages: 3, maxPagesPerFax: null }), { lineText: null, faxText: null, refusal: null });
check('pages that could not be counted: the line is said, the fax is not', compose({ pages: null }).faxText, null);

const noAllowance = readFaxUsage(answer({ period: '2026-10', included_pages: null, lines: [{ did_number: '+12125550100', used: 0, remaining: null }] }));
check('no allowance: said in words on the line',
  composerAllowance({ usage: noAllowance, didNumber: '+12125550100', pages: null, maxPagesPerFax: null }).lineText,
  'No page allowance is set for this line — every page is charged per page.');
check('and every page of the fax is charged',
  composerAllowance({ usage: noAllowance, didNumber: '+12125550100', pages: 4, maxPagesPerFax: null }).faxText,
  'All 4 pages of this fax are charged per page.');

/* --- after a send: fax_details is the truth --- */
const sendAnswer = (details) => ({ data: { success: true, data: { fax_details: details } } });
const sent = sendAllowanceOf(sendAnswer({ fax_rate: 0.007, page_count: 160, included_pages_used: 150, charged_pages: 10, allowance_remaining: 0 }));
check('what the send did to the allowance', sent, { includedPagesUsed: 150, chargedPages: 10, allowanceRemaining: 0 });
check('an answer without those fields is none of that', sendAllowanceOf(sendAnswer({ fax_rate: 0.007, page_count: 3 })), null);
check('no answer is none of that', sendAllowanceOf(undefined), null);

check('partly charged', faxSentAllowanceText(sent),
  'Fax sent. 150 pages came from the allowance and 10 pages were charged per page. No included pages are left on this line this month.');
check('wholly inside', faxSentAllowanceText({ includedPagesUsed: 3, chargedPages: 0, allowanceRemaining: 147 }),
  'Fax sent. 3 pages came from the allowance — nothing was charged. 147 pages left on this line this month.');
check('wholly charged', faxSentAllowanceText({ includedPagesUsed: 0, chargedPages: 1, allowanceRemaining: null }),
  'Fax sent. 1 page was charged per page.');
check('nothing to say when the server said nothing', [faxSentAllowanceText(null), faxSentAllowanceText({ includedPagesUsed: 0, chargedPages: 0, allowanceRemaining: 5 })], [null, null]);

const after = usageAfterSend(usage, '+12125550100', sent);
const line = usageLineFor(after, '+12125550100');
check('the line\'s remaining becomes what the server said', line.remaining, 0);
check('the pages it took are added on', line.used, 1000);
check('and the pages it charged', line.chargedPages, 10);
check('other lines are untouched', usageLineFor(after, '+16146359495'), usageLineFor(usage, '+16146359495'));
check('the answer held before is not changed in place', usageLineFor(usage, '+12125550100').remaining, 150);
check('so the composer is right at once', composerAllowance({ usage: after, didNumber: '+12125550100', pages: null, maxPagesPerFax: null }).lineText,
  'No included pages left this month on this line (1,000 a month) — pages are charged per page.');
check('nothing held, nothing made up', usageAfterSend(null, '+12125550100', sent), null);
check('nothing sent back, nothing changed', usageAfterSend(usage, '+12125550100', null), usage);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
