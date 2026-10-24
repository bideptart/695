import { useMemo } from 'react';
import AgentReports from '@/pages/reports/call-logs/agentReports';
import { ReportTabsSlot } from '@/pages/reports/reports-content-layout';
import { ReportPersonFilterContext, ReportRangeControlContext } from '@/pages/reports/report-range';
import AgentsSummary from './agents-summary';
import { usePersonHref } from '../people/person-link';
import { useAnalyticsRange } from '../kit/range';
import { useViewerReach } from '../reach';
import { SkelBlock } from '../kit/ui';
import { useAnalyticsCapabilities } from '../capabilities';

/* Calls, Day and Breaks per person. The report draws its own header, range
   and tabs; the headline row and cards slot in under its title, read from
   the same answer its table fetched. The range is the page's (?range=, 7 days
   unless the address says otherwise), so a saved view reopens on its dates,
   and every table is cut to the people the viewer may see. */
const CcAgentsPage = () => {
  /* Each name opens that person's reports (Analytics › People). */
  const personHref = usePersonHref();
  const range = useAnalyticsRange('7d');
  const reach = useViewerReach();
  /* Everyone with an extension (owners, admins, sub-admins), once the gateway says it can. */
  const caps = useAnalyticsCapabilities();
  const allRoles = caps.has('agents-all-roles');
  const control = { dropdownVal: range.dropdownVal, setDropdownVal: range.setDropdownVal };
  const filter = useMemo(
    () => (reach.all ? null : (p: { uuid?: string; user_uuid?: string; extension?: string }) => reach.ready && reach.hasUser({ uuid: p.uuid || p.user_uuid, extension: p.extension })),
    [reach],
  );
  return (
    <div className="ab-page">
      <ReportRangeControlContext.Provider value={control}>
        <ReportPersonFilterContext.Provider value={filter}>
          <ReportTabsSlot.Provider value={<AgentsSummary />}>
            {/* Asked once the server's capabilities are known, so the list is not fetched twice. */}
            {!caps.ready ? <SkelBlock /> : <AgentReports allRoles={allRoles} personHref={(r) => personHref({ uuid: r.uuid, extension: r.extension })} />}
          </ReportTabsSlot.Provider>
        </ReportPersonFilterContext.Provider>
      </ReportRangeControlContext.Provider>
    </div>
  );
};

export default CcAgentsPage;
