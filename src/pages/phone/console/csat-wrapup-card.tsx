import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ic } from './icons';
import { DEMO_ENABLED } from './demo-data';
import DemoChip from './panes/demo-chip';

/**
 * CSAT survey — the wrap-up card from the "MCM Phone Workspace22" prototype.
 *
 * NO BACKEND YET: CSAT exists on the platform only per chat conversation
 * (inbox-api csat_responses + the public survey page); nothing sends a survey
 * after a phone CALL, on any channel. So on the live product this card is an
 * honesty label pointing at what does exist, and the prototype's full design
 * (channel choice, preview, delayed send) renders only behind DEMO_ENABLED
 * with the Demo chip. The send toggle must stay disabled until a post-call
 * survey service exists — a control that silently does nothing is worse than
 * one that says it does nothing.
 */
const CsatWrapupCard = ({ customerName }: { customerName?: string }) => {
  const [channel, setChannel] = useState('sms');
  const name = (customerName || '').split(' ')[0] || 'the caller';

  if (!DEMO_ENABLED) {
    return (
      <section className="card card-pad iax-card" aria-label="CSAT survey">
        <div className="iax-head">
          <span className="sect-title">
            <Ic n="star" size={13} /> CSAT survey
          </span>
          <span className="iax-pill">Not wired for calls yet</span>
        </div>
        <p className="iax-hint">
          Nothing sends a how-was-your-call survey after a phone call yet. Web-chat conversations
          already offer CSAT — it is switched on per inbox under{' '}
          <Link to="/channels">Channels</Link>. Asking callers by SMS or WhatsApp needs a small
          backend job that doesn’t exist; this card will light up when it does.
        </p>
      </section>
    );
  }

  return (
    <section className="card card-pad iax-card" aria-label="CSAT survey">
      <div className="iax-head">
        <span className="sect-title">
          <Ic n="star" size={13} /> CSAT survey
        </span>
        <DemoChip />
      </div>
      <div className="msgs-dock-row">
        <span className="msgs-k">Channel</span>
        <select
          className="iax-select"
          aria-label="Survey channel"
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
        >
          <option value="sms">SMS</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="email">Email</option>
        </select>
      </div>
      <div className="iax-preview">
        <b>Preview:</b> Hi {name}, how would you rate your call today? Reply 1 to 5.
      </div>
      <p className="iax-foot">
        Sent 10 minutes after the call. The answer would show in Customer 360 and your
        performance.
      </p>
      <button
        type="button"
        className="btn primary sm"
        style={{ alignSelf: 'flex-start' }}
        disabled
        title="Needs the post-call survey service — not built yet"
      >
        <Ic n="send" size={13} /> Send after this call
      </button>
    </section>
  );
};

export default CsatWrapupCard;
