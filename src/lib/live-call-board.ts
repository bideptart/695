/* The live-call board: how the list of calls on the monitoring screens is kept
 * true.
 *
 * Two feeds describe the same calls, and each is right about something:
 *
 *   events     `callcenter.call-start / ringing / answered / bridge / end`,
 *              pushed as they happen. Fast and detailed (who, which queue,
 *              which agent), but only about what happens WHILE the screen is
 *              open, and a missed call-end leaves a ghost for ever.
 *
 *   snapshot   `dash-live-calls-response`, asked for every few seconds while a
 *              monitoring screen is open. When `source` is "switch" and
 *              `verified` is true it is the switch's own `show channels` - the
 *              only feed that knows which calls exist RIGHT NOW. Without those
 *              two flags it is campaign-api's `live_calls` list, which only
 *              holds campaign calls.
 *
 * The board used to REPLACE its list with whichever snapshot arrived last. So
 * campaign-api's campaign-only answer wiped every inbound, extension and
 * outbound call off the screen five seconds after the events had put it there.
 *
 * The rule now:
 *   - a snapshot row is added when the board does not have it, and merged into
 *     the row it matches without throwing away detail the events supplied;
 *   - only a VERIFIED switch snapshot may remove a row, and only a row nothing
 *     has confirmed for `graceMs` - a call that started a second ago may not be
 *     on the switch's list yet;
 *   - a conference row is left to its own conference events, because the
 *     switch snapshot does not describe conferences.
 *
 * Pure functions only: no React, no socket, so node:test can prove each rule.
 */

export type LiveCall = Record<string, any>;

export type SnapshotMeta = {
  /** True only for the switch's own verified list. */
  authoritative: boolean;
  now?: number;
  /** A row younger than this is never removed by a snapshot. */
  graceMs?: number;
  /** Calls whose hang-up the board has already seen (see ENDED_MEMORY_MS). */
  recentlyEnded?: EndedCall[];
};

export type EndedCall = { call: LiveCall; at: number };

export const SNAPSHOT_GRACE_MS = 8000;

/* Measured on production 15 Sep 2026: a snapshot taken 4 s after a call's
   hang-up event still listed that call - the switch keeps the channel for a
   moment while it tears down. Without a memory of the hang-up, the board
   removed the call, put it back from that snapshot, and took it off again
   one snapshot later. A hang-up is believed over the snapshot for this long. */
export const ENDED_MEMORY_MS = 30000;

/** Keep only hang-ups young enough to matter, newest last, bounded in size. */
export const rememberEndedCall = (
  list: EndedCall[] | null | undefined,
  call: LiveCall,
  now: number = Date.now(),
): EndedCall[] => {
  const kept = (Array.isArray(list) ? list : []).filter((item) => now - item.at < ENDED_MEMORY_MS);
  if (call) kept.push({ call, at: now });
  return kept.slice(-200);
};

/** When the board last had evidence that this call exists. */
export const SEEN_AT = '_board_seen_at';

const clean = (value: unknown) => String(value ?? '').trim().toLowerCase();

const legIdOf = (call: LiveCall) => clean(call?.b_leg_uuid || call?.leg_uuid || call?.member_uuid);

const sipIdsOf = (call: LiveCall): string[] =>
  [
    ...(Array.isArray(call?.sip_call_ids) ? call.sip_call_ids : []),
    call?.sip_call_id,
    call?.sipCallId,
    call?.SipCallID,
  ]
    .map(clean)
    .filter(Boolean);

const conferenceIdOf = (call: LiveCall) =>
  clean(call?.conference_id || call?.conferenceId || call?.confID || call?.confId);

export const isConferenceCall = (call: LiveCall) =>
  clean(call?.call_type) === 'conference' || Boolean(conferenceIdOf(call));

/**
 * Two descriptions of one call. The call uuid (the caller's leg) is the
 * strongest key; the agent leg and the SIP id are the fallbacks the events
 * have always used, because a queue call's first event can arrive before the
 * switch has named its legs.
 */
export const isSameLiveCall = (left: LiveCall, right: LiveCall): boolean => {
  if (!left || !right) return false;
  const leftUuid = clean(left.call_uuid);
  const rightUuid = clean(right.call_uuid);
  if (leftUuid && rightUuid) {
    if (leftUuid === rightUuid) return true;
  }
  const leftLeg = legIdOf(left);
  const rightLeg = legIdOf(right);
  if (leftLeg && rightLeg && leftLeg === rightLeg) return true;
  /* One side's leg can be the other side's call uuid (a transfer, or a row
     keyed on the agent leg before the caller's uuid was known). */
  if ((leftLeg && leftLeg === rightUuid) || (rightLeg && rightLeg === leftUuid)) return true;
  const rightSips = new Set(sipIdsOf(right));
  return sipIdsOf(left).some((id) => rightSips.has(id));
};

/**
 * "From" and "To" as the event feed spells them. Snapshot rows carry the raw
 * numbers only, so a call first seen in a snapshot rendered with a blank From
 * and To column. Same rule as the switch's event publisher.
 */
export const withCallParties = (call: LiveCall): LiveCall => {
  if (!call || (call.from && call.to)) return call;
  const direction = clean(call.direction);
  const strip = (value: unknown) =>
    String(value ?? '')
      .split('_')[0]
      .replace(/_web$|_hw$/, '');
  let from: { name: string; number: string };
  let to: { name: string; number: string };
  if (direction === 'inbound') {
    from = { name: call.caller_name || call.contact_name || 'Unknown Contact', number: call.caller_number || '' };
    to = { name: call.agent_name || '', number: call.agent_extension || 'Waiting for Agent' };
  } else if (direction === 'outbound') {
    from = { name: call.agent_name || call.caller_number || '', number: call.agent_extension || call.caller_number || '' };
    to = { name: call.contact_name || 'Unknown Contact', number: call.called_number || '' };
  } else {
    from = { name: call.agent_name || call.caller_number || '', number: call.agent_extension || call.caller_number || '' };
    to = { name: call.contact_name || call.called_number || '', number: call.called_number || '' };
  }
  return {
    ...call,
    from: call.from || { ...from, number: strip(from.number) },
    to: call.to || { ...to, number: strip(to.number) },
  };
};

/* A snapshot knows three states (connecting, answered, on_hold); the events
   know more (ringing, waiting, bridged). A snapshot's coarse "connecting" must
   not undo an event that already said "ringing" or "answered" - the switch's
   tracked row lags the event by a moment. It may move a call FORWARD. */
const STATUS_RANK: Record<string, number> = {
  connecting: 1,
  ringing: 2,
  waiting: 2,
  on_hold: 3,
  answered: 4,
  bridged: 4,
};

const mergedStatus = (current: unknown, incoming: unknown) => {
  const now = clean(current);
  const next = clean(incoming);
  if (!next) return current;
  if (!now) return incoming;
  /* Hold and unhold go both ways; everything else only moves forward. */
  if (now === 'on_hold' || next === 'on_hold') return incoming;
  return (STATUS_RANK[next] ?? 0) >= (STATUS_RANK[now] ?? 0) ? incoming : current;
};

/** Merge a snapshot row into the row the board already has. Empty values never erase. */
export const mergeSnapshotRow = (current: LiveCall, row: LiveCall): LiveCall => {
  const merged: LiveCall = { ...current };
  for (const [key, value] of Object.entries(row)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (key === 'status') continue;
    if (merged[key] === undefined || merged[key] === null || merged[key] === '') merged[key] = value;
  }
  merged.status = mergedStatus(current?.status, row?.status);
  /* The switch is right about who answered, once it says so. */
  if (row?.agent_extension) merged.agent_extension = row.agent_extension;
  if (row?.answered_time && !current?.answered_time) merged.answered_time = row.answered_time;
  return merged;
};

/** Stamp a row as confirmed now (by an event or a snapshot). */
export const touchLiveCall = (call: LiveCall, now: number = Date.now()): LiveCall =>
  call ? { ...call, [SEEN_AT]: now } : call;

/**
 * Fold a snapshot into the board. Returns the same array when nothing changed,
 * so a React state setter does not re-render every five seconds for nothing.
 */
export const reconcileLiveCallSnapshot = (
  previous: LiveCall[] | null | undefined,
  snapshotRows: LiveCall[] | null | undefined,
  meta: SnapshotMeta,
): LiveCall[] => {
  const now = meta.now ?? Date.now();
  const grace = meta.graceMs ?? SNAPSHOT_GRACE_MS;
  const list = Array.isArray(previous) ? previous : [];
  const ended = (meta.recentlyEnded || []).filter((item) => now - item.at < ENDED_MEMORY_MS);
  const rows = (Array.isArray(snapshotRows) ? snapshotRows : []).filter(
    (row) =>
      row &&
      (row.call_uuid || row.b_leg_uuid || sipIdsOf(row).length) &&
      !ended.some((item) => isSameLiveCall(item.call, row)),
  );

  let changed = false;
  const matchedRows = new Set<number>();
  const next: LiveCall[] = [];

  list.forEach((call) => {
    const rowIndex = rows.findIndex((row, index) => !matchedRows.has(index) && isSameLiveCall(call, row));
    if (rowIndex >= 0) {
      matchedRows.add(rowIndex);
      next.push(touchLiveCall(withCallParties(mergeSnapshotRow(call, rows[rowIndex])), now));
      changed = true;
      return;
    }
    if (meta.authoritative && !isConferenceCall(call)) {
      const seenAt = Number(call?.[SEEN_AT]) || 0;
      if (now - seenAt >= grace) {
        changed = true;
        return;
      }
    }
    next.push(call);
  });

  rows.forEach((row, index) => {
    if (matchedRows.has(index)) return;
    next.push(touchLiveCall(withCallParties(row), now));
    changed = true;
  });

  return changed ? next : list;
};

/** Is this snapshot the switch's own verified list? */
export const isAuthoritativeSnapshot = (response: any): boolean => {
  const data = response?.data ?? response;
  return clean(data?.source) === 'switch' && data?.verified === true;
};
