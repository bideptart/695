import { PhoneIncoming } from 'lucide-react';
import type { DialpadSession } from '@/context/dialpad-context';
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
};

const DialpadLeadCallCard = ({ session, statusLabel = 'Ringing' }: DialpadLeadCallCardProps) => {
  const call = inboundCampaignCallOfSession(session);
  const lead = campaignLeadOfSession(session);
  /* The lead's own row: on another campaign it comes as X-LeadRowUuid, on
     this one as the campaign lead id. */
  const record = useCampaignLeadContact(call.leadRowId || lead.leadId || null);
  const row: Record<string, any> = record.lead || {};
  const listName = useLeadListName(call.leadCampaignId || call.campaignId, record.contact);
  const number = String(lead.number || text(row.contactNumber) || session?.remoteNumber || '').trim();
  const who =
    call.leadName ||
    lead.name ||
    text(row.contactName) ||
    text(session?.liveCallData?.contact_name) ||
    text(session?.remoteName) ||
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

  return (
    <div className="cx-leadcall" role="group" aria-label="A campaign lead is calling" data-lead-call>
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
    </div>
  );
};

export default DialpadLeadCallCard;
