import { describe, expect, it } from 'vitest';
import type { DialpadSession } from '@/context/dialpad-context';
import { buildConferenceMergePayload } from './merge-payload';
import { buildMergeCallsPayload, mergeCallsPayloadIssue } from './merge-calls';

const leg = (over: Partial<DialpadSession> & Record<string, any>) =>
  ({ headers: {}, ...over }) as unknown as DialpadSession;

const owner = '8705';

describe('buildConferenceMergePayload', () => {
  it('merges an added call that has no live record yet by its SIP Call-ID', () => {
    const original = leg({
      id: 'orig-call-id',
      liveCallData: { call_uuid: 'uuid-original', direction: 'outbound', sip_call_id: 'orig-call-id' },
    });
    const added = leg({ id: 'added-call-id' });

    const { payload, error } = buildConferenceMergePayload({
      anchorSession: original,
      currentSession: original,
      targetSession: added,
      conferenceId: '',
      conferenceOwner: owner,
    });

    expect(error).toBeNull();
    expect(payload?.callerUniqueId).toBe('uuid-original');
    // Never the anchor's own leg twice; the switch resolves the child itself.
    expect(payload?.childUniqueId).toBe('');
    expect(payload?.childSipCallId).toBe('added-call-id');
  });

  it('works the other way round, anchored on the added call', () => {
    const added = leg({
      id: 'added-call-id',
      liveCallData: { call_uuid: 'uuid-added', direction: 'outbound' },
    });
    const original = leg({ id: 'orig-call-id', headers: { 'x-cid': ['orig-xcid'] } });

    const { payload, error } = buildConferenceMergePayload({
      anchorSession: added,
      currentSession: added,
      targetSession: original,
      conferenceId: '',
      conferenceOwner: owner,
    });

    expect(error).toBeNull();
    expect(payload?.callerUniqueId).toBe('uuid-added');
    expect(payload?.childUniqueId).toBe('');
    expect(payload?.childSipCallId).toBe('orig-xcid');
  });

  it('uses both live leg ids when the switch has reported them', () => {
    const a = leg({ id: 'a', liveCallData: { call_uuid: 'uuid-a' } });
    const b = leg({ id: 'b', liveCallData: { call_uuid: 'uuid-b', b_leg_uuid: 'uuid-b-bleg' } });

    const { payload } = buildConferenceMergePayload({
      anchorSession: a,
      currentSession: a,
      targetSession: b,
      conferenceId: '',
      conferenceOwner: owner,
    });

    expect(payload?.callerUniqueId).toBe('uuid-a');
    expect(payload?.childUniqueId).toBe('uuid-b-bleg');
  });

  it('still refuses when the two calls cannot be told apart', () => {
    const a = leg({ id: 'same' });
    const { payload, error } = buildConferenceMergePayload({
      anchorSession: a,
      currentSession: a,
      targetSession: leg({ id: 'same' }),
      conferenceId: '',
      conferenceOwner: owner,
    });
    expect(payload).toBeNull();
    expect(error).toMatch(/cannot be merged yet/);
  });
});

describe('buildMergeCallsPayload', () => {
  it('shares the same leg rules as the conference builder', () => {
    const original = leg({ id: 'orig', liveCallData: { call_uuid: 'uuid-original' } });
    const payload = buildMergeCallsPayload({
      session: original,
      currentSession: original,
      targetSession: leg({ id: 'added' }),
      conferenceOwner: owner,
    });
    expect(mergeCallsPayloadIssue(payload)).toBeNull();
    expect(payload.childSipCallId).toBe('added');
  });
});
