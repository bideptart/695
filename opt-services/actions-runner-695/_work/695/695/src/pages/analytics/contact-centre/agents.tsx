import AgentReports from '@/pages/reports/call-logs/agentReports';
import { ReportTabsSlot } from '@/pages/reports/reports-content-layout';
import AgentsSummary from './agents-summary';

/* Calls, Day and Breaks per person. The report draws its own header, range
   and tabs; the headline row and cards slot in under its title, read from
   the same answer its table fetched. */
const CcAgentsPage = () => (
  <div className="ab-page">
    <ReportTabsSlot.Provider value={<AgentsSummary />}>
      <AgentReports />
    </ReportTabsSlot.Provider>
  </div>
);

export default CcAgentsPage;
