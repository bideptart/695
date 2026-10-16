import AgentReports from '@/pages/reports/call-logs/agentReports';

/* Calls, Day and Breaks per person. The report draws its own header, range
   and tabs, so none is added here. */
const CcAgentsPage = () => (
  <div className="ab-page">
    <AgentReports />
  </div>
);

export default CcAgentsPage;
