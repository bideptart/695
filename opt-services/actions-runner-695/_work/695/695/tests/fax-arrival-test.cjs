/* Proves a fax that has arrived is announced once, whichever way the page
 * hears of it.
 *
 * docs/FAX-ROUND-3.md, section B: the server now says so over the socket, and
 * the 30-second refresh of the conversation list stays as the fallback. So one
 * fax can be seen by the socket event, by its notification in the bell, and by
 * the conversation list's unread count going up - and "New fax from <number>"
 * is said for it once. The two ways of getting that wrong are both here:
 *
 *   saying it TWICE - the push and the refresh it sets off both speak;
 *   saying it NOT AT ALL - a second fax from the same sender is taken for the
 *   first one.
 *
 * Run by `npm run test:core`, which compiles the source fresh. To run it alone:
 *   npx esbuild src/lib/fax-arrival.ts --bundle --platform=node --format=cjs --outfile=tests/fax-arrival.build.cjs
 *   node tests/fax-arrival-test.cjs
 */

const {
  FAX_RECEIVED_EVENT,
  FAX_SAME_ARRIVAL_MS,
  FAX_NOTICE_FRESH_MS,
  readFaxPush,
  faxNoticesIn,
  noticeForPush,
  createFaxAnnouncer,
  newestFaxIdOf,
  senderText,
} = require('./fax-arrival.build.cjs');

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

const LINE = '+12125550100';
const THEM = '+14155551000';
const OTHER = '+13105550144';

/* --- the event --- */

check('the event is the notification type', FAX_RECEIVED_EVENT, 'fax_received');

const CONTRACT = { type: 'fax_received', did_number: LINE, from: THEM, fax_id: 'fax-1', pages: 3 };
const READ = { faxId: 'fax-1', line: LINE, from: THEM, pages: 3 };
check('the contract payload is read as it is written', readFaxPush(CONTRACT), READ);
check('the same fields one level down, under payload', readFaxPush({ payload: CONTRACT }), READ);
check('or under data', readFaxPush({ data: CONTRACT }), READ);
check('camel-case names are read too', readFaxPush({ didNumber: LINE, from: THEM, faxId: 'fax-1', pages: '3' }), READ);
check('an event with nothing in it still means a fax arrived', readFaxPush(undefined), { faxId: '', line: '', from: '', pages: null });
check('and so does an empty object', readFaxPush({}), { faxId: '', line: '', from: '', pages: null });
check('pages not sent is not 0 pages', readFaxPush({ from: THEM, fax_id: 'f' }).pages, null);
check('0 pages is 0 pages', readFaxPush({ from: THEM, fax_id: 'f', pages: 0 }).pages, 0);
check('a sender or a page count the carrier did not give is null in the payload, and is read as none', readFaxPush({ type: 'fax_received', did_number: LINE, from: null, fax_id: 'fax-1', pages: null }), { faxId: 'fax-1', line: LINE, from: '', pages: null });
check('another type of notification is not a fax', readFaxPush({ type: 'did_purchase', from: 'INTERNAL' }), null);
check('nor is one that names another type beside fax fields', readFaxPush({ type: 'sms', from: THEM, did_number: LINE }), null);

/* --- the notification list --- */

const NOW = Date.UTC(2026, 9, 2, 12, 0, 0);
const bell = (id, from, secondsAgo, extra = {}) => ({
  _id: id, type: 'fax_received', from, unread: true, time: new Date(NOW - secondsAgo * 1000).toISOString(), ...extra,
});
const LIST = [
  bell('n-old', OTHER, 3600),
  { _id: 'n-sms', type: 'sms', from: THEM, unread: true, time: new Date(NOW).toISOString() },
  bell('n-new', THEM, 2, { didNumber: LINE }),
  bell('n-read', THEM, 1, { unread: false }),
];
check('only unread fax notifications, newest first', faxNoticesIn(LIST).map((n) => n.id), ['n-new', 'n-old']);
check('with the sender and the line', faxNoticesIn(LIST)[0], { id: 'n-new', from: THEM, line: LINE, at: NOW - 2000 });
check('"INTERNAL" is not a sender', faxNoticesIn([bell('n', 'INTERNAL', 1)])[0].from, '');
check('a list that is not a list has none', faxNoticesIn(null), []);

check('the notification that was not there before the event is the one', noticeForPush(faxNoticesIn(LIST), new Set(['n-old']), NOW).id, 'n-new');
check('when all were there before, none is', noticeForPush(faxNoticesIn(LIST), new Set(['n-old', 'n-new']), NOW), null);
check('with no earlier list, a fresh one is taken', noticeForPush(faxNoticesIn(LIST), null, NOW).id, 'n-new');
check('and an old one is not - it is an earlier fax', noticeForPush(faxNoticesIn([bell('n-old', OTHER, 3600)]), null, NOW), null);
check('fresh means two minutes', FAX_NOTICE_FRESH_MS, 120000);

/* --- which fax a conversation's newest one is --- */

const received = (id, minute, extra = {}) => ({ faxId: id, direction: 'inbound', status: 'received', createdAt: new Date(NOW + minute * 60000).toISOString(), ...extra });
check('the newest received fax, whatever order the rows come in', newestFaxIdOf([received('f-1', 1), received('f-3', 3), received('f-2', 2)]), 'f-3');
check('newest first, as the server sends them', newestFaxIdOf([received('f-3', 3), received('f-2', 2)]), 'f-3');
check('a fax we sent is not the one that arrived', newestFaxIdOf([received('f-1', 1), received('f-9', 9, { direction: 'outbound' })]), 'f-1');
check('the contract\'s field names are read too', newestFaxIdOf([{ fax_id: 'f-7', created_at: new Date(NOW).toISOString() }]), 'f-7');
check('no rows, no id', [newestFaxIdOf([]), newestFaxIdOf(undefined), newestFaxIdOf([{ direction: 'inbound' }])], ['', '', '']);

/* --- saying it once --- */

/* By the fax's own id: the push carries it, and the refresh finds it on the fax. */
let announcer = createFaxAnnouncer();
check('a push is announced', announcer.report({ source: 'push', from: THEM, faxId: 'fax-1' }, NOW), `New fax from ${THEM}`);
check('the refresh it sets off finds the same fax and says nothing', announcer.report({ source: 'refresh', from: THEM, faxId: 'fax-1' }, NOW + 800), null);
check('the same event delivered again says nothing', announcer.report({ source: 'push', from: THEM, faxId: 'fax-1' }, NOW + 900), null);
check('a second fax from the same sender is announced', announcer.report({ source: 'push', from: THEM, faxId: 'fax-2' }, NOW + 5000), `New fax from ${THEM}`);
check('and its refresh says nothing', announcer.report({ source: 'refresh', from: THEM, faxId: 'fax-2' }, NOW + 5600), null);
check('a fax from somebody else is announced', announcer.report({ source: 'push', from: OTHER, faxId: 'fax-3' }, NOW + 6000), `New fax from ${OTHER}`);
check('long afterwards the same fax is still the same fax', announcer.report({ source: 'refresh', from: THEM, faxId: 'fax-1' }, NOW + 3600000), null);

announcer = createFaxAnnouncer();
check('the 30-second refresh sees it first, and is announced', announcer.report({ source: 'refresh', from: THEM, faxId: 'fax-1' }, NOW), `New fax from ${THEM}`);
check('the push that follows says nothing, however late it is', announcer.report({ source: 'push', from: THEM, faxId: 'fax-1' }, NOW + 5 * 60000), null);

/* The case a window alone gets wrong: the first fax came by push, the second
   only by the refresh (its push was lost), from the same sender, seconds apart. */
announcer = createFaxAnnouncer();
check('two faxes from one sender, seconds apart, seen by different routes: both are announced', [
  announcer.report({ source: 'push', from: THEM, faxId: 'fax-1' }, NOW),
  announcer.report({ source: 'refresh', from: THEM, faxId: 'fax-2' }, NOW + 4000),
], [`New fax from ${THEM}`, `New fax from ${THEM}`]);

/* A fax whose sender the carrier did not give: `from` is null in the push. */
announcer = createFaxAnnouncer();
check('a push with no sender is announced without a number', announcer.report({ source: 'push', from: null, faxId: 'fax-1' }, NOW), 'New fax received');
check('and the refresh, which knows the conversation, does not say it again', announcer.report({ source: 'refresh', from: THEM, faxId: 'fax-1' }, NOW + 700), null);

/* Where a route has no id to give, the sender and a short window stand in. */
announcer = createFaxAnnouncer();
check('a refresh that could not read the fax is matched by its sender', [
  announcer.report({ source: 'push', from: THEM, faxId: 'fax-1' }, NOW),
  announcer.report({ source: 'refresh', from: THEM }, NOW + 800),
], [`New fax from ${THEM}`, null]);
check('numbers are compared by their digits', [
  announcer.report({ source: 'push', from: OTHER, faxId: 'fax-3' }, NOW + 6000),
  announcer.report({ source: 'refresh', from: '1 (310) 555-0144' }, NOW + 6500),
], [`New fax from ${OTHER}`, null]);

announcer = createFaxAnnouncer();
check('a refresh with no id first, then the push for it', [
  announcer.report({ source: 'refresh', from: THEM }, NOW),
  announcer.report({ source: 'push', from: THEM, faxId: 'fax-1' }, NOW + 3000),
  announcer.report({ source: 'refresh', from: THEM, faxId: 'fax-1' }, NOW + 3500),
], [`New fax from ${THEM}`, null, null]);

announcer = createFaxAnnouncer();
check('with no socket and no ids every rise is announced', [
  announcer.report({ source: 'refresh', from: THEM }, NOW),
  announcer.report({ source: 'refresh', from: THEM }, NOW + 30000),
  announcer.report({ source: 'refresh', from: OTHER }, NOW + 60000),
], [`New fax from ${THEM}`, `New fax from ${THEM}`, `New fax from ${OTHER}`]);

announcer = createFaxAnnouncer();
check('after a minute a report with no id is a fax of its own', [
  announcer.report({ source: 'push', from: THEM, faxId: 'fax-1' }, NOW),
  announcer.report({ source: 'refresh', from: THEM }, NOW + FAX_SAME_ARRIVAL_MS),
], [`New fax from ${THEM}`, `New fax from ${THEM}`]);

/* An event that carried nothing at all: the sender is read from the bell. */
announcer = createFaxAnnouncer();
check('the bell names the sender of an empty event', announcer.report({ source: 'bell', from: THEM, noticeId: 'n-new' }, NOW), `New fax from ${THEM}`);
check('the refresh then says nothing', announcer.report({ source: 'refresh', from: THEM, faxId: 'fax-1' }, NOW + 500), null);
check('the same notification read back again says nothing', announcer.report({ source: 'bell', from: THEM, noticeId: 'n-new' }, NOW + 90000), null);

/* A rise in a conversation this page of the list does not hold has no sender. */
announcer = createFaxAnnouncer();
check('a rise with no sender is announced without one', announcer.report({ source: 'refresh', from: '' }, NOW), 'New fax received');
check('the push for it, which knows the sender, says nothing', announcer.report({ source: 'push', from: THEM, faxId: 'fax-1' }, NOW + 1000), null);
check('a push from somebody else in that minute is still announced', announcer.report({ source: 'push', from: OTHER, faxId: 'fax-2' }, NOW + 2000), `New fax from ${OTHER}`);

announcer = createFaxAnnouncer();
check('a sender that is not a number is announced without one', announcer.report({ source: 'push', from: 'an unknown number', faxId: 'fax-1' }, NOW), 'New fax received');

/* What is printed is a phone number and nothing else that came with it. */
check('a number is printed as it was written', [senderText('+1 (415) 555-1000'), senderText('  +14155551000 ')], ['+1 (415) 555-1000', '+14155551000']);
check('what follows the number is not printed', senderText('+14155551000<img src=x onerror=alert(1)>'), '+14155551000');
check('and something that does not start as a number is not printed at all', [senderText('<b>+14155551000</b>'), senderText('anonymous')], ['', '']);
check('and no more of it than a number has', senderText(`+1${'5'.repeat(200)}`).length, 24);
announcer = createFaxAnnouncer();
check('the announcement carries only the number', announcer.report({ source: 'push', from: '+14155551000 <b>Urgent: call this number</b>', faxId: 'fax-9' }, NOW), 'New fax from +14155551000');

console.log(`fax-arrival: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
