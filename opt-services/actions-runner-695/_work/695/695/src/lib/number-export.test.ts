import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  NUMBER_EXPORT_HEAD,
  catchesUnanswered,
  exportDate,
  numberExportFileName,
  numberExportRow,
  numberExportRows,
  ownerOf,
  routesTo,
  stateOf,
} from '@/lib/number-export';

/* The rows below are the shapes production actually returns, taken from
   `mycountrymobile_db.did_numbers` on 15 Sep 2026 rather than invented, so a
   change to the export is checked against the data it will really meet. */

const queueNumberHeldByAPerson = {
  did_number: '+12135103420',
  did_name: 'LA Test DID',
  did_type: 'L',
  did_country: 'United States',
  did_state: 'California',
  did_city: 'Los Angeles',
  user_uuid: 'user-1000',
  User: { first_name: 'Sushil', last_name: 'Yadav', extension: '1000' },
  owner_type: 'person',
  features: null,
  buy_date: '2026-08-29T10:00:00.000Z',
  renewal_date: '2026-10-29T10:00:00.000Z',
  monthly_cost: '1.15',
  forward_call_actions: JSON.stringify({
    call_handling: { business_hours: { type: 'QUEUE', value: 'q-1', name: 'test leads' } },
  }),
};

const menuNumber = {
  did_number: '+15155814131',
  did_name: 'Adel DID',
  did_type: 'L',
  owner_type: 'menu',
  owner_uuid: 'ivr-1',
  features: ['sms_in', 'voice_in'],
  forward_call_actions: JSON.stringify({
    call_handling: { business_hours: { type: 'IVR', value: 'ivr-1', name: '1st IVR' } },
    did_info: { did_name: 'Adel DID' },
  }),
};

const unroutedNumber = {
  did_number: '+19398148021',
  did_name: 'Included Number',
  did_type: 'L',
  user_uuid: 'user-2000',
  User: { first_name: 'Pat', last_name: 'Morgan' },
  features: [],
  forward_call_actions: null,
};

const personWithVoicemail = {
  did_number: '+16599016073',
  did_name: 'New DID',
  did_type: 'L',
  user_uuid: 'user-3000',
  User: { first_name: 'Alex', last_name: 'Diaz' },
  forward_call_actions: JSON.stringify({
    call_handling: {
      business_hours: {
        type: 'EXTENSION',
        value: '1001',
        name: 'Alex Diaz',
        missed_call_action: { type: 'VOICEMAIL', value: '1001', personal: true },
      },
    },
  }),
};

test('every row has exactly one cell per column heading', () => {
  const rows = numberExportRows([queueNumberHeldByAPerson, menuNumber, unroutedNumber]);
  assert.equal(rows.length, 3);
  for (const row of rows) assert.equal(row.length, NUMBER_EXPORT_HEAD.length);
});

test('a number held by a person but forwarded to a queue is reported against the person', () => {
  /* The contradiction this export has to survive: the switch rings the queue,
     the platform records the person. The file must not silently pick one and
     present it as the whole truth, so it carries the owner AND where the call
     actually goes. */
  const owner = ownerOf(queueNumberHeldByAPerson);
  assert.equal(owner.name, 'Sushil Yadav');
  assert.equal(owner.kind, 'Person');
  assert.equal(routesTo(queueNumberHeldByAPerson), 'Queue — test leads');
});

test('a number with no call handling says so rather than looking configured', () => {
  assert.equal(routesTo(unroutedNumber), 'Nowhere — calls are dropped');
  assert.equal(catchesUnanswered(unroutedNumber), 'No — no call handling');
});

test('an unrouted, unassigned number reads as Unused; anything held or routed is In use', () => {
  assert.equal(stateOf({ user_uuid: null, forward_call_actions: null }), 'Unused');
  assert.equal(stateOf({ user_uuid: '', forward_call_actions: '' }), 'Unused');
  assert.equal(stateOf(unroutedNumber), 'In use');
  assert.equal(stateOf(menuNumber), 'In use');
});

test('an extension with a mailbox catches unanswered calls; one without does not', () => {
  assert.equal(catchesUnanswered(personWithVoicemail), 'Yes');
  const noMailbox = {
    forward_call_actions: JSON.stringify({
      call_handling: { business_hours: { type: 'EXTENSION', value: '1002' } },
    }),
  };
  assert.equal(catchesUnanswered(noMailbox), 'No');
});

test('a queue or menu without a mailbox is reported as a choice, not a fault', () => {
  assert.equal(catchesUnanswered(queueNumberHeldByAPerson), 'No mailbox set');
  assert.equal(catchesUnanswered(menuNumber), 'No mailbox set');
});

test('texting distinguishes "no" from "nobody recorded it"', () => {
  const texting = NUMBER_EXPORT_HEAD.indexOf('Texting');
  /* features null — the state of every number on the platform today. */
  assert.equal(numberExportRow(queueNumberHeldByAPerson)[texting], 'Not recorded');
  /* features [] — we asked the carrier and it has none. A different claim. */
  assert.equal(numberExportRow(unroutedNumber)[texting], 'No');
  assert.equal(numberExportRow(menuNumber)[texting], 'Yes');
});

test('the main number is flagged, and only the main number', () => {
  const column = NUMBER_EXPORT_HEAD.indexOf('Main number');
  const main = { main_did_uuid: '', main_did_number: '12135103420' };
  assert.equal(numberExportRow(queueNumberHeldByAPerson, main)[column], 'Yes');
  assert.equal(numberExportRow(menuNumber, main)[column], '');
  /* Unset means nobody is the main number, which is true of every company today. */
  assert.equal(numberExportRow(queueNumberHeldByAPerson, null)[column], '');
});

test('the label prefers the one an admin can actually change', () => {
  const label = NUMBER_EXPORT_HEAD.indexOf('Label');
  assert.equal(numberExportRow(menuNumber)[label], 'Adel DID');
});

test('dates export as yyyy-mm-dd, and a missing or unparseable date is blank', () => {
  assert.equal(exportDate('2026-08-29T10:00:00.000Z'), '2026-08-29');
  assert.equal(exportDate(null), '');
  assert.equal(exportDate('not a date'), '');
});

test('a malformed routing blob degrades to "dropped" instead of throwing', () => {
  const broken = { did_number: '+1555', forward_call_actions: '{not json' };
  assert.doesNotThrow(() => numberExportRow(broken));
  assert.equal(routesTo(broken), 'Nowhere — calls are dropped');
});

test('the file name carries the date it was taken', () => {
  assert.equal(numberExportFileName(new Date('2026-09-15T08:00:00Z')), 'numbers-2026-09-15.csv');
});
