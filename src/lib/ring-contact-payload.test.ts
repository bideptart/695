import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sipContactField,
  AUTOMATIC_AVAILABILITY_REFRESH,
  automaticAvailabilityRefresh,
  statusKeepingDuty,
} from './ring-contact-payload';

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

/**
 * The old, unfixed shape every one of the four automatic call sites used to
 * send. Kept here, not imported, for the same reason as oldUnguardedBehaviour
 * above - to prove the control below genuinely discriminates.
 */
const oldAutomaticRefreshPayload = { status: 'Available', state: 'Waiting' } as const;

test('CONTROL: the automatic post-call refresh never claims a status - this is the 30 Sep duty bug', () => {
  assert.equal('status' in AUTOMATIC_AVAILABILITY_REFRESH, false, 'a disposition save or wrap-up timer must not make a duty claim');
  assert.deepEqual(AUTOMATIC_AVAILABILITY_REFRESH, { state: 'Waiting' });
  // Prove the control discriminates: the literal old payload shape (what all
  // four sites sent before this fix) DOES include status, so a broken fix
  // (one that still sends it) cannot pass this assertion by accident.
  assert.equal('status' in oldAutomaticRefreshPayload, true);
});

test('the refresh still sends state, so the server update is never empty (it 400s on an empty update)', () => {
  assert.equal(Object.keys(AUTOMATIC_AVAILABILITY_REFRESH).length > 0, true);
});

/* 13 Oct 2026: campaign-api now requires `status` on this route (422
   "Status is required"), so the refresh sends the status that leaves the
   person's duty where it is - never a flip to on duty. */
test('the post-call refresh sends a status that keeps the duty: break stays break, off stays off', () => {
  assert.equal(statusKeepingDuty({ duty: 'on_duty', pending: null }), 'Available');
  assert.equal(statusKeepingDuty({ duty: 'on_break', pending: null }), 'On Break');
  assert.equal(statusKeepingDuty({ duty: 'off_duty', pending: null }), 'Logged Out');
  // A change asked for during the call is applied when the call ends.
  assert.equal(statusKeepingDuty({ duty: 'on_duty', pending: { duty: 'on_break' } }), 'On Break');
  // Unknown: what every join sends.
  assert.equal(statusKeepingDuty(null), 'Available');
  assert.deepEqual(automaticAvailabilityRefresh({ duty: 'on_duty' }), { status: 'Available', state: 'Waiting' });
});
