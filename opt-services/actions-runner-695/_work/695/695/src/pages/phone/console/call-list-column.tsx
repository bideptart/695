import { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useQueries } from '@tanstack/react-query';
import { pickCounterpartNumber } from '@/lib/call-number';
import moment from 'moment';
import { fetchPhone, getContactInfoV1 } from '@/services/api';
import { useFetchContact } from '@/hooks/common';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useSocketEvents } from '@/hooks/use-socket-events';
import DateDropdown from '@/components/custom/date-dropdown';
import { dropdownCallInitialVal, handleDate } from '@/components/custom/date-dropdown/constant';
import NumberWithFlag from '@/components/custom/number-with-flag';
import { Ic } from './icons';
import { formatDuration, initialsOf, realNameOrEmpty, talkSeconds } from './copilot-adapter';
import { useConsoleDialer } from './dial-number';
import { useCallerName } from './use-caller-name';
import { useContactSuggestions } from '@/hooks/use-contact-suggestions';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useCompanyTimeZone } from '@/hooks/use-company-time-zone';
import { callOutcome, callTimeText, type CallOutcomeKey } from '@/lib/call-log-outcome';
import type { DialpadSession } from '@/context/dialpad-context';
import { getDialpadSessionState } from '@/components/dialpad/session-status';

/** The three call-log sources the old phone page exposed, same `tabType` values. */
export type ConsoleLogSource = 'call' | 'recording' | 'voicemail';

export type ConsoleCallRow = {
  id: string;
  raw: any;
  direction: 'in' | 'out' | 'miss';
  outcome: CallOutcomeKey;
  outcomeLabel: string;
  outcomeDetail: string;
  outcomeTone: 'pos' | 'neu' | 'neg';
  name: string;
  number: string;
  time: string;
  /** the list's short form of `time`: the clock for today, the day before that */
  timeShort?: string;
  duration: string;
  topic: string;
  contactId: string | number | null;
  /** how many calls this row stands for — 1 unless the number repeats */
  callCount: number;
  /** matched against the users directory (an extension), not the contact book */
  isDirectoryMatch?: boolean;
  /** replaces the number under the title for rows that are not a person, e.g. a merged call */
  detail?: string;
  hasRecording: boolean;
  /** whether the LATEST call has a transcript, same rule the record panel uses */
  hasTranscript: boolean;
  /** whether the LATEST call ended in a message being left */
  hasVoicemail: boolean;
  /** set on the one row that stands for a merged (conference) call */
  conference?: ConferenceSummary;
  /** the shape `LogContent` consumes — matches call-list.tsx's buildLogData */
  logData: {
    main: any;
    count: number;
    acc_logs: any[];
    number: string;
  };
};

/** One person on a merged call, from their own leg of it. */
export type ConferencePart = {
  /** that person's own row in the list: every call to their number */
  row: ConsoleCallRow;
  leg: any;
  name: string;
  number: string;
  direction: 'in' | 'out';
  joinedAt: string;
  leftAt: string;
  joinedMs: number;
  talkSeconds: number;
  /** our side of the leg: the extension that dialled them, or answered */
  byExtension: string;
  byName: string;
  /** merged = on a call merged into it; added = dialled into it later */
  how: 'merged' | 'added';
  outcomeLabel: string;
  outcomeTone: 'pos' | 'neu' | 'neg';
  hasRecording: boolean;
  hasTranscript: boolean;
};

export type ConferenceSummary = {
  key: string;
  parts: ConferencePart[];
  startedAt: string;
  endedAt: string;
  lengthSeconds: number;
  hostExtension: string;
  hostName: string;
  /** the host's own legs into the conference; the conference recording is on these */
  hostLegs: any[];
};

const DIRECTION_FILTERS: { key: 'all' | 'in' | 'out' | 'miss'; label: string; filter: any[] }[] = [
  { key: 'all', label: 'All', filter: [] },
  { key: 'in', label: 'Inbound', filter: [{ key: 'direction', value: 'Inbound' }] },
  { key: 'out', label: 'Outbound', filter: [{ key: 'direction', value: 'Outbound' }] },
  { key: 'miss', label: 'Missed', filter: [{ key: 'direction', value: 'Missed' }] },
];

/* Sorting key for a call row. Falls back through the stamp fields the API has
   used, and returns 0 rather than NaN so an unparseable row sinks instead of
   scrambling the order around it. */
const sortStamp = (raw: any): number => {
  const value = raw?.start_stamp || raw?.created_at || raw?.answer_stamp || raw?.end_stamp;
  if (!value) return 0;
  const parsed = moment(value as any);
  return parsed.isValid() ? parsed.valueOf() : 0;
};

/* `billsec`/`duration` arrive as "HH:MM:SS" strings — Number() on those is NaN,
   which is why every row read "—". durationSeconds parses all the shapes the
   API uses; an em dash still means "no talk time", not "unparseable". */
/**
 * The most recent call in a group.
 *
 * A grouped entry carries AGGREGATE fields — `count`, and a `billsectotal` that
 * is the sum across every call to that number. Reading the row's own duration
 * therefore showed 92 calls added together (52:17) as though one call had run
 * that long. Everything the row displays about "the call" comes from this leg
 * instead: its time, its talk time, and whether it was recorded.
 */
const newestLog = (raw: any, logs: any[]): any => {
  if (!logs.length) return raw;
  return logs.reduce(
    (newest, log) => (sortStamp(log) >= sortStamp(newest) ? log : newest),
    logs[0],
  );
};

const isRecorded = (log: any) =>
  Boolean(log?.record_file || log?.recording || log?.recording_file || log?.record_path);

/**
 * Whether this call has a transcript to read.
 *
 * Deliberately the SAME field the record panel builds its transcript URL from
 * (call-record.tsx: `transcript_file`). A badge that promised a transcript the
 * panel could not open would be worse than no badge - the point of it is to
 * save opening a call to find out.
 */
const isTranscribed = (log: any) => Boolean(String(log?.transcript_file ?? '').trim());

/**
 * Whether this call ended in somebody leaving a message.
 *
 * `is_voicemail` comes back as 1/0 from the API (it is the same column the
 * reports read), so it is compared loosely rather than with ===. A call that
 * went to voicemail looked identical to one nobody answered, which is a
 * meaningful difference: one has something to listen to.
 */
const isVoicemail = (log: any) => {
  const flag = log?.is_voicemail;
  return flag === true || flag === 1 || flag === '1';
};

const secondsToClock = (raw: any) => {
  const seconds = talkSeconds(raw);
  return seconds > 0 ? formatDuration(seconds) : '—';
};

const timeLabel = (stamp: unknown, timeZone: string) => callTimeText(stamp, timeZone);

/* A call list shows a short stamp, the way a phone does: the clock for calls
   from today, the day for anything older. The full "16 Sep 11:01" is wide
   enough that a long international number could not sit beside it, so it used
   to wrap under those rows and stay inline on the rest - the date landed in a
   different place from one row to the next. The full stamp is still there, on
   the row's tooltip. */
const dayPart = (text: string) => {
  const cut = text.lastIndexOf(' ');
  return cut > 0 ? text.slice(0, cut) : '';
};

const shortStamp = (stamp: unknown, timeZone: string) => {
  const full = callTimeText(stamp, timeZone);
  const cut = full.lastIndexOf(' ');
  if (cut <= 0) return full;
  const day = full.slice(0, cut);
  return day === dayPart(callTimeText(Date.now(), timeZone)) ? full.slice(cut + 1) : day;
};

const getEntryLogs = (main: any = {}) => {
  const callLogs = Array.isArray(main?.call_logs)
    ? main.call_logs.filter((item: any) => item && typeof item === 'object')
    : [];
  return callLogs.length ? callLogs : main && Object.keys(main).length ? [main] : [];
};

const getEntryRawNumber = (main: any = {}) => pickCounterpartNumber(main);

const getEntryNumber = (main: any = {}) => getEntryRawNumber(main).replace(/ /g, '');

// A merge's own leg is logged against the conference name "<uuid>_<uuid>"; *99<ext> sends a caller to voicemail.
const CONFERENCE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(_[0-9a-f-]{36})?$/i;
const VOICEMAIL_CODE = /^\*99(\d{2,5})$/;

const isMergedLeg = (raw: any) => String(raw?.forward_type || '').toUpperCase() === 'CONFERENCE';
// The two legs of a merge share the conference id: "<uuid>_<uuid>", forward_value carries its head.
const conferenceKey = (raw: any) => {
  const own = getEntryNumber(raw);
  const src = CONFERENCE_NAME.test(own) ? own : isMergedLeg(raw) ? String(raw?.forward_value || '') : '';
  return src.slice(0, 36).toLowerCase();
};

const specialDestination = (number: string, resolveName?: (n: string) => string) => {
  if (CONFERENCE_NAME.test(number)) return { name: 'Conference call', detail: 'Merged call', number: '' };
  const vm = VOICEMAIL_CODE.exec(number);
  if (vm) {
    const who = resolveName?.(vm[1]) || '';
    return { name: `Voicemail · ${who && who !== vm[1] ? who : `Ext ${vm[1]}`}`, detail: `Ext ${vm[1]}`, number: vm[1] };
  }
  return null;
};

const optimisticStatus = (session: DialpadSession) => {
  if (session.hasAnswered) {
    return { status: 'SUCCESS', hangup_cause: 'NORMAL_CLEARING' };
  }
  if (session.direction === 'incoming') {
    return { status: 'CANCEL', hangup_cause: 'ORIGINATOR_CANCEL' };
  }

  const label = getDialpadSessionState(session).label.toLowerCase();
  if (label.includes('busy')) return { status: 'BUSY', hangup_cause: 'USER_BUSY' };
  if (label.includes('declined') || label.includes('rejected')) {
    return { status: 'REJECTED', hangup_cause: 'CALL_REJECTED' };
  }
  if (
    label.includes('no answer') ||
    label.includes('unavailable') ||
    label.includes('timeout')
  ) {
    return { status: 'NO_ANSWER', hangup_cause: 'NO_ANSWER' };
  }
  if (label.includes('cancel') || session.eventOriginator === 'local') {
    return { status: 'CANCEL', hangup_cause: 'ORIGINATOR_CANCEL' };
  }
  return { status: 'FAILED', hangup_cause: 'NORMAL_TEMPORARY_FAILURE' };
};

/** A terminal WebRTC session rendered while the switch is still writing CDR. */
const optimisticLog = (session: DialpadSession) => {
  const outgoing = session.direction === 'outgoing';
  const startedAt = session.startedAt || session.endedAt || Date.now();
  const endedAt = session.endedAt || Date.now();
  const billsec = session.hasAnswered
    ? Math.max(0, Math.floor((endedAt - (session.connectedAt || startedAt)) / 1000))
    : 0;
  const terminal = optimisticStatus(session);
  return {
    id: `webrtc-${session.id}`,
    uuid: `webrtc-${session.id}`,
    sip_call_id: session.id,
    direction: outgoing ? 'Outbound' : 'Inbound',
    caller_id_number: outgoing ? session.extension || '' : session.remoteNumber,
    destination_number: outgoing ? session.remoteNumber : session.extension || '',
    start_stamp: new Date(startedAt).toISOString(),
    answer_stamp: session.hasAnswered
      ? new Date(session.connectedAt || startedAt).toISOString()
      : null,
    end_stamp: new Date(endedAt).toISOString(),
    billsec,
    billsectotal: billsec,
    ...terminal,
    __optimistic_webrtc: true,
  };
};

const logIdentity = (log: any) =>
  String(log?.sip_call_id || log?.uuid || log?.call_uuid || log?.id || '').trim();

const containsAuthoritativeCall = (raw: any, pending: DialpadSession) => {
  const ids = new Set(
    [
      pending.id,
      pending.liveCallData?.sip_call_id,
      pending.liveCallData?.call_uuid,
      pending.liveCallData?.uuid,
    ]
      .map((value) => String(value || '').trim())
      .filter(Boolean),
  );
  const pendingNumber = digitsOf(pending.remoteNumber);
  const pendingStartedAt = Number(pending.startedAt) || 0;

  return getEntryLogs(raw).some((log: any) => {
    const identity = logIdentity(log);
    if (identity && ids.has(identity)) return true;
    if (!pendingNumber || digitsOf(getEntryRawNumber(log)) !== pendingNumber) return false;
    const stamp = sortStamp(log);
    return Boolean(stamp && pendingStartedAt && Math.abs(stamp - pendingStartedAt) <= 8_000);
  });
};

const withOptimisticCalls = (rows: any[], pendingCalls: DialpadSession[]) => {
  const next = [...rows];
  pendingCalls.forEach((pending) => {
    if (next.some((raw) => containsAuthoritativeCall(raw, pending))) return;
    const pendingNumber = digitsOf(pending.remoteNumber);
    const groupIndex = next.findIndex(
      (raw) => pendingNumber && digitsOf(getEntryRawNumber(raw)) === pendingNumber,
    );
    const log = optimisticLog(pending);

    if (groupIndex < 0) {
      next.unshift({ ...log, count: 1, call_logs: [log] });
      return;
    }

    const group = next[groupIndex];
    const existingLogs = getEntryLogs(group);
    next[groupIndex] = {
      ...group,
      count: Math.max(Number(group?.count) || existingLogs.length || 0, existingLogs.length) + 1,
      call_logs: [...existingLogs, log],
    };
  });
  return next;
};

/**
 * The contact map is keyed by whatever the call log stored, which is not always
 * the same shape as the number we display — it may carry spaces, a leading "+",
 * or a country prefix the saved contact lacks. Looking up only the
 * space-stripped form meant saved contacts kept reading "Not in contacts", so
 * the usual variants are tried, then a digits-only match as a last resort.
 */
const digitsOf = (value: string) => value.replace(/\D/g, '');

const findContact = (contactsByNumber: Record<string, any>, rawNumber: string) => {
  if (!contactsByNumber || !rawNumber) return null;

  const stripped = rawNumber.replace(/ /g, '');
  for (const key of [rawNumber, stripped, stripped.replace(/^\+/, ''), `+${stripped}`]) {
    if (key && contactsByNumber[key]) return contactsByNumber[key];
  }

  const digits = digitsOf(rawNumber);
  if (digits.length < 7) return null;
  /* Same number only when the longer form carries nothing but a country code
     (up to 3 digits) in front of the shorter one. A 16-digit test number that
     happens to end in a saved contact's digits is not that contact. */
  const match = Object.keys(contactsByNumber).find((key) => {
    const keyDigits = digitsOf(key);
    if (keyDigits.length < 7) return false;
    const [longer, shorter] =
      keyDigits.length >= digits.length ? [keyDigits, digits] : [digits, keyDigits];
    return longer.endsWith(shorter) && longer.length - shorter.length <= 3;
  });
  return match ? contactsByNumber[match] : null;
};

const stampMs = (value: unknown): number => {
  if (!value) return 0;
  const parsed = moment(value as any);
  return parsed.isValid() ? parsed.valueOf() : 0;
};

/**
 * One row per merged call.
 *
 * A three-way merge leaves one leg per person in the log, each filed under that
 * person's number and tagged CONFERENCE with the conference's name
 * (cdr-ingest: conference_fields). The list groups by number, so one merged
 * call read as two unrelated calls - "Neel Sahani · Merged call" and "Umar
 * Ansari · Merged call". Every leg carrying the same conference becomes one
 * "Conference call" row that lists who was on it; a person's own row stays
 * out of the list while that conference is their latest call (their history
 * is one click away in the conference's details), and the agent's own leg
 * logged against the conference name is folded in as well.
 */
export const groupConferenceRows = (
  rows: ConsoleCallRow[],
  resolveName: ((number: string) => string) | undefined,
  timeZone: string,
): ConsoleCallRow[] => {
  type Leg = { row: ConsoleCallRow; log: any };
  type Group = {
    external: Leg[];
    onName: Leg[];
    parts: ConferencePart[];
    hostRows: ConsoleCallRow[];
    hostLegs: any[];
    legs: any[];
  };
  const groups = new Map<string, Group>();
  const groupOf = (key: string) => {
    const found = groups.get(key);
    if (found) return found;
    const created: Group = { external: [], onName: [], parts: [], hostRows: [], hostLegs: [], legs: [] };
    groups.set(key, created);
    return created;
  };
  const nameOf = (extension: string) => {
    const resolved = realNameOrEmpty(resolveName?.(extension) || '');
    return resolved && resolved !== extension ? resolved : extension ? `Ext ${extension}` : '';
  };
  const clean = (value: unknown) => String(value ?? '').trim();
  /* A person's extension: short digits, never the switch's 0000000000. */
  const isExtension = (value: string) => /^\d{2,6}$/.test(value) && !/^0+$/.test(value);
  /* Our side of a leg. On a merged call's row `caller_id_number` holds the
     outside number and `extension` the agent (call_history 2712, 6 Oct). */
  const extensionOf = (log: any) =>
    [clean(log?.extension), clean(log?.caller_id_number)].find(isExtension) || '';
  const mostCommon = (values: string[]) => {
    const counts = new Map<string, number>();
    values.filter(Boolean).forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
    return [...counts.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] || '';
  };
  const partFrom = (
    row: ConsoleCallRow,
    log: any,
    person: { name: string; number: string; byExtension: string; how: ConferencePart['how'] },
  ): ConferencePart => {
    const outcome = callOutcome(log);
    const joined = log?.answer_stamp || log?.start_stamp;
    return {
      row,
      leg: log,
      name: person.name,
      number: person.number,
      direction: String(log?.direction || '').toLowerCase() === 'inbound' ? 'in' : 'out',
      joinedAt: joined ? callTimeText(joined, timeZone) : '',
      leftAt: log?.end_stamp ? callTimeText(log.end_stamp, timeZone) : '',
      joinedMs: stampMs(joined) || stampMs(log?.start_stamp),
      talkSeconds: talkSeconds(log),
      byExtension: person.byExtension,
      byName: person.byExtension ? nameOf(person.byExtension) : '',
      how: person.how,
      outcomeLabel: outcome.label,
      outcomeTone: outcome.tone,
      hasRecording: isRecorded(log),
      hasTranscript: isTranscribed(log),
    };
  };
  const personName = (row: ConsoleCallRow) =>
    (row.name && row.name !== 'Unknown Contact' ? row.name : '') || row.number || 'Unknown Contact';

  /* 1. Legs the switch tagged with the conference: a person's own leg
     (forward_type CONFERENCE, filed under their number), and legs filed
     under the conference's name - the host's own, and any colleague who was
     on a call merged into it (call_history 2716/2717). */
  rows.forEach((row) => {
    getEntryLogs(row.raw).forEach((log: any) => {
      const onConferenceName = CONFERENCE_NAME.test(getEntryNumber(log));
      if (!onConferenceName && !isMergedLeg(log)) return;
      const key = conferenceKey(log);
      if (!key) return;
      const group = groupOf(key);
      group.legs.push(log);
      if (onConferenceName || row.detail === 'Merged call') group.onName.push({ row, log });
      else group.external.push({ row, log });
    });
  });

  /* Every leg tied to a conference, so a person's own row can step aside
     when one of them is their latest call. */
  const attached = new Set<any>();

  groups.forEach((group) => {
    /* The host: the agent on the conference's outside legs, else the most
       common extension among the legs on its name. */
    const host =
      mostCommon(group.external.map(({ log }) => extensionOf(log))) ||
      mostCommon(group.onName.map(({ log }) => extensionOf(log)));
    group.external.forEach(({ row, log }) => {
      if (group.parts.some((part) => part.leg === log)) return;
      attached.add(log);
      group.parts.push(
        partFrom(row, log, {
          name: personName(row),
          number: row.number,
          byExtension: extensionOf(log) || host,
          how: 'merged',
        }),
      );
    });
    group.onName.forEach(({ row, log }) => {
      attached.add(log);
      const extension = extensionOf(log);
      if (!extension || extension === host) {
        if (!group.hostRows.includes(row)) group.hostRows.push(row);
        if (!group.hostLegs.includes(log)) group.hostLegs.push(log);
        return;
      }
      /* A colleague's own leg into the conference. */
      if (group.parts.some((part) => part.number === extension)) return;
      group.parts.push(
        partFrom(row, log, { name: nameOf(extension), number: extension, byExtension: host, how: 'merged' }),
      );
    });
  });

  /* 2. People dialled INTO a running conference (Add call while in it, by the
     host or any member) carry no conference tag: the switch dials them with
     "conference <name> dial loopback/<number>" and the record looks like a
     plain outgoing call (call_history 2714/2715, Umar added by ext 7242).
     Such a leg belongs to a conference when it started while that
     conference was running and either ended within seconds of its end -
     everyone drops together when the host ends it - or carries the dial-in
     marker (extension 0000000000, or its own number). The switch also writes
     a second record of the same leg; both are folded into one person. */
  const DIAL_IN_SLACK_MS = 5000;
  const windows = [...groups.entries()]
    .filter(([, group]) => group.parts.length || group.hostRows.length)
    .map(([key, group]) => {
      const starts = group.legs.map((leg) => stampMs(leg?.start_stamp)).filter(Boolean);
      const ends = group.legs.map((leg) => stampMs(leg?.end_stamp)).filter(Boolean);
      return {
        key,
        group,
        start: starts.length ? Math.min(...starts) : 0,
        end: ends.length ? Math.max(...ends) : 0,
      };
    })
    .filter((w) => w.start && w.end);
  if (windows.length) {
    rows.forEach((row) => {
      getEntryLogs(row.raw).forEach((log: any) => {
        if (attached.has(log) || isMergedLeg(log) || CONFERENCE_NAME.test(getEntryNumber(log))) return;
        const start = stampMs(log?.start_stamp);
        const end = stampMs(log?.end_stamp);
        if (!start || !end) return;
        const extension = clean(log?.extension);
        const dialInMarker =
          /^0+$/.test(extension) || (digitsOf(extension).length > 6 && digitsOf(extension) === digitsOf(row.number));
        const match = windows.find(
          (w) =>
            start > w.start &&
            start < w.end &&
            end <= w.end + DIAL_IN_SLACK_MS &&
            (Math.abs(end - w.end) <= DIAL_IN_SLACK_MS || dialInMarker),
        );
        if (!match) return;
        attached.add(log);
        const number = row.number;
        const twin = match.group.parts.find(
          (part) =>
            digitsOf(part.number) === digitsOf(number) &&
            Math.abs(stampMs(part.leg?.start_stamp) - start) <= 3000,
        );
        if (twin) return;
        match.group.parts.push(
          partFrom(row, log, { name: personName(row), number, byExtension: '', how: 'added' }),
        );
      });
    });
  }

  const hidden = new Set<ConsoleCallRow>();
  rows.forEach((row) => {
    const logs = getEntryLogs(row.raw);
    if (attached.has(newestLog(row.raw, logs))) hidden.add(row);
  });
  const conferenceRows: ConsoleCallRow[] = [];
  groups.forEach((group, key) => {
    if (!group.parts.length) return;
    const parts = [...group.parts].sort((a, b) => a.joinedMs - b.joinedMs);
    const allLegs = [...group.legs, ...parts.map((part) => part.leg)];
    const starts = allLegs.map((leg) => stampMs(leg?.start_stamp)).filter(Boolean);
    const ends = allLegs.map((leg) => stampMs(leg?.end_stamp)).filter(Boolean);
    const startMs = starts.length ? Math.min(...starts) : parts[0].joinedMs;
    const endMs = ends.length ? Math.max(...ends) : 0;
    const startLeg = allLegs.find((leg) => stampMs(leg?.start_stamp) === startMs) || parts[0].leg;
    const lengthSeconds = endMs && startMs ? Math.max(0, Math.round((endMs - startMs) / 1000)) : 0;
    const first = parts[0];
    const answered = parts.find((part) => part.talkSeconds > 0) || first;
    const host =
      mostCommon(parts.filter((part) => part.how === 'merged').map((part) => part.byExtension)) ||
      first.byExtension;
    group.hostRows.forEach((row) => hidden.add(row));

    conferenceRows.push({
      id: `conf:${key}`,
      raw: { ...startLeg, start_stamp: startLeg?.start_stamp, conference_key: key },
      direction: first.direction,
      outcome: callOutcome(answered.leg).key,
      outcomeLabel: answered.outcomeLabel,
      outcomeDetail: `${parts.length} ${parts.length === 1 ? 'person' : 'people'} on this call`,
      outcomeTone: answered.outcomeTone,
      name: 'Conference call',
      number: '',
      time: timeLabel(startLeg?.start_stamp, timeZone),
      timeShort: shortStamp(startLeg?.start_stamp, timeZone),
      duration: lengthSeconds > 0 ? formatDuration(lengthSeconds) : '—',
      topic: '',
      contactId: null,
      callCount: parts.length,
      isDirectoryMatch: true,
      detail: parts.map((part) => part.name).join(', '),
      hasRecording: parts.some((part) => part.hasRecording),
      hasTranscript: parts.some((part) => part.hasTranscript),
      hasVoicemail: false,
      logData: {
        main: startLeg,
        count: allLegs.length,
        acc_logs: allLegs,
        number: '',
      },
      conference: {
        key,
        parts,
        startedAt: startMs ? callTimeText(startLeg?.start_stamp, timeZone) : '',
        endedAt: endMs ? callTimeText(new Date(endMs).toISOString(), timeZone) : '',
        lengthSeconds,
        hostExtension: host,
        hostName: host ? nameOf(host) : '',
        hostLegs: group.hostLegs,
      },
    });
  });

  if (!conferenceRows.length) return rows;
  return [...rows.filter((row) => !hidden.has(row)), ...conferenceRows].sort(
    (a, b) => sortStamp(b.raw) - sortStamp(a.raw),
  );
};

export const toCallRow = (
  raw: any,
  contactsByNumber: Record<string, any>,
  /* Extensions are never in the contact book — the users directory is the only
     place a colleague's name lives, so without this every internal call in the
     list read "Not in contacts". */
  resolveName?: (number: string) => string,
  timeZone = 'UTC',
): ConsoleCallRow => {
  const accLogs = getEntryLogs(raw);
  /* One row stands for every call to this number, and what it says about "the
     call" — direction, time, length, recorded — is the most recent one. The
     entry's own fields are aggregates across the whole group. */
  const latest = newestLog(raw, accLogs);

  const outcome = callOutcome(latest);
  const rawDirection = outcome.direction.toLowerCase();
  const direction: ConsoleCallRow['direction'] =
    outcome.key === 'missed' ? 'miss' : outcome.direction === 'Outbound' ? 'out' : 'in';

  const rawNumber = getEntryNumber(raw);
  const special = specialDestination(rawNumber, resolveName);
  const number = special ? special.number : rawNumber;
  const contact = special ? {} : findContact(contactsByNumber, getEntryRawNumber(raw)) || {};
  const savedName = contact?.first_name
    ? `${contact.first_name}${contact.last_name ? ` ${contact.last_name}` : ''}`.trim()
    : String(contact?.name || '').trim();
  /* `contact_name`/`caller_id_name` on the row do NOT reliably identify the
     other party — for a call started in the web phone the switch stamps the
     agent's own name there (it means "received by", not "calling from"), so
     showing it as this row's identity attached the agent's name to numbers
     that were never saved as a contact. Only a real saved-contact match earns
     a name here; everyone else reads "Unknown Contact", same as the legacy
     Phone page. */
  /* The API resolves an extension to its owner's name server-side and returns
     it on the row. Use the side that is the OTHER party — `from_display_name`
     is our own extension, so it would caption every call with the agent's own
     name. Only `phone-call-list` currently omits these (the report endpoint
     fills them in), so this is a no-op there until the switch's own rows carry
     them; the directory lookup below still covers real extensions. */
  const apiName = realNameOrEmpty(
    rawDirection === 'outbound'
      ? raw?.to_display_name
      : raw?.caller_id_display_name || raw?.to_display_name,
  );
  const directoryName = savedName ? '' : resolveName?.(number) || '';
  const contactName = savedName || apiName || directoryName;

  return {
    id: String(raw?.uuid || raw?.id || raw?.sip_call_id || `${number}-${raw?.start_stamp}`),
    raw,
    direction,
    outcome: outcome.key,
    outcomeLabel: outcome.label,
    outcomeDetail: outcome.detail,
    outcomeTone: outcome.tone,
    name: special?.name || contactName || 'Unknown Contact',
    number,
    time: timeLabel(latest?.start_stamp || raw?.start_stamp, timeZone),
    timeShort: shortStamp(latest?.start_stamp || raw?.start_stamp, timeZone),
    /* The LATEST call's talk time, not the group's total. A call nobody
       answered has no length worth showing — printing its ring time reads as a
       conversation that never happened. */
    duration: secondsToClock(latest),
    topic:
      String(raw?.disposition || raw?.queue_name || '').trim() ||
      (isMergedLeg(raw) && !special ? 'Merged call' : ''),
    contactId: contact?.id || null,
    callCount: Math.max(Number(raw?.count) || accLogs.length || 1, 1),
    /* A directory match is a real identity even though it has no contact
       record, so the row must not offer to "add" it as one. */
    isDirectoryMatch: Boolean(special || directoryName || apiName),
    detail: special?.detail,
    /* Whether THIS row's call was recorded — the latest one. Asking "did any of
       the 92 have a recording" put a Recorded badge on a row whose own call had
       none, which sent people to a player that had nothing to play. */
    hasRecording: isRecorded(latest),
    /* Same rule as the recording badge, and for the same reason: the latest
       call, not "any of them". */
    hasTranscript: isTranscribed(latest),
    hasVoicemail: isVoicemail(latest),
    logData: {
      main: raw,
      count: raw?.count ?? accLogs.length,
      acc_logs: accLogs,
      number,
    },
  };
};

type Props = {
  selectedId: string | null;
  selectedCall: ConsoleCallRow | null;
  onSelect: (row: ConsoleCallRow) => void;
  onSelectedRefresh: (row: ConsoleCallRow) => void;
  source: ConsoleLogSource;
  onSourceChange: (source: ConsoleLogSource) => void;
  liveNumber?: string;
  pendingCalls?: DialpadSession[];
  /** 'tab': inside a tab of the phone card, which already names the source,
      so the column's own title and source tabs are left out. */
  variant?: 'column' | 'tab';
};

const CallListColumn = ({
  selectedId,
  selectedCall,
  onSelect,
  onSelectedRefresh,
  source,
  onSourceChange,
  liveNumber,
  pendingCalls = [],
  variant = 'column',
}: Props) => {
  const { dial } = useConsoleDialer();
  const [direction, setDirection] = useState<'all' | 'in' | 'out' | 'miss'>('all');
  const [search, setSearch] = useState('');
  const [dropdownVal, setDropdownVal] = useState(() => ({
    ...dropdownCallInitialVal,
    /* Opens on recent calls rather than a calendar day: a phone's call list
       is "who did I talk to lately". Pages of 50, newest first, so the last
       few hundred are a scroll away; the menu still narrows to a day. */
    date_type: 'Last 30 Days',
    value: handleDate('Last 30 Days'),
  }));
  const { data: contactsByNumber } = useFetchContact();
  const { resolveName } = useCallerName();
  const { timeZone } = useCompanyTimeZone();
  const { features } = useCompanyFeatures();
  const callAccess = features?.plan_features?.advance_call_management?.access;

  /* Searching here used to only look through calls that already happened, so
     someone with no call history yet (or a contact you have simply never
     called) was unfindable — the box could only ever answer "who have I
     talked to", not "who can I call". Same contact-book + extension-directory
     search the dialler's "Type a name or number" field already does, applied
     to this box too, and only on the Calls tab (a recording or voicemail
     search over contacts makes no sense). */
  const searchQuery = source === 'call' ? search.trim() : '';
  const { matches: contactHits } = useContactSuggestions(searchQuery);
  const { users: directoryUsers } = useUsersDirectory();
  const directoryHits = useMemo(() => {
    const q = searchQuery.toLowerCase();
    if (!q) return [] as { name: string; extension: string; role: string }[];
    return (directoryUsers || [])
      .map((u: any) => ({
        name: `${u?.first_name || ''} ${u?.last_name || ''}`.trim() || u?.email || 'User',
        extension: String(u?.extension || u?.user_info?.extension || '').trim(),
        role: u?.role || u?.department_name || 'Extension',
      }))
      .filter((u: any) => u.extension && `${u.name} ${u.extension}`.toLowerCase().includes(q))
      .slice(0, 6);
  }, [directoryUsers, searchQuery]);

  const filterDate = dropdownVal?.value || {};
  const activeDirection =
    DIRECTION_FILTERS.find((f) => f.key === direction) || DIRECTION_FILTERS[0];
  /* "Missed" is not a direction the switch records — it is derived from the
     hangup cause, or from an inbound call that never got a talk second. Asking
     the API to filter on direction='Missed' therefore returns nothing. Inbound
     and outbound are real values and stay server-side; missed is fetched
     unfiltered and narrowed below, on the same rule `toCallRow` already uses. */
  const filterMissedLocally = source !== 'voicemail' && direction === 'miss';
  // Voicemails were never direction-filtered on the old page; keep that.
  const directionFilter =
    source === 'voicemail' || filterMissedLocally ? [] : activeDirection.filter;

  /* The log endpoint can take several seconds. The first page of the last
     answer for this exact view is kept in sessionStorage (this tab only,
     gone when it closes) and shown at once on the next visit or reload,
     while the real request runs behind it and replaces it. */
  const listCacheKey = `console-call-list:${source}:${source === 'voicemail' ? 'all' : direction}:${filterDate?.from}:${filterDate?.to}`;
  const cachedFirstPage = useMemo(() => {
    try {
      const raw = window.sessionStorage.getItem(listCacheKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, [listCacheKey]);

  const { data, isPending, isFetching, fetchNextPage, hasNextPage, isFetchingNextPage, refetch } =
    useInfiniteQuery({
      queryKey: [
        'console-call-list',
        source,
        source === 'voicemail' ? 'all' : direction,
        filterDate?.from,
        filterDate?.to,
      ],
      initialData: cachedFirstPage
        ? { pages: [{ data: { data: { result: cachedFirstPage } } }], pageParams: [1] }
        : undefined,
      // Saved data counts as stale straight away, so the real fetch always runs.
      initialDataUpdatedAt: 0,
      queryFn: ({ pageParam = 1 }) =>
        fetchPhone({
          page: pageParam,
          limit: 50,
          type: source === 'call' ? undefined : source,
          filter: directionFilter,
          filter_date: {
            from: filterDate?.from,
            to: filterDate?.to,
            // the viewer's zone, so "Today" is the viewer's day, not UTC's
            timezone: filterDate?.timezone,
          },
          sort: { key: 'start_stamp', desc: true },
        }),
      initialPageParam: 1,
      getNextPageParam: (lastPage: any) => {
        const result = lastPage?.data?.data?.result;
        const { currentPage, totalPages } = result || {};
        if (!currentPage || !totalPages || currentPage >= totalPages) return undefined;
        return currentPage + 1;
      },
    });

  /* While the log loads, show the shape of the list instead of one spinner, and
     after a few seconds say plainly that the server is slow - otherwise a slow
     response reads as a broken page. */
  const [slowLoad, setSlowLoad] = useState(false);
  useEffect(() => {
    if (!isPending) {
      setSlowLoad(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setSlowLoad(true), 12000);
    return () => window.clearTimeout(timer);
  }, [isPending]);

  // Keep the newest first page for the next visit (see listCacheKey above).
  const freshFirstPage = data?.pages?.[0] as any;
  useEffect(() => {
    if (isFetching) return;
    const result = freshFirstPage?.data?.data?.result;
    if (!result?.rows) return;
    try {
      window.sessionStorage.setItem(listCacheKey, JSON.stringify(result));
    } catch {
      /* storage full or blocked: the list still works, just not instantly */
    }
  }, [freshFirstPage, isFetching, listCacheKey]);

  /* Live update: cdr-ingest (server 121) pushes one event per call it writes
     or merges. Re-running the existing query on that signal - rather than
     splicing the pushed row into the cache by hand - means pagination and
     whatever filter/date-range is active stay exactly as correct as a normal
     fetch, with no separate de-dup logic to get wrong. This fires once per
     real call, so it's far cheaper than any polling interval would be. */
  const { callHistoryLiveUpdate } = useSocketEvents();
  useEffect(() => {
    if (!callHistoryLiveUpdate) return;
    refetch();
  }, [callHistoryLiveUpdate?.receivedAt]);

  // The list endpoint skips contacts saved without a type; ask per number, as the call panel does.
  const unmatchedNumbers = useMemo(() => {
    const fetched = data?.pages.flatMap((page: any) => page?.data?.data?.result?.rows || []) || [];
    const numbers = fetched
      .map((raw: any) => getEntryRawNumber(raw).replace(/ /g, ''))
      .filter(
        (n: string) =>
          !specialDestination(n) && digitsOf(n).length > 6 && !findContact(contactsByNumber || {}, n),
      );
    return Array.from(new Set(numbers));
  }, [data, contactsByNumber]);

  const contactInfoResults = useQueries({
    queries: unmatchedNumbers.map((number) => ({
      queryKey: ['console-contact-info', number],
      queryFn: () =>
        getContactInfoV1({ type: 'phone', phone: number.startsWith('+') ? number : `+${number}` }),
      select: (response: any) => {
        const found = response?.data?.data?.result ?? response?.data?.data ?? null;
        return found?.name?.first || found?.name?.last ? found : null;
      },
      staleTime: 5 * 60 * 1000,
      enabled: Boolean(contactsByNumber),
    })),
  });

  const contactsWithLookups = useMemo(() => {
    const merged: Record<string, any> = { ...(contactsByNumber || {}) };
    unmatchedNumbers.forEach((number, i) => {
      const found: any = contactInfoResults[i]?.data;
      if (!found) return;
      merged[number] = {
        id: found?._id || found?.id,
        first_name: found?.name?.first || '',
        last_name: found?.name?.last || '',
        name: `${found?.name?.first || ''} ${found?.name?.last || ''}`.trim(),
      };
    });
    return merged;
  }, [contactsByNumber, unmatchedNumbers, contactInfoResults.map((r) => r.dataUpdatedAt).join()]);

  const rows = useMemo(() => {
    const fetched =
      data?.pages.flatMap((page: any) => page?.data?.data?.result?.rows || []) || ([] as any[]);
    const visiblePending =
      source !== 'call'
        ? []
        : pendingCalls.filter((session) => {
            if (direction === 'all') return true;
            if (direction === 'out') return session.direction === 'outgoing';
            if (direction === 'in') return session.direction === 'incoming';
            return session.direction === 'incoming' && !session.hasAnswered;
          });
    const flat = withOptimisticCalls(fetched, visiblePending);

    /* The API already groups repeat calls: one entry per number, carrying its
       `call_logs` and a `count`. Keep that grouping. Ringing the same person
       five times is five rows of the same name and number, which buries the
       rest of the day's calls; one row carrying "(5)" says the same thing and
       opening it lists every leg — that list is what the record view on the
       right already renders. */
    const mapped = flat
      .map((raw: any, index: number) => {
        const row = toCallRow(raw, contactsWithLookups, resolveName, timeZone);
        /* Two groups can share every field the id is built from. A positional
           suffix keeps React keys unique so neither row disappears. */
        return { ...row, id: `${row.id}#${index}` };
      })
      .map((row, _i, all) => {
        // Name the other legs of a merged call on its conference row.
        if (row.detail !== 'Merged call') return row;
        const key = conferenceKey(row.raw);
        // The row's own party: the number this leg first dialled, once the CDR writer records it.
        const own = String(row.raw?.display_caller_number || '').trim();
        const ownParty =
          digitsOf(own).length >= 7
            ? (() => {
                const c = findContact(contactsWithLookups, own);
                return (c?.name || `${c?.first_name || ''} ${c?.last_name || ''}`.trim() || own) as string;
              })()
            : resolveName?.(own) && resolveName(own) !== own && own !== String(row.raw?.caller_id_number || '')
              ? resolveName(own)
              : '';
        const parties = Array.from(
          new Set(
            [
              ownParty,
              ...all
                .filter((o) => o !== row && key && conferenceKey(o.raw) === key)
                .map((o) => (o.name && o.name !== 'Unknown Contact' ? o.name : o.number)),
            ].filter(Boolean),
          ),
        );
        return parties.length ? { ...row, detail: `With ${parties.join(', ')}` } : row;
      })
      .sort((a, b) => sortStamp(b.raw) - sortStamp(a.raw));

    /* A merged call is one row, not one per person on it (voicemails are
       never merged calls, so they keep their own list). */
    const grouped = source === 'voicemail' ? mapped : groupConferenceRows(mapped, resolveName, timeZone);
    const visible = filterMissedLocally
      ? grouped.filter((row) => row.direction === 'miss' || row.outcome === 'abandoned')
      : grouped;
    const q = search.trim().toLowerCase();
    if (!q) return visible;
    return visible.filter((r) =>
      `${r.name} ${r.number} ${r.topic} ${r.detail || ''} ${(r.conference?.parts || []).map((part) => part.number).join(' ')}`
        .toLowerCase()
        .includes(q.replace(/^\+/, '')),
    );
  }, [
    data,
    contactsWithLookups,
    search,
    filterMissedLocally,
    resolveName,
    timeZone,
    pendingCalls,
    source,
    direction,
  ]);

  /* A selected row is a snapshot from the moment it was clicked. Socket
     refreshes replace `rows`, but React will not replace that snapshot by
     itself. Reconcile it by id first and by normalized phone number as a
     fallback (the grouped row id can change when a newer CDR becomes the
     representative row). Only publish a real revision, avoiding a render
     loop and leaving an opened call alone when unrelated numbers update. */
  useEffect(() => {
    if (!selectedCall) return;
    const selectedDigits = digitsOf(selectedCall.number);
    const fresh =
      rows.find((row) => row.id === selectedId) ||
      rows.find((row) => selectedDigits && digitsOf(row.number) === selectedDigits);
    if (!fresh) return;

    const oldLegs = selectedCall.logData?.acc_logs?.length || 0;
    const freshLegs = fresh.logData?.acc_logs?.length || 0;
    const changed =
      fresh.callCount !== selectedCall.callCount ||
      freshLegs !== oldLegs ||
      fresh.time !== selectedCall.time ||
      fresh.duration !== selectedCall.duration ||
      fresh.outcome !== selectedCall.outcome ||
      fresh.outcomeDetail !== selectedCall.outcomeDetail;

    if (changed) onSelectedRefresh(fresh);
  }, [rows, selectedId, selectedCall, onSelectedRefresh]);

  /* liveNumber is just the other party's number on the in-progress session —
     it has no call id to match against, so every past call to/from that same
     number would otherwise get tagged "Live now" too. Only the most recent
     matching row (rows are already sorted newest-first) is the actual call. */
  const liveRowId = useMemo(() => {
    if (!liveNumber) return null;
    const match = rows.find((row) => row.number && row.number.endsWith(liveNumber.slice(-7)));
    return match ? match.id : null;
  }, [rows, liveNumber]);

  const sources: { key: ConsoleLogSource; label: string; show: boolean }[] = [
    { key: 'call', label: 'Calls', show: true },
    { key: 'recording', label: 'Recordings', show: Boolean(callAccess?.RECORDING) },
    { key: 'voicemail', label: 'Voicemails', show: true },
  ];

  const dateFilter = (
    <div className="console-datefilter">
      <DateDropdown
        dropdownVal={dropdownVal}
        setDropdownVal={setDropdownVal}
        customPickerPlacement="bottom"
      />
    </div>
  );

  return (
    <div className={`col calls${variant === 'tab' ? ' pc-list' : ''}`}>
      <div className="col-head">
        {variant === 'column' ? (
          <>
        {/* The column heading said "Calls" directly above a "Calls" tab, which
            named the tab twice and the column not at all. The date range sits
            here now, in place of an icon button that was a Refresh action
            drawn with a merge glyph — it read as an unexplained filter icon,
            and the list already refetches whenever the date or tab changes. */}
        <div className="col-title">
          <h2>Phone</h2>
          {dateFilter}
        </div>

        {/* source tabs — same tabType values the old phone page sent */}
        <div className="panel-tabs source-tabs">
          {sources
            .filter((s) => s.show)
            .map((s) => (
              <button
                type="button"
                key={s.key}
                className={`ptab ${source === s.key ? 'on' : ''}`}
                onClick={() => onSourceChange(s.key)}
              >
                {s.label}
              </button>
            ))}
        </div>

          </>
        ) : null}

        {source !== 'voicemail' ? (
          <div className="pc-filter-row">
            <div className="seg" role="tablist" aria-label="Call direction">
              {DIRECTION_FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  role="tab"
                  aria-selected={direction === f.key}
                  className={direction === f.key ? 'on' : ''}
                  onClick={() => setDirection(f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* In the phone tab: direction toggle on top, then search and the date
            range together on one row under it. */}
        {variant === 'tab' ? (
          <div className="pc-search-row">
            <div className="search-mini">
              <Ic n="search" size={17} />
              <input
                placeholder={
                  source === 'call'
                    ? 'Search contacts & calls…'
                    : source === 'recording'
                      ? 'Search recordings, name or number…'
                      : 'Search voicemails, name or number…'
                }
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={source === 'call' ? 'Search contacts and calls' : 'Search calls'}
              />
            </div>
            {dateFilter}
          </div>
        ) : null}

        {variant === 'column' ? (
          <div className="search-mini">
            <Ic n="search" size={13} />
            <input
              placeholder={source === 'call' ? 'Search contacts & calls…' : 'Search calls…'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={source === 'call' ? 'Search contacts and calls' : 'Search calls'}
            />
          </div>
        ) : null}
      </div>

      <div className="list">
        {/* Showing the saved list while the fresh one loads: say it's refreshing. */}
        {isFetching && !isPending && !isFetchingNextPage ? (
          <div className="cr-refresh-bar" role="status" aria-label="Refreshing calls">
            <span className="cr-progress" aria-hidden="true">
              <i />
            </span>
          </div>
        ) : null}
        {isPending ? (
          <div className="cr-loading" role="status" aria-live="polite">
            <span className="cr-progress" aria-hidden="true">
              <i />
            </span>
            <p>
              Loading{' '}
              {source === 'voicemail' ? 'voicemails' : source === 'recording' ? 'recordings' : 'calls'}
              …
            </p>
            {slowLoad ? (
              <p className="cr-skel-note">
                The server is taking longer than usual to send your calls. They will appear here as soon as it answers.
              </p>
            ) : null}
          </div>
        ) : !rows.length ? (
          <div className="empty" style={{ height: 200 }}>
            <Ic n="search" size={30} />
            <p>
              No{' '}
              {source === 'voicemail'
                ? 'voicemails'
                : source === 'recording'
                  ? 'recordings'
                  : 'calls'}{' '}
              in this date range.
            </p>
          </div>
        ) : (
          <>
            {rows.map((row) => {
              const isLive = !!liveRowId && row.id === liveRowId;
              /* The grouped row is the contact's completed-call history. While
                 a new session with that contact is active, present the session
                 as the newest call instead of mixing its live badge with the
                 previous leg's Failed/Completed result, time and duration. */
              const displayedCallCount = row.callCount + (isLive ? 1 : 0);
              return (
                <div
                  key={row.id}
                  role="button"
                  tabIndex={0}
                  className={`call-row ${selectedId === row.id ? 'on' : ''} ${isLive ? 'live-now' : ''}`}
                  onClick={() => onSelect(row)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelect(row);
                    }
                  }}
                >
                  <div
                    className={`cr-av ${row.conference ? 'conf' : row.direction === 'miss' ? 'miss' : row.direction}`}
                  >
                    <Ic
                      n={
                        row.conference
                          ? 'users'
                          : row.direction === 'out'
                            ? 'phone-out'
                            : row.direction === 'miss'
                              ? 'phone-miss'
                              : 'phone-in'
                      }
                      size={16}
                    />
                  </div>
                  <div className="cr-body">
                    <div className="cr-top">
                      {/* `is-num` turns the ellipsis off. A shortened name is
                          still recognisable; a shortened number is not — it is
                          a different number. See .cr-name.is-num in the CSS. */}
                      <span
                        className={`cr-name ${row.contactId || row.isDirectoryMatch ? '' : 'is-num'}`}
                      >
                        {/* an unsaved number is its own title — don't print it twice.
                            Plain text, not a dial action: scanning the list used to
                            place a call the moment a number was brushed. The phone
                            button on the right is the only thing that dials. */}
                        {row.contactId || row.isDirectoryMatch ? (
                          row.name
                        ) : (
                          <NumberWithFlag number={row.number} className="num" />
                        )}
                      </span>
                      {/* OUTSIDE .cr-name on purpose: that span truncates with an
                          ellipsis, and a badge inside it was truncated too — "92"
                          arrived on screen as "9". One row stands for every call to
                          this number; opening it lists them all. */}
                      {displayedCallCount > 1 && !row.conference ? (
                        <span className="cr-count" title={`${displayedCallCount} calls`}>
                          {displayedCallCount}
                        </span>
                      ) : null}
                    </div>
                    {/* The line under the title carries everything about the
                        call that is not its title: who it was, on the left, and
                        when and how long, in the corner. The stamp used to sit
                        up on the title line, where a full international number
                        - which is never shortened - ran straight over it. */}
                    <div className="cr-num">
                      <span className="cr-who">
                        {row.conference ? (
                          <span className="cr-conf-people" title={row.detail}>
                            {row.detail}
                          </span>
                        ) : row.detail ? (
                          <span className="num">{row.detail}</span>
                        ) : row.contactId || row.isDirectoryMatch ? (
                          <NumberWithFlag number={row.number} className="num" />
                        ) : (
                          <span style={{ color: 'var(--ink-4)' }}>Not in contacts</span>
                        )}
                      </span>
                      <span className="cr-when num" title={isLive ? 'In progress' : row.time}>
                        {!isLive && row.duration !== '—' ? (
                          <span className="cr-dur">{row.duration}</span>
                        ) : null}
                        <span className="cr-time">
                          {isLive ? 'Now' : row.timeShort || row.time}
                        </span>
                      </span>
                    </div>
                    {row.topic ? (
                      <div
                        className="cr-num"
                        style={{ marginTop: 3, color: 'var(--ink-4)', fontSize: 11 }}
                      >
                        {row.topic}
                      </div>
                    ) : null}
                    <div className="cr-tags">
                      {isLive ? (
                        <span className="tag pos">Live now</span>
                      ) : (
                        <>
                          {row.conference ? (
                            <span className="tag acc" title={row.outcomeDetail}>
                              <Ic n="users" size={9} /> Conference · {row.conference.parts.length}{' '}
                              {row.conference.parts.length === 1 ? 'person' : 'people'}
                            </span>
                          ) : null}
                          <span
                            className={`tag ${row.outcomeTone}`}
                            title={row.outcomeDetail}
                          >
                            {row.outcomeLabel}
                          </span>
                          {/* One badge, not two. A voicemail IS a recording - the
                              message is the recording - so a row carrying both said
                              the same thing twice and buried the part that matters.
                              Voicemail wins when it applies, because "they left a
                              message" is what you act on; "Recorded" is what a call
                              somebody actually answered has. */}
                          {row.hasVoicemail ? (
                            <span className="tag warn">
                              <Ic n="vm" size={9} /> Voicemail
                            </span>
                          ) : row.hasRecording ? (
                            <span className="tag acc">
                              <Ic n="rec" size={9} /> Recorded
                            </span>
                          ) : null}
                          {/* `ai`, not `neu`: a transcript is produced by the
                              speech service, and the console already has a palette
                              for that. Grey read as "disabled" beside the
                              Recorded badge and the two were hard to tell apart. */}
                          {row.hasTranscript ? (
                            <span className="tag ai">
                              <Ic n="transcript" size={9} /> Transcript
                            </span>
                          ) : null}
                        </>
                      )}
                    </div>
                  </div>
                  {row.number ? (
                    <button
                      type="button"
                      className="cr-call"
                      aria-label={`Call ${row.name || row.number}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        dial(row.number);
                      }}
                    >
                      <Ic n="phone" size={14} />
                    </button>
                  ) : null}
                </div>
              );
            })}
            {hasNextPage ? (
              <div style={{ padding: 12 }}>
                <button
                  type="button"
                  className="btn ghost sm"
                  style={{ width: '100%' }}
                  disabled={isFetchingNextPage}
                  onClick={() => fetchNextPage()}
                >
                  {isFetchingNextPage ? 'Loading…' : 'Load more'}
                </button>
              </div>
            ) : null}
          </>
        )}

        {/* Contacts, then directory - after the calls above, in the same
           list, styled as the same kind of row rather than a separate boxed
           section. Rendered here rather than inside the branch above so they
           still show when nothing in the date range matched a call: a saved
           contact or colleague someone hasn't called yet is exactly what this
           is for. */}
        {contactHits.map((c) => (
          <div
            key={c.id || c.phone}
            role="button"
            tabIndex={0}
            className="call-row"
            onClick={() => c.phone && dial(c.phone)}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && c.phone) {
                e.preventDefault();
                dial(c.phone);
              }
            }}
          >
            <div className="cr-av out">{initialsOf(c.name) || <Ic n="phone" size={14} />}</div>
            <div className="cr-body">
              <div className="cr-top">
                <span className="cr-name">{c.name || c.phone}</span>
              </div>
              {c.name ? (
                <div className="cr-num">
                  <NumberWithFlag number={c.phone} className="num" />
                </div>
              ) : null}
            </div>
            {c.phone ? (
              <button
                type="button"
                className="cr-call"
                aria-label={`Call ${c.name || c.phone}`}
                onClick={(e) => {
                  e.stopPropagation();
                  dial(c.phone);
                }}
              >
                <Ic n="phone" size={14} />
              </button>
            ) : null}
          </div>
        ))}

        {directoryHits.map((d) => (
          <div
            key={d.extension}
            role="button"
            tabIndex={0}
            className="call-row"
            onClick={() => dial(d.extension)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                dial(d.extension);
              }
            }}
          >
            <div className="cr-av in">{initialsOf(d.name) || <Ic n="phone" size={14} />}</div>
            <div className="cr-body">
              <div className="cr-top">
                <span className="cr-name">{d.name}</span>
              </div>
              <div className="cr-num">
                {d.role} · <span className="num">ext {d.extension}</span>
              </div>
            </div>
            <button
              type="button"
              className="cr-call"
              aria-label={`Call ${d.name}`}
              onClick={(e) => {
                e.stopPropagation();
                dial(d.extension);
              }}
            >
              <Ic n="phone" size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export default CallListColumn;
