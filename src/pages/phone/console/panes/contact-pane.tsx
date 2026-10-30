import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import moment from 'moment';
import { callList } from '@/services/api';
import CreateContactNew from '@/pages/new-contact/create-new-contact';
import NumberWithFlag from '@/components/custom/number-with-flag';
import { useDialpad } from '@/hooks/use-dialpad';
import type { DialpadSession } from '@/context/dialpad-context';
import { callOutcome } from '@/lib/call-log-outcome';
import { useUser } from '@/hooks/use-user';
import { toCountryCode } from '@/lib/home-country';
import { Ic } from '../icons';
import { DialNumber } from '../dial-number';
import {
  hasChurnSignal,
  initialsOf,
  type ConsoleTurn,
} from '../copilot-adapter';
import { useCallerName } from '../use-caller-name';
import type { ConsoleCallRow } from '../call-list-column';
import { DEMO_ENABLED, demoProfile } from '../demo-data';
import DemoChip from './demo-chip';
import {
  CallbackRequests,
  HeardNumbers,
  OtherNumbers,
  contactIdOf,
  extraPhonesOf,
  type SavedNumber,
} from './contact-extras';

/**
 * Customer 360 — the identity card, the prototype's at-a-glance pills and
 * "Before you speak" brief, a short recent-contacts timeline, then the stacked
 * `.panel-card` record blocks ("MCM Phone Workspace22" layout).
 *
 * Real first: contactInfo, queue, campaign, arrival DID, the recent calls and
 * everything derived from them (repeat caller, last-contact brief) come from
 * the platform; the spoken-language and cancel-mention pills are derived from
 * this call's live transcript. The account block, open tickets and linked
 * systems have no endpoint yet and fall back to demo values behind a chip.
 */

const ordinal = (n: number) =>
  `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][Math.min(n % 10, 4)] || 'th'}`;

const ContactPane = ({
  session,
  selectedCall,
  turns = [],
  onOpenHistory,
}: {
  session: DialpadSession | null;
  selectedCall?: ConsoleCallRow | null;
  /** This call's transcript turns, for the derived language / churn pills. */
  turns?: ConsoleTurn[];
  onOpenHistory?: () => void;
}) => {
  const { refreshSessionContactInfo } = useDialpad();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const { user } = useUser();
  const accountCountry = toCountryCode(user?.countryInfo?.alpha2code);

  const { callerName } = useCallerName();
  const number = session?.remoteNumber || selectedCall?.number || '';
  const name = session ? callerName(session) : selectedCall?.name || '';
  const contact = session?.contactInfo;

  const formContactData = useMemo(() => {
    if (!contact) return null;
    if (Array.isArray(contact)) return contact.length ? contact : null;
    if (typeof contact === 'object') return Object.keys(contact).length ? contact : null;
    return contact;
  }, [contact]);

  const phone = String(number || '').trim().replace(/\s+/g, '');

  /* The contact's other numbers: what the record holds, plus any saved from
     this screen a moment ago (the record in the session is refreshed later). */
  const [justSaved, setJustSaved] = useState<SavedNumber[]>([]);
  const contactId = contactIdOf(contact);
  const firstName = String(contact?.first_name || name || '').trim().split(/\s+/)[0] || '';
  const otherNumbers = useMemo(() => {
    const onRecord = extraPhonesOf(contact);
    const have = new Set(onRecord.map((p) => p.number));
    return [...onRecord, ...justSaved.filter((p) => !have.has(p.number))];
  }, [contact, justSaved]);
  const knownNumbers = useMemo(
    () =>
      [number, selectedCall?.number, contact?.phone, contact?.contact?.phone, ...otherNumbers.map((p) => p.number)].filter(
        Boolean,
      ) as string[],
    [number, selectedCall?.number, contact, otherNumbers],
  );
  const noteSaved = (saved: string) =>
    setJustSaved((prev) => (prev.some((p) => p.number === saved) ? prev : [...prev, { label: 'other', number: saved }]));

  /* Same endpoint and filter as the History tab, one small page: enough for
     the pills and the recent-contacts timeline without paging the whole log. */
  const { data: recentData } = useQuery({
    queryKey: ['console-360-recent', phone],
    queryFn: () =>
      callList({
        page: 1,
        limit: 25,
        filter: [{ key: 'phone', value: phone }],
        sort: { key: 'start_stamp', desc: true },
      }),
    enabled: Boolean(phone),
  });
  const recentRows: any[] = useMemo(
    () => (recentData as any)?.data?.data?.result?.rows || [],
    [recentData],
  );

  /* Derived, from real rows: how often this number called in the last 7 days.
     A live call is not in the log yet, so it counts as one more. */
  const callsThisWeek =
    recentRows.filter((r) => {
      const t = moment(String(r?.start_stamp || ''));
      return t.isValid() && t.isAfter(moment().subtract(7, 'days'));
    }).length + (session ? 1 : 0);

  /* Derived, from this call's transcript. (Unified also shows a "Speaks X"
     pill from the caption-translation's detected language; this platform's
     turns don't carry that field, so the pill stays out here.) */
  const customerTurns = turns.filter((t) => t.speaker === 'customer');
  const cancelMentioned = customerTurns.some((t) => hasChurnSignal(t.text));

  const lastCall = recentRows[0];
  const lastOutcome = lastCall ? callOutcome(lastCall) : null;
  const lastWhen = lastCall?.start_stamp ? moment(String(lastCall.start_stamp)) : null;

  const timeline = recentRows.slice(0, 4).map((row, i) => {
    const outcome = callOutcome(row);
    const at = moment(String(row?.start_stamp || ''));
    return {
      id: String(row?.uuid || row?.sipcall_id || i),
      when: at.isValid() ? at.format('DD MMM') : '—',
      who: String(row?.caller_id_name || '').trim(),
      label: outcome.label,
      detail: outcome.detail,
      tone: outcome.tone,
      queue: String(row?.queue_name || '').trim(),
    };
  });

  if (!number) {
    return (
      <div className="pscroll">
        <div className="empty">
          <Ic n="user" size={30} />
          <p>Pick a call on the left, or start one, to see who it is.</p>
        </div>
      </div>
    );
  }

  const profile = DEMO_ENABLED ? demoProfile(number) : null;

  if (editing) {
    return (
      <div className="ppane on console-embed-pane" style={{ padding: 10, minHeight: 0 }}>
        <div className="contact-edit-head">
          <button type="button" className="btn ghost sm" onClick={() => setEditing(false)}>
            <Ic n="chev" size={13} className="flip" />
            Back
          </button>
          <span className="sect-title" style={{ marginLeft: 4 }}>
            {formContactData ? 'Edit contact' : 'New contact'}
          </span>
        </div>
        <CreateContactNew
          contactData={formContactData}
          prefillPhone={formContactData ? '' : number}
          hideCancelButton
          isDisable={false}
          setIsDisable={() => void 0}
          setDrawerState={() => void 0}
          keepFormDataAfterSave
          handleClose={() => setEditing(false)}
          setTabData={(savedContact: any) => {
            if (session?.id && savedContact) {
              refreshSessionContactInfo(session.id, savedContact);
            }
            queryClient.invalidateQueries({ queryKey: ['fetchContact'] });
            queryClient.invalidateQueries({ queryKey: ['console-call-list'] });
            setEditing(false);
          }}
        />
      </div>
    );
  }

  const company = contact?.company || '';
  const queue = session?.queueMetaData?.response?.name || '';

  return (
    <div className="pscroll">
      {/* identity */}
      <div className="card contact-card">
        <div className="caller-av contact-av">{initialsOf(name) || <Ic n="user" size={20} />}</div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="contact-name">{name || 'Unknown contact'}</div>
          <div className="contact-sub">
            {company || (contact ? 'Contact' : 'Not in the contact book')}
          </div>
          <div className="contact-tags">
            {contact ? (
              <span className="tag pos">In contacts</span>
            ) : (
              <span className="tag warn">No record</span>
            )}
            {session?.direction ? (
              <span className="tag acc">
                {session.direction === 'incoming' ? 'Inbound' : 'Outbound'}
              </span>
            ) : null}
            {callsThisWeek >= 2 ? (
              <span className="tag warn" title="From the call log: calls with this number in the last 7 days">
                <Ic n="clock" size={10} /> Repeat caller · {ordinal(callsThisWeek)} call in 7 days
              </span>
            ) : null}
            {cancelMentioned ? (
              <span className="tag neg" title="Heard in this call’s live transcript">
                Cancel mentioned this call
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="contact-actions">
        <button type="button" className="btn primary sm" onClick={() => setEditing(true)}>
          <Ic n={contact ? 'note' : 'plus'} size={13} />
          {contact ? 'Edit contact' : 'Add to contacts'}
        </button>
        <DialNumber number={number} className="btn ghost sm contact-call">
          <Ic n="phone" size={13} />
          Call
        </DialNumber>
      </div>

      {/* The prototype's "Before you speak" brief, said only from facts the
          call log and this call's transcript actually give us. */}
      {lastOutcome || callsThisWeek >= 2 || cancelMentioned ? (
        <div className="c360-brief">
          <div className="c360-brief-head">
            <Ic n="spark" size={12} fill /> Before you speak
            <span className="src" style={{ marginLeft: 'auto' }}>
              call logs · derived
            </span>
          </div>
          <p>
            {lastOutcome && lastWhen?.isValid()
              ? `Last contact ${lastWhen.fromNow()}: ${lastOutcome.label.toLowerCase()}${
                  lastOutcome.detail && lastOutcome.detail !== '—' ? ` (${lastOutcome.detail.toLowerCase()})` : ''
                }.`
              : ''}
            {callsThisWeek >= 2
              ? ` This is the ${ordinal(callsThisWeek)} call with this number in 7 days.`
              : ''}
            {cancelMentioned ? ' They have mentioned cancelling on this call.' : ''}
          </p>
        </div>
      ) : null}

      {/* A number the customer said out loud, offered for saving (live
          transcript) and any callback this caller is still owed (call queue). */}
      {session ? (
        <HeardNumbers
          turns={turns}
          known={knownNumbers}
          callerNumber={number}
          accountCountry={accountCountry}
          contactId={contactId}
          firstName={firstName}
          onSaved={noteSaved}
        />
      ) : null}
      <CallbackRequests phone={number} />

      {/* the platform's own record */}
      <div className="panel-card">
        <div className="pc-head">
          <h3>Contact record</h3>
          <span className="src live">live</span>
        </div>
        <div className="pc-body tight">
          <div className="kv">
            <span className="k">Number</span>
            <span className="v num">
              <NumberWithFlag number={number} />
            </span>
          </div>
          <OtherNumbers
            numbers={otherNumbers}
            callerNumber={number}
            accountCountry={accountCountry}
            contactId={contactId}
            firstName={firstName}
            onSaved={noteSaved}
          />
          <div className="kv">
            <span className="k">Company</span>
            <span className="v">{company || '—'}</span>
          </div>
          <div className="kv">
            <span className="k">Email</span>
            <span className="v">{contact?.email || '—'}</span>
          </div>
          <div className="kv">
            <span className="k">Tags</span>
            <span className="v">
              {Array.isArray(contact?.tags) && contact.tags.length
                ? contact.tags.map((t: any) => String(t?.name || t)).join(', ')
                : '—'}
            </span>
          </div>
          <div className="kv">
            <span className="k">Queue</span>
            <span className="v">{queue || '—'}</span>
          </div>
          <div className="kv">
            <span className="k">Campaign</span>
            <span className="v">
              {session?.campaignMetaData?.response?.name ||
                session?.liveCallData?.campaign_name ||
                '—'}
            </span>
          </div>
          <div className="kv">
            <span className="k">DNIS · flow</span>
            <span className="v num" style={{ fontSize: 11.5 }}>
              {session?.liveCallData?.did || '—'}
            </span>
          </div>
        </div>
      </div>

      {timeline.length ? (
        <div className="panel-card">
          <div className="pc-head">
            <h3>Recent contacts</h3>
            <span className="src live">live</span>
            {onOpenHistory ? (
              <button type="button" className="mini" style={{ marginLeft: 'auto' }} onClick={onOpenHistory}>
                All calls
              </button>
            ) : null}
          </div>
          <div className="pc-body tight c360-tl">
            {timeline.map((t) => (
              <div className="c360-tl-row" key={t.id}>
                <span className="c360-tl-when num">{t.when}</span>
                <span className="c360-tl-what">
                  <b>Call{t.who ? ` · ${t.who}` : ''}</b>
                  {t.queue ? <span className="c360-tl-sub">{t.queue}</span> : null}
                </span>
                <span className={`tag ${t.tone}`}>{t.label}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {profile ? (
        <>
          <div className="panel-card">
            <div className="pc-head">
              <h3>Account</h3>
              <DemoChip />
            </div>
            <div className="pc-body tight">
              <div className="kv">
                <span className="k">Account</span>
                <span className="v num">{profile.account}</span>
              </div>
              <div className="kv">
                <span className="k">Segment</span>
                <span className="v">{profile.tier}</span>
              </div>
              <div className="kv">
                <span className="k">Balance</span>
                <span className="v num">{profile.balance}</span>
              </div>
              <div className="kv">
                <span className="k">Customer since</span>
                <span className="v">{profile.since}</span>
              </div>
              <div className="kv">
                <span className="k">Location</span>
                <span className="v">
                  {profile.city} · {profile.tz}
                </span>
              </div>
              <div className="kv">
                <span className="k">Language</span>
                <span className="v">{profile.language}</span>
              </div>
              <div className="kv">
                <span className="k">Contract ends</span>
                <span className="v" style={{ color: 'var(--warn)' }}>
                  {profile.contractEnds}
                </span>
              </div>
              <div className="kv">
                <span className="k">Lifetime calls</span>
                <span className="v num">{profile.lifetimeCalls}</span>
              </div>
            </div>
          </div>

          <div className="panel-card">
            <div className="pc-head">
              <h3>Open tickets</h3>
              {profile.openTickets ? (
                <span className="tag neg">{profile.openTickets} open</span>
              ) : (
                <span className="tag pos">None</span>
              )}
              <DemoChip />
            </div>
            <div className="pc-body tight">
              {profile.openTickets ? (
                Array.from({ length: profile.openTickets }).map((_, i) => (
                  <div className="kv" key={i}>
                    <span className="k">
                      {i === 0 ? 'Billing — duplicate collection' : 'Service — callback owed'}
                    </span>
                    <span className="v" style={{ color: i === 0 ? 'var(--crit)' : 'var(--warn)' }}>
                      {i === 0 ? '7 days open' : 'Awaiting owner'}
                    </span>
                  </div>
                ))
              ) : (
                <div className="kv">
                  <span className="k">Nothing outstanding</span>
                  <span className="v">—</span>
                </div>
              )}
            </div>
          </div>

          <div className="panel-card">
            <div className="pc-head">
              <h3>Linked systems</h3>
              <DemoChip />
            </div>
            <div className="pc-body tight">
              <div className="kv">
                <span className="k">CRM</span>
                <span className="v">Not connected</span>
              </div>
              <div className="kv">
                <span className="k">Cases</span>
                <span className="v">Not connected</span>
              </div>
              <div className="kv">
                <span className="k">Payments</span>
                <span className="v">Not connected</span>
              </div>
            </div>
            <div className="demo-foot" style={{ padding: '0 16px 14px' }}>
              No CRM, case or payments integration is wired to the console yet. These rows show
              where they will appear.
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};

export default ContactPane;
