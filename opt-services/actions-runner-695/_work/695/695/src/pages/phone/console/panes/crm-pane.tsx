import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { DialpadSession } from '@/context/dialpad-context';
import { Ic } from '../icons';
import type { ConsoleCallRow } from '../call-list-column';
import { DEMO_ENABLED, demoTickets } from '../demo-data';
import DemoChip from './demo-chip';

/**
 * CRM — the caller's tickets and cases, after the owner's "MCM Phone
 * Workspace22" prototype.
 *
 * NO BACKEND YET: the platform has CRM integrations for contact sync and call
 * logging, but no endpoint that reads a contact's tickets back. Demo rows
 * behind the standard gate; the honest state otherwise. The pane never offers
 * a "Create ticket" button it cannot honour.
 */
const CrmPane = ({
  session,
  selectedCall,
}: {
  session: DialpadSession | null;
  selectedCall?: ConsoleCallRow | null;
}) => {
  const number = session?.remoteNumber || selectedCall?.number || '';
  const tickets = useMemo(() => (DEMO_ENABLED && number ? demoTickets(number) : []), [number]);

  if (!number) {
    return (
      <div className="pscroll">
        <div className="empty">
          <Ic n="target" size={30} />
          <p>Pick a call on the left, or start one, to see that customer’s tickets.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="pscroll">
      <div className="msgs-head">
        <span className="eyebrow">Tickets and cases</span>
        {DEMO_ENABLED ? <DemoChip /> : null}
      </div>

      {tickets.length ? (
        tickets.map((t) => (
          <div className="card card-pad iax-ticket" key={t.id}>
            <div className="iax-ticket-head">
              <b>
                {t.ref} {t.subject}
              </b>
              <span className={`tag ${t.tone}`}>{t.state}</span>
            </div>
            <div className="iax-ticket-meta">
              Priority: {t.priority} · {t.note}
            </div>
          </div>
        ))
      ) : (
        <div className="empty" style={{ padding: '22px 0' }}>
          <Ic n="target" size={30} />
          <p>
            <strong style={{ color: 'var(--ink)' }}>No CRM data to show here yet.</strong>
            <br />
            Your CRM integrations sync contacts and log calls, but reading a customer’s tickets
            back onto this screen isn’t built yet. Manage connections under{' '}
            <Link to="/integration">Integrations</Link>.
          </p>
        </div>
      )}
    </div>
  );
};

export default CrmPane;
