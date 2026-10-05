import { Link } from 'react-router-dom';
import PerfStatCard from './stat-card';
import { useCallStats } from '@/hooks/use-call-stats';
import { formatSecsToClock } from './format';

const InteractionsTab = ({ selectedRange }: { selectedRange: { from: string; to: string } }) => {
  const callStats = useCallStats(selectedRange);

  return (
    <div className="flex w-full flex-col gap-3 px-[22px] py-4">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <PerfStatCard
          label="Avg wait time"
          value={callStats.avgWaitSec === null ? '—' : formatSecsToClock(callStats.avgWaitSec)}
          sub="before answer"
        />
        <PerfStatCard
          label="Avg call duration"
          value={callStats.avgHandleSec === null ? '—' : formatSecsToClock(callStats.avgHandleSec)}
          sub="per answered call"
        />
        <PerfStatCard
          label="Total call charge"
          value={`$${callStats.totalCharge.toFixed(2)}`}
          sub={`${selectedRange.from} – ${selectedRange.to}`}
        />
      </div>
      {callStats.isQueueBreakdownSampled && (
        /* All three cards above are built from the same fetched rows — this
           used to disclose the sampling cap only under "Total call charge",
           leaving "Avg wait time" and "Avg call duration" silently wrong on
           any range with more than CDR_LIMIT calls, with nothing on screen
           saying so. */
        <p className="page-note">
          All three figures above are counted from the most recent {callStats.sampledRowCount} of{' '}
          {callStats.totalCount} calls in this range.
        </p>
      )}
      <div
        className="panel-card"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '14px 16px' }}
      >
        <p className="page-note" style={{ margin: 0 }}>
          The full call log — every filter, every column, recordings — lives in Reports.
        </p>
        <Link to="/reports/call-history" className="btn primary sm">
          Open Call History
        </Link>
      </div>
    </div>
  );
};

export default InteractionsTab;
