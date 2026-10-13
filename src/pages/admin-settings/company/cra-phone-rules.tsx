/* Company › Phone rules, after the owner's prototype (12 Oct 2026, Tab 1).
 *
 * Drawn on the form company-rules-form.tsx owns: every control here reads and
 * writes the same react-hook-form paths the old SettingPermission screen did,
 * so the record a save sends is unchanged. What moved is where things are
 * edited: location, opening hours, the recording mode and the caller ID are
 * edited on the page instead of in four dialogs, with the prototype's glance
 * tiles, recording → transcription → monitoring pipeline and company control.
 *
 * Voicemail and the call supervision policy sit below this form on the page
 * (page-phone-rules.tsx); they save their own keys.
 */

import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useFormContext } from 'react-hook-form';
import {
  Check,
  Clock,
  Globe,
  Info,
  Lock,
  MapPin,
  MessageSquare,
  Mic,
  Pencil,
  Phone,
  Sparkles,
} from 'lucide-react';

import RegionalModal from '@/components/common-settings/regional-dialog';
import { AuthenticatedAudio } from '@/components/custom/authenticated-media';
import { useCompanyFeatures } from '@/hooks/rbac';
import { describeRecording } from '@/lib/recording-description';
import {
  readPath,
  readRuleFlags,
  ruleNodePath,
  writeRuleFlags,
  type RuleFlags,
} from '@/lib/company-rule-flags';
import {
  fieldForNodePath,
  readPolicyInstruction,
  summariseInstructions,
} from '@/lib/policy-instruction';

import {
  CrBanner,
  CrCard,
  CrField,
  CrGlance,
  CrLive,
  CrPill,
  CrRadioCards,
  CrRow,
  CrScope,
  CrSection,
  CrStatus,
  CrToggle,
  scopeState,
  type UnitChange,
} from './rules-kit';
import CraSchedule, { hoursProblem, hoursSummary } from './cra-schedule';

/* ---------- the six governed rules on this screen ------------------------ */

const SCOPES: { node: string; title: string; noun: string }[] = [
  { node: 'operational_hours.regional', title: 'Where this company works', noun: 'the company location' },
  { node: 'operational_hours', title: 'When you are open', noun: 'the opening hours' },
  { node: 'recording', title: 'Call recording', noun: 'call recording' },
  { node: 'transcription', title: 'Transcription', noun: 'transcription' },
  { node: 'ai_call_monitoring', title: 'Call monitoring', noun: 'call monitoring' },
  { node: 'display_number', title: 'The number people see', noun: 'the outgoing caller ID' },
];

/* ---------- reading the form, shared with the review drawer -------------- */

const regionalOf = (settings: any) => settings?.operational_hours?.regional || {};

const locationText = (settings: any): string => {
  const r = regionalOf(settings);
  const tz = r?.timezone?.value;
  const country = r?.country?.label || r?.country?.value;
  return tz && country ? `${tz.replace(/_/g, ' ')}, ${country}` : 'Not set';
};

type RecMode = 'off' | 'auto' | 'manual' | 'both';

const recordingMode = (recording: any): RecMode => {
  const a = !!recording?.automatic?.enabled;
  const o = !!recording?.on_demand?.enabled;
  if (a && o) return 'both';
  if (a) return 'auto';
  if (o) return 'manual';
  return 'off';
};

const recordingText = (recording: any) =>
  describeRecording({
    automaticEnabled: recording?.automatic?.enabled,
    onDemandEnabled: recording?.on_demand?.enabled,
    direction: recording?.automatic?.value,
  });

type MaskType = 'N' | 'R' | 'P' | 'E' | 'S';

const MASKS: { value: MaskType; label: string; hint: string; max: number }[] = [
  { value: 'N', label: 'Show the number as stored', hint: '', max: 0 },
  { value: 'R', label: 'Replace it', hint: 'A complete number or text, 3 to 15 characters.', max: 15 },
  { value: 'P', label: 'Add a prefix', hint: 'Added at the beginning, 2 to 5 characters.', max: 5 },
  { value: 'E', label: 'Add a suffix', hint: 'Added at the end, 2 to 5 characters.', max: 5 },
  { value: 'S', label: 'Remove leading digits', hint: 'How many digits to remove, 2 to 5.', max: 1 },
];

/* The old dialog's names for the same five, which is what the record keeps as `label`. */
const MASK_LABEL: Record<MaskType, string> = {
  N: 'None',
  R: 'Replace',
  P: 'Prefix',
  E: 'End',
  S: 'Strip',
};

const maskType = (display: any): MaskType => {
  const v = display?.masking?.type?.value;
  return (['R', 'P', 'E', 'S'].includes(v) ? v : 'N') as MaskType;
};

const callerIdText = (display: any): string => {
  if (display?.incoming?.value === false) return 'Not shown';
  const t = maskType(display);
  const v = `${display?.masking?.value ?? ''}`;
  switch (t) {
    case 'R':
      return v ? `Replaced with ${v}` : 'Replaced (no value yet)';
    case 'P':
      return `Prefix ${v || '—'} added`;
    case 'E':
      return `Suffix ${v || '—'} added`;
    case 'S':
      return `First ${v || '—'} digits removed`;
    default:
      return 'The number as stored';
  }
};

const maskProblem = (display: any): string | null => {
  const t = maskType(display);
  if (t === 'N') return null;
  const v = `${display?.masking?.value ?? ''}`.trim();
  if (!v) return 'Enter the value for the caller ID change, or choose “Show the number as stored”.';
  if (t === 'S') {
    const n = Number(v);
    if (!n || n < 2 || n > 5) return 'Enter a number between 2 and 5.';
  }
  return null;
};

/** The first thing stopping a save, in the admin's words, or null. */
export const phoneRulesInvalid = (values: any): string | null => {
  const s = values?.settings;
  const r = regionalOf(s);
  if (!r?.country?.value || !r?.timezone?.value || !r?.country_code?.value) {
    return 'Company location: choose the country and time zone the company works in.';
  }
  const hp = hoursProblem(s?.operational_hours);
  if (hp) return `Opening hours: ${hp}`;
  const mp = maskProblem(s?.display_number);
  if (mp) return `Outbound caller ID: ${mp}`;
  return null;
};

const onOff = (v: unknown) => (v ? 'On' : 'Off');

/** Before/after rows for the review drawer. */
export const phoneRulesChanges = (before: any, after: any): UnitChange[] => {
  const b = before?.settings || {};
  const a = after?.settings || {};
  const rows: UnitChange[] = [];
  const add = (label: string, from: string, to: string, anchor: string) => {
    if (from !== to) rows.push({ label, from, to, anchor });
  };
  add('Company location', locationText(b), locationText(a), 'location');
  const hb = hoursSummary(b.operational_hours);
  const ha = hoursSummary(a.operational_hours);
  if (hb !== ha) add('Opening hours', hb, ha, 'hours');
  else {
    const strip = (h: any) => JSON.stringify({ ...(h || {}), regional: undefined });
    if (strip(b.operational_hours) !== strip(a.operational_hours)) {
      rows.push({ label: 'Opening hours', from: 'As saved', to: 'Edited', anchor: 'hours' });
    }
  }
  add('Call recording', recordingText(b.recording), recordingText(a.recording), 'recording');
  add('Transcription', onOff(b.transcription?.enabled), onOff(a.transcription?.enabled), 'transcription');
  add(
    'Call monitoring',
    onOff(b.ai_call_monitoring?.enabled),
    onOff(a.ai_call_monitoring?.enabled),
    'monitoring',
  );
  add('Outbound caller ID', callerIdText(b.display_number), callerIdText(a.display_number), 'caller-id');
  SCOPES.forEach(({ node, title }) => {
    const fb = readRuleFlags(b, node);
    const fa = readRuleFlags(a, node);
    add(
      `Company control — ${title}`,
      scopeState(fb.apply, fb.locked).label,
      scopeState(fa.apply, fa.locked).label,
      node === 'operational_hours.regional'
        ? 'location'
        : node === 'operational_hours'
          ? 'hours'
          : node === 'ai_call_monitoring'
            ? 'monitoring'
            : node === 'display_number'
              ? 'caller-id'
              : node,
    );
  });
  return rows;
};

/* ---------- small pieces -------------------------------------------------- */

const tzNow = (tz?: string) => {
  if (!tz) return '';
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(
      new Date(),
    );
  } catch {
    return '';
  }
};
const tzOffset = (tz?: string) => {
  if (!tz) return '';
  try {
    const part = new Intl.DateTimeFormat('en-GB', { timeZone: tz, timeZoneName: 'shortOffset' })
      .formatToParts(new Date())
      .find((p) => p.type === 'timeZoneName');
    return part?.value ?? '';
  } catch {
    return '';
  }
};

/* A recording notice the platform ships, played with the browser's own player. */
const Announcement = ({ label, src, note }: { label: string; src: string; note: string }) => (
  <div className="cra-ro-a">
    <div className="cra-ro-l">{label}</div>
    <AuthenticatedAudio controls preload="none" src={src} className="cra-audio" aria-label={label} />
    <div className="cr-mut cra-small">{note}</div>
  </div>
);

/* "Give this to everyone" and "Lock it" for one rule, written through
   writeRuleFlags exactly as the old two switches were: only that node is set,
   and the legacy `override` flag is kept in step for older readers. A
   component of its own so its open/closed state survives each edit. */
const RuleScope = ({ node, noun }: { node: string; noun: string }) => {
  const { watch, setValue, getValues } = useFormContext();
  const settings = watch('settings') || {};
  const flags = readRuleFlags(settings, node);
  const write = (change: Partial<RuleFlags>) => {
    const current = getValues('settings');
    const now = readRuleFlags(current, node);
    const next = writeRuleFlags(current, node, { apply: now.apply, locked: now.locked, ...change });
    const nodePath = ruleNodePath(node);
    setValue(`settings.${nodePath}`, readPath(next, nodePath), { shouldDirty: true });
  };
  const field = fieldForNodePath(node);
  const instruction = field ? readPolicyInstruction(settings, field) : null;
  /* CrScope already says the lock-without-value case; anything else the
     instruction reader flags is said under it. */
  const extra = instruction?.warning && !(flags.locked && !flags.apply) ? instruction.warning : null;
  return (
    <>
      <CrScope
        noun={noun}
        give={flags.apply}
        lock={flags.locked}
        onGiveChange={(v) => write({ apply: v })}
        onLockChange={(v) => write({ locked: v })}
        giveDesc="On, the company setting is copied onto everyone. Off, people keep what they have."
        lockDesc={`On, nobody can change ${noun} on their own phone. Off, a person may change it.`}
      />
      {extra ? (
        <CrBanner tone="warn" compact>
          {extra}
        </CrBanner>
      ) : null}
    </>
  );
};

/* ---------- the screen ---------------------------------------------------- */

interface Props {
  data: any;
  loadKey: number;
  fallbackExtension?: string;
}

const CraPhoneRules = ({ data, loadKey, fallbackExtension }: Props) => {
  const { watch, setValue, getValues } = useFormContext();
  const { features } = useCompanyFeatures();
  const settings = watch('settings') || {};
  const [regionalOpen, setRegionalOpen] = useState(false);
  const [regionalStart, setRegionalStart] = useState<any>(null);

  const transcriptionOnPlan = !!features?.plan_features?.advance_call_management?.access?.TRANSCRIPTION;

  /* ---- values ---- */
  const regional = regionalOf(settings);
  const tz: string | undefined = regional?.timezone?.value || undefined;
  const country = regional?.country?.label || regional?.country?.value;
  const hours = settings.operational_hours || {};
  const recording = settings.recording || {};
  const mode = recordingMode(recording);
  const display = settings.display_number || {};
  const transcriptionOn = !!settings.transcription?.enabled;
  const monitoringOn = !!settings.ai_call_monitoring?.enabled;
  const policies = data?.settings?.company_policies;
  const noticeOn = policies?.call_recording?.announcement_to_caller !== false;

  const flags = SCOPES.map((s) => readRuleFlags(settings, s.node));
  const enforced = flags.filter((f) => f.apply && f.locked).length;
  const given = flags.filter((f) => f.apply).length;
  const locked = flags.filter((f) => f.locked).length;

  const summary = summariseInstructions(settings);

  /* ---- writers that mirror the old dialogs ---- */
  const setRecordingMode = (next: RecMode) => {
    const wantAuto = next === 'auto' || next === 'both';
    const wantDemand = next === 'manual' || next === 'both';
    if (wantAuto !== !!recording?.automatic?.enabled) {
      setValue('settings.recording.automatic', {
        enabled: wantAuto,
        value: wantAuto ? 'all' : '',
        label: wantAuto ? 'All' : '',
        recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3',
      });
    }
    if (wantDemand !== !!recording?.on_demand?.enabled) {
      setValue('settings.recording.on_demand', {
        enabled: wantDemand,
        recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3',
        recording_Off: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3',
      });
    }
  };

  const DIRECTIONS = [
    { value: 'all', label: 'Both directions', stored: 'All' },
    { value: 'incoming', label: 'Incoming calls only', stored: 'Incoming' },
    { value: 'outgoing', label: 'Outgoing calls only', stored: 'Outgoing' },
  ];

  const mt = maskType(display);
  const maskMeta = MASKS.find((m) => m.value === mt)!;
  const maskErr = maskProblem(display);

  const setMask = (next: MaskType) => {
    setValue('settings.display_number.masking.type', { value: next, label: MASK_LABEL[next] });
    setValue('settings.display_number.masking.value', '');
  };
  const setMaskValue = (raw: string) => {
    const v = mt === 'S' ? raw.replace(/[^2-5]/g, '').slice(0, 1) : raw.slice(0, maskMeta.max);
    setValue('settings.display_number.masking.value', v, { shouldValidate: true });
  };
  const setIncoming = (on: boolean) => {
    setValue('settings.display_number.incoming', { label: on ? 'Yes' : 'No', value: on });
    setValue('settings.display_number.special_number.number', '');
    setValue('settings.display_number.masking.value', '', { shouldValidate: true });
    if (on && !display?.masking?.type?.value) {
      setValue('settings.display_number.masking.type', { label: 'None', value: 'N' });
    }
  };

  /* What the other person sees, said with the person's own number as a
     placeholder: the rule is the same for everyone, the number is theirs. */
  const preview = (() => {
    const v = `${display?.masking?.value ?? ''}`;
    const own = <i className="cra-cid-own">their own number</i>;
    if (display?.incoming?.value === false) return <span className="cr-mut">Not shown</span>;
    switch (mt) {
      case 'R':
        return <b>{v || '—'}</b>;
      case 'P':
        return (
          <>
            <b>{v || '…'}</b> + {own}
          </>
        );
      case 'E':
        return (
          <>
            {own} + <b>{v || '…'}</b>
          </>
        );
      case 'S':
        return (
          <>
            {own}, first <b>{v || '…'}</b> digits removed
          </>
        );
      default:
        return own;
    }
  })();

  const openRegional = () => {
    setRegionalStart(JSON.parse(JSON.stringify(getValues('settings.operational_hours.regional') || {})));
    setRegionalOpen(true);
  };

  const tzPill = tz ? (
    <CrPill tone="info" icon={<Clock size={12} aria-hidden />}>
      {tz.replace(/_/g, ' ')} · now {tzNow(tz)} ({tzOffset(tz)})
    </CrPill>
  ) : (
    <CrPill tone="warn">Time zone not set</CrPill>
  );

  const pipeStep = (n: number, title: string, on: boolean, blocked: boolean, text: string) => (
    <li className={`cra-pipe-s${on ? ' on' : ''}${blocked ? ' blocked' : ''}`}>
      <span className="cra-pipe-n" aria-hidden>
        {on ? <Check size={13} /> : n}
      </span>
      <div>
        <b>{title}</b>
        <small>{text}</small>
      </div>
    </li>
  );

  const hoursGlance =
    hours?.type === 'weekly' ? (hoursSummary(hours).startsWith('Mon–Fri') ? 'Weekdays' : 'Custom') : 'Open 24 hours';

  const recordingGlance: Record<RecMode, string> = {
    off: 'Off',
    auto: 'Automatic',
    manual: 'Manual',
    both: 'Automatic + manual',
  };

  const notice: ReactNode =
    mode === 'off' ? null : noticeOn ? (
      <CrBanner tone="info" compact title="Recording notice is on">
        The caller hears the notice before the call connects; on outbound calls the person called
        hears it.{' '}
        <Link className="cr-link" to="/admin-settings/company/policies">
          Edit in Policies
        </Link>
      </CrBanner>
    ) : (
      <CrBanner tone="warn" compact title="Recording notice is off">
        Many countries require telling callers.{' '}
        <Link className="cr-link" to="/admin-settings/company/policies">
          Turn it on in Policies
        </Link>
      </CrBanner>
    );

  return (
    <div className="cr-stack">
      <CrBanner tone="info" compact title="Calling other countries">
        Rules for which countries your team can call are on the{' '}
        <Link className="cr-link" to="/admin-settings/company/calling">
          Calling tab
        </Link>
        .
      </CrBanner>

      <CrGlance
        items={[
          {
            icon: <Globe size={16} />,
            label: 'Company time zone',
            value: tz ? tz.replace(/_/g, ' ') : 'Not set',
            sub: tz ? `Local time ${tzNow(tz)}` : 'Set this first',
            tone: tz ? 'ok' : 'warn',
          },
          {
            icon: <Clock size={16} />,
            label: 'Opening hours',
            value: hoursGlance,
            sub: hoursSummary(hours),
            tone: hours?.type === 'weekly' ? 'ok' : 'warn',
          },
          {
            icon: <Mic size={16} />,
            label: 'Recording',
            value: recordingGlance[mode],
            sub: `Transcription ${transcriptionOn ? 'on' : 'off'} · Monitoring ${monitoringOn ? 'on' : 'off'}`,
            tone: mode === 'off' ? 'neutral' : 'info',
          },
          {
            icon: <Phone size={16} />,
            label: 'Caller ID',
            value: callerIdText(display),
            sub: 'On every outgoing call',
            tone: 'neutral',
          },
          {
            icon: <Lock size={16} />,
            label: 'Company control',
            value: `${enforced} of ${SCOPES.length} enforced`,
            sub: `${given} given to everyone · ${locked} locked`,
            tone: enforced ? 'ok' : 'neutral',
          },
        ]}
      />

      {summary.headline ? (
        <CrBanner tone="warn" title="Check before you save">
          {summary.headline}
        </CrBanner>
      ) : null}

      {/* ---- A. location ---- */}
      <CrSection
        id="location"
        icon={<MapPin />}
        title="Company location"
        badges={<CrStatus kind="active" />}
        desc="The company time zone controls opening hours, holidays and the times shown in reports."
      >
        <CrCard>
          <div className="cra-loc-row">
            {tz && country ? (
              <div className="cra-loc">
                <span className="cra-loc-i" aria-hidden>
                  <MapPin size={18} />
                </span>
                <dl className="cr-kv">
                  <dt>Country</dt>
                  <dd>{country}</dd>
                  <dt>Time zone</dt>
                  <dd>{tz.replace(/_/g, ' ')}</dd>
                  <dt>Local time now</dt>
                  <dd>
                    {tzNow(tz)} · offset {tzOffset(tz)}
                  </dd>
                </dl>
              </div>
            ) : (
              <CrBanner tone="warn" title="Not set yet">
                Nothing that depends on the clock will behave predictably until it is. Set the
                company location first.
              </CrBanner>
            )}
            <button type="button" className="cr-btn" onClick={openRegional}>
              <Pencil size={14} aria-hidden />
              Change
            </button>
          </div>
          {!regional?.country?.value || !regional?.timezone?.value ? (
            <div className="cr-fld-e" role="alert">
              Choose the country and time zone. Opening hours and holidays depend on them.
            </div>
          ) : null}
          <RuleScope node="operational_hours.regional" noun="the company location" />
        </CrCard>
      </CrSection>

      {/* ---- B. opening hours ---- */}
      <CrSection
        id="hours"
        icon={<Clock />}
        title="Opening hours"
        badges={<CrStatus kind="active" />}
        desc="Calls outside these hours follow the closed-hours destination on the number that was dialled."
      >
        <CrCard>
          <CraSchedule loadKey={loadKey} timezoneLabel={tzPill} fallbackExtension={fallbackExtension} />
          <CrLive>
            Outside these hours a call goes to the closed-hours destination set on the number
            dialled. Changes reach the phone system within about a minute.
          </CrLive>
          {hours?.type !== 'weekly' &&
          readRuleFlags(settings, 'operational_hours').apply &&
          readRuleFlags(settings, 'operational_hours').locked ? (
            <CrBanner tone="warn" compact title="Locked 24-hour schedule">
              Everyone is locked to “open 24 hours”, so closed-hours destinations will never
              trigger.
            </CrBanner>
          ) : null}
          <RuleScope node="operational_hours" noun="the opening hours" />
        </CrCard>
      </CrSection>

      {/* ---- C. recording ---- */}
      <CrSection
        id="recording"
        icon={<Mic />}
        title="Call recording"
        badges={<CrStatus kind="active" />}
        desc="Choose whether calls are recorded automatically or only when somebody starts recording."
      >
        <CrCard title="Recording → transcription → monitoring" desc="Each step needs the one before it.">
          <ol className="cra-pipe" aria-label="How recording, transcription and monitoring depend on each other">
            {pipeStep(
              1,
              'Recording',
              mode !== 'off',
              false,
              mode === 'off'
                ? 'Nothing is recorded'
                : mode === 'manual'
                  ? 'Recorded only when someone starts recording'
                  : 'Calls are recorded automatically',
            )}
            {pipeStep(
              2,
              'Transcription',
              transcriptionOn,
              false,
              transcriptionOn
                ? mode !== 'off'
                  ? 'Recorded calls are written out as text'
                  : 'On, but nothing is recorded yet'
                : 'Off — calls stay audio only',
            )}
            {pipeStep(
              3,
              'Call monitoring',
              monitoringOn && transcriptionOn,
              !transcriptionOn,
              !transcriptionOn
                ? 'Needs transcription'
                : monitoringOn
                  ? 'Transcripts are read for recap and sentiment'
                  : 'Off',
            )}
          </ol>
        </CrCard>
        <CrCard>
          <CrRadioCards<RecMode>
            label="Call recording mode"
            value={mode}
            onChange={setRecordingMode}
            options={[
              {
                value: 'off',
                title: 'Nothing is recorded',
                desc: 'The company has no opinion. Each person keeps their own choice.',
              },
              {
                value: 'auto',
                title: 'Record calls automatically',
                desc: 'Every call to or from a person, menu, queue or forwarded outside number.',
              },
              {
                value: 'manual',
                title: 'Only when someone starts recording',
                desc: 'People choose during the call, from the phone or the dial pad.',
              },
              {
                value: 'both',
                title: 'Record automatically, and let people start a recording too',
                desc: 'Both of the above at once.',
              },
            ]}
          />
          {mode !== 'off' ? (
            <div className="cra-ro-opt">
              <div className="cra-ro-g">
                {mode === 'auto' || mode === 'both' ? (
                  <>
                    <div className="cra-ro-a">
                      <label className="cra-ro-l" htmlFor="cra-rec-dir">
                        Direction recorded
                      </label>
                      <select
                        id="cra-rec-dir"
                        className="cr-sel"
                        value={recording?.automatic?.value || 'all'}
                        onChange={(e) => {
                          const d = DIRECTIONS.find((x) => x.value === e.target.value)!;
                          setValue('settings.recording.automatic.value', d.value);
                          setValue('settings.recording.automatic.label', d.stored);
                        }}
                      >
                        {DIRECTIONS.map((d) => (
                          <option key={d.value} value={d.value}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                      <div className="cr-mut cra-small">Which side of each call is recorded.</div>
                    </div>
                    <Announcement
                      label="Call recording announcement"
                      src="/recording-announcement.mp3?v=2"
                      note="Played to the caller before the call connects."
                    />
                  </>
                ) : null}
                {mode === 'manual' || mode === 'both' ? (
                  <>
                    <Announcement
                      label="Announcement on start"
                      src="/recording-on-demand-start.mp3?v=2"
                      note="Played when someone starts recording."
                    />
                    <Announcement
                      label="Announcement on stop"
                      src="/recording-on-demand-stop.mp3?v=2"
                      note="Played when the recording stops."
                    />
                  </>
                ) : null}
              </div>
            </div>
          ) : null}
          {notice}
          {mode === 'auto' && !noticeOn ? (
            <CrBanner tone="warn" compact title="Recording without an announcement">
              Calls will be recorded automatically while “Announce recording to callers” is off in
              Policies.
            </CrBanner>
          ) : null}
          <CrLive>Each recording appears next to its call in the call logs.</CrLive>
          <RuleScope node="recording" noun="call recording" />
        </CrCard>
      </CrSection>

      {/* ---- D. transcription ---- */}
      <CrSection
        id="transcription"
        icon={<MessageSquare />}
        title="Transcription"
        badges={<CrStatus kind="active" />}
        desc="Write recorded calls out as text so they can be read and searched instead of listened to."
      >
        <CrCard>
          {!transcriptionOnPlan ? (
            <CrBanner tone="neutral" compact title="Not included in your plan">
              Transcription and call monitoring come with plans that include advanced call
              management.
            </CrBanner>
          ) : null}
          <CrRow
            title="Write calls out as text"
            titleId="cra-trans-t"
            desc="When a recorded call ends, its recording is turned into text as well as kept. Turning this off also turns off call monitoring, which depends on it."
            control={
              <CrToggle
                labelledby="cra-trans-t"
                checked={transcriptionOn}
                disabled={!transcriptionOnPlan}
                onChange={(v) => {
                  setValue('settings.transcription.enabled', v);
                  if (!v) setValue('settings.ai_call_monitoring.enabled', false);
                }}
              />
            }
          />
          {transcriptionOnPlan && !transcriptionOn ? (
            <CrBanner tone="warn" compact title="Call monitoring cannot run">
              With transcription off, call monitoring has no text to read, so it stays off too.
            </CrBanner>
          ) : null}
          {transcriptionOn && mode === 'off' ? (
            <CrBanner tone="info" compact title="Nothing to transcribe yet">
              Transcription applies to recorded calls and recording is currently off.
            </CrBanner>
          ) : null}
          <div className="cra-chips-row">
            <span className="cr-mut">Where the transcript appears:</span>
            <CrPill tone={transcriptionOn ? 'ok' : 'neutral'}>Call logs</CrPill>
            <CrPill tone={transcriptionOn ? 'ok' : 'neutral'}>Phone</CrPill>
          </div>
          <CrLive>A transcript appears on the call under Call logs and Phone.</CrLive>
          {transcriptionOnPlan ? <RuleScope node="transcription" noun="transcription" /> : null}
        </CrCard>
      </CrSection>

      {/* ---- E. monitoring ---- */}
      <CrSection
        id="monitoring"
        icon={<Sparkles />}
        title="Call monitoring"
        badges={<CrStatus kind="active" />}
        desc="Read each transcript once and store what a supervisor needs to decide which calls are worth a listen."
      >
        <CrCard>
          <CrRow
            title="Look through transcripts automatically"
            titleId="cra-mon-t"
            desc={
              transcriptionOn
                ? 'Every transcribed call is read once; the result is stored on the call.'
                : 'Turn on transcription first — monitoring reads the transcript.'
            }
            badges={
              !transcriptionOn ? (
                <CrPill tone="warn" icon={<Lock size={11} aria-hidden />}>
                  Needs transcription
                </CrPill>
              ) : null
            }
            control={
              <CrToggle
                labelledby="cra-mon-t"
                checked={monitoringOn && transcriptionOn}
                disabled={!transcriptionOn || !transcriptionOnPlan}
                onChange={(v) => setValue('settings.ai_call_monitoring.enabled', v)}
              />
            }
          />
          <div className="cra-insights" aria-label="What monitoring stores on each call">
            {[
              ['Recap', 'A short summary of the call'],
              ['Follow-ups', 'Actions promised on the call'],
              ['Topics', 'What was discussed'],
              ['Sentiment', 'Positive, neutral or negative'],
            ].map(([t, d]) => (
              <div key={t} className="cra-ins">
                <b>{t}</b>
                <small>{d}</small>
              </div>
            ))}
          </div>
          {transcriptionOnPlan ? <RuleScope node="ai_call_monitoring" noun="call monitoring" /> : null}
        </CrCard>
      </CrSection>

      {/* ---- F. caller ID ---- */}
      <CrSection
        id="caller-id"
        icon={<Phone />}
        title="Outbound caller ID"
        badges={<CrStatus kind="active" />}
        desc="What shows on the other person’s phone when somebody calls out."
      >
        <CrCard>
          <CrRow
            title="Incoming number"
            titleId="cra-cid-in-t"
            desc="Show the number the caller is using to call you. The caller ID change below applies while this is on."
            control={
              <CrToggle
                labelledby="cra-cid-in-t"
                checked={display?.incoming?.value !== false}
                onChange={setIncoming}
              />
            }
          />
          {display?.incoming?.value !== false ? (
            <>
              <div className="cr-grid2">
                <CrField label="How the number is changed" htmlFor="cra-cid-mask">
                  <select
                    id="cra-cid-mask"
                    className="cr-sel"
                    value={mt}
                    onChange={(e) => setMask(e.target.value as MaskType)}
                  >
                    {MASKS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </CrField>
                <div className="cr-fld">
                  <div className="cr-fld-l">The other person sees</div>
                  <div className="cra-cid-pre">
                    <Phone size={16} aria-hidden />
                    <span>{preview}</span>
                  </div>
                  <div className="cr-fld-h">
                    {mt === 'N' ? 'The number exactly as stored.' : 'After the change on the left.'}
                  </div>
                </div>
              </div>
              {mt !== 'N' ? (
                <CrField
                  label={maskMeta.label}
                  htmlFor="cra-cid-val"
                  required
                  hint={maskMeta.hint}
                  error={maskErr}
                >
                  <input
                    id="cra-cid-val"
                    className="cr-inp cra-cid-inp"
                    type={mt === 'S' ? 'number' : 'text'}
                    inputMode={mt === 'S' ? 'numeric' : undefined}
                    min={mt === 'S' ? 2 : undefined}
                    max={mt === 'S' ? 5 : undefined}
                    value={display?.masking?.value ?? ''}
                    aria-invalid={maskErr ? true : undefined}
                    onChange={(e) => setMaskValue(e.target.value)}
                  />
                </CrField>
              ) : null}
            </>
          ) : null}
          <CrRow
            title="If the number is blocked or unknown, show my number instead"
            titleId="cra-cid-blk-t"
            control={
              <CrToggle
                labelledby="cra-cid-blk-t"
                checked={display?.show_number_if_blocked === 'Yes'}
                onChange={(v) => setValue('settings.display_number.show_number_if_blocked', v ? 'Yes' : 'No')}
              />
            }
          />
          <p className="cra-note">
            <Info size={14} aria-hidden />
            <span>
              Looking for “use the office number” or “hide my number”? Those live in{' '}
              <Link className="cr-link" to="/admin-settings/company/calling">
                Calling
              </Link>
              .
            </span>
          </p>
          <CrLive>
            Every outgoing call shows the number this rule gives. A location with its own caller ID
            rule still wins for its people.
          </CrLive>
          <RuleScope node="display_number" noun="the outgoing caller ID" />
        </CrCard>
      </CrSection>

      {regionalOpen ? (
        <RegionalModal
          modalState={regionalOpen}
          setModalState={() => setRegionalOpen(false)}
          initialRegionalSettings={regionalStart}
          data={data}
        />
      ) : null}
    </div>
  );
};

export default CraPhoneRules;
