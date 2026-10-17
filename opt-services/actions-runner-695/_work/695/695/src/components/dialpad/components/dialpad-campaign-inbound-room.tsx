import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { inboundBoardFigures } from '@/lib/inbound-campaign-call';
import { useInboundOfferLog } from '@/hooks/use-inbound-offer-log';

/* The Inbound room while the agent waits (prototype round 20): the queue as
   it stands - callers waiting, the longest wait, agents free - from the
   dialler's live board, and the three-second notice after an offer they
   missed or declined. A board that has stopped coming shows nothing rather
   than old figures. */

const mmss = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

export const InboundRoomStats = ({ board }: { board: any | null }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  if (!board) return null;
  const figures = inboundBoardFigures(board, now);
  return (
    <div className="cx-dial-idstats" aria-label="The queue right now">
      <div>
        <b>{figures.waiting}</b>
        <span>Queue right now</span>
      </div>
      <div>
        <b>{figures.longestWaitSeconds === null ? '—' : mmss(figures.longestWaitSeconds)}</b>
        <span>Longest wait</span>
      </div>
      {figures.agentsFree ? (
        <div>
          <b>{figures.agentsFree}</b>
          <span>Agents free</span>
        </div>
      ) : null}
    </div>
  );
};

export const InboundOfferNotice = () => {
  const { notice } = useInboundOfferLog();
  if (!notice) return null;
  return (
    <div className="cx-dial-ofnotice" role="status">
      <Clock aria-hidden="true" />
      <b>{notice}</b>
    </div>
  );
};
