import { useCallback } from 'react';
import { normalizeCallNumber } from '@/lib/call-number';
import { getUserNameByExtension } from '@/lib/extension-utility';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { callTalkSeconds, callWaitSeconds, isMissedCall, isQueueCall } from '@/hooks/use-call-stats';
import { fmtPhone } from '../kit/format';

/* What one call looks like in Analytics › Calls & numbers, whichever list it
   came from: the call list and the internal call list (today's sources, field
   names as tenant-api writes them), or the exact paged list
   (server/analytics-kits/CONTRACT-calls-list.md). The table, its export and
   the details panel all read this one shape. */

export type Dir = 'in' | 'out' | 'internal' | 'missed' | 'voicemail' | 'blocked';

export const DIR: Record<Dir, { label: string; icon: 'arrow-in' | 'arrow-out' | 'miss' | 'vm' | 'merge' | 'shield' }> = {
  in: { label: 'Incoming', icon: 'arrow-in' },
  out: { label: 'Outgoing', icon: 'arrow-out' },
  internal: { label: 'Internal', icon: 'merge' },
  missed: { label: 'Missed', icon: 'miss' },
  voicemail: { label: 'Voicemail', icon: 'vm' },
  blocked: { label: 'Blocked', icon: 'shield' },
};
/** Which way a call went, apart from how it ended: the Direction column and the details title. */
export type Kind = 'in' | 'out' | 'internal' | 'blocked';
export const dirTone = (d: Dir) => (d === 'missed' || d === 'blocked' ? 'var(--crit)' : d === 'voicemail' ? 'var(--accent-ink)' : 'var(--ink)');

export interface Party {
  name: string;
  /** A phone number: the outside number, or the company number a call used. Never an extension. */
  number: string;
  /** The extension, when this side is a person on the phone system. */
  ext?: string;
}

const EXT_RE = /^\d{1,6}$/;
const cleanExt = (v: unknown) => String(v ?? '').trim().replace(/_[A-Za-z]+$/, '');
/** One side of a call from its extension and its number: an extension-length number is the extension. */
const partyFrom = (name: string, extension: unknown, number: unknown): Party => {
  const n = num(number);
  let e = cleanExt(extension);
  if (!e && EXT_RE.test(n)) e = n;
  return { name, number: n && n !== e && !EXT_RE.test(n) ? n : '', ext: EXT_RE.test(e) ? e : '' };
};
export type Outcome = { label: string; tone: string };

export interface CallView {
  /** The call's sipcall_id: what report/history/:uuid (the call's legs) takes. */
  id: string;
  /** One leg's xml_cdr_uuid when the list sent it (recaps are stored by it). */
  cdr: string;
  start: string;
  /** Direction and outcome together (a missed incoming call is 'missed'): the icon, tone and Call history tab. */
  dir: Dir;
  /** Direction alone: what the Direction column, the CSV and the details title say. */
  kind: Kind;
  outcome: Outcome;
  from: Party;
  to: Party;
  agent: Party;
  did: string;
  route: { type: string; name: string } | null;
  talk: number;
  /** null: not a figure for this kind of call; undefined: the switch did not measure it. */
  wait: number | null | undefined;
  mos: number | null;
  charge: number | null;
  hasRecording: boolean | null;
  legs: number | null;
}

export const ROUTE_LABEL: Record<string, string> = {
  QUEUE: 'Queue',
  IVR: 'IVR',
  DEPARTMENT: 'Ring group',
  GROUP: 'Ring group',
  RING_GROUP: 'Ring group',
  CAMPAIGN: 'Campaign',
  CONFERENCE: 'Conference',
  MESSAGE: 'Announcement',
  AI: 'AI agent',
};

const num = (v: unknown) => normalizeCallNumber(v);
const measured = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/* Today's lists ------------------------------------------------------------ */

const isLocal = (r: any) => String(r?.direction || '').toLowerCase() === 'local';
export const dirOf = (r: any): Dir => {
  const d = String(r?.direction || '').toLowerCase();
  if (d === 'blocked' || ['BLOCKED', 'SPAM'].includes(String(r?.status || '').toUpperCase())) return 'blocked';
  if (Number(r?.is_voicemail) === 1 || String(r?.forward_type || '').toUpperCase() === 'VOICEMAIL') return 'voicemail';
  if (d === 'local') return 'internal';
  if (d === 'missed') return 'missed';
  return d === 'outbound' ? 'out' : 'in';
};

export const kindOf = (r: any): Kind => {
  const d = dirOf(r);
  if (d === 'blocked') return 'blocked';
  const raw = String(r?.direction || '').toLowerCase();
  if (raw === 'local') return 'internal';
  if (raw === 'outbound') return 'out';
  return d === 'internal' || d === 'out' ? d : 'in';
};

export const outcomeOf = (r: any): Outcome => {
  const d = dirOf(r);
  const talk = callTalkSeconds(r);
  if (d === 'blocked') return { label: 'Blocked', tone: 'mute' };
  if (d === 'voicemail') return { label: 'Voicemail', tone: 'info' };
  if (isQueueCall(r) && d !== 'out' && isMissedCall(r)) return { label: 'Abandoned', tone: 'warn' };
  if (d === 'missed' || (d === 'in' && talk === 0)) return { label: 'Missed', tone: 'crit' };
  if (talk === 0) return { label: 'Not answered', tone: 'warn' };
  return { label: 'Answered', tone: 'good' };
};

export const routeOf = (r: any) => {
  const t = String(r?.forward_type || '').toUpperCase();
  if (!ROUTE_LABEL[t] || !r?.forward_name) return null;
  return { type: ROUTE_LABEL[t], name: String(r.forward_name) };
};

const waitOf = (r: any) => {
  const d = dirOf(r);
  if (d === 'out' || d === 'internal') return null;
  /* Only the switch's own measurement: total minus talk is not a wait (see use-call-stats). */
  if (r?.waitsec === null || r?.waitsec === undefined || r?.waitsec === '') return undefined;
  return callWaitSeconds(r);
};

/** Names for extensions, from the people directory. */
export const useNameOfExt = () => {
  const { users = [] } = useUsersDirectory() as any;
  return useCallback((e: unknown) => (e ? getUserNameByExtension(users, String(e), '') : ''), [users]);
};

/** Who was on each side of a row of the call list (or one leg of a call). */
export const partiesOf = (r: any, ext: (e: unknown) => string): { from: Party; to: Party; agent: Party; did: string } => {
  const d = dirOf(r);
  const extension = String(r?.extension || '');
  const agent = { name: ext(extension), number: extension };
  const other = num(r?.display_caller_number) || num(r?.caller_id_number);
  const contact = String(r?.contact_name || '');
  if (isLocal(r) || d === 'internal') {
    const f = num(r?.caller_id_number) || extension;
    const t = num(r?.destination_number) || num(r?.display_caller_number);
    return { from: partyFrom(ext(f), f, f), to: partyFrom(ext(t), t, t), agent, did: '' };
  }
  if (d === 'out') {
    const t = num(r?.destination_number) || num(r?.display_caller_number);
    /* On an outgoing call contact_name is sometimes the person called (a lead or
       a contact) and sometimes the CALLER's own name, stamped by the switch. It
       names the callee only when it is not the caller's own name; otherwise the
       callee is named only if the dialled number is a company extension. */
    const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
    const callee = contact && !(agent.name && same(contact, agent.name)) ? contact : ext(t);
    const did = num(r?.via_did) && num(r?.via_did) !== extension ? num(r?.via_did) : '';
    /* The caller's own side: their extension, and the company number the call went out on when it was kept. */
    const shown = partyFrom(agent.name, extension, r?.caller_id_number);
    return {
      from: { ...shown, number: shown.number || (EXT_RE.test(did) ? '' : did) },
      to: partyFrom(callee, EXT_RE.test(t) ? t : '', t),
      agent,
      did: did || shown.number,
    };
  }
  const route = routeOf(r);
  const dest = num(r?.forward_value) || num(r?.destination_number);
  /* On an incoming call nobody on an extension took, the recorder writes the
     CALLER's number into extension (UCaaS 3 id 508), so extension names a
     person only when it is extension-shaped and is not the caller's number. */
  const e = cleanExt(extension);
  const caller = num(r?.caller_id_number);
  const personTook = EXT_RE.test(e) && e !== caller && e !== other;
  /* The company number the caller dialled. */
  const destNumber = num(r?.destination_number);
  const company = num(r?.caller_destination) || num(r?.via_did) || (destNumber && !EXT_RE.test(destNumber) ? destNumber : '');
  const destExt = cleanExt(dest);
  const to: Party = route
    ? { name: route.name, number: company }
    : personTook
      ? partyFrom(ext(e), e, company)
      : EXT_RE.test(destExt) && destExt !== caller
        ? partyFrom(ext(destExt), destExt, company)
        : { name: String(r?.did_name || '').trim(), number: company };
  const missed = Number(r?.is_missed) === 1 || d === 'missed' || (d === 'in' && callTalkSeconds(r) === 0);
  return {
    from: partyFrom(contact || ext(other), '', other),
    to,
    agent: missed || !personTook ? { name: '', number: '' } : { name: ext(e), number: e },
    did: num(r?.via_did) || num(r?.destination_number),
  };
};

export const fromListRow = (r: any, ext: (e: unknown) => string): CallView => {
  const p = partiesOf(r, ext);
  const charge = Number(r?.chargeTotal) || Number(r?.charge) || 0;
  return {
    id: String(r?.sipcall_id || r?.id || ''),
    cdr: String(r?.xml_cdr_uuid || ''),
    start: r?.start_stamp,
    dir: dirOf(r),
    kind: kindOf(r),
    outcome: outcomeOf(r),
    ...p,
    route: routeOf(r),
    talk: callTalkSeconds(r),
    wait: waitOf(r),
    mos: measured(r?.mos),
    charge,
    hasRecording: r?.recording_file ? true : null,
    legs: Number(r?.count) || null,
  };
};

/* The exact list -------------------------------------------------------------- */

const OUTCOME: Record<string, Outcome> = {
  answered: { label: 'Answered', tone: 'good' },
  missed: { label: 'Missed', tone: 'crit' },
  abandoned: { label: 'Abandoned', tone: 'warn' },
  flowed_out: { label: 'Flowed out', tone: 'info' },
  voicemail: { label: 'Voicemail', tone: 'info' },
  not_answered: { label: 'Not answered', tone: 'warn' },
  blocked: { label: 'Blocked', tone: 'mute' },
};

const side = (s: any, ext: (e: unknown) => string): Party => {
  const extension = String(s?.extension || '');
  const number = num(s?.number) || extension;
  return { name: String(s?.name || '') || ext(extension), number };
};

/** A caller or callee from the exact list: name, extension and phone number kept apart. */
const partyOfSide = (s: any, ext: (e: unknown) => string): Party => {
  const p = partyFrom('', s?.extension, s?.number);
  return { ...p, name: String(s?.name || '') || ext(p.ext) };
};
/** The caller on an outgoing call shows the company number the call used when the row has one. */
const outFrom = (p: Party, did: string): Party => (p.number || !did || EXT_RE.test(did) ? p : { ...p, number: did });

export const fromExactRow = (r: any, ext: (e: unknown) => string): CallView => {
  const outcome = String(r?.outcome || '').toLowerCase();
  const direction = String(r?.direction || '').toLowerCase();
  const dir: Dir =
    outcome === 'blocked'
      ? 'blocked'
      : outcome === 'voicemail'
        ? 'voicemail'
        : direction === 'internal'
          ? 'internal'
          : direction === 'out'
            ? 'out'
            : outcome === 'missed' || outcome === 'abandoned'
              ? 'missed'
              : 'in';
  const kind: Kind = outcome === 'blocked' ? 'blocked' : direction === 'internal' ? 'internal' : direction === 'out' ? 'out' : 'in';
  const t = String(r?.route?.type || '').toUpperCase();
  const route = ROUTE_LABEL[t] && r?.route?.name ? { type: ROUTE_LABEL[t], name: String(r.route.name) } : null;
  const agent = side(r?.agent, ext);
  const charge = r?.charge === null || r?.charge === undefined || r?.charge === '' ? null : Number(r.charge) || 0;
  return {
    id: String(r?.sipcall_id || r?.id || ''),
    cdr: '',
    start: r?.start,
    dir,
    kind,
    outcome: OUTCOME[outcome] || { label: outcome ? outcome.replace(/_/g, ' ') : 'Not recorded', tone: 'mute' },
    from: outFrom(partyOfSide(r?.from, ext), direction === 'out' ? num(r?.did) : ''),
    to: partyOfSide(r?.to, ext),
    agent,
    did: num(r?.did) || (direction === 'out' ? partyOfSide(r?.from, ext).number : ''),
    route,
    talk: Math.max(0, Number(r?.talk_seconds) || 0),
    wait: direction === 'out' || direction === 'internal' ? null : r?.wait_seconds === null || r?.wait_seconds === undefined ? undefined : Number(r.wait_seconds) || 0,
    mos: measured(r?.mos),
    charge,
    hasRecording: r?.has_recording === undefined || r?.has_recording === null ? null : Boolean(r.has_recording),
    legs: Number(r?.legs) || null,
  };
};

/* Shared cells ------------------------------------------------------------------- */

export const Who = ({ p, none = 'Not recorded' }: { p: Party; none?: string }) => {
  const extText = p.ext ? `Ext ${p.ext}` : '';
  const number = fmtPhone(p.number);
  const main = p.name || number || extText;
  if (!main) return <span className="ab-muted">{none}</span>;
  const sub = [p.ext && main !== extText ? extText : '', number && main !== number ? number : ''].filter(Boolean).join(' · ');
  return (
    <div className="ab-ct-who">
      <span title={[main, sub].filter(Boolean).join(' · ')}>{main}</span>
      {sub ? <small>{sub}</small> : null}
    </div>
  );
};

export const partyText = (p: Party) => [p.name, p.ext ? `Ext ${p.ext}` : '', fmtPhone(p.number)].filter(Boolean).join(' ');

/** Where Call history lists a call of this kind. */
export const historyTabFor = (d: Dir) =>
  d === 'internal' ? 'internal' : d === 'out' ? 'out' : d === 'missed' ? 'missed' : d === 'voicemail' ? 'voicemail' : d === 'in' ? 'in' : 'all';
