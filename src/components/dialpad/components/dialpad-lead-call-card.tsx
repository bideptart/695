import { PhoneIncoming } from 'lucide-react';
import type { DialpadSession } from '@/context/dialpad-context';
import { FaPhone } from '@/assets/icons';
import { useUser } from '@/hooks/use-user';
import { firstCallerName, ownNameOf } from '@/lib/call-party-name';
import { inboundCampaignCallOfSession } from '@/lib/inbound-campaign-call';
import { leadCallWords } from '@/lib/inbound-lead-screen';
import { campaignLeadOfSession } from '../campaign-lead-identity';
import { stageInitials } from './dialpad-campaign-stage-head';
import { useCampaignLeadContact } from './use-campaign-lead-contact';
import { useLeadListName } from './use-lead-list-name';
import './dialpad-lead-call-card.css';

/**
 * A campaign's lead calling in, as the small dialer shows it (owner, 20 Oct
 * 2026). Off the campaign screen the ring stays in the floating dialer, and it
 * used to look like any other call there - "USA Number +1213... · Ringing"
 * with a tiny LEAD word. This card says who it is to the business: the lead,
 * the campaign they are a lead of, their lead list, their number, and the
 * campaign they rang. Same band and amber as the full-page offer's `is-lead`
 * card (campaign-call-screen.css), so the two read as one thing.
 *
 * Only for a lead (X-ContactType: LEAD); everybody else keeps the ordinary
 * incoming card.
 */

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

type DialpadLeadCallCardProps = {
  session: DialpadSession | null;
  /** The badge on the band: "Ringing", "Call waiting". */
  statusLabel?: string;
  /** The floating dialer's Accept and Reject, as the card's own footer. The
      micro bar draws its own buttons and passes neither. */
  onAccept?: () => void;
  onReject?: () => void;
  /** A line under the buttons (call waiting: what answering does). */
  note?: string;
};

const DialpadLeadCallCard = ({
  session,
  statusLabel = 'Ringing',
  onAccept,
  onReject,
  note,
}: DialpadLeadCallCardProps) => {
  const { user } = useUser();
  const call = inboundCampaignCallOfSession(session);
  const lead = campaignLeadOfSession(session);
  /* The lead's own row: on another campaign it comes as X-LeadRowUuid, on
     this one as the campaign lead id. */
  const record = useCampaignLeadContact(call.leadRowId || lead.leadId || null);
  const row: Record<string, any> = record.lead || {};
  const listName = useLeadListName(call.leadCampaignId || call.campaignId, record.contact);
  const number = String(lead.number || text(row.contactNumber) || session?.remoteNumber || '').trim();
  /* The lead's own record first: on a callback route and for a lead of the
     joined campaign the switch's X-LeadContactName is the caller's
     phone-book name ("USA Number"), not the lead's. Never the agent's own
     name, which an inbound leg's live row can carry (20 Oct 2026). */
  const who =
    firstCallerName(
      [row.contactName, call.leadName, lead.name, session?.liveCallData?.contact_name, session?.remoteName],
      ownNameOf(user),
    ) ||
    number ||
    'A lead';
  const words = leadCallWords(
    call,
    text(session?.campaignMetaData?.response?.name) || text(session?.liveCallData?.campaign_name),
  );
  const facts = [
    ['List', listName],
    ['Number', number && number !== who ? number : ''],
    ['Calling', words.calling.replace(/^Calling /, '')],
  ].filter(([, value]) => value);

  const hasActions = Boolean(onAccept || onReject);
  return (
    <div
      className={hasActions ? 'cx-leadcall has-actions' : 'cx-leadcall'}
      role="group"
      aria-label="A campaign lead is calling"
      data-lead-call
    >
      <div className="cx-leadcall-band">
        <span className="cx-leadcall-tag">Campaign lead</span>
        <span className="cx-leadcall-state">
          <i aria-hidden="true" />
          {statusLabel}
        </span>
      </div>
      <div className="cx-leadcall-who">
        <span className="cx-leadcall-av" aria-hidden="true">
          {stageInitials(who) || <PhoneIncoming />}
        </span>
        <div className="cx-leadcall-id">
          <p className="cx-leadcall-nm" title={who}>
            {who}
          </p>
          <p className="cx-leadcall-of" title={words.leadOf}>
            {words.leadOf}
          </p>
        </div>
      </div>
      {facts.length ? (
        <dl className="cx-leadcall-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className={label === 'Number' ? 'is-mono' : undefined} title={value}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {hasActions ? (
        <div className="cx-leadcall-foot">
          {note ? <p className="cx-leadcall-note">{note}</p> : null}
          <div className="cx-leadcall-actions">
            <button type="button" className="cx-leadcall-btn is-reject" onClick={onReject} aria-label="Reject call">
              <FaPhone className="-rotate-[135deg]" aria-hidden="true" />
              Reject
            </button>
            <button type="button" className="cx-leadcall-btn is-accept" onClick={onAccept} aria-label="Accept call">
              <FaPhone className="-scale-x-100" aria-hidden="true" />
              Accept
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default DialpadLeadCallCard;
