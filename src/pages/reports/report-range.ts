import { createContext, useContext, useEffect } from 'react';

export interface ReportRange {
  from?: string;
  to?: string;
  timezone?: string;
}

/**
 * Where a screen tells its host which dates it is showing, so figures the host
 * draws above the table are for the same dates. Nothing listens outside
 * Analytics, and telling it changes nothing on the screen itself.
 */
export const ReportRangeSink = createContext<((range: ReportRange) => void) | null>(null);

export const usePublishReportRange = (range?: ReportRange | null) => {
  const sink = useContext(ReportRangeSink);
  const from = range?.from;
  const to = range?.to;
  const timezone = range?.timezone;
  useEffect(() => {
    if (sink && from && to) sink({ from, to, timezone });
  }, [sink, from, to, timezone]);
};
