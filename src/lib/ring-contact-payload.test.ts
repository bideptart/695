import test from 'node:test';
import assert from 'node:assert/strict';
import { sipContactField } from './ring-contact-payload';

/**
 * The old, unfixed behaviour every affected call site used to have:
 * `sip_contact: sipContact` sent unconditionally. Kept here, not imported,
 * so this file can show the control genuinely discriminates - it fails
 * against this on the one case that matters (empty string), the same way it
 * would have failed against the real code before the fix.
 */
const oldUnguardedBehaviour = (sipContact: string | null | undefined) => ({ sip_contact: sipContact });

test('a real sip contact is sent as-is', () => {
  assert.deepEqual(sipContactField('sip:abc@x.invalid;transport=ws'), {
    sip_contact: 'sip:abc@x.invalid;transport=ws',
  });
});

test('CONTROL: an empty string is OMITTED, not sent as an empty value - this is the exact 29 Sep bug', () => {
  const result = sipContactField('');
  assert.deepEqual(result, {});
  assert.equal('sip_contact' in result, false, 'the key must be absent, not present-and-empty');
  // Prove the control actually discriminates: the OLD behaviour fails this
  // exact assertion, so a broken fix (e.g. one that still sends "") cannot
  // pass this test by accident.
  assert.throws(() => assert.deepEqual(oldUnguardedBehaviour(''), {}));
});

test('undefined is omitted (the softphone has never registered yet)', () => {
  assert.deepEqual(sipContactField(undefined), {});
});

test('null is omitted', () => {
  assert.deepEqual(sipContactField(null), {});
});

test('CONTROL: whitespace-only is OMITTED too, not sent as a value that trims to empty', () => {
  // Found by an independent reviewer: a bare `sipContact ? ... : {}` truthiness
  // check treats '   ' as truthy and lets it through, but the server does
  // sip_contact.trim().slice(0,200) - so a whitespace value writes an
  // effectively-empty ring_contact through the guard meant to stop exactly that.
  const result = sipContactField('   ');
  assert.deepEqual(result, {});
  assert.equal('sip_contact' in result, false);
});

test('a value with real content but incidental leading/trailing whitespace is trimmed, not rejected', () => {
  assert.deepEqual(sipContactField('  sip:abc@x.invalid;transport=ws  '), {
    sip_contact: 'sip:abc@x.invalid;transport=ws',
  });
});
