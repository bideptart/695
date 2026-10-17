import Submissions from '@/pages/admin-settings/captain/submissions';
import { HBars } from '../kit/charts';
import { fmtN, fmtP, pct } from '../kit/format';
import { EmptyState, FilterBar, Kpis, PageHead, Panel } from '../kit/ui';
import { Loading, ReportUnreachable, useCaptainLeadKinds, useCaptainReport } from '../data/captain-data';
import type { ServerAssistants } from './assistants';
import { Foot, count, dayRows, ranged, sparkOf } from './parts';

/* Lead totals from the assistants report; lead forms against other forms from
   the submissions list's own totals for the range. */
const LeadFigures = ({ data, range, kinds }: { data: ServerAssistants; range: string; kinds?: { lead: number; form: number } }) => {
  const t = data.totals;
  const days = dayRows(data.by_day);
  const perAssistant = (Array.isArray(data.assistants) ? data.assistants : [])
    .filter((r) => r.leads)
    .map((r) => ({ label: r.name, value: r.leads }))
    .sort((a, b) => b.value - a.value);
  const byForm = kinds
    ? [
        { label: 'Lead forms', value: kinds.lead },
        { label: 'Other forms (callbacks, quotes)', value: kinds.form },
      ].filter((x) => x.value)
    : [];
  return (
    <>
      <Kpis
        items={[
          { label: 'Leads captured', icon: 'note', value: fmtN(t.leads), sub: ranged(range, 'forms and lead tools submitted') },
          { label: 'Lead forms', icon: 'user', value: kinds ? fmtN(kinds.lead) : '…', sub: ranged(range, 'name and number left for sales') },
          { label: 'Other forms', icon: 'list', value: kinds ? fmtN(kinds.form) : '…', sub: ranged(range, 'callback requests and quotes') },
          {
            label: 'Conversion to lead',
            icon: 'target',
            value: fmtP(pct(t.leads, t.conversations), 1, 'No chats'),
            sub: ranged(range, `of ${count(t.conversations, 'chat')}`),
            spark: sparkOf(days.map((d) => d.conversations)),
          },
        ]}
      />
      <div className="ab-cols2">
        <Panel title="By form">
          {byForm.length ? <HBars items={byForm} /> : <EmptyState title="No submissions in this range" />}
        </Panel>
        <Panel title="By assistant">
          {perAssistant.length ? <HBars items={perAssistant} /> : <EmptyState title="No leads in this range" />}
        </Panel>
      </div>
    </>
  );
};

/* Every lead and form a visitor has submitted through an assistant. */
const AiLeadsPage = () => {
  const report = useCaptainReport<ServerAssistants>('captain-reports', 'assistants');
  const kinds = useCaptainLeadKinds(report.on);

  let figures = null;
  if (!report.ready || report.isPending) figures = <Loading />;
  else if (report.on && report.data) figures = <LeadFigures data={report.data} range={report.rangeLabel} kinds={kinds.data} />;
  else if (report.on) figures = <EmptyState title="Could not load the lead figures">Try again in a moment.</EmptyState>;
  else if (report.capsFailed) figures = <ReportUnreachable onRetry={report.retryCaps} />;

  return (
    <div className="ab-page">
      <PageHead title="Leads & forms" sub="Details Captain collected in conversations: callback requests, quotes and appointments." />
      <FilterBar interval={false} compare={false} />
      {figures}
      <Panel title="Latest submissions">
        <div className="cap-embed">
          <Submissions embedded />
        </div>
      </Panel>
      <Foot>
        Whether someone followed a lead up is not recorded in Captain, so contacted and not yet contacted are not shown. The list below has its own
        dates and the export.
      </Foot>
    </div>
  );
};

export default AiLeadsPage;
