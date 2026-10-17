import { useEffect, useRef, useState } from 'react';
import { Headphones, Phone } from 'lucide-react';
import type { DialpadSession } from '@/context/dialpad-context';
import { FaPhone } from '@/assets/icons';
import { useDialpad } from '@/hooks/use-dialpad';
import { contactLocalTime } from '@/lib/contact-local-time';
import { useCampaignBoard } from '@/hooks/use-campaign-board';
import { useOfferStyle } from '@/hooks/use-offer-style';
import {
  callerKind,
  inboundBoardFigures,
  inboundCampaignCallOfSession,
  offerAutoAcceptSeconds,
  waitedSeconds,
} from '@/lib/inbound-campaign-call';
import DialpadSessionSummaryCard from './dialpad-session-summary-card';
import { campaignLeadOfSession, isCampaignCallSession } from '../campaign-lead-identity';
import DialpadCampaignStageHead, { stageInitials } from './dialpad-campaign-stage-head';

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
  const who =
    lead.name ||
    String(session?.liveCallData?.contact_name || '').trim() ||
    merged ||
    (typeof info?.name === 'string' ? info.name.trim() : '') ||
    String((session as any)?.remoteName || '').trim() ||
    number ||
    'Unknown caller';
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
     when the campaign's automatic answer is on - the offer's own countdown.
     The switch marks these calls X-AutoAnswer: false, so nothing else picks
     them up unseen; this countdown is the one place that accepts by itself. */
  const inbound = inboundCampaignCallOfSession(session);
  const waited = inbound.inbound ? waitedSeconds(inbound, now, Number(session?.startedAt || 0) || null) : 0;
  const kind = callerKind(inbound, campaignName);
  const autoAcceptSeconds =
    inbound.inbound && !isCallWaiting
      ? offerAutoAcceptSeconds(
          session?.campaignMetaData?.response?.dialerSetting?.auto_answering ??
            (activeCampaign as any)?.dialerSetting?.auto_answering,
        )
      : null;
  const acceptLeft = autoAcceptSeconds !== null ? Math.max(0, autoAcceptSeconds - ringingFor) : null;
  const acceptedRef = useRef<string | null>(null);
  useEffect(() => {
    if (acceptLeft === null || acceptLeft > 0 || !session?.id) return;
    if (acceptedRef.current === session.id) return;
    acceptedRef.current = session.id;
    onAccept();
  }, [acceptLeft, onAccept, session?.id]);
  /* The rest of the queue behind this caller, from the dialler's board; the
     caller being offered is one of its waiting rows (prototype round 20). */
  const board = useCampaignBoard(inbound.inbound ? activeCampaign?._id : null);
  const othersWaiting = board ? Math.max(0, inboundBoardFigures(board, now).waiting - 1) : 0;
  const offerStyle = useOfferStyle();
  const asPopup = inbound.inbound && !isCallWaiting && offerStyle === 'popup';
  const detailLine = inbound.inbound
    ? [`waited ${mmss(waited)}`, kind, theirTime ? `${theirTime} their time` : '']
    : [`ringing ${mmss(ringingFor)}`, campaignName ? `on ${campaignName}` : '', theirTime ? `${theirTime} their time` : ''];
  /* One card, drawn in the middle of the stage or as a pop-up in the corner
     (the agent's choice in the header, prototype round 22). */
  const offerCard = (
    <>
      {othersWaiting ? (
        <span className="cx-dial-qchip">{`${othersWaiting} other${othersWaiting > 1 ? 's' : ''} waiting`}</span>
      ) : null}
      <div
        className={inbound.inbound ? 'cx-dial-offerav ringpulse' : 'cx-dial-offerav'}
        aria-hidden="true"
      >
        {stageInitials(who) || <Phone />}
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
              : 'Incoming caller'
        }
        sub={[campaignName]}
      />
      {asPopup ? (
        <div className="cx-dial-offerwrap">
          <div className="cx-dial-offerquiet">
            <div className="cx-dial-pulse" aria-hidden="true">
              <Headphones />
            </div>
            <h3>A caller is being offered to you</h3>
            <p>Answer in the pop-up in the corner of the screen.</p>
          </div>
        </div>
      ) : (
        <div className="cx-dial-offerwrap">
          <div className="cx-dial-offer" role="group" aria-label="Incoming call">
            {offerCard}
          </div>
        </div>
      )}
      {asPopup ? (
        <div
          className="cx-dial-offer cx-dial-offerpop"
          role="alertdialog"
          aria-label="Incoming call"
        >
          {offerCard}
        </div>
      ) : null}
      <div className="cx-dial-dock">
        <span className="cx-dial-dtxt">
          {asPopup ? 'A caller is being offered to you — answer in the pop-up' : 'A caller is being offered to you — accept above'}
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
