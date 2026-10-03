/* Call Park: the company's park lot on a page of its own.
 *
 * Reached from the Interactions rail by everybody who has a phone - an agent
 * and an admin see the same lot, because a parked caller is waiting for
 * whoever can take them. Two views: the live board (slots, timers, tap to
 * retrieve) and the report of how parking has gone.
 */
import { useState } from 'react';
import CallParkBoard from '@/components/call-park-board';
import ParkReport from './park-report';
import './call-park-page.css';

const CallParkPage = () => {
  const [view, setView] = useState<'board' | 'report'>('board');
  return (
    <div className="call-park-page">
      <div className="call-park-tabs" role="tablist" aria-label="Call Park">
        <button type="button" role="tab" aria-selected={view === 'board'} className={view === 'board' ? 'is-on' : ''} onClick={() => setView('board')}>
          Live board
        </button>
        <button type="button" role="tab" aria-selected={view === 'report'} className={view === 'report' ? 'is-on' : ''} onClick={() => setView('report')}>
          Report
        </button>
      </div>
      {view === 'board' ? (
        <>
          <CallParkBoard />
          <p className="call-park-help">
            Park a call from the Phone screen with the Park button. Anyone in the company can pick it
            up here, or by dialling the slot code (for example *71) from their phone. A call nobody
            picks up rings the person who parked it again.
          </p>
        </>
      ) : (
        <ParkReport />
      )}
    </div>
  );
};

export default CallParkPage;
