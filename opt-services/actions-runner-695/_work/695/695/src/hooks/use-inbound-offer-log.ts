import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useDialpad } from '@/hooks/use-dialpad';
import { inboundCampaignCallOfSession } from '@/lib/inbound-campaign-call';
import { OFFER_NOTICE_MS, offerEndNotice, unansweredOfferEnds, type OfferSeen } from '@/lib/inbound-offer-log';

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
  const seenRef = useRef<OfferSeen[]>([]);
  const campaignId = String(joinedCampaignId || '').trim();

  useEffect(() => {
    if (campaignId !== state.campaignId) set({ campaignId, missed: 0, notice: null });
  }, [campaignId]);

  useEffect(() => {
    if (!enabled) {
      seenRef.current = [];
      return;
    }
    const now: OfferSeen[] = Object.values(sessions || {}).map((session: any) => {
      const status = String(session?.status || '').toLowerCase();
      return {
        id: String(session?.id || ''),
        inbound: inboundCampaignCallOfSession(session).inbound,
        ringing: RINGING.has(status),
        connected: Boolean(session?.connectedAt) || ['accepted', 'confirmed'].includes(status),
        over: ['ended', 'failed'].includes(status),
      };
    });
    const ended = unansweredOfferEnds(seenRef.current, now);
    /* Keep remembering an offer until it is answered or ends, even across a
       render where it briefly went missing from the list. */
    seenRef.current = now;
    if (!ended.length) return;
    const wasDeclined = ended.some((id) => declined.has(id));
    ended.forEach((id) => declined.delete(id));
    set({ missed: state.missed + ended.length, notice: offerEndNotice(wasDeclined) });
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => set({ notice: null }), OFFER_NOTICE_MS);
  }, [enabled, sessions]);
};
