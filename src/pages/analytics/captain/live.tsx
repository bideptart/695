import moment from 'moment';
import AiWallboard from '@/pages/dashboard/ai-wallboard';
import { HBars } from '../kit/charts';
import { fmtN, fmtP } from '../kit/format';
import { EmptyState, Kpis, PageHead, Panel } from '../kit/ui';
import { Loading, ReportUnreachable, useCaptainReport } from '../data/captain-data';
import { type ServerAssistants, handoverReasons, solvedByAi } from './assistants';
import { count, ranged } from './parts';

/* Captain's own figures for today, above the live AI board (calls and chats in
   progress, sentiment, hand-overs). Always today, whatever range a link carries. */
const TodayFigures = () => {
  const today = moment().format('YYYY-MM-DD');
  const report = useCaptainReport<ServerAssistants>('captain-reports', 'assistants', { from: today, to: today });
  if (!report.ready || report.isPending) return <Loading />;
  if (!report.on) return report.capsFailed ? <ReportUnreachable onRetry={report.retryCaps} /> : null;
  if (!report.data) return <EmptyState title="Could not load today’s Captain figures">Try again in a moment.</EmptyState>;
  const t = report.data.totals;
  const reasons = handoverReasons(report.data);
  return (
    <>
      <Kpis
        items={[
          { label: 'AI chats today', icon: 'chat', value: fmtN(t.conversations), sub: ranged('Today', `${fmtN(t.open)} still open`), to: '/analytics/captain/chat' },
          { label: 'AI calls today', icon: 'phone', value: fmtN(t.calls), sub: ranged('Today', `${fmtN(t.calls_transferred)} transferred`), to: '/analytics/captain/voice' },
          { label: 'Solved without a person', icon: 'check', value: fmtP(solvedByAi(t), 0, 'No conversations'), sub: ranged('Today', 'AI containment') },
          {
            label: 'Handed to a person',
            icon: 'users',
            value: fmtN((t.handed || 0) + (t.calls_transferred || 0)),
            sub: ranged('Today', `${count(t.handed, 'chat')}, ${count(t.calls_transferred, 'call')}`),
          },
          { label: 'Leads captured', icon: 'note', value: fmtN(t.leads), sub: ranged('Today'), to: '/analytics/captain/leads' },
        ]}
      />
      {reasons.length ? (
        <Panel title="Why conversations were handed over today">
          <HBars items={reasons} />
        </Panel>
      ) : null}
    </>
  );
};

const AiLivePage = () => (
  <div className="ab-page">
    <PageHead title="AI conversations" live sub="Live AI calls and chats, at-risk ones first. Captain’s figures for today are on top." />
    <TodayFigures />
    <AiWallboard />
  </div>
);

export default AiLivePage;
