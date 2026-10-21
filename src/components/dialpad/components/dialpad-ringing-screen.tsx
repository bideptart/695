import { useEffect, useState } from 'react';
import { Headphones, Phone } from 'lucide-react';
import type { DialpadSession } from '@/context/dialpad-context';
import { FaPhone } from '@/assets/icons';
import { useDialpad } from '@/hooks/use-dialpad';
import { useUser } from '@/hooks/use-user';
import { firstCallerName, ownNameOf, UNKNOWN_CALLER } from '@/lib/call-party-name';
import { contactLocalTime } from '@/lib/contact-local-time';
import { useCampaignBoard } from '@/hooks/use-campaign-board';
import {
  callerKind,
  inboundBoardFigures,
  inboundCampaignCallOfSession,
  isInboundLeadCall,
  offerAutoAcceptSeconds,
  shouldAutoAcceptOffer,
  waitedSeconds,
} from '@/lib/inbound-campaign-call';
import DialpadSessionSummaryCard from './dialpad-session-summary-card';
import { campaignLeadOfSession, isCampaignCallSession } from '../campaign-lead-identity';
import { useCampaignLeadContact } from './use-campaign-lead-contact';
import DialpadCampaignStageHead, { stageInitials } from './dialpad-campaign-stage-head';
import DialpadLeadCallCard from './dialpad-lead-call-card';
import { useLeadListName } from './use-lead-list-name';

/* A call is "in progress" once the far end has answered; anything earlier is
   a ring, not a conversation. Same statuses the context uses to decide whether
   a new incoming call may take the active slot. */
const IN_CALL_STATUSES = new Set(['accepted', 'confirmed']);

type DialpadRingingScreenProps = {
  session: DialpadSession | null;
  onAccept: () => void;
  onReject: () => void;
  /** The full-page campaign call screen: the prototype's offer card. Same
      Accept and Reject. */
  fullPage?: boolean;
};

/* Rings the countdown has already accepted. Kept outside the component: the
   offer is unmounted and mounted again while the answer is being set up, and
   a ref inside it would forget and answer the same leg a second time. */
const autoAcceptedSessionIds = new Set<string>();

const mmss = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

/* The prototype's offer: who is calling, how long they have been ringing,
   and Accept / Reject as the only two things to do. */
const CampaignOffer = ({
  session,
  onAccept,
  onReject,
  isCallWaiting,
}: {
  session: DialpadSession | null;
  onAccept: () => void;
  onReject: () => void;
  isCallWaiting: boolean;
}) => {
  const { activeCampaign } = useDialpad();
  const { user } = useUser();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const info: any = session?.contactInfo || {};
  /* A call the dialler delivers comes FROM the campaign's number; the person
     being offered is the lead (campaign-lead-identity.ts). */
  const lead = campaignLeadOfSession(session);
  const number = String(lead.number || session?.remoteNumber || session?.extension || '').trim();
  const merged = [info?.first_name || info?.firstName || info?.name?.first, info?.last_name || info?.lastName || info?.name?.last]
    .filter(Boolean)
    .join(' ')
    .trim();
  /* Placeholder words ("Unknown Contact") and the agent's own name (an
     inbound leg's live row can carry it) are not the caller's name. */
  const myName = ownNameOf(user);
  const callerName = firstCallerName(
    [
      inboundCampaignCallOfSession(session).leadName,
      lead.name,
      session?.liveCallData?.contact_name,
      merged,
      typeof info?.name === 'string' ? info.name : '',
      (session as any)?.remoteName,
    ],
    myName,
  );
  const campaignName = String(
    session?.campaignMetaData?.response?.name ||
      session?.liveCallData?.campaign_name ||
      session?.queueMetaData?.response?.name ||
      /* Only a campaign's own call is "on" the joined campaign. A call to
         the agent's own number during a session (Blended) is not. */
      (isCampaignCallSession(session) ? activeCampaign?.name : '') ||
      '',
  ).trim();
  const ringingFor = session?.startedAt ? Math.max(0, Math.floor((now - Number(session.startedAt)) / 1000)) : 0;
  const theirTime = number ? contactLocalTime(number) : '';
  /* A campaign's or a queue's caller goes on to the next free agent when it
     is turned down; anybody else's goes to the person's after-ring rule. */
  const passesToTeam = !isCallWaiting && Boolean(session?.campaignMetaData || session?.queueMetaData);
  /* A customer who called INTO the campaign (MCM_INBOUND_CAMPAIGN_V1): how
     long they have waited in the queue, who they are to the campaign, and -
     only when the campaign has its own inbound auto-accept setting, which no
     campaign has today - the offer's own countdown. The Progressive /
     Predictive "Automatic answer" switch is NOT read: it is saved ON for
     Inbound campaigns too, and accepted every caller after 2 s on every
     agent's phone (21 Oct 2026). See offerAutoAcceptSeconds. */
  const inbound = inboundCampaignCallOfSession(session);
  const waited = inbound.inbound ? waitedSeconds(inbound, now, Number(session?.startedAt || 0) || null) : 0;
  /* A lead of ANOTHER campaign is that campaign's lead, not the rung one's. */
  const kind = callerKind(inbound, inbound.leadCampaignName || campaignName);
  const autoAcceptSeconds =
    inbound.inbound && !isCallWaiting
      ? offerAutoAcceptSeconds(
          session?.campaignMetaData?.response?.dialerSetting ?? (activeCampaign as any)?.dialerSetting,
        )
      : null;
  const acceptLeft = autoAcceptSeconds !== null ? Math.max(0, autoAcceptSeconds - ringingFor) : null;
  const sessionId = session?.id;
  const sessionStatus = session?.status;
  const sessionAnswered = Boolean(session?.hasAnswered);
  useEffect(() => {
    if (
      !shouldAutoAcceptOffer({
        acceptLeft,
        sessionId,
        status: sessionStatus,
        hasAnswered: sessionAnswered,
        alreadyAccepted: (id) => autoAcceptedSessionIds.has(id),
      })
    ) {
      return;
    }
    autoAcceptedSessionIds.add(String(sessionId));
    if (autoAcceptedSessionIds.size > 200) {
      autoAcceptedSessionIds.delete(autoAcceptedSessionIds.values().next().value as string);
    }
    onAccept();
  }, [acceptLeft, onAccept, sessionId, sessionStatus, sessionAnswered]);
  /* The rest of the queue behind this caller, from the dialler's board; the
     caller being offered is one of its waiting rows (prototype round 20). */
  const board = useCampaignBoard(inbound.inbound ? activeCampaign?._id : null);
  const othersWaiting = board ? Math.max(0, inboundBoardFigures(board, now).waiting - 1) : 0;
  /* Two looks (owner, 19 Oct 2026). A lead of a campaign calling in - the
     switch says X-ContactType: LEAD - gets the campaign's card: which
     campaign, that they are its lead, and their record. Anybody else calling
     in looks like a normal incoming call. On any other page the app-wide
     incoming-call pop-up shows the call instead (dialpad-incoming-call-alert). */
  const isLeadCall = inbound.inbound && inbound.contactType === 'LEAD';
  const plain = inbound.inbound ? !isLeadCall : !isCampaignCallSession(session);
  /* The lead's own row: on another campaign it comes as X-LeadRowUuid
     (MCM_INBOUND_DELIVERY_V2), on this one as the campaign lead id. */
  const leadRecord = useCampaignLeadContact(isLeadCall ? inbound.leadRowId || lead.leadId : null);
  const leadCampaign = inbound.leadCampaignName || campaignName;
  const leadRow: any = leadRecord.lead || {};
  /* A lead by their own record first: X-LeadContactName can be the caller's
     phone-book name (a callback route, a lead of this campaign). */
  const who =
    (isLeadCall ? firstCallerName([leadRow?.contactName], myName) : '') ||
    callerName ||
    UNKNOWN_CALLER;
  const leadContact: any = leadRecord.contact || {};
  /* The lead list, as the pop-up and the answered card show it - now that a
     joined campaign's lead rings here first (owner, 21 Oct 2026). */
  const listName = useLeadListName(
    isLeadCall ? inbound.leadCampaignId || inbound.campaignId || session?.campaignMetaData?.id : null,
    leadRecord.contact,
  );
  const leadFacts = isLeadCall
    ? [
        ['List', listName],
        ['Company', String(leadContact?.profile?.company || leadRow?.company || '').trim()],
        ['Email', String(leadContact?.contact?.email || leadRow?.contactEmail || '').trim()],
        [
          'Attempts',
          Number.isFinite(Number(leadRow?.totalCallAttempts))
            ? `${Number(leadRow.totalCallAttempts)} made${Number.isFinite(Number(leadRow?.remainingCallAttempts)) ? `, ${Number(leadRow.remainingCallAttempts)} left` : ''}`
            : '',
        ],
        ['Last outcome', String(leadRow?.disposition?.disposition || leadRow?.disposition?.name || '').trim()],
        [
          'Last call',
          leadRow?.callEndTime && !Number.isNaN(new Date(leadRow.callEndTime).getTime())
            ? new Date(leadRow.callEndTime).toLocaleString()
            : '',
        ],
      ].filter(([, v]) => v)
    : [];
  const detailLine = inbound.inbound
    ? [`waited ${mmss(waited)}`, kind, theirTime ? `${theirTime} their time` : '']
    : [`ringing ${mmss(ringingFor)}`, campaignName ? `on ${campaignName}` : '', theirTime ? `${theirTime} their time` : ''];
  const offerCard = (
    <>
      {isLeadCall ? (
        <div className="cx-dial-leadband">
          <span className="cx-dial-leadtag">Lead</span>
          <b>{inbound.route === 'LEAD' ? 'Calling back' : 'Calling in'}</b>
          <span>{leadCampaign ? `· lead of ${leadCampaign}` : '· a lead of one of your campaigns'}</span>
        </div>
      ) : null}
      {othersWaiting ? (
        <span className="cx-dial-qchip">{`${othersWaiting} other${othersWaiting > 1 ? 's' : ''} waiting`}</span>
      ) : null}
      <div className={plain ? 'cx-dial-offerav' : 'cx-dial-offerav ringpulse'} aria-hidden="true">
        {(who !== UNKNOWN_CALLER && stageInitials(who)) || <Phone />}
      </div>
      <h3>
        {who}
        {inbound.vip ? (
          <span className="cx-dial-stg warn cx-dial-offervip" title="Marked VIP in Contacts">
            VIP
          </span>
        ) : null}
      </h3>
      {number && number !== who ? <p className="cx-dial-mono">{number}</p> : null}
      <p data-offer-detail>{detailLine.filter(Boolean).join(' · ')}</p>
      {leadFacts.length ? (
        <dl className="cx-dial-leadfacts">
          {leadFacts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {isCallWaiting ? (
        <p className="cx-dial-offernote">
          Answering puts your current call on hold. Rejecting sends this caller to your after-ring
          destination.
        </p>
      ) : null}
      {/* Drains only when the campaign accepts by itself: that countdown is
          real. Without it the switch's ring time is not known here, and a bar
          that guessed would be a lie. */}
      {acceptLeft !== null && autoAcceptSeconds ? (
        <div className="cx-dial-offerbar" aria-hidden="true">
          <i style={{ width: `${(acceptLeft / autoAcceptSeconds) * 100}%` }} />
        </div>
      ) : null}
      <div className="cx-dial-offerbtns">
        <button type="button" className="cx-dial-dbtn ghost" onClick={onReject}>
          {passesToTeam ? 'Reject — next agent' : 'Reject'}
        </button>
        <button
          type="button"
          className="cx-dial-dbtn go"
          onClick={onAccept}
          data-offer-countdown={acceptLeft ?? undefined}
          title={acceptLeft !== null ? 'Accepted for you when the countdown ends' : undefined}
        >
          <Phone aria-hidden="true" />
          {acceptLeft !== null ? `Accept · ${acceptLeft}s` : 'Accept'}
        </button>
      </div>
    </>
  );
  return (
    <div className="cx-dial-offerstage">
      <DialpadCampaignStageHead
        icon={<Headphones />}
        title={
          isCallWaiting
            ? 'Call waiting'
            : !isCampaignCallSession(session) && !session?.queueMetaData
              ? 'Call to your own number'
              : isLeadCall
                ? 'Lead calling'
                : 'Incoming call'
        }
        sub={[campaignName]}
      />
      <div className="cx-dial-offerwrap">
        <div className={`cx-dial-offer${plain ? ' is-plain' : ''}${isLeadCall ? ' is-lead' : ''}`} role="group" aria-label="Incoming call">
          {offerCard}
        </div>
      </div>
      <div className="cx-dial-dock">
        <span className="cx-dial-dtxt">
          {isLeadCall ? 'A lead of this campaign is calling — accept above' : 'A call is ringing — accept above'}
        </span>
      </div>
    </div>
  );
};

const DialpadRingingScreen = ({
  session,
  onAccept,
  onReject,
  fullPage = false,
}: DialpadRingingScreenProps) => {
  const { sessions } = useDialpad();
  /* Call waiting: this ring arrived while another call is in progress. The
     switch only sends it here when the person's rule allows a second call (or
     has no rule); answering holds the current call (switchActiveSession), and
     rejecting sends the caller on to the person's after-ring destination. */
  const isCallWaiting = Object.values(sessions || {}).some(
    (other) => other?.id !== session?.id && IN_CALL_STATUSES.has(String(other?.status || '')),
  );
  if (fullPage) {
    return (
      <CampaignOffer
        session={session}
        onAccept={onAccept}
        onReject={onReject}
        isCallWaiting={isCallWaiting}
      />
    );
  }
  /* Off the campaign screen a campaign's lead rings here, in the floating
     dialer: the lead's card is the whole ring screen, Accept and Reject
     included (owner, 20 Oct 2026). */
  if (isInboundLeadCall(inboundCampaignCallOfSession(session))) {
    return (
      <div className="flex h-full min-h-0 w-full flex-col p-1.5 sm:p-2">
        <DialpadLeadCallCard
          session={session}
          statusLabel={isCallWaiting ? 'Call waiting' : 'Ringing'}
          onAccept={onAccept}
          onReject={onReject}
          note={
            isCallWaiting
              ? 'Answering puts your current call on hold. Rejecting sends this caller to your after-ring destination.'
              : undefined
          }
        />
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center px-2.5 py-2.5 text-center max-[380px]:px-2 max-[380px]:py-2 sm:px-4 sm:py-4 w-full">
      <div className="w-full rounded-[24px] border border-ucass-active-bg bg-ucass-active-bg px-3 py-4  max-[380px]:px-2.5 max-[380px]:py-3 sm:rounded-[28px] sm:px-4 sm:py-5 md:px-5 md:py-6">
        <div className="mx-auto mb-3 max-w-[420px] text-left sm:mb-4">
          <DialpadSessionSummaryCard
            session={session}
            statusLabel={isCallWaiting ? 'Call Waiting' : 'Incoming Call'}
            showTimer={false}
          />
          {isCallWaiting ? (
            <p className="mt-2 text-xs text-[#557095]">
              Answering puts your current call on hold. Rejecting sends this caller to your
              after-ring destination.
            </p>
          ) : null}
        </div>

        <div className="mt-4 flex items-center justify-center gap-1.5 max-[380px]:gap-1 sm:mt-5 sm:gap-2 md:gap-4">
          <button
            type="button"
            onClick={onReject}
            className="flex h-9 min-w-0 flex-1 items-center justify-center gap-1 rounded-full bg-[#ffe4e8] px-2 text-[11px] font-semibold text-[#be2237] transition max-[380px]:h-8 max-[380px]:text-[10px] sm:h-10 sm:gap-1.5 sm:px-3 sm:text-xs md:h-12 md:gap-2 md:px-4 md:text-sm hover:bg-red-600 hover:text-white"
          >
            <FaPhone className="-rotate-[135deg] h-3.5 w-3.5 max-[380px]:h-3 max-[380px]:w-3 sm:h-4 sm:w-4" />
            Reject
          </button>

          <button
            type="button"
            onClick={onAccept}
            className="flex h-9 min-w-0 flex-1 items-center justify-center gap-1 rounded-full bg-[#dff8ea] px-2 text-[11px] font-semibold text-[#1f9c4b] transition max-[380px]:h-8 max-[380px]:text-[10px] sm:h-10 sm:gap-1.5 sm:px-3 sm:text-xs md:h-12 md:gap-2 md:px-4 md:text-sm hover:bg-green-600 hover:text-white"
          >
            <FaPhone className="-scale-x-100 h-3.5 w-3.5 max-[380px]:h-3 max-[380px]:w-3 sm:h-4 sm:w-4" />
            Accept
          </button>
        </div>
      </div>
    </div>
  );
};

export default DialpadRingingScreen;
