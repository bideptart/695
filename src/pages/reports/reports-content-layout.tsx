import { useLocation } from 'react-router-dom';
import '@/components/mcm/analytics-report-shell.css';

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
  const pathSegments = pathname.split('/').filter(Boolean);
  const activePage = pathSegments[pathSegments.length - 1]?.toLowerCase();

  const formatTitle = (str: string) => {
    if (str.toLowerCase() === 'sms-log') return 'SMS log';
    return str.charAt(0).toUpperCase() + str.slice(1).replace(/-/g, ' ');
  };

  return (
    <section className="analytics-report-page">
      <div className="analytics-report-page__canvas">
        {embedded ? (
          filters ? <div className="analytics-report-page__filters">{filters}</div> : null
        ) : (
        <header className="analytics-report-page__header">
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
          {filters && (
            <div className="analytics-report-page__filters">
              {filters}
            </div>
          )}
        </header>
        )}
        <div className="analytics-report-page__body">{children}</div>
      </div>
    </section>
  );
};

export default ReportsPageLayout;
