import assert from 'node:assert/strict';
import test from 'node:test';
import { conferenceRoster, e164Digits, isExtensionNumber, isOutsideNumber, phoneBookNameFor, rosterInitials, sameNumber } from './conference-roster';

/* The owner's 20 Oct 2026 conference, as the call manager sent it: the agent
   (ext 1000), an outside caller, and an on-net caller from another company
   whose own ext is also 1000 and whose company calls them "sushil yadav". */
const AGENT = { uniqueId: 'a', name: 'hamza user', number: '1000', is_owner: true, joined: '2026-10-20T10:00:00Z' };
const OUTSIDE = { uniqueId: 'b', name: 'Unknown Contact', number: '919004583988', is_owner: false };
const ONNET = { uniqueId: 'c', name: 'sushil yadav', number: '1000', is_owner: true };
const COLLEAGUE = { uniqueId: 'd', name: 'Asha Rao', number: '2001', is_owner: false };

const directory: Record<string, string> = { '1000': 'hamza user', '2001': 'Asha Rao' };
const ctx = {
  myIdentifiers: ['1000', 'hamza1000'],
  myName: 'hamza user',
  directoryName: (ext: string) => directory[ext] || '',
  phoneBook: [{ name: 'USA Number', phones: ['+12135103420'] }],
};

test('number kinds', () => {
  assert.equal(isExtensionNumber('1000'), true);
  assert.equal(isExtensionNumber('sip:1000@d.example'), true);
  assert.equal(isExtensionNumber('+12135103420'), false);
  assert.equal(isOutsideNumber('+1 (213) 510-3420'), true);
  assert.equal(isOutsideNumber('1000'), false);
  assert.equal(isOutsideNumber('e4pl6y6b0g'), false);
});

test('one You; another company’s ext 1000 is a customer, never a colleague', () => {
  const rows = conferenceRoster([ONNET, AGENT, OUTSIDE], ctx);
  assert.deepEqual(rows.map((r) => r.role), ['Customer', 'You', 'Customer']);
  const onnet = rows[0];
  /* Neither their extension nor their company's user name is printed. */
  assert.equal(onnet.number, '');
  assert.equal(onnet.fallbackName, '');
  assert.equal(rows[2].number, '+919004583988');
});

test('a colleague of this company is a colleague; a different name on our ext is not', () => {
  const rows = conferenceRoster([AGENT, OUTSIDE, COLLEAGUE], ctx);
  assert.deepEqual(rows.map((r) => r.role), ['You', 'Customer', 'Colleague']);
  assert.equal(rows[2].number, '2001');
  assert.equal(rows[2].fallbackName, 'Asha Rao');
  const impostor = conferenceRoster([AGENT, { uniqueId: 'e', name: 'Somebody Else', number: '2001' }], ctx);
  assert.equal(impostor[1].role, 'Customer');
  assert.equal(impostor[1].number, '');
  /* No switch name at all: the directory decides. */
  assert.equal(conferenceRoster([AGENT, { uniqueId: 'f', name: 'Unknown Contact', number: '2001' }], ctx)[1].role, 'Colleague');
});

test('the on-net caller takes the number and phone-book name of the call they were', () => {
  const calls = [
    { id: 'S-out', legIds: ['b'], number: '+919004583988' },
    { id: 'S-onnet', legIds: [], number: '+12135103420' },
  ];
  const rows = conferenceRoster([AGENT, OUTSIDE, ONNET], { ...ctx, calls });
  assert.equal(rows[1].callId, 'S-out');
  /* not matched by leg or number; the one spare call is theirs */
  assert.equal(rows[2].callId, 'S-onnet');
  assert.equal(rows[2].number, '+12135103420');
  assert.equal(rows[2].fallbackName, 'USA Number');
});

test('a browser call to an outside number keeps its member a customer even on a directory ext', () => {
  const rows = conferenceRoster([AGENT, { uniqueId: 'g', name: '', number: '2001' }], {
    ...ctx,
    calls: [{ id: 'S', legIds: ['g'], number: '+12135103420' }],
  });
  assert.equal(rows[1].role, 'Customer');
  assert.equal(rows[1].number, '+12135103420');
});

test('two members on my ext: the owner wins when the names do not tell', () => {
  const rows = conferenceRoster(
    [{ uniqueId: 'x', name: '', number: '1000', is_owner: false }, { uniqueId: 'y', name: '', number: '1000', is_owner: true }],
    { ...ctx, myName: '' },
  );
  assert.deepEqual(rows.map((r) => r.role), ['Customer', 'You']);
});

test('members who left are not listed; initials', () => {
  assert.equal(conferenceRoster([AGENT, { ...OUTSIDE, left: '2026-10-20T10:01:00Z' }], ctx).length, 1);
  assert.equal(rosterInitials('Priya Nair'), 'PN');
  assert.equal(rosterInitials('Unknown caller'), '?');
  assert.equal(rosterInitials(''), '?');
});

test('E.164 compare: equal numbers only, never a shared tail', () => {
  assert.equal(e164Digits('+91 90045 83988'), '919004583988');
  assert.equal(e164Digits('919004583988'), '919004583988');
  assert.equal(e164Digits('0091 9004583988'), '919004583988');
  assert.equal(e164Digits('2135103420'), '12135103420');
  assert.equal(e164Digits('1000'), '');
  assert.equal(sameNumber('919004583988', '+919004583988'), true);
  assert.equal(sameNumber('+12135103420', '(213) 510-3420'), true);
  /* the same last ten digits with another country code, or none */
  assert.equal(sameNumber('+919004583988', '9004583988'), false);
  assert.equal(sameNumber('+919004583988', '+19004583988'), false);
  assert.equal(sameNumber('+919004583988', '04583988'), false);
});

test('a phone-book name needs the full number; two names for one number name nobody', () => {
  const book = [
    { name: 'Umar Ansari', phones: ['9004583988'] },
    { name: 'Tail Match', phones: ['+19004583988'] },
    { name: 'Part', phones: ['4583988'] },
  ];
  assert.equal(phoneBookNameFor(book, '+919004583988'), '');
  assert.equal(phoneBookNameFor([...book, { name: 'Priya Nair', phones: ['+91 90045-83988'] }], '919004583988'), 'Priya Nair');
  assert.equal(
    phoneBookNameFor([{ name: 'A', phones: ['+919004583988'] }, { name: 'B', phones: ['919004583988'] }], '+919004583988'),
    '',
  );
});

/* The owner's screen of 20 Oct 2026 12:09 UTC: the outside caller's member
   is named by its own number (no caller-ID name), the USA Number caller's
   pre-merge call is already in wrap-up (not part of the conference), and a
   saved contact shares the outside caller's last ten digits only. */
test("owner's 12:09 conference: no borrowed name, both numbers shown", () => {
  const out = { uniqueId: 'm-out', name: '919004583988', number: '919004583988', is_owner: false };
  const onnet = { uniqueId: 'm-onnet', name: '1000', number: '1000', is_owner: true };
  const rows = conferenceRoster([out, AGENT, onnet], {
    ...ctx,
    phoneBook: [
      { name: 'Umar Ansari', phones: ['9004583988'] },
      { name: 'USA Number', phones: ['+12135103420'] },
    ],
    calls: [{ id: 'U1', legIds: [], number: '+919004583988' }],
    recentCalls: [
      { id: 'L1', legIds: [], number: '+12135103420' },
      { id: 'OLD', legIds: [], number: '+919004583988' },
    ],
  });
  assert.deepEqual(rows.map((r) => r.role), ['Customer', 'You', 'Customer']);
  assert.equal(rows[0].callId, 'U1');
  assert.equal(rows[0].number, '+919004583988');
  assert.equal(rows[0].fallbackName, '', 'no partial phone-book match, and the member name is only the number');
  assert.equal(rows[2].callId, 'L1');
  assert.equal(rows[2].number, '+12135103420');
  assert.equal(rows[2].fallbackName, 'USA Number');
});

test('an ended call is matched by its leg id first; with two loose customers no guess is made', () => {
  const a = { uniqueId: 'x1', name: '', number: '1000', is_owner: true };
  const b = { uniqueId: 'x2', name: '', number: '1001', is_owner: false };
  const rows = conferenceRoster([AGENT, a, b], {
    ...ctx,
    recentCalls: [
      { id: 'R1', legIds: [], number: '+12135103420' },
      { id: 'R2', legIds: ['x2'], number: '+447700900123' },
    ],
  });
  assert.equal(rows[2].number, '+447700900123');
  assert.equal(rows[1].number, '+12135103420');
  const two = conferenceRoster([AGENT, a, { ...b, uniqueId: 'x3' }], { ...ctx, recentCalls: [{ id: 'R1', legIds: [], number: '+12135103420' }] });
  assert.equal(two[1].number, '');
  assert.equal(two[2].number, '');
});

/* 20 Oct 2026 12:49 UTC, agent Neel (ext 8706): his colleague on ext 1000
   and an on-net caller from another company also on ext 1000, both sent by
   the switch as name '1000'. The colleague is the one Neel's live call
   holds; the other is the customer whose pre-merge call is now in wrap-up. */
test('two members on one ext: the one our call holds is the colleague, the other the customer', () => {
  const NEEL = { uniqueId: 'n', name: 'Neel Sahani', number: '8706', is_owner: true, joined: 1 };
  const HAMZA = { uniqueId: 'h', name: '1000', number: '1000', is_owner: false, joined: 2 };
  const USA = { uniqueId: 'u', name: '1000', number: '1000', is_owner: false, joined: 3 };
  const rows = conferenceRoster([USA, NEEL, HAMZA], {
    myIdentifiers: ['8706'],
    myName: 'Neel Sahani',
    directoryName: (ext: string) => directory[ext] || '',
    phoneBook: [{ name: 'USA Number', phones: ['+12135103420'] }],
    calls: [{ id: 'callA', legIds: ['h'], number: '1000' }],
    recentCalls: [{ id: 'callB', legIds: ['x'], number: '+12135103420' }],
  });
  const byId = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(byId.n.role, 'You');
  assert.equal(byId.h.role, 'Colleague');
  assert.equal(byId.h.fallbackName, 'hamza user');
  assert.equal(byId.h.number, '1000');
  assert.equal(byId.u.role, 'Customer');
  assert.equal(byId.u.number, '+12135103420');
  assert.equal(byId.u.fallbackName, 'USA Number');
});

/* 20 Oct 2026 13:3x UTC, the same call again: the switch's leg ids matched
   neither ext-1000 member, and the left-over call (Neel's call with hamza)
   was handed to the customer, who then read "hamza user" with no number. */
test('a colleague’s call is never handed to an unplaced customer', () => {
  const NEEL = { uniqueId: 'n', name: 'Neel Sahani', number: '8706', is_owner: true };
  const HAMZA = { uniqueId: 'h', name: '1000', number: '1000', is_owner: false };
  const USA = { uniqueId: 'u', name: '1000', number: '1000', is_owner: false };
  const rows = conferenceRoster([HAMZA, NEEL, USA], {
    myIdentifiers: ['8706'],
    myName: 'Neel Sahani',
    directoryName: (ext: string) => directory[ext] || '',
    phoneBook: [{ name: 'USA Number', phones: ['+12135103420'] }],
    calls: [{ id: 'callA', legIds: ['zz'], number: '1000' }],
    recentCalls: [{ id: 'callB', legIds: ['yy'], number: '+12135103420' }],
  });
  const byId = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(byId.h.role, 'Colleague');
  assert.equal(byId.h.callId, 'callA');
  assert.equal(byId.u.role, 'Customer');
  assert.equal(byId.u.callId, 'callB');
  assert.equal(byId.u.number, '+12135103420');
  assert.equal(byId.u.fallbackName, 'USA Number');
});
