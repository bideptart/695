import { useLocation } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import '@/components/mcm/analytics-report-shell.css';
import { reportIconFor } from './report-icons';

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
  /* Picture beside the title; defaults to the one the report has in the
     sidebar (report-icons.ts). */
  icon?: LucideIcon;
}) => {
  const { pathname } = useLocation();
  const Glyph = PageIcon ?? reportIconFor(pathname);
  const pathSegments = pathname.split('/').filter(Boolean);
  const activePage = pathSegments[pathSegments.length - 1]?.toLowerCase();

  const formatTitle = (str: string) => {
    if (str.toLowerCase() === 'sms-log') return 'SMS log';
    return str.charAt(0).toUpperCase() + str.slice(1).replace(/-/g, ' ');
  };

  /* Title only: the "Reporting workspace" line and the generic hint under
     it said nothing about the page and took a third of the card. */
  const heading = (
    <div className="analytics-report-page__heading">
      <h1>{formatTitle(activePage || '')}</h1>
    </div>
  );

  return (
    <section className={`analytics-report-page${compact ? ' analytics-report-page--compact' : ''}`}>
      <div className="analytics-report-page__canvas">
        <header className="analytics-report-page__header">
          {Glyph ? (
            <div className="analytics-report-page__title-group">
              <span className="analytics-report-page__icon" aria-hidden="true">
                <Glyph strokeWidth={1.9} />
              </span>
              {heading}
            </div>
          ) : (
            heading
          )}
          {/* contacts-toolbar: the Directory › Contacts toolbar's own rules
              (mcm-page.css), so search boxes, selects and buttons here are the
              same size and style as there. */}
          {filters && (
            <div className="analytics-report-page__filters contacts-toolbar">{filters}</div>
          )}
        </header>
        <div className="analytics-report-page__body">{children}</div>
      </div>
    </section>
  );
};

export default ReportsPageLayout;
