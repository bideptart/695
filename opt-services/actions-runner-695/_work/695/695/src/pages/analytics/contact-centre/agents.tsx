import AgentReports from '@/pages/reports/call-logs/agentReports';
import { ReportTabsSlot } from '@/pages/reports/reports-content-layout';
import AgentsSummary from './agents-summary';
import { usePersonHref } from '../people/person-link';

/* Calls, Day and Breaks per person. The report draws its own header, range
   and tabs; the headline row and cards slot in under its title, read from
   the same answer its table fetched. */
const CcAgentsPage = () => {
  /* Each name opens that person's reports (Analytics › People). */
  const personHref = usePersonHref();
  return (
    <div className="ab-page">
      <ReportTabsSlot.Provider value={<AgentsSummary />}>
        <AgentReports personHref={(r) => personHref({ uuid: r.uuid, extension: r.extension })} />
      </ReportTabsSlot.Provider>
    </div>
  );
};

export default CcAgentsPage;
