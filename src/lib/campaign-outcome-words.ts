/* How a campaign call ended, in words a person can read.
 *
 * The campaign call log's `status` is whatever the switch hung up with -
 * NORMAL_CLEARING, USER_BUSY, NO_USER_RESPONSE - plus two words the platform
 * writes itself (AGENT_ABANDONED when the agent's leg never came, COMPLETED
 * when the outcome poster says so). Three different writers fill that field
 * and they do not all use the same spelling, which is why the grouping below
 * lists several words per outcome.
 *
 * THE GROUPS ARE THE SERVER'S OWN. campaign-api's compliance report
 * (ComplianceRepository) buckets the same field the same way to produce the
 * day-by-day figures the Overview tiles show. If this file disagreed with
 * that one, the Attempts list and the tiles above it would count the same
 * call differently - which is exactly the bug this vocabulary exists to
 * prevent. Change one, change both.
 *
 * Deliberately pure: hand it a log row, get words back. No React, no clock.
 *
 * WHAT CHANGED 15 Sep 2026. The grouping below still mirrors the server, and
 * must: the tiles are built from the server's counts and the list is built
 * from these, so they have to agree. But the server's "failed" bucket turned
 * out to be half a different thing - calls the phone network refused, which
 * never rang the lead at all - and this file drew them in red as "Failed"
 * beside the contact's name. So the WORDS a person sees now come from
 * campaign-reach.ts, which splits that residual into "the network refused"
 * and "we do not know", while the GROUPS here stay exactly as the server
 * counts them. One counting rule, one wording rule, and they do not fight.
 */

import { REACH_WORDS, reachOf, type Reach } from '@/lib/campaign-reach';

export type OutcomeGroup =
  | 'connected'
  | 'no_answer'
  | 'busy'
  | 'machine'
  | 'abandoned'
  | 'skipped'
  | 'failed';

export type OutcomeWords = {
  group: OutcomeGroup;
  label: string;
  tone: 'pos' | 'neu' | 'warn' | 'crit' | 'acc';
};

/* ── the server's buckets, word for word ──────────────────────────────── */

const CONNECTED = ['COMPLETED', 'COMPLETE', 'ANSWERED', 'ANSWER', 'SUCCESS'];
const ABANDONED = ['ABANDONED', 'AGENT_ABANDONED'];
const MACHINE = ['ANSWERING_MACHINE', 'VOICEMAIL_LEFT', 'MACHINE'];
const BUSY = ['USER_BUSY', 'BUSY', 'CALL_REJECTED', 'NORMAL_CIRCUIT_CONGESTION'];
const NO_ANSWER = [
  'NO_ANSWER',
  'NO ANSWER',
  'NO_USER_RESPONSE',
  'ORIGINATOR_CANCEL',
  'ALLOTTED_TIMEOUT',
  'CANCEL',
  'PROGRESS_TIMEOUT',
  'NORMAL_CLEARING',
  'UNALLOCATED_NUMBER',
];
/* Never placed at all. The dialer records these against the lead; they reach
   the call log only when something else wrote the row first. */
const SKIPPED = ['DNC', 'SKIPPED', 'NOT_DIALLED', 'NOT_DIALED', 'NO_CONSENT'];

export const normalizeOutcome = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toUpperCase();

/** Which of the seven a hangup cause belongs to. Anything unknown failed. */
export const outcomeGroupOf = (status: unknown): OutcomeGroup => {
  const value = normalizeOutcome(status);
  if (!value) return 'failed';
  if (CONNECTED.includes(value)) return 'connected';
  if (ABANDONED.includes(value)) return 'abandoned';
  if (MACHINE.includes(value)) return 'machine';
  if (BUSY.includes(value)) return 'busy';
  if (NO_ANSWER.includes(value)) return 'no_answer';
  if (SKIPPED.includes(value)) return 'skipped';
  return 'failed';
};

export const OUTCOME_WORDS: Record<OutcomeGroup, Omit<OutcomeWords, 'group'>> = {
  connected: { label: 'Connected', tone: 'pos' },
  no_answer: { label: 'No answer', tone: 'neu' },
  busy: { label: 'Busy', tone: 'neu' },
  machine: { label: 'Answering machine', tone: 'warn' },
  abandoned: { label: 'Nobody free to take it', tone: 'crit' },
  skipped: { label: 'Do-not-call skip', tone: 'crit' },
  failed: { label: 'Failed', tone: 'crit' },
};

export const outcomeWords = (status: unknown): OutcomeWords => {
  const group = outcomeGroupOf(status);
  return { group, ...OUTCOME_WORDS[group] };
};

/* ── one dial attempt ─────────────────────────────────────────────────── */

/** One row of campaign_call_logs, as the API sends it. */
export type CampaignCallLogRow = {
  time?: string | null;
  name?: string | null;
  phone?: string | null;
  status?: string | null;
  hangupCause?: string | null;
  duration?: number | string | null;
  billsec?: number | string | null;
  didNumber?: string | null;
  extension?: string | null;
  direction?: string | null;
  isVoicemail?: boolean | null;
  recordfile?: string | null;
  sipcallID?: string | null;
  callID?: string | null;
  campaignNumberId?: string | null;
  campaignType?: string | null;
  source?: string | null;
  agent?: unknown;
};

const asSeconds = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const text = String(value ?? '').trim();
  if (!text) return 0;
  /* The switch writes some of these as "HH:MM:SS" and some as a count. */
  if (text.includes(':')) {
    return text.split(':').reduce((total, part) => total * 60 + (Number(part) || 0), 0);
  }
  const n = Number(text);
  return Number.isFinite(n) ? n : 0;
};

export const spokenLength = (seconds: number): string => {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return s ? `${m}m ${s}s` : `${m}m`;
};

/** The agent on a call log row, however the writer spelled them. */
export const attemptAgentName = (row?: CampaignCallLogRow | null): string => {
  const agent: any = row?.agent;
  const one = Array.isArray(agent) ? agent[0] : agent;
  const name = String(
    one?.name || one?.agentName || one?.label || one?.first_name || '',
  ).trim();
  const extension = String(one?.extension || one?.agentExtension || row?.extension || '').trim();
  if (name && extension && name !== extension) return `${name} (${extension})`;
  return name || extension || '';
};

/**
 * The result word beside one attempt.
 *
 * The group is the server's - so this row is counted the same way the tile
 * above it counts it - but where the server can only say "failed", the words
 * come from campaign-reach, which can tell a carrier refusal from a call
 * whose record says nothing. Those are the only two cases that change; every
 * other row reads exactly as it did.
 */
export const attemptResult = (row?: CampaignCallLogRow | null): OutcomeWords => {
  const base = outcomeWords(row?.status ?? row?.hangupCause);
  const reach = reachOf(row as any);
  const reword = (kind: Reach): OutcomeWords => ({
    group: base.group,
    label: REACH_WORDS[kind].short,
    tone: REACH_WORDS[kind].tone,
  });

  if (base.group === 'failed') {
    if (reach === 'network_refused' || reach === 'bad_number' || reach === 'unclear') {
      return reword(reach);
    }
    return base;
  }

  /* A row whose word says SUCCESS or ANSWERED but which has no talk time at
     all. The tile above does NOT count it as answered - campaign-api's
     compliance report requires billsec > 0 - so calling the row "Connected"
     made the list disagree with the tile AND claim a conversation that never
     happened. It keeps the server's group so nothing is counted twice; only
     the word changes. */
  if (base.group === 'connected' && reach === 'unclear') return reword('unclear');

  return base;
};

/**
 * The human sentence beside the result.
 *
 * It says the one thing the result word leaves out: who took the call, how
 * long they talked, which try of how many this was, and - when the carrier
 * refused - the word the carrier used, because that word is the only thing
 * anybody can act on.
 */
export const attemptDetail = (
  row?: CampaignCallLogRow | null,
  context?: { queueName?: string; attempt?: number | null; maxAttempts?: number | null },
): string => {
  const result = attemptResult(row);
  const parts: string[] = [];
  const agent = attemptAgentName(row);
  const talk = asSeconds(row?.billsec);
  const queue = String(context?.queueName || '').trim();

  if (result.group === 'connected') {
    if (agent) parts.push(queue ? `bridged to ${agent} on ${queue}` : `bridged to ${agent}`);
    else parts.push('answered, no agent named on the call');
    if (talk > 0) parts.push(`talked for ${spokenLength(talk)}`);
  } else if (result.group === 'abandoned') {
    parts.push('the customer answered and no agent was free, so the call was dropped');
  } else if (result.group === 'machine') {
    parts.push(row?.isVoicemail ? 'a message was left' : 'no message left');
  } else if (result.group === 'skipped') {
    parts.push('on the do-not-call list');
  } else if (result.group === 'failed') {
    /* The cause word used to be printed here - "carrier refused
       (NORMAL_TEMPORARY_FAILURE)". Nobody outside the switch team can read
       that, and half of these rows are not the same thing as the other half.
       campaign-reach says which, in a sentence. */
    parts.push(REACH_WORDS[reachOf(row as any)].explain);
  } else if (result.group === 'busy') {
    parts.push('the line was engaged');
  }

  const attempt = Number(context?.attempt);
  const max = Number(context?.maxAttempts);
  if (Number.isFinite(attempt) && attempt > 0) {
    parts.push(Number.isFinite(max) && max > 0 ? `attempt ${attempt}/${max}` : `attempt ${attempt}`);
  }
  if (row?.didNumber) parts.push(`from ${row.didNumber}`);

  return parts.join(' · ');
};
