import { useLocation } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import '@/components/mcm/analytics-report-shell.css';

export const ReportsPageLayout = ({
  children,
  filters,
  /* Every report page now scrolls as a page (one scrollbar on the right)
     with the table keeping its own scroll; see analytics-report-shell.css. */
  compact = true,
  icon: PageIcon,
}: {
  children: React.ReactNode;
  filters?: React.ReactNode;
  /* Page scrolls, card grows, tables scroll inside, tighter header. On by
     default; pass compact={false} for the old fitted frame. */
  compact?: boolean;
  /* Picture beside the title, the same one the report has in the sidebar. */
  icon?: LucideIcon;
}) => {
  const { pathname } = useLocation();
  const pathSegments = pathname.split('/').filter(Boolean);
  const activePage = pathSegments[pathSegments.length - 1]?.toLowerCase();

  const formatTitle = (str: string) => {
    if (str.toLowerCase() === 'sms-log') return 'SMS log';
    return str.charAt(0).toUpperCase() + str.slice(1).replace(/-/g, ' ');
  };

  const heading = (
    <div className="analytics-report-page__heading">
      <h1>{formatTitle(activePage || '')}</h1>
      <p className="analytics-report-page__meta">
        <span className="analytics-report-page__dot" aria-hidden="true" />
        Reporting workspace
      </p>
      <p className="analytics-report-page__hint">
        Use the filters to focus the report. Figures and tables use the same scale across Analytics.
      </p>
    </div>
  );

  return (
    <section className={`analytics-report-page${compact ? ' analytics-report-page--compact' : ''}`}>
      <div className="analytics-report-page__canvas">
        <header className="analytics-report-page__header">
          {PageIcon ? (
            <div className="analytics-report-page__title-group">
              <span className="analytics-report-page__icon" aria-hidden="true">
                <PageIcon strokeWidth={1.9} />
              </span>
              {heading}
            </div>
          ) : (
            heading
          )}
          {filters && <div className="analytics-report-page__filters">{filters}</div>}
        </header>
        <div className="analytics-report-page__body">{children}</div>
      </div>
    </section>
  );
};

export default ReportsPageLayout;
