import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { callQueueList } from '@/services/api';
import { queueKeyOf, serviceLevelTargetOf } from '@/lib/queue-service-target';
import KpiDefinitionsPanel from '@/pages/performance/reports/kpi-definitions-panel';
import { EmptyState, PageHead, Panel } from '../kit/ui';

/* Read-only in this release: the formulas every page uses, and the
   service-level goal each queue is measured against. A goal is changed in the
   queue's own settings, which this page links to. */
const SetDefinitionsPage = () => {
  /* Same key as the live contact-centre hook, so this shares its cache. */
  const { data: queues = [], isPending } = useQuery({
    queryKey: ['performanceQueueList'],
    queryFn: () => callQueueList({ page: 1, limit: 200, filters: [], search: '' }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
  });

  return (
    <div className="ab-page">
      <PageHead title="Definitions & targets" sub="What every figure counts, and the goals queues are measured against. Read only." />

      <Panel title="Service-level goal by queue" flush>
        {isPending ? (
          <EmptyState title="Loading queues" icon="clock" />
        ) : queues.length === 0 ? (
          <EmptyState title="No queues yet" icon="list">
            Goals appear here once a queue exists.
          </EmptyState>
        ) : (
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Queue</th>
                  <th>Goal</th>
                  <th>Settings</th>
                </tr>
              </thead>
              <tbody>
                {queues.map((row: any) => {
                  const t = serviceLevelTargetOf(row);
                  return (
                    <tr key={queueKeyOf(row)}>
                      <td>
                        <b>{row.name || 'Untitled queue'}</b>
                      </td>
                      <td>
                        {t.percent != null
                          ? `${t.percent}% answered within ${t.seconds} s`
                          : `No goal set, measured against ${t.seconds} s`}
                      </td>
                      <td>
                        <Link to={`/admin-settings/phone/queues/${queueKeyOf(row)}`} className="ab-lk">
                          Open queue settings
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <KpiDefinitionsPanel />
    </div>
  );
};

export default SetDefinitionsPage;
