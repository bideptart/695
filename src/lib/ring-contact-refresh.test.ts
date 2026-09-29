import test from 'node:test';
import assert from 'node:assert/strict';
import { decideRingRefresh, type RingRefreshInput } from './ring-contact-refresh';

const base: RingRefreshInput = {
  campaignId: 'camp-1',
  isServerDialledCampaign: true,
  isRegistered: true,
  sipContact: 'sip:new-token@x.invalid;transport=ws',
  rememberedContact: '',
  pendingRefresh: false,
  hasLiveCall: false,
};

/**
 * The exact old decision, before the 30 Sep fix: "first sight of the contact
 * for this join: it is what the join sent" - adopt it as already-known and
 * do nothing. Reproduced here, not imported, so the control below can prove
 * it genuinely discriminates against the real bug rather than a strawman.
 */
function oldDecision(input: RingRefreshInput): 'no-send' | 'send' {
  if (!input.campaignId) return 'no-send';
  if (!input.isServerDialledCampaign) return 'no-send';
  if (!input.isRegistered || !input.sipContact) return 'no-send';
  if (!input.rememberedContact) return 'no-send'; // <- the bug: first sight never sends
  return 'send';
}

test('CONTROL: a fresh mount of an already-joined agent (empty ref, real contact, no pending) - the old code sent nothing, the fix sends', () => {
  // This input is indistinguishable, by itself, from a genuine first join -
  // that is the whole point: a fresh mount cannot tell the two apart, so
  // both must be treated the same way (send), not the way the old code did
  // (assume agreement).
  const input: RingRefreshInput = { ...base, rememberedContact: '' };

  // Prove the control discriminates: the literal old logic really did skip
  // this exact case, so a broken fix (one that still skips it) cannot pass
  // the next assertion by accident.
  assert.equal(oldDecision(input), 'no-send');

  const decision = decideRingRefresh(input);
  assert.equal(decision.type, 'send');
  if (decision.type === 'send') {
    assert.equal(decision.previousContact, '', 'nothing was remembered, so previousContact is empty - used only for the log line');
  }
});

test('no campaign joined: clears both refs', () => {
  assert.deepEqual(decideRingRefresh({ ...base, campaignId: '' }), { type: 'clear' });
});

test('a preview campaign has no stored ring target: skip', () => {
  assert.deepEqual(decideRingRefresh({ ...base, isServerDialledCampaign: false, rememberedContact: 'sip:x' }), { type: 'skip' });
});

test('not registered: skip, even with a remembered value that would otherwise differ', () => {
  assert.deepEqual(decideRingRefresh({ ...base, isRegistered: false, rememberedContact: 'sip:old' }), { type: 'skip' });
});

test('no sip contact yet: skip', () => {
  assert.deepEqual(decideRingRefresh({ ...base, sipContact: '', rememberedContact: 'sip:old' }), { type: 'skip' });
});

test('remembered matches current and nothing pending: skip - the steady state, no re-send loop', () => {
  const decision = decideRingRefresh({ ...base, rememberedContact: base.sipContact, pendingRefresh: false });
  assert.deepEqual(decision, { type: 'skip' });
});

test('remembered differs from current (a genuine re-registration): send', () => {
  const decision = decideRingRefresh({ ...base, rememberedContact: 'sip:old-token@x.invalid', pendingRefresh: false });
  assert.equal(decision.type, 'send');
  if (decision.type === 'send') assert.equal(decision.previousContact, 'sip:old-token@x.invalid');
});

test('a live call is up: defer rather than write mid-call status', () => {
  const decision = decideRingRefresh({ ...base, rememberedContact: 'sip:old', hasLiveCall: true });
  assert.deepEqual(decision, { type: 'defer' });
});

test('remembered matches current, but a refresh was deferred during a call that has since ended: send once the call clears', () => {
  const decision = decideRingRefresh({ ...base, rememberedContact: base.sipContact, pendingRefresh: true, hasLiveCall: false });
  assert.equal(decision.type, 'send');
});
