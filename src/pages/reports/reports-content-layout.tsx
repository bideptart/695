import { createContext, useContext, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import '@/components/mcm/analytics-report-shell.css';
import { itemForPath } from '@/pages/analytics/nav';
import { useAnalyticsAccess } from '@/pages/analytics/access';
import { ScopeChip } from '@/pages/analytics/kit/ui';

/**
 * A row of tabs an Analytics page wants under this header's title. Call history
 * and Workforce are several of these screens behind one set of tabs; each
 * screen draws this header itself, so the page hands its tabs down through
 * context and they appear under the title rather than above it.
 */
export const ReportTabsSlot = createContext<ReactNode>(null);

/**
 * Figures an Analytics page wants between this header (and its tabs) and the
 * table: the page's KPI row. Like the tabs, the page hands it down, because
 * each screen draws its own header.
 */
export const ReportTopSlot = createContext<ReactNode>(null);

/**
 * What an Analytics page wants above this header's title: a "Back to …" link,
 * as every other Analytics page with a parent draws it.
 */
export const ReportLeadSlot = createContext<ReactNode>(null);

/**
 * True where a page wants this screen's own controls (its filters) as a
 * toolbar row under the tabs instead of beside the title: the schedule and
 * time-off editors, whose controls belong to the tab that is open.
 */
export const ReportToolbarBelowTabs = createContext(false);

export { ReportRangeSink, usePublishReportRange, type ReportRange } from './report-range';

export const ReportsPageLayout = ({
  children,
  filters,
  embedded = false,
}: {
  children: React.ReactNode;
  filters?: React.ReactNode;
  /** Inside Analytics, whose page head already names the page. */
  embedded?: boolean;
}) => {
  const { pathname } = useLocation();
  const { isAgent } = useAnalyticsAccess();
  const tabs = useContext(ReportTabsSlot);
  const top = useContext(ReportTopSlot);
  const lead = useContext(ReportLeadSlot);
  const toolbarBelowTabs = useContext(ReportToolbarBelowTabs) && !embedded;
  const pathSegments = pathname.split('/').filter(Boolean);
  const activePage = pathSegments[pathSegments.length - 1]?.toLowerCase();

  /* Under /analytics these screens are pages of the Analytics menu, so the
     title is the menu's name for the page (an agent's own-figures name where
     there is one) and the scope chip says whose figures these are. */
  const inAnalytics = pathSegments[0] === 'analytics';
  const analyticsItem = inAnalytics ? itemForPath(pathname) : undefined;

  const formatTitle = (str: string) => {
    if (analyticsItem) return (isAgent && analyticsItem.ownLabel) || analyticsItem.label;
    if (str.toLowerCase() === 'sms-log') return 'SMS log';
    return str.charAt(0).toUpperCase() + str.slice(1).replace(/-/g, ' ');
  };

  return (
    <section className="analytics-report-page">
      <div className="analytics-report-page__canvas">
        {embedded ? (
          filters ? <div className="analytics-report-page__filters">{filters}</div> : null
        ) : (
        <>
        {lead ? <div className="analytics-report-page__lead">{lead}</div> : null}
        <header className="analytics-report-page__header">
          <div className="analytics-report-page__heading">
            {inAnalytics ? (
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <h1>{formatTitle(activePage || '')}</h1>
                <ScopeChip />
              </div>
            ) : (
              <>
                <h1>{formatTitle(activePage || '')}</h1>
                <p className="analytics-report-page__meta">
                  <span className="analytics-report-page__dot" aria-hidden="true" />
                  Reporting workspace
                </p>
                <p className="analytics-report-page__hint">
                  Use the filters to focus the report. Figures and tables use the same scale across Analytics.
                </p>
              </>
            )}
          </div>
          {filters && !toolbarBelowTabs && (
            <div className="analytics-report-page__filters">
              {filters}
            </div>
          )}
        </header>
        </>
        )}
        {tabs ? <div className="analytics-report-page__tabs">{tabs}</div> : null}
        {filters && toolbarBelowTabs ? (
          <div className="analytics-report-page__toolbar">
            {filters}
          </div>
        ) : null}
        {top ? <div className="analytics-report-page__top">{top}</div> : null}
        <div className="analytics-report-page__body">{children}</div>
      </div>
    </section>
  );
};

export default ReportsPageLayout;
