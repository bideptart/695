import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchPhone } from '@/services/api';
import { Ic } from '@/components/mcm/icons';
import { KPI_REFRESH_MS } from '@/hooks/use-live-contact-centre';
import { avatarTint } from './right-column';

/**
 * Quick Dial — the people you actually call, and a keypad.
 *
 * "Most-called" is counted from your own call log over the same last seven
 * days the Recent calls card shows (the same query, so it costs nothing extra
 * and the two can never disagree). Presence comes from the live roster, so a
 * name reads Available or Offline as it does everywhere else on the page.
 */

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

type Contact = { name: string; number: string; extension?: string; state: 'call' | 'available' | 'offline' };

type TeamMember = { name: string; extension?: string; isOnCall: boolean; isOnline: boolean };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '—';

const QuickDial = ({
  from,
  to,
  myName,
  members,
  dial,
  isRegistered,
}: {
  from?: string;
  to?: string;
  myName: string;
  members: TeamMember[];
  dial: (target: string) => unknown;
  isRegistered: boolean;
}) => {
  const [typed, setTyped] = useState('');

  /* Same key as Recent calls: one request, two cards. */
  const { data: rows = [], isPending } = useQuery({
    queryKey: ['homeRecentCallsOps', from, to],
    queryFn: () =>
      fetchPhone({
        page: 1,
        limit: 25,
        filter: [],
        filter_date: { from, to },
        sort: { key: 'start_stamp', desc: true },
      }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    refetchInterval: KPI_REFRESH_MS * 15,
  });

  const contacts: Contact[] = useMemo(() => {
    const tally = new Map<string, { count: number; name: string }>();
    rows.forEach((row: any) => {
      const outgoing = String(row?.direction || '').toLowerCase() === 'outbound';
      const number = String(
        outgoing ? row?.destination_number || '' : row?.display_caller_number || row?.caller_id_number || '',
      ).trim();
      if (!number) return;
      const contact = String(row?.contact_name || '').trim();
      const name =
        contact && !(outgoing && contact.toLowerCase() === myName.toLowerCase()) ? contact : number;
      const entry = tally.get(number);
      if (entry) {
        entry.count += 1;
        if (entry.name === number && name !== number) entry.name = name;
      } else {
        tally.set(number, { count: 1, name });
      }
    });

    const byExtension = new Map(
      members.filter((member) => member.extension).map((member) => [String(member.extension), member]),
    );

    return [...tally.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 4)
      .map(([number, entry]) => {
        const member = byExtension.get(number);
        return {
          number,
          name: member?.name || entry.name,
          extension: member?.extension,
          state: member?.isOnCall ? 'call' : member?.isOnline ? 'available' : 'offline',
        } as Contact;
      });
  }, [rows, members, myName]);

  const call = (target: string) => {
    const number = target.trim();
    if (!number || !isRegistered) return;
    dial(number);
  };

  return (
    <section className="ops-card ops-dial h3-rise" aria-label="Quick dial">
      <div className="ops-card-head">
        <div>
          <h3>Quick Dial</h3>
          <p>Your most-called contacts</p>
        </div>
      </div>

      {isPending ? (
        <p className="ops-empty">Loading your numbers…</p>
      ) : contacts.length ? (
        <ul className="ops-dial-list">
          {contacts.map((contact) => (
            <li key={contact.number}>
              <span className="ops-avatar" style={avatarTint(contact.name)} aria-hidden="true">
                {initials(contact.name)}
                <i className={contact.state === 'offline' ? '' : contact.state} />
              </span>
              <span className="ops-dial-main">
                <span className="t" title={contact.name}>
                  {contact.name}
                </span>
                <span className="d">
                  {contact.extension ? `ext ${contact.extension}` : contact.number}
                  {contact.extension
                    ? ` · ${contact.state === 'call' ? 'On a call' : contact.state === 'available' ? 'Available' : 'Offline'}`
                    : ''}
                </span>
              </span>
              <button
                type="button"
                className="ops-callbtn"
                disabled={!isRegistered}
                aria-label={`Call ${contact.name}`}
                title={isRegistered ? `Call ${contact.number}` : "Your phone isn't connected yet"}
                onClick={() => call(contact.number)}
              >
                <Ic n="phone" size={13} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="ops-empty">No calls in the last 7 days to learn from yet.</p>
      )}

      {/* Number above the keys, Call underneath — the order every phone uses,
          and the order this product's own dialer already renders in
          (components/dialpad: number display, keypad, call button). The field
          is the keypad's display: with it below the keys the digits appear
          under the hand that is pressing them. */}
      <form
        className="ops-dial-form"
        onSubmit={(event) => {
          event.preventDefault();
          call(typed);
        }}
      >
        <div className="ops-dial-display">
          <input
            type="text"
            inputMode="tel"
            className="ops-dial-input"
            value={typed}
            placeholder="Dial any number"
            aria-label="Number to dial"
            onChange={(event) => setTyped(event.target.value)}
          />
          {typed ? (
            <button
              type="button"
              className="ops-dial-clear"
              aria-label="Clear the number"
              onClick={() => setTyped('')}
            >
              <Ic n="x" size={13} />
            </button>
          ) : null}
        </div>

        <div className="ops-pad">
          {KEYS.map((key) => (
            <button
              key={key}
              type="button"
              className="ops-key"
              onClick={() => setTyped((current) => `${current}${key}`.slice(0, 20))}
            >
              {key}
            </button>
          ))}
        </div>

        <button
          type="submit"
          className="ops-btn is-primary ops-dial-call"
          disabled={!typed.trim() || !isRegistered}
          title={isRegistered ? 'Call this number' : "Your phone isn't connected yet"}
        >
          <Ic n="phone" size={14} />
          Call
        </button>
      </form>
    </section>
  );
};

export default QuickDial;
