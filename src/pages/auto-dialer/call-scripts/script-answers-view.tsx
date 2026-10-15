/* Call scripts › a script › Answers: what agents answered, for supervisors
 * and the account owner. Per question, the tally of answers; below it every
 * call with the person, the campaign, the agent, the outcome and each answer.
 * A date range and a campaign narrow both; Download saves what is shown as a
 * spreadsheet.
 *
 * Rows come from campaign-api's call-script/answers (one per call that
 * carried answers, newest first, the caller's company only; an agent's role
 * gets only their own calls). Until that route is installed the page says so
 * in words. */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { ArrowLeft, BarChart3, Download, Info, ServerCog } from 'lucide-react';
import { getScriptAnswers } from '@/services/api';
import { downloadCsv } from '@/lib/csv-download';
import { questionScriptOf } from '@/lib/question-script';
import { Btn, Card, Empty, Kpis, Notice, Tag } from '../shared/cx';
import {
  CSV_HEAD_BASE,
  answerText,
  csvRows,
  errorWords,
  forCampaign,
  isMissingRoute,
  numText,
  pct,
  questionsOf,
  tallyOf,
  withExtraKeys,
  type AnswersResult,
  type Tally,
} from './answers-model';
import './answers.css';

const PAGE = 20;
const day = (m: moment.Moment) => m.format('YYYY-MM-DD');
const when = (iso: string | null) => (iso ? moment(iso).format('D MMM YYYY, HH:mm') : '');
const dateWords = (d: string) => moment(d, 'YYYY-MM-DD').format('D MMM YYYY');

const TallyCard = ({ t }: { t: Tally }) => {
  const kindWord =
    t.q.kind === 'choice' || t.q.kind === 'bool'
      ? 'Choice'
      : t.q.kind === 'number'
        ? 'Number'
        : t.q.kind === 'date'
          ? 'Date'
          : 'Typed';
  return (
    <div className="cx-card sa-q">
      <div className="sa-qh">
        <b>{t.q.label}</b>
        <span>
          {kindWord} · answered on {t.answered} of {t.calls} {t.calls === 1 ? 'call' : 'calls'}
          {!t.q.inScript ? ' · no longer asked' : ''}
        </span>
      </div>
      {t.options ? (
        <div className="sa-bars">
          {t.options.map((o) => (
            <div className="sa-bar" key={o.value}>
              <span className="sa-bar-l" title={o.value}>
                {o.value || '(blank)'}
                {!o.inScript ? <em> · not a choice now</em> : null}
              </span>
              <span className="sa-bar-t">
                <i style={{ width: t.answered ? `${(o.count / t.answered) * 100}%` : 0 }} />
              </span>
              <span className="sa-bar-n">
                <b>{o.count}</b> {pct(o.count, t.answered)}
              </span>
            </div>
          ))}
        </div>
      ) : t.q.kind === 'number' ? (
        t.number ? (
          <div className="sa-nums">
            <div>
              <span>Lowest</span>
              <b>{numText(t.number.min)}</b>
            </div>
            <div>
              <span>Average</span>
              <b>{numText(t.number.avg)}</b>
            </div>
            <div>
              <span>Highest</span>
              <b>{numText(t.number.max)}</b>
            </div>
          </div>
        ) : (
          <p className="sa-none">No answers yet.</p>
        )
      ) : t.q.kind === 'date' ? (
        t.dates ? (
          <div className="sa-nums">
            <div>
              <span>Earliest</span>
              <b>{dateWords(t.dates.first)}</b>
            </div>
            <div>
              <span>Latest</span>
              <b>{dateWords(t.dates.last)}</b>
            </div>
          </div>
        ) : (
          <p className="sa-none">No answers yet.</p>
        )
      ) : t.samples?.length ? (
        <ul className="sa-samples">
          {t.samples.map((s, i) => (
            <li key={i}>
              <b>{s.text}</b>
              <span>{[s.who, when(s.at)].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sa-none">No answers yet.</p>
      )}
    </div>
  );
};

const ScriptAnswersView = ({
  script,
  campaigns,
  onBack,
}: {
  script: any;
  /* Campaign rows (id, name, queue, script), to name and narrow by campaign. */
  campaigns: any[];
  onBack: () => void;
}) => {
  const scriptId = String(script?._id || script?.uuid || '');
  const [from, setFrom] = useState(day(moment().subtract(29, 'days')));
  const [to, setTo] = useState(day(moment()));
  const [campaignKey, setCampaignKey] = useState('');
  const [page, setPage] = useState(0);

  const range = useMemo(() => {
    const a = moment(from, 'YYYY-MM-DD', true);
    const b = moment(to, 'YYYY-MM-DD', true);
    if (!a.isValid() || !b.isValid() || a.isAfter(b)) return null;
    return { from: a.startOf('day').toISOString(), to: b.endOf('day').toISOString() };
  }, [from, to]);

  const answers = useQuery({
    queryKey: ['scriptAnswers', scriptId, range?.from, range?.to],
    enabled: Boolean(scriptId && range),
    queryFn: () => getScriptAnswers({ scriptId, from: range!.from, to: range!.to, max_rows: 2000 }),
    select: (r: any) => (r?.data?.data?.result || null) as AnswersResult | null,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const qs = useMemo(() => questionScriptOf(script), [script]);
  const allRows = useMemo(() => answers.data?.rows || [], [answers.data]);

  /* Campaigns that use this script, then any campaign the rows name that
     the list does not (a renamed or deleted one). */
  const campaignOptions = useMemo(() => {
    const using = (campaigns || []).filter((c: any) => String(c?.script || '') === scriptId);
    const opts = using.map((c: any) => ({ key: String(c._id), label: String(c.name || 'Unnamed campaign'), campaign: c }));
    const named = new Set(opts.map((o) => o.label.toLowerCase()));
    allRows.forEach((r) => {
      const n = String(r.service?.name || '').trim();
      if (n && !named.has(n.toLowerCase())) {
        named.add(n.toLowerCase());
        opts.push({ key: `name:${n}`, label: n, campaign: { name: n } });
      }
    });
    return opts;
  }, [campaigns, scriptId, allRows]);
  const chosen = campaignOptions.find((o) => o.key === campaignKey)?.campaign || null;
  const rows = useMemo(() => forCampaign(allRows, chosen), [allRows, chosen]);
  const questions = useMemo(() => withExtraKeys(questionsOf(script, qs), rows), [script, qs, rows]);
  const tallies = useMemo(() => questions.map((q) => tallyOf(q, rows)), [questions, rows]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(page * PAGE, page * PAGE + PAGE);
  const agents = new Set(rows.map((r) => r.agent?.uuid || r.agent?.name).filter(Boolean)).size;
  const campaignsSeen = new Set(rows.map((r) => r.service?.name).filter(Boolean)).size;

  const download = () =>
    downloadCsv(
      `${String(script?.name || 'script').replace(/[^\w-]+/g, '-')}-answers-${from}-to-${to}`,
      [...CSV_HEAD_BASE, ...questions.map((q) => q.label)],
      csvRows(rows, questions, when),
    );

  const body = () => {
    if (!range) return <Notice icon={Info} tone="warn">Pick a start date on or before the end date.</Notice>;
    if (answers.isLoading) return <Card><div className="cx-card-b sa-wait">Reading the answers…</div></Card>;
    if (answers.isError) {
      return isMissingRoute(answers.error) ? (
        <Notice icon={ServerCog} tone="warn">
          <b>Answers can’t be listed yet.</b> They are being saved with each call (and on the campaign lead) since 13 Oct 2026,
          but the campaign service has no route to read them back (<code>call-script/answers</code>). It arrives with
          the server update <code>apply-script-answers-report.sh</code>; once that is installed this page fills in by
          itself.
        </Notice>
      ) : (
        <Notice icon={Info} tone="warn">
          {errorWords(answers.error)}
        </Notice>
      );
    }
    if (!rows.length) {
      return (
        <Card>
          <Empty
            icon={BarChart3}
            title="No answers in this range"
            text={
              chosen
                ? `No call on ${chosen.name} answered this script between ${dateWords(from)} and ${dateWords(to)}.`
                : `No call answered this script between ${dateWords(from)} and ${dateWords(to)}. Answers are saved when the agent finishes wrap-up.`
            }
          />
        </Card>
      );
    }
    return (
      <>
        {answers.data?.reach === 'own' ? (
          <Notice icon={Info}>Your role sees only the calls you answered yourself.</Notice>
        ) : null}
        {answers.data?.truncated ? (
          <Notice icon={Info} tone="warn">
            Only the newest {answers.data.max_rows} calls in this range are counted. Pick a shorter range to see them all.
          </Notice>
        ) : null}
        <Kpis
          items={[
            { label: 'Calls with answers', value: rows.length },
            { label: 'Campaigns', value: campaignsSeen },
            { label: 'Agents', value: agents },
            { label: 'Last answered', value: when(rows[0]?.at) || '—', compact: true },
          ]}
        />
        <p className="cx-ruleh">Per question</p>
        <div className="sa-grid">
          {tallies.map((t) => (
            <TallyCard key={t.q.key} t={t} />
          ))}
        </div>
        <p className="cx-ruleh">Calls</p>
        <Card
          foot={
            <>
              <span>
                {rows.length} {rows.length === 1 ? 'call' : 'calls'} · newest first
              </span>
              <span className="grow" />
              {pages > 1 ? (
                <>
                  <Btn small disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                    Newer
                  </Btn>
                  <span className="sa-page">
                    {page + 1} of {pages}
                  </span>
                  <Btn small disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>
                    Older
                  </Btn>
                </>
              ) : null}
            </>
          }
        >
          <div className="cx-tblwrap">
            <table className="cx-tbl sa-tbl">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Person</th>
                  <th>Campaign</th>
                  <th>Agent</th>
                  <th>Outcome</th>
                  <th>Answers</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td className="sa-nowrap">{when(r.at) || '—'}</td>
                    <td>
                      <b>{r.contactName || 'No name'}</b>
                      <span className="sa-sub">{r.contactPhone || ''}</span>
                    </td>
                    <td>
                      {r.service?.name || '—'}
                      {r.service?.type === 'QUEUE' ? <span className="sa-sub">via its queue</span> : null}
                    </td>
                    <td>
                      {r.agent?.name || '—'}
                      {r.agent?.extension ? <span className="sa-sub">ext {r.agent.extension}</span> : null}
                    </td>
                    <td>{r.outcome ? <Tag>{r.outcome}</Tag> : '—'}</td>
                    <td>
                      <dl className="sa-ans">
                        {questions
                          .filter((q) => answerText(r.answers?.[q.key]) !== '')
                          .map((q) => (
                            <div key={q.key}>
                              <dt>{q.label}</dt>
                              <dd>{answerText(r.answers[q.key])}</dd>
                            </div>
                          ))}
                      </dl>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </>
    );
  };

  return (
    <div className="sa">
      <div className="sa-head">
        <Btn small icon={ArrowLeft} onClick={onBack}>
          Call scripts
        </Btn>
        <div className="sa-title">
          <h2>Answers · {script?.name || 'Untitled script'}</h2>
          <p>What agents answered on this script’s questions, call by call. Saved when the agent finishes wrap-up.</p>
        </div>
      </div>
      <div className="cx-toolbar sa-filters">
        <label>
          From
          <input className="cx-inp" type="date" value={from} max={to} onChange={(e) => (setFrom(e.target.value), setPage(0))} />
        </label>
        <label>
          To
          <input className="cx-inp" type="date" value={to} min={from} onChange={(e) => (setTo(e.target.value), setPage(0))} />
        </label>
        <label>
          Campaign
          <select className="cx-inp" value={campaignKey} onChange={(e) => (setCampaignKey(e.target.value), setPage(0))}>
            <option value="">Every campaign</option>
            {campaignOptions.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <span className="grow" />
        <Btn icon={Download} reason={rows.length ? '' : 'Nothing to download in this range.'} onClick={download}>
          Download
        </Btn>
      </div>
      {body()}
    </div>
  );
};

export default ScriptAnswersView;
