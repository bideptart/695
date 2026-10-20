import { useMemo } from 'react';
import { Donut, HBars, SERIES } from '../kit/charts';
import { fmtN, hhmm, mmss, toSeconds } from '../kit/format';
import { Kpis, Legend, Panel } from '../kit/ui';
import { useCachedAnswer } from './use-cached-answer';
import { useViewerReach } from '../reach';
import { useReportSearch } from '@/pages/reports/report-range';
import './kpi.css';

/* The headline row and two cards at the top of Agents, as in the prototype.

   The figures are the agent report the table below already fetched: its
   request is read straight from the shared cache (the table's own key,
   'callAgentList'), so nothing is fetched twice and the row always follows
   the dates, search and page the table shows. A report with more people than
   one page holds says so rather than passing a page off as the whole. */

const TABLE_KEY = ['callAgentList'];

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/* "Time on calls" is minutes as a number; an older build sent "mm:ss". */
const talkSeconds = (v: unknown) =>
  typeof v === 'string' && v.includes(':') ? toSeconds(v) : num(v) * 60;

const dayText = (ymd?: string) => {
  const [y, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

const AgentsSummary = () => {
  const latest = useCachedAnswer(TABLE_KEY);
  const result = latest?.data?.data?.data?.result;
  /* The same people the table lists: those in the viewer's reach. */
  const reach = useViewerReach();
  /* …and the name search the table applies (done in the browser: the agents report has no search the server reads). */
  const search = useReportSearch().trim().toLowerCase();
  const rows: any[] = useMemo(() => {
    const all: any[] = Array.isArray(result?.rows) ? result.rows : [];
    const inReach = reach.all ? all : reach.ready ? all.filter((r) => reach.hasUser({ uuid: r?.uuid || r?.user_uuid, extension: r?.extension })) : [];
    return search
      ? inReach.filter((r) => [r?.first_name, r?.last_name, `${r?.first_name || ''} ${r?.last_name || ''}`, r?.extension].some((v) => String(v || '').toLowerCase().includes(search)))
      : inReach;
  }, [result, reach, search]);

  const people = useMemo(
    () =>
      rows.map((row) => {
        const s = row?.stats && typeof row.stats === 'object' ? row.stats : row || {};
        return {
          name: `${row?.first_name || ''} ${row?.last_name || ''}`.trim() || String(row?.extension || 'Unknown'),
          answered: num(s.answered_calls),
          made: num(s.outgoing_calls),
          incoming: num(s.incoming_calls),
          talk: s.time_on_calls_raw != null && Number.isFinite(Number(s.time_on_calls_raw)) ? num(s.time_on_calls_raw) : talkSeconds(s.time_on_calls_minutes),
        };
      }),
    [rows],
  );

  if (!latest) return null;

  const total = reach.all && !search ? num(result?.totalItems ?? result?.total ?? rows.length) : rows.length;
  const tt = people.reduce(
    (a, p) => ({ answered: a.answered + p.answered, made: a.made + p.made, incoming: a.incoming + p.incoming, talk: a.talk + p.talk }),
    { answered: 0, made: 0, incoming: 0, talk: 0 },
  );
  const range = (latest.queryKey[1] as any)?.filter_date || {};
  const from = dayText(range.from);
  const to = dayText(range.to);
  const when = from ? (from === to || !to ? from : `${from} – ${to}`) : 'the dates below';
  const partial = total > rows.length;
  const top = [...people].sort((a, b) => b.answered - a.answered).filter((p) => p.answered > 0).slice(0, 8);

  return (
    <div className="cck-block" data-testid="cc-agents-summary">
      <Kpis
        items={[
          {
            label: 'People',
            icon: 'users',
            value: fmtN(partial ? rows.length : total),
            sub: partial ? `first ${fmtN(rows.length)} of ${fmtN(total)} · this page` : `in the report · ${when}`,
          },
          { label: 'Answered', icon: 'arrow-in', value: fmtN(tt.answered), sub: 'calls answered' },
          { label: 'Made', icon: 'arrow-out', value: fmtN(tt.made), sub: 'outgoing calls' },
          { label: 'Talk time', icon: 'clock', value: hhmm(tt.talk), sub: 'all calls, combined' },
          {
            label: 'AHT',
            icon: 'headset',
            value: tt.answered ? mmss(tt.talk / tt.answered) : 'No calls',
            sub: 'talk time ÷ answered calls',
          },
        ]}
      />
      {people.length ? (
        <div className="ab-cols3">
          <Panel title="Most calls answered" right={partial ? <span className="ab-small ab-muted">This page</span> : null}>
            {top.length ? (
              <HBars items={top.map((p) => ({ label: p.name, value: p.answered }))} />
            ) : (
              <p className="cck-empty">Nobody answered a call in these dates.</p>
            )}
          </Panel>
          <Panel title="Incoming and outgoing">
            <div className="cck-donut">
              <Donut
                size={132}
                centre={fmtN(tt.incoming + tt.made)}
                sub="calls"
                parts={[
                  { label: 'Incoming', value: tt.incoming, color: SERIES[0] },
                  { label: 'Outgoing', value: tt.made, color: SERIES[1] },
                ]}
              />
              <Legend
                items={[
                  { label: `Incoming ${fmtN(tt.incoming)}`, color: SERIES[0] },
                  { label: `Outgoing ${fmtN(tt.made)}`, color: SERIES[1] },
                ]}
              />
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  );
};

export default AgentsSummary;
