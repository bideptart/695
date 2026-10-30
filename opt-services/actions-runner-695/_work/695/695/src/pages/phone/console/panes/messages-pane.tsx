import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DialpadSession } from '@/context/dialpad-context';
import NumberWithFlag from '@/components/custom/number-with-flag';
import { Ic } from '../icons';
import type { ConsoleCallRow } from '../call-list-column';
import { useCallerName } from '../use-caller-name';
import { DEMO_ENABLED, demoMessages, type DemoMessageChannel } from '../demo-data';
import DemoChip from './demo-chip';

/**
 * Messages — one thread for everything written with this number, after the
 * owner's "MCM Phone Workspace22" prototype: WhatsApp, SMS and email together,
 * date-separated, translations shown with their original line.
 *
 * NO BACKEND YET: the inbox service keys conversations by inbox, not by the
 * contact's number, so there is no "every message with this number" endpoint
 * to read. Until one exists the thread renders demo rows behind the standard
 * DEMO_ENABLED gate (chip and all), the honest empty state otherwise, and the
 * composer stays disabled rather than pretending to send.
 */

const CHANNELS: { id: DemoMessageChannel; label: string }[] = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'sms', label: 'SMS' },
  { id: 'email', label: 'Email' },
];

const MessagesPane = ({
  session,
  selectedCall,
}: {
  session: DialpadSession | null;
  selectedCall?: ConsoleCallRow | null;
}) => {
  const { callerName } = useCallerName();
  const number = session?.remoteNumber || selectedCall?.number || '';
  const name = (session ? callerName(session) : selectedCall?.name || '').trim();
  const firstName = name.split(' ')[0] || 'this number';

  const [filter, setFilter] = useState<'all' | DemoMessageChannel>('all');
  const [sendOn, setSendOn] = useState<DemoMessageChannel>('whatsapp');
  const [draft, setDraft] = useState('');

  const rows = useMemo(() => (DEMO_ENABLED && number ? demoMessages(number) : []), [number]);
  const shown = useMemo(
    () => rows.filter((m) => filter === 'all' || m.channel === filter),
    [rows, filter],
  );

  if (!number) {
    return (
      <div className="pscroll">
        <div className="empty">
          <Ic n="send" size={30} />
          <p>Pick a call on the left, or start one, to see every message with that number.</p>
        </div>
      </div>
    );
  }

  let lastDay = '';

  return (
    <div className="msgs-pane">
      <div className="pscroll">
        <div className="msgs-head">
          <span className="eyebrow">Every message with {firstName}</span>
          {DEMO_ENABLED ? <DemoChip /> : null}
          <div className="seg msgs-filter" role="tablist" aria-label="Channel filter">
            <button
              type="button"
              role="tab"
              aria-selected={filter === 'all'}
              className={filter === 'all' ? 'on' : ''}
              onClick={() => setFilter('all')}
            >
              All
            </button>
            {CHANNELS.map((c) => (
              <button
                type="button"
                role="tab"
                key={c.id}
                aria-selected={filter === c.id}
                className={filter === c.id ? 'on' : ''}
                onClick={() => setFilter(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        {shown.length ? (
          <div className="msgs-thread">
            {shown.map((m) => {
              const sep =
                m.day !== lastDay ? <span className="msgs-day" key={`${m.id}-day`}>{m.day}</span> : null;
              lastDay = m.day;
              const channelLabel = CHANNELS.find((c) => c.id === m.channel)?.label || m.channel;
              return (
                <div key={m.id} style={{ display: 'contents' }}>
                  {sep}
                  <div className={`msg ${m.dir === 'in' ? 'in' : 'out'}`}>
                    <div className="bub">
                      {m.subject ? <b className="msg-subj">{m.subject}</b> : null}
                      {m.text}
                      {m.original ? (
                        <span className="msg-orig">
                          {m.dir === 'in' ? 'Original: ' : 'Sent as: '}
                          {m.original}
                        </span>
                      ) : null}
                    </div>
                    <span className="msg-meta">
                      {channelLabel} · {m.dir === 'in' ? firstName : m.who} · {m.time}
                      {m.status ? (
                        <b className="msg-status"> · {m.status === 'read' ? '✓✓ Read' : '✓ Delivered'}</b>
                      ) : null}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty" style={{ padding: '22px 0' }}>
            <Ic n="send" size={30} />
            <p>
              <strong style={{ color: 'var(--ink)' }}>No messages to show here yet.</strong>
              <br />
              This screen will gather WhatsApp, SMS and email with{' '}
              <NumberWithFlag number={number} /> into one thread. The inbox service does not offer
              messages by phone number yet, so until it does, conversations live in{' '}
              <Link to="/inbox">Inbox</Link>.
            </p>
          </div>
        )}
      </div>

      <div className="msgs-dock">
        <div className="msgs-dock-row">
          <span className="msgs-k">Send on</span>
          <div className="seg" role="tablist" aria-label="Send channel">
            {CHANNELS.map((c) => (
              <button
                type="button"
                role="tab"
                key={c.id}
                aria-selected={sendOn === c.id}
                className={sendOn === c.id ? 'on' : ''}
                onClick={() => setSendOn(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
          <span className="msgs-k num" style={{ marginLeft: 'auto' }}>
            to {number}
          </span>
        </div>
        <textarea
          rows={2}
          placeholder={`Write to ${firstName}…`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label="Message"
        />
        <div className="msgs-dock-row">
          <span className="msgs-k">
            Sending from the call screen isn’t connected yet — send from{' '}
            <Link to="/inbox">Inbox</Link>.
          </span>
          <button
            type="button"
            className="btn primary msgs-send"
            disabled
            title="Needs the inbox service to accept sends by phone number — not built yet"
          >
            <Ic n="send" size={14} />
            Send
          </button>
        </div>
      </div>
    </div>
  );
};

export default MessagesPane;
