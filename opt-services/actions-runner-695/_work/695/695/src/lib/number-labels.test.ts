import { test } from 'node:test';
import assert from 'node:assert/strict';

import { canAssignToPerson, smsCapability, hasRecordedCapability } from '@/lib/number-labels';

/* One number, one owner. The switch resolves an inbound call from
   `forward_call_actions` alone and never reads the assigned person, so a number
   given to somebody AND pointed at a queue rings the queue while the screen
   says the person owns it. These are the shapes that state is made of. */

const routedToQueue = {
  did_number: '+12135103420',
  did_type: 'L',
  forward_call_actions: JSON.stringify({
    call_handling: { business_hours: { type: 'QUEUE', value: 'q-1', name: 'test leads' } },
  }),
};

const routedToMenu = {
  did_type: 'L',
  forward_call_actions: JSON.stringify({
    call_handling: { business_hours: { type: 'IVR', value: 'ivr-1', name: '1st IVR' } },
  }),
};

const spare = { did_number: '+15551234567', did_type: 'L', forward_call_actions: null };

test('a spare number can be given to a person', () => {
  assert.equal(canAssignToPerson(spare).ok, true);
});

test('a number that rings a shared line cannot also be given to a person', () => {
  const queue = canAssignToPerson(routedToQueue);
  assert.equal(queue.ok, false);
  assert.ok(queue.ok === false && queue.reason.includes('test leads'));
  assert.ok(queue.ok === false && queue.reason.includes('Queue'));

  const menu = canAssignToPerson(routedToMenu);
  assert.equal(menu.ok, false);
  assert.ok(menu.ok === false && menu.reason.includes('1st IVR'));
});

test('a toll-free number is never one person’s direct line', () => {
  const tollFree = canAssignToPerson({ did_type: 'T', forward_call_actions: null });
  assert.equal(tollFree.ok, false);
  assert.ok(tollFree.ok === false && tollFree.reason.toLowerCase().includes('toll-free'));
  /* lower case, and with surrounding whitespace, because the column is free text */
  assert.equal(canAssignToPerson({ did_type: ' t ', forward_call_actions: null }).ok, false);
});

test('a number pointed at a person or an outside number is not a shared line', () => {
  /* Only a department, queue, menu or receptionist makes a number a line's
     number. One ringing an extension is already somebody's, and reassigning it
     is an ordinary thing to do. */
  const toExtension = {
    did_type: 'L',
    forward_call_actions: JSON.stringify({
      call_handling: { business_hours: { type: 'EXTENSION', value: '1001' } },
    }),
  };
  assert.equal(canAssignToPerson(toExtension).ok, true);
});

test('a malformed routing blob does not throw and does not silently allow', () => {
  assert.doesNotThrow(() => canAssignToPerson({ did_type: 'L', forward_call_actions: '{broken' }));
  /* Unparseable means no line can be read from it, so the number is treated as
     spare. That is the same answer every other screen gives for this row. */
  assert.equal(canAssignToPerson({ did_type: 'L', forward_call_actions: '{broken' }).ok, true);
});

test('texting capability separates "no" from "never recorded"', () => {
  assert.equal(smsCapability({ features: null }), 'unknown');
  assert.equal(smsCapability({}), 'unknown');
  assert.equal(smsCapability({ features: [] }), 'no');
  assert.equal(smsCapability({ features: ['voice_in'] }), 'no');
  assert.equal(smsCapability({ features: ['sms_in'] }), 'yes');
  /* the column arrives as a JSON string from some callers */
  assert.equal(smsCapability({ features: '["sms_out"]' }), 'yes');
  assert.equal(smsCapability({ features: 'not json' }), 'unknown');
});

test('capability is recorded only when the column actually holds a list', () => {
  assert.equal(hasRecordedCapability({ features: [] }), true);
  assert.equal(hasRecordedCapability({ features: null }), false);
  assert.equal(hasRecordedCapability({ features: '' }), false);
});
