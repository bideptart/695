/* A call to the agent's own number while they work a campaign (prototype
 * round 19, Blended mode). What the campaign screen says about it.
 *
 * What the system really does, which the words must match:
 *  - The dialler holds back anybody the switch shows on a call, so the
 *    campaign waits while the agent talks to a direct caller and carries on
 *    when that call ends (campaign-api mcm-ready-agents queue verdict).
 *  - A direct call that arrives during another call rings as call waiting.
 *    The switch does not hold it in a line until the agent is free: if the
 *    ring time runs out first it goes where the person's own rules say
 *    (usually their voicemail). So it is called "call waiting", not "queued".
 *  - Protected is enforced by the switch; a direct call that still rings in
 *    Protected is a colleague, a transfer or a priority caller - or the
 *    server part is not installed yet.
 *
 * Pure; campaign-direct-call.test.ts. */

import type { FlagState, InboundMode } from './campaign-inbound-mode';

export type CallKind = 'campaign' | 'queue' | 'direct';

export type CallLike = {
  id: string;
  status: string;
  direction: string;
  kind: CallKind;
  /** The caller as the screen names them: a name, else their number. */
  who: string;
};

export type DirectCallBanner = {
  state: 'ringing' | 'waiting' | 'live';
  /** The direct call the line is about (Accept / Decline act on it). */
  callId: string;
  title: string;
  detail: string;
  /** Extra line about Protected, when it applies. */
  note: string | null;
};

const RINGING = new Set(['incoming', 'ringing', 'connecting']);
const OVER = new Set(['ended', 'failed']);

const ringing = (call: CallLike) => RINGING.has(String(call.status).toLowerCase());
const over = (call: CallLike) => OVER.has(String(call.status).toLowerCase());

export const directCallBanner = (input: {
  calls: CallLike[];
  campaignName: string;
  mode: InboundMode;
  flag: FlagState;
}): DirectCallBanner | null => {
  const name = input.campaignName.trim() || 'The campaign';
  const direct = input.calls.filter(
    (call) => call.kind === 'direct' && String(call.direction).toLowerCase() === 'incoming' && !over(call),
  );
  if (!direct.length) return null;

  const note =
    input.mode !== 'protected'
      ? null
      : input.flag === 'not_installed' || input.flag === 'failed'
        ? 'Protected is not switched on on the server yet, so calls to your own number still ring.'
        : 'Protected still lets colleagues, transfers and your priority callers through.';

  const live = direct.find((call) => !ringing(call));
  if (live) {
    return {
      state: 'live',
      callId: live.id,
      title: `On a call to your own number${live.who ? ` — ${live.who}` : ''}`,
      detail: `${name} is paused for you and carries on when this call ends.`,
      note,
    };
  }

  const ring = direct[0];
  const busy = input.calls.some((call) => call.id !== ring.id && !over(call) && !ringing(call));
  if (busy) {
    return {
      state: 'waiting',
      callId: ring.id,
      title: `Call waiting${ring.who ? ` — ${ring.who}` : ''} is calling your own number`,
      detail:
        'It keeps ringing while you finish this call. If it stops ringing first, it goes to your voicemail.',
      note,
    };
  }
  return {
    state: 'ringing',
    callId: ring.id,
    title: `Incoming call to your own number${ring.who ? ` — ${ring.who}` : ''}`,
    detail: `${name} waits while you take it.`,
    note,
  };
};
