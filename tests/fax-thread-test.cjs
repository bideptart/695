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
  faxStatusWord,
  faxIsInFlight,
  anyFaxInFlight,
  faxFailure,
  faxWasNotCharged,
  faxDocumentName,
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

/* --- how a fax stands, in words --- */

check('the row and the bubble say it as a word', [faxStatusWord('delivered'), faxStatusWord('received'), faxStatusWord('failed')], ['Delivered', 'Received', 'Failed']);
check('a fax we are sending is "Sending…" at every step', ['queued', 'processing', 'sending', 'pending'].map((status) => faxStatusWord(status, 'outbound')), ['Sending…', 'Sending…', 'Sending…', 'Sending…']);
check('one that is arriving is "Receiving…"', [faxStatusWord('receiving'), faxStatusWord('queued', 'inbound')], ['Receiving…', 'Receiving…']);
check('whatever case it was stored in', [faxStatusWord('FAILED'), faxStatusWord(' Delivered ')], ['Failed', 'Delivered']);
check('a status this page has not met is printed as words, not hidden', faxStatusWord('media_rejected'), 'Media rejected');
check('no status at all is a fax on its way', faxStatusWord(undefined), 'Sending…');

check('a fax is on its way until it is delivered, received or failed', ['queued', 'processing', 'sending', 'receiving', 'pending'].map((status) => faxIsInFlight({ status })), [true, true, true, true, true]);
check('a finished fax is not', ['delivered', 'received', 'failed'].map((status) => faxIsInFlight({ status })), [false, false, false]);
/* Or a conversation holding one would be asked for every five seconds for ever. */
check('nor is one with a status this page does not know, or none', [faxIsInFlight({ status: 'cancelled' }), faxIsInFlight({}), faxIsInFlight(null)], [false, false, false]);
check('a conversation is worth asking for again while one fax in it is under way', anyFaxInFlight([{ status: 'delivered' }, { status: 'sending' }]), true);
check('and not once every fax in it is finished', [anyFaxInFlight([{ status: 'delivered' }, { status: 'failed' }]), anyFaxInFlight([]), anyFaxInFlight(undefined)], [false, false, false]);

/* --- why a fax failed --- */

const failedWith = (failureReason, extra = {}) => ({ direction: 'outbound', status: 'failed', failureReason, ...extra });
const NOT_CHARGED = { settledCost: 0 };

/* The fax that was sent on the live site on 2 Oct 2026. */
const signalling = faxFailure(failedWith('fax_signaling_error', { ...NOT_CHARGED, failureDetail: 'fs_fax_diconnected_after_permitted_retries' }));
check('a signalling error: what happened, that nothing was charged, and what to do', signalling.sentence,
  'The other fax machine answered, but the two could not complete the connection. This is usually temporary. Nothing was charged - try Send again.');
check('the carrier\'s code is kept for the small print, with its own reason after it', signalling.smallPrint,
  'Carrier code: fax_signaling_error · fs_fax_diconnected_after_permitted_retries');
check('the internal reason is in the small print and nowhere else', signalling.sentence.includes('fs_fax'), false);
check('trying again is sensible', signalling.retry, true);

/* "Nothing was charged" is the fax's own figures speaking, or it is not said. */
check('with no settled figure nothing is said about the charge', faxFailure(failedWith('fax_signaling_error')).sentence,
  'The other fax machine answered, but the two could not complete the connection. This is usually temporary. Try Send again.');
check('nor when something was charged', faxFailure(failedWith('user_busy', { settledCost: 0.007 })).sentence.includes('Nothing was charged'), false);
check('a settled cost of 0 sent as text counts', faxWasNotCharged(failedWith('user_busy', { settledCost: '0' })), true);
check('a figure not sent is not 0', [faxWasNotCharged(failedWith('user_busy', { settledCost: null })), faxWasNotCharged(failedWith('user_busy', { settledCost: '' })), faxWasNotCharged(failedWith('user_busy'))], [false, false, false]);

/* Every reason the carrier sends has a sentence of its own kind. */
const said = (reason) => faxFailure(failedWith(reason, NOT_CHARGED));
const sameAs = (reasons) => new Set(reasons.map((reason) => said(reason).sentence)).size === 1;
check('not a fax machine', [said('fax_initial_communication_timeout').sentence, sameAs(['fax_initial_communication_timeout', 'receiver_incompatible_destination'])],
  ['The number answered, but it is not a fax machine. Nothing was charged - check the number: Send again will not help unless a fax machine answers it.', true]);
check('and trying again is not sensible', said('receiver_incompatible_destination').retry, false);
check('busy', said('user_busy').sentence, 'The other fax line was busy. Nothing was charged - try Send again in a few minutes.');
check('no answer', [said('receiver_no_answer').sentence, sameAs(['receiver_no_answer', 'receiver_no_response'])],
  ['Nobody answered at the other end. Nothing was charged - check that their fax machine is switched on, then try Send again.', true]);
check('cut off', [said('receiver_call_dropped').sentence, sameAs(['receiver_call_dropped', 'sender_call_dropped', 'receiver_communication_error'])],
  ['The call was cut off before the fax had gone through. Nothing was charged - try Send again.', true]);
check('declined', said('receiver_decline').sentence, 'The other end refused the call. Nothing was charged - check the number with the person you are faxing, then try Send again.');
check('no such number: check it, and Send again will not help', [said('receiver_unallocated_number').sentence, sameAs(['receiver_unallocated_number', 'destination_invalid', 'receiver_invalid_number_format']), said('destination_invalid').retry],
  ['This number does not exist. Nothing was charged - check it: Send again will not help.', true, false]);
check('a destination the account may not fax', [said('destination_not_in_countries_whitelist').sentence, sameAs(['destination_not_in_countries_whitelist', 'destination_not_in_service_plan']), said('destination_not_in_service_plan').retry],
  ['Faxes to this destination are not allowed on this account. Nothing was charged - contact your administrator.', true, false]);
check('too many at once', [said('connection_channel_limit_exceeded').sentence, sameAs(['connection_channel_limit_exceeded', 'user_channel_limit_exceeded', 'outbound_profile_channel_limit_exceeded'])],
  ['Too many faxes were going out at once. Nothing was charged - try Send again in a minute.', true]);
check('could not be reached', [said('service_unavailable').sentence, sameAs(['service_unavailable', 'destination_unreachable'])],
  ['The other end could not be reached just now. Nothing was charged - try Send again in a few minutes.', true]);
check('a problem on our side: support, with the code', [said('account_disabled').sentence, sameAs(['account_disabled', 'no_outbound_profile', 'outbound_profile_daily_spend_limit_exceeded']), said('no_outbound_profile').retry],
  ['This fax could not be sent because of a problem on our side. Nothing was charged - contact support and quote the code below.', true, false]);

/* What is not in the list still gets a sentence, and still shows its code. */
const unknown = faxFailure(failedWith('some_new_reason'));
check('a reason this page has not met: a plain sentence', unknown.sentence, 'The fax could not be sent. Try Send again; if it keeps failing, contact support and quote the code below.');
check('and its code', unknown.smallPrint, 'Carrier code: some_new_reason');
check('no reason given at all', [faxFailure(failedWith(null)).sentence, faxFailure(failedWith(null)).smallPrint],
  ['The fax could not be sent, and the carrier gave no reason. Try Send again; if it keeps failing, contact support.', null]);
check('the internal reason alone is still small print', faxFailure(failedWith('', { failureDetail: 'fs_no_route' })).smallPrint, 'Carrier code: fs_no_route');
check('a code written with spaces or capitals is the same code', faxFailure(failedWith('Fax Signaling Error')).smallPrint, 'Carrier code: fax_signaling_error');
check('every sentence ends as a sentence', ['fax_signaling_error', 'user_busy', 'receiver_decline', 'destination_invalid', 'account_disabled', 'x'].every((reason) => /[.]$/.test(said(reason).sentence)), true);
check('no sentence carries a carrier code in it', ['fax_signaling_error', 'user_busy', 'receiver_no_answer', 'destination_invalid', 'service_unavailable', 'account_disabled', 'x_y'].some((reason) => /_/.test(said(reason).sentence)), false);

check('a fax that did not fail has nothing to explain', [faxFailure({ direction: 'outbound', status: 'delivered' }), faxFailure({ direction: 'outbound', status: 'sending', failureReason: 'user_busy' })], [null, null]);
/* A fax somebody sent us that failed to arrive is not ours to send again. */
const inboundFailure = faxFailure({ direction: 'inbound', status: 'failed', failureReason: 'receiver_call_dropped' });
check('one we were receiving says to ask the sender, and never "Send again"', [inboundFailure.sentence, inboundFailure.retry, /Send again/.test(inboundFailure.sentence)],
  ['This fax did not arrive in full. Ask the sender to send it again.', false, false]);

/* --- the document's name --- */

const STORED = 'https://api.example.invalid/api/media/direct/c/fax/21281509-6f1c-4c1e-9d3a-7b0c5a1e2f33.pdf';
check('the name the server kept for the document is the one shown', faxDocumentName({ fileName: 'fax-test-page.pdf', storedMediaUrl: STORED }), 'fax-test-page.pdf');
check('with none kept, the name it was stored under', faxDocumentName({ storedMediaUrl: STORED }), '21281509-6f1c-4c1e-9d3a-7b0c5a1e2f33.pdf');
check('whatever follows the name in the address is not part of it', faxDocumentName({ storedMediaUrl: `${STORED}?X-Signature=abc&expires=1` }), '21281509-6f1c-4c1e-9d3a-7b0c5a1e2f33.pdf');
check('an encoded name is read back', faxDocumentName({ mediaUrl: 'https://x.invalid/fax/Signed%20contract.pdf' }), 'Signed contract.pdf');
check('nothing at all still has a name', faxDocumentName({}), 'Fax document.pdf');
check('a name is only ever text', faxDocumentName({ fileName: '<img src=x onerror=alert(1)>.pdf' }), '<img src=x onerror=alert(1)>.pdf');
/* Sending a failed fax again carries its own name, so the new fax is called the same. */
check('Send again keeps the document\'s name', sendAgainBody({ ...failedWith('user_busy'), from: '+12125550100', to: '+14155551000', storedMediaUrl: STORED, pageCount: 2, fileName: 'fax-test-page.pdf' }, 'k').fileName, 'fax-test-page.pdf');
check('and asks the carrier for no preview', ['storePreview', 'previewFormat'].filter((field) => field in sendAgainBody({ ...failedWith('user_busy'), from: '+1', to: '+2', storedMediaUrl: STORED }, 'k')), []);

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
