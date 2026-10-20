import { Ban, Clock3, Eye, ListChecks, PhoneCall, RotateCcw, ShieldCheck } from 'lucide-react';
import { contactLocalTime, isAwkwardHourForContact } from '@/lib/contact-local-time';
import { REACH_WORDS, reachOf } from '@/lib/campaign-reach';
import { stageInitials } from './dialpad-campaign-stage-head';
import { UNKNOWN_CALLER } from '@/lib/call-party-name';
import DialpadCampaignLeadDetails from './dialpad-campaign-lead-details';

/**
 * The customer card of the campaign call screen (prototype `.cprof`): the
 * person with their company, the chips (their time, the attempt, do-not-call,
 * consent), the lead's stored record read-only, and the "Last time" line.
 *
 * It was written inside the Preview lead card, so only a call the agent
 * placed from a lead card ever showed it; a call the dialler put through
 * (Progressive, Predictive) got a two-line stand-in saying "Answered a call
 * from the dialler" and "Their saved details... are in the Contact tab". One
 * card now serves both, so the two kinds of call read the same.
 */

type DialpadCampaignCustomerCardProps = {
  /* The lead row (campaign_number), as the lead card or the socket lookup has it. */
  lead: Record<string, any> | null | undefined;
  /* The contact the lead was made from (use-campaign-lead-contact). */
  contact?: Record<string, any> | null;
  contactName: string;
  contactNumber: string;
  campaignName?: string;
  /* The lead's call is up: the stored row still says "waiting to be called". */
  inCall?: boolean;
  /* The customer rang the campaign: their status reads "Called in". */
  inbound?: boolean;
  /* A lead calling in, perhaps another campaign's: "Lead of Test Campaign 1"
     replaces "on <this campaign>", and their lead list gets a chip. */
  leadOf?: string;
  listName?: string;
};

const DialpadCampaignCustomerCard = ({
  lead,
  contact = null,
  contactName,
  contactNumber,
  campaignName = '',
  inCall = false,
  inbound = false,
  leadOf = '',
  listName = '',
}: DialpadCampaignCustomerCardProps) => {
  const leadRecord: Record<string, any> = lead || {};
  const leftAttempts = Number(leadRecord?.remainingCallAttempts);
  const totalAttempts = Number(leadRecord?.totalCallAttempts);
  const hasAttemptFigures =
    Number.isFinite(leftAttempts) && Number.isFinite(totalAttempts) && totalAttempts > 0;
  const theirTime = contactLocalTime(contactNumber);
  const company = String(
    leadRecord?.company ||
      leadRecord?.organisation ||
      leadRecord?.organization ||
      contact?.profile?.company ||
      contact?.company ||
      '',
  ).trim();
  const onDnc =
    leadRecord?.isDnc === true ||
    contact?.is_dnc === true ||
    String(contact?.tag || '').toUpperCase() === 'DNC';
  const consentStatus = String(
    leadRecord?.consent?.status || contact?.consent?.status || '',
  ).toUpperCase();
  const consentWord =
    consentStatus === 'GIVEN' ? 'given' : consentStatus === 'REFUSED' ? 'refused' : 'not recorded';
  /* Where and when, as the prototype's chip says it: "web form 3 Aug". */
  const consentRecord = (leadRecord?.consent?.status ? leadRecord?.consent : contact?.consent) || {};
  const consentDay = (() => {
    const d = new Date(String(consentRecord?.date || consentRecord?.givenAt || consentRecord?.updatedAt || ''));
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  })();
  const consentDetail =
    consentStatus === 'GIVEN' || consentStatus === 'REFUSED'
      ? [String(consentRecord?.source || '').trim().toLowerCase(), consentDay].filter(Boolean).join(' ')
      : '';
  /* The prototype's "Last time:" line under the card: when the lead was last
     called and how it went, or that it never has been. */
  const lastTime = (() => {
    const ended = new Date(String(leadRecord?.callEndTime || ''));
    if (!leadRecord?.callEndTime || Number.isNaN(ended.getTime())) return '';
    const d = leadRecord?.disposition;
    const label = String(
      (typeof d === 'string' ? d : '') ||
        (typeof d?.disposition === 'string' ? d.disposition : d?.disposition?.name) ||
        d?.name ||
        '',
    ).trim();
    const outcome =
      label && label.toLowerCase() !== 'no disposition'
        ? label
        : leadRecord?.systemDisposition
          ? (() => {
              const reach = reachOf({ status: String(leadRecord.systemDisposition) });
              return reach === 'unclear'
                ? String(leadRecord.systemDisposition).replace(/_/g, ' ').toLowerCase()
                : REACH_WORDS[reach].label;
            })()
          : '';
    const talk = Number(leadRecord?.billSec) || 0;
    return [
      ended.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
      outcome ? outcome.charAt(0).toLowerCase() + outcome.slice(1) : '',
      talk > 0 ? `talked ${Math.floor(talk / 60)}:${String(talk % 60).padStart(2, '0')}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  })();

  return (
    <div className="cx-dial-card">
      <div className="cx-dial-cprof">
        <span className="cx-dial-cpav" aria-hidden="true">
          {(contactName !== UNKNOWN_CALLER && stageInitials(contactName)) || <PhoneCall />}
        </span>
        <div className="min-w-0">
          <p className="cx-dial-nm truncate">{contactName}</p>
          {leadOf ? (
            <p className="cx-dial-co2" data-lead-of>
              <b>{leadOf}</b>
              {company ? ` · ${company}` : ''}
            </p>
          ) : (
            <p className="cx-dial-co2">
              {company || 'No company on the record'}
              {campaignName ? (
                <>
                  {' '}
                  · on <b>{campaignName}</b>
                </>
              ) : null}
            </p>
          )}
        </div>
      </div>
      <div className="cx-dial-cpchips">
        {listName ? (
          <span className="cx-dial-chipf" title="The lead list they are on">
            <ListChecks aria-hidden="true" />
            List <b>{listName}</b>
          </span>
        ) : null}
        {theirTime ? (
          <span className={`cx-dial-chipf${isAwkwardHourForContact(contactNumber) ? ' warn' : ''}`}>
            <Clock3 aria-hidden="true" />
            <b>{theirTime}</b> their time
          </span>
        ) : null}
        {hasAttemptFigures ? (
          <span className={`cx-dial-chipf${leftAttempts <= 1 ? ' warn' : ''}`}>
            <RotateCcw aria-hidden="true" />
            Attempt{' '}
            <b>
              {Math.max(1, Math.min(totalAttempts, totalAttempts - leftAttempts + 1))} of {totalAttempts}
            </b>
            {leftAttempts <= 1 ? ' · last one' : ''}
          </span>
        ) : null}
        {onDnc ? (
          <span className="cx-dial-chipf warn">
            <Ban aria-hidden="true" />
            On do-not-call
          </span>
        ) : null}
        <span className={`cx-dial-chipf${consentStatus === 'GIVEN' ? ' ok' : ' warn'}`}>
          <ShieldCheck aria-hidden="true" />
          Consent {consentWord}
          {consentDetail ? ` · ${consentDetail}` : ''}
        </span>
        {leadRecord?.previewOnly ? (
          <span className="cx-dial-chipf">
            <Eye aria-hidden="true" />
            Preview only — you place this call
          </span>
        ) : null}
      </div>
      <div className="cx-dial-cpfields">
        {/* While this lead's call is up the stored row still says
            "waiting to be called" (it was read before the call); the
            card says what is true now. */}
        <DialpadCampaignLeadDetails
          lead={inCall ? { ...leadRecord, requestStatus: inbound ? 'CALLED_IN' : 'IN_PROCESS' } : leadRecord}
          activeSession={null}
          contact={contact}
        />
      </div>
      <p className="cx-dial-cplast">
        <Clock3 aria-hidden="true" />
        <span>
          <b>Last time:</b> {lastTime || 'never called'}
        </span>
      </p>
    </div>
  );
};

export default DialpadCampaignCustomerCard;
