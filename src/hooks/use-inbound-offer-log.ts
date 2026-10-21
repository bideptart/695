import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useDialpad } from '@/hooks/use-dialpad';
import { inboundCampaignCallOfSession } from '@/lib/inbound-campaign-call';
import {
  INBOUND_OFFER_ENDED_EVENT,
  OFFER_NOTICE_MS,
  countsAsMissed,
  offerEndNotice,
  watchOffers,
  type InboundOfferEndedDetail,
  type OfferEnd,
  type OfferSeen,
} from '@/lib/inbound-offer-log';

/* The Inbound room's Missed figure and its three-second notice
   (src/lib/inbound-offer-log.ts). One tracker runs while the campaign call
   screen is open (DialpadCampaignCallHead mounts it); the header and the
   waiting room read the result. Counted for this session on this campaign
   only, and started again when the agent joins another. */

type LogState = { campaignId: string; missed: number; notice: string | null };

let state: LogState = { campaignId: '', missed: 0, notice: null };
const listeners = new Set<() => void>();
const declined = new Set<string>();
let noticeTimer: number | undefined;
/* How each offer ended, as the phone layer saw it (colleague, caller left,
   rang out). Filled from the moment the module loads, so a leg that ends
   before the tracker's next render is still known. */
const endings = new Map<string, OfferEnd>();
if (typeof window !== 'undefined') {
  window.addEventListener(INBOUND_OFFER_ENDED_EVENT, (event: Event) => {
    const detail = (event as CustomEvent<InboundOfferEndedDetail>).detail;
    if (!detail?.sessionId) return;
    endings.set(detail.sessionId, detail.kind);
    if (endings.size > 200) endings.delete(endings.keys().next().value as string);
  });
}

const set = (next: Partial<LogState>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Called when the agent presses Reject, before the call is ended. */
export const markOfferDeclined = (sessionId: string) => {
  if (sessionId) declined.add(sessionId);
};

export const useInboundOfferLog = (): LogState => useSyncExternalStore(subscribe, () => state, () => state);

const RINGING = new Set(['incoming', 'ringing', 'connecting']);

export const useInboundOfferTracker = (enabled: boolean) => {
  const { sessions, joinedCampaignId } = useDialpad();
  const pendingRef = useRef<string[]>([]);
  const campaignId = String(joinedCampaignId || '').trim();

  useEffect(() => {
    if (campaignId !== state.campaignId) set({ campaignId, missed: 0, notice: null });
  }, [campaignId]);

  useEffect(() => {
    if (!enabled) {
      pendingRef.current = [];
      return;
    }
    const now: OfferSeen[] = Object.values(sessions || {}).map((session: any) => {
      const status = String(session?.status || '').toLowerCase();
      return {
        id: String(session?.id || ''),
        inbound: inboundCampaignCallOfSession(session).inbound,
        ringing: RINGING.has(status),
        /* Put through = the switch took the answer (the ACK), not merely
           Accept pressed: an answer that crossed the switch's CANCEL was
           never this agent's call. */
        connected: Boolean(session?.confirmedAt) || status === 'confirmed',
        over: ['ended', 'failed'].includes(status),
      };
    });
    const { pending, ended } = watchOffers(pendingRef.current, now);
    pendingRef.current = pending;
    if (!ended.length) return;
    const wasDeclined = ended.some((id) => declined.has(id));
    const kinds = ended.map((id) => endings.get(id) || null);
    /* Only a ring this agent let go by is a miss - not one a colleague
       answered, nor one the caller hung up on (21 Oct 2026). */
    const missedNow = ended.filter((id, at) => countsAsMissed(kinds[at], declined.has(id))).length;
    ended.forEach((id) => {
      declined.delete(id);
      endings.delete(id);
    });
    const lastKind = kinds[kinds.length - 1];
    set({ missed: state.missed + missedNow, notice: offerEndNotice(wasDeclined, lastKind) });
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => set({ notice: null }), OFFER_NOTICE_MS);
  }, [enabled, sessions]);
};
