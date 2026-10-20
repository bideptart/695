import { createContext, useContext, useEffect, useState } from 'react';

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

/**
 * A host that owns the dates. Analytics keeps a page's range in the address
 * (?range=30d), so a saved view or a shared link reopens on the same dates;
 * a report screen it hosts reads and writes that range instead of keeping its
 * own. Outside Analytics there is no host and each screen keeps its own dates.
 */
export interface ReportRangeControl {
  dropdownVal: any;
  setDropdownVal: (next: any) => void;
}

export const ReportRangeControlContext = createContext<ReportRangeControl | null>(null);

/** The screen's date dropdown value: the host's when there is one, else its own state. */
export const useReportDropdown = <T,>(initial: T | (() => T)) => {
  const control = useContext(ReportRangeControlContext);
  const [own, setOwn] = useState<T>(initial);
  return control
    ? ([control.dropdownVal as T, control.setDropdownVal as (next: any) => void] as const)
    : ([own, setOwn as (next: any) => void] as const);
};

/**
 * Who a hosted report may list. Analytics cuts people tables to the viewer's
 * reach (src/pages/analytics/reach.ts); a screen with no host lists what the
 * server sent, as before.
 */
export type ReportPersonFilter = (person: { uuid?: string; user_uuid?: string; extension?: string }) => boolean;
export const ReportPersonFilterContext = createContext<ReportPersonFilter | null>(null);
export const useReportPersonFilter = () => useContext(ReportPersonFilterContext);

/** The name search a hosted report applies, for figures its host draws above the table. */
export const ReportSearchContext = createContext<string>('');
export const useReportSearch = () => useContext(ReportSearchContext);
