import { useEffect, useState } from 'react';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { LIVE_BOARD_MAX_AGE_MS } from '@/lib/campaign-live-activity';

/**
 * The dialler's live board ("campaign-live-stats") for one campaign, or null
 * when there is none fresh enough to describe the present. The same push the
 * campaign card and the work list already listen to; one more listener on the
 * same socket costs nothing.
 */
export const useCampaignBoard = (campaignId: unknown): any | null => {
  const { socketEventsManager } = useSocketEvents();
  const [board, setBoard] = useState<any>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!socketEventsManager) return;
    const onStats = (payload: any) => {
      if (!payload || typeof payload !== 'object') return;
      const at = Date.now();
      setBoard({ ...payload, receivedAt: at });
      setNow(at);
    };
    socketEventsManager.on('campaign-live-stats', onStats);
    return () => {
      socketEventsManager.off('campaign-live-stats', onStats);
    };
  }, [socketEventsManager]);

  /* Re-judged as time passes, so a board that stopped coming stops counting. */
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 10000);
    return () => window.clearInterval(id);
  }, []);

  const wanted = String(campaignId || '').trim();
  if (!board || !wanted || String(board?.campaignId || '').trim() !== wanted) return null;
  if (now - Number(board?.receivedAt || 0) > LIVE_BOARD_MAX_AGE_MS) return null;
  return board;
};
