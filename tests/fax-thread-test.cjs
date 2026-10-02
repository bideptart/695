/* Proves the words and request bodies of a fax conversation.
 *
 * Four rules from docs/FAX-V2-CONTRACT.md, each one a place where the screen
 * and the server have to mean the same thing:
 *
 *   section 4 - a filter sends the agreed field, and never marks faxes read
 *   section 2 - the bill shown is the settled one, and a short fax says so
 *   section 5 - "Send again" re-sends that fax's own details with a new key
 *   section 3 - a new fax is announced once, and old ones are not announced
 *
 * Run by `npm run test:core`, which compiles the source fresh. To run it alone:
 *   npx esbuild src/lib/fax-thread.ts --bundle --platform=node --format=cjs --outfile=tests/fax-thread.build.cjs
 *   node tests/fax-thread-test.cjs
 */

const {
  FAX_FILTERS,
  faxListBody,
  emptyFaxFilterText,
  faxPagesText,
  faxCostText,
  canSendFaxAgain,
  sendAgainQuestion,
  sendAgainPages,
  sendAgainBody,
  faxUnreadOf,
  faxUnreadTotalOf,
  seeFaxUnread,
  newFaxSince,
  newFaxText,
} = require('./fax-thread.build.cjs');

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

const THREAD = '12125550100_14155551000';

/* --- filters --- */

check('the four choices, in order', FAX_FILTERS.map((f) => f.label), ['All', 'Sent', 'Received', 'Failed']);
check('All sends the body it always sent, and no peek', faxListBody(THREAD, 'all'), {
  search: '', page: 1, limit: 25, filters: { faxMessageId: THREAD },
});
check('no filter given is All', faxListBody(THREAD), faxListBody(THREAD, 'all'));
check('Sent is direction outbound, and peeks', faxListBody(THREAD, 'sent'), {
  search: '', page: 1, limit: 25, filters: { faxMessageId: THREAD, direction: 'outbound' }, peek: true,
});
check('Received is direction inbound, and peeks', faxListBody(THREAD, 'received'), {
  search: '', page: 1, limit: 25, filters: { faxMessageId: THREAD, direction: 'inbound' }, peek: true,
});
check('Failed is status failed, and peeks', faxListBody(THREAD, 'failed'), {
  search: '', page: 1, limit: 25, filters: { faxMessageId: THREAD, status: 'failed' }, peek: true,
});
check('every filter asks for page 1', FAX_FILTERS.every((f) => faxListBody(THREAD, f.value).page === 1), true);
check('an empty Failed view says what is empty', emptyFaxFilterText('failed'), 'No failed faxes in this conversation.');

/* --- pages --- */

const sent = (over = {}) => ({ direction: 'outbound', status: 'delivered', pageCount: 5, faxCost: 0.035, ...over });

check('before the carrier has spoken: what was asked for', faxPagesText(sent({ status: 'sending' })), '5 pages');
check('carrier agrees: just the count', faxPagesText(sent({ carrierPageCount: 5, settledPages: 5 })), '5 pages');
check('one page is singular', faxPagesText(sent({ pageCount: 1 })), '1 page');
check('fewer went than were asked for', faxPagesText(sent({ carrierPageCount: 3, settledPages: 3 })), '3 pages sent of 5');
check('one of five', faxPagesText(sent({ carrierPageCount: 1, settledPages: 1 })), '1 page sent of 5');
check('more went than were counted', faxPagesText(sent({ pageCount: 1, carrierPageCount: 7, settledPages: 7 })), '7 pages sent, 1 expected');
check('settled pages alone are enough to say it', faxPagesText(sent({ settledPages: 3 })), '3 pages sent of 5');
check('a failed fax is described by its document', faxPagesText(sent({ status: 'failed', carrierPageCount: 2, settledPages: 0 })), '5 pages');
check('a received fax shows its pages', faxPagesText({ direction: 'inbound', status: 'received', pageCount: 4, carrierPageCount: 4 }), '4 pages');
check('no count at all', faxPagesText({ direction: 'inbound', status: 'receiving', pageCount: 0 }), 'PDF document');
check('no count asked for, but the carrier has one', faxPagesText(sent({ pageCount: 0, carrierPageCount: 3 })), '3 pages');

/* --- cost --- */

check('unsettled: what was taken when it was sent', faxCostText(sent()), '$0.035');
check('settled wins over the first charge', faxCostText(sent({ settledCost: 0.021 })), '$0.021');
check('settled at more than the first charge', faxCostText(sent({ faxCost: 0.007, settledCost: 0.049 })), '$0.049');
check('trailing zeros are dropped, nothing else', faxCostText(sent({ settledCost: 0.1 })), '$0.1');
check('a failed fax settled at nothing was not charged', faxCostText(sent({ status: 'failed', settledCost: 0 })), 'Not charged');
check('a settled cost sent as text is still read', faxCostText(sent({ settledCost: '0.0210' })), '$0.021');
check('a received fax has no cost to show', faxCostText({ direction: 'inbound', faxCost: null }), null);
check('a received fax settled at 0 still shows nothing', faxCostText({ direction: 'inbound', faxCost: null, settledCost: 0 }), null);
check('settledCost null falls back to faxCost', faxCostText(sent({ settledCost: null })), '$0.035');
check('faxCost 0 with nothing settled prints as before', faxCostText(sent({ faxCost: 0 })), '$0');

/* --- send again --- */

const failedFax = {
  direction: 'outbound', status: 'failed', from: '+12125550100', to: '+14155551000',
  mediaUrl: 'https://api.example.invalid/api/media/direct/c/fax/original.pdf',
  storedMediaUrl: 'https://api.example.invalid/api/media/direct/c/fax/stored.pdf',
  pageCount: 5, fileName: 'contract.pdf', faxId: 'fax-old',
};

check('a failed fax we sent can be sent again', canSendFaxAgain(failedFax), true);
check('a delivered one cannot', canSendFaxAgain({ ...failedFax, status: 'delivered' }), false);
check('one still sending cannot', canSendFaxAgain({ ...failedFax, status: 'sending' }), false);
check('a failed fax we RECEIVED cannot', canSendFaxAgain({ ...failedFax, direction: 'inbound' }), false);
check('nor one with no document left', canSendFaxAgain({ ...failedFax, mediaUrl: '', storedMediaUrl: '' }), false);

check('the question names the number and the pages', sendAgainQuestion(failedFax), 'Send this fax to +14155551000 again? 5 pages will be charged.');
check('one page is singular', sendAgainQuestion({ ...failedFax, pageCount: 1 }), 'Send this fax to +14155551000 again? 1 page will be charged.');
/* A line may include pages each month, and a fax inside them costs nothing -
   so when the screen knows where the line stands, the question says that
   instead of promising a charge. */
check('with the allowance known, the question says what it means for this fax',
  sendAgainQuestion(failedFax, 'This fax is inside the allowance — nothing extra to pay.'),
  'Send this fax to +14155551000 again? It has 5 pages. This fax is inside the allowance — nothing extra to pay.');
check('and no longer says the pages will be charged', /will be charged/.test(sendAgainQuestion(failedFax, 'This fax is inside the allowance — nothing extra to pay.')), false);
check('with nothing known it is the agreed sentence', [sendAgainQuestion(failedFax, null), sendAgainQuestion(failedFax, '  ')],
  ['Send this fax to +14155551000 again? 5 pages will be charged.', 'Send this fax to +14155551000 again? 5 pages will be charged.']);
check('the pages it asks for', [sendAgainPages(failedFax), sendAgainPages({ ...failedFax, pageCount: null })], [5, 1]);

check('the body is the fax\'s own, with the stored copy and the new key', sendAgainBody(failedFax, 'a-brand-new-key-0001'), {
  from: '+12125550100',
  to: '+14155551000',
  mediaUrl: 'https://api.example.invalid/api/media/direct/c/fax/stored.pdf',
  pageCount: 5,
  fileName: 'contract.pdf',
  idempotency_key: 'a-brand-new-key-0001',
});
check('with no stored copy the original link is used', sendAgainBody({ ...failedFax, storedMediaUrl: null }, 'k').mediaUrl, failedFax.mediaUrl);
/* The server refuses a page count below 1, and the question says "1 page". */
check('a fax with no page count is sent as one page', sendAgainBody({ ...failedFax, pageCount: 0 }, 'k').pageCount, 1);

/* --- unread --- */

const LINE = '+12125550100';
const row = (them, unread, hour = 12) => ({
  faxMessageId: `12125550100_${them.slice(1)}`,
  from: LINE,
  to: them,
  metaData: { unread, timestamp: `2026-09-30T${String(hour).padStart(2, '0')}:00:00.000Z` },
});

check('a row with no count has none unread', faxUnreadOf({ metaData: {} }), 0);
check('a row\'s count is read', faxUnreadOf(row('+14155551000', 2)), 2);
check('nonsense is none', faxUnreadOf({ metaData: { unread: 'lots' } }), 0);
check('the server\'s total wins', faxUnreadTotalOf({ unreadTotal: 9 }, [row('+14155551000', 2)]), 9);
check('a total of 0 is a total', faxUnreadTotalOf({ unreadTotal: 0 }, [row('+14155551000', 2)]), 0);
check('with no total, the rows are added up', faxUnreadTotalOf({}, [row('+14155551000', 2), row('+14155551001', 1)]), 3);

{
  const quiet = [row('+14155551000', 0), row('+14155551001', 2)];
  const before = seeFaxUnread(LINE, quiet, 2);

  check('the first answer announces nothing', newFaxSince(null, before, quiet), null);
  check('the same counts again announce nothing', newFaxSince(before, seeFaxUnread(LINE, quiet, 2), quiet), null);

  const arrived = [row('+14155551000', 1, 13), row('+14155551001', 2)];
  check('a count that rose names who it is from', newFaxSince(before, seeFaxUnread(LINE, arrived, 3), arrived), { from: '+14155551000', conversation: arrived[0].faxMessageId });

  const opened = [row('+14155551000', 0), row('+14155551001', 0)];
  check('opening a conversation, which lowers the total, announces nothing', newFaxSince(before, seeFaxUnread(LINE, opened, 0), opened), null);

  /* One conversation was read while a fax arrived in another, so the total did
     not rise. Nothing is announced; the badge on the row still shows it. */
  const swapped = [row('+14155551000', 2, 13), row('+14155551001', 0)];
  check('a total that did not rise announces nothing', newFaxSince(before, seeFaxUnread(LINE, swapped, 2), swapped), null);

  const both = [row('+14155551000', 1, 13), row('+14155551001', 3, 14)];
  check('two at once: the most recent is named', newFaxSince(before, seeFaxUnread(LINE, both, 4), both), { from: '+14155551001', conversation: both[1].faxMessageId });

  /* The total covers the whole line; the rise can be in a conversation that is
     not among the rows on this page. */
  check('a rise outside these rows is announced without a number', newFaxSince(before, seeFaxUnread(LINE, quiet, 3), quiet), { from: '', conversation: '' });

  const otherLine = [row('+14155551000', 5)];
  check('switching fax line is not a new fax', newFaxSince(before, seeFaxUnread('+13105550144', otherLine, 5), otherLine), null);

  /* A conversation is stored with our number as `from`; if a row ever arrives
     the other way round the other party is still the one named. */
  const reversed = [{ ...row('+14155551000', 1, 13), from: '+14155551000', to: LINE }, row('+14155551001', 2)];
  check('the other party is named whichever way round the row is', newFaxSince(before, seeFaxUnread(LINE, reversed, 3), reversed), { from: '+14155551000', conversation: reversed[0].faxMessageId });
}

check('the announcement', newFaxText('+14155551000'), 'New fax from +14155551000');
check('the announcement with no number', newFaxText(''), 'New fax received');

console.log(`fax-thread: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
