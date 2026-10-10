import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, Download, Tag as TagIcon, Users } from 'lucide-react';

import { useCampaignAccess } from '@/hooks/use-campaign-access';
import { useCompanyTimeZone } from '@/hooks/use-company-time-zone';
import { useAgentDay } from '@/hooks/use-agent-day';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { clockText } from '@/lib/agent-day';
import { personName, truncationNote } from '@/lib/agent-day-rows';
import { dialModeOf } from '@/lib/campaign-role';
import { Btn, Card, CxPage, Empty, Kpis, PageHead, Seg, fmtNum, type KpiItem } from '../shared/cx';
import {
  ABANDON_CAP_PERCENT,
  RANGE_OPTIONS,
  byCampaign,
  byPerson,
  downloadCsv,
  rangeDates,
  share,
  spanText,
  useCampaignFigures,
  useOutcomeMix,
  type RangeKey,
} from './report-data';
import { canonicalTimeZone } from '@/lib/campaign-timezone';
import './reports.css';

/* Campaign › Reports (owner, supervisor) and My results (agent), drawn to the
 * owner's campaigns-role prototype (scrReports). Where each figure comes from
 * is in ./report-data.ts. The old one-row-per-call Statistics page stays at
 * /campaign/logs and is linked from here. */

const pctText = (value: number) => {
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
};

const Muted = ({ children, title }: { children: ReactNode; title?: string }) => (
  <span className="cx-rep-muted" title={title}>
    {children}
  </span>
);

const WindowLine = ({ from, to, label }: { from: string; to: string; label: string }) => (
  <p className="cx-rep-window">
    {from === to ? from : `${from} to ${to}`} · {label}
  </p>
);

const OutcomeBars = ({ rows, total }: { rows: Array<{ name: string; count: number }>; total: number }) => {
  const top = rows[0]?.count || 1;
  return (
    <div className="cx-card-b cx-rep-obars">
      {rows.map((row) => (
        <div className="cx-obar" key={row.name} title={`${fmtNum(row.count)} leads`}>
          <span className="cx-rep-oname">{row.name}</span>
          <div className="cx-bar">
            <i className="acc" style={{ width: `${Math.max(2, (row.count / top) * 100)}%` }} />
          </div>
          <b className="cx-num">{pctText(share(row.count, total))}</b>
        </div>
      ))}
    </div>
  );
};

/* ── owner and supervisor ────────────────────────────────────────────── */

const TeamReports = ({
  range,
  setRange,
  isOwner,
}: {
  range: RangeKey;
  setRange: (r: RangeKey) => void;
  isOwner: boolean;
}) => {
  const zone = useCompanyTimeZone();
  const timeZone = canonicalTimeZone(zone.timeZone) || 'UTC';
  const { from, to } = rangeDates(range, timeZone);
  const { users } = useUsersDirectory();

  const figures = useCampaignFigures({ from, to, timeZone, enabled: !zone.isPending });
  const outcomes = useOutcomeMix();
  const summary = useAgentDay(
    'summary',
    { date_from: from, date_to: to, timezone: timeZone },
    { enabled: !zone.isPending },
  );
  const preview = useAgentDay(
    'preview',
    { date_from: from, date_to: to, timezone: timeZone },
    { enabled: !zone.isPending },
  );
  const people = useMemo(() => byPerson(summary.rows, preview.rows), [summary.rows, preview.rows]);

  const t = figures.totals;
  const calls = Number(t?.calls) || 0;
  const live = Number(t?.answeredLive) || 0;
  const abandonRate = Number(t?.abandonRatePercent) || 0;
  const loading = figures.isPending;

  const kpis: KpiItem[] = [
    { label: 'Calls', value: loading ? '…' : fmtNum(calls), sub: 'campaign calls placed' },
    {
      label: 'Reached a person',
      value: loading ? '…' : fmtNum(live),
      small: loading || !calls ? undefined : `· ${pctText(share(live, calls))}`,
      sub: 'share of calls placed',
    },
    {
      label: 'Right person',
      value: 'Not tracked',
      compact: true,
      sub: 'outcomes aren’t marked as right person yet',
    },
    {
      label: 'Success',
      value: 'Not tracked',
      compact: true,
      sub: 'outcomes aren’t marked as success',
    },
    {
      label: 'Abandoned',
      value: loading ? '…' : `${(live ? abandonRate : 0).toFixed(1)}%`,
      tone: t?.overCap ? 'bad' : undefined,
      sub: `of calls a person answered · cap ${ABANDON_CAP_PERCENT}%`,
    },
    {
      label: 'Talk time',
      value: loading ? '…' : clockText(Number(t?.talkSeconds) || 0),
      sub: 'on campaign calls',
    },
  ];

  const head = ['Campaign', 'Mode', 'Calls', 'Reached', 'Reach rate', 'Abandoned', 'Avg talk'];
  const csvRows = figures.rows.map((r) => [
    r.name,
    r.dialMethod ? dialModeOf(r.dialMethod) : '',
    r.calls,
    r.answeredLive,
    pctText(share(r.answeredLive, r.calls)),
    pctText(share(r.abandoned, r.answeredLive)),
    r.answered ? clockText(r.talkSeconds / r.answered) : '',
  ]);
  const cut = truncationNote({
    truncated: summary.truncated || preview.truncated,
    max_rows: summary.maxRows || preview.maxRows,
  });

  return (
    <CxPage className="cx-rep">
      <PageHead
        eyebrow="Campaign · insight"
        title="Campaign reports"
        desc={
          isOwner
            ? 'Every campaign. Every rate says what it’s a share of.'
            : 'Every campaign in the company — these figures aren’t narrowed to your teams yet. Every rate says what it’s a share of.'
        }
        actions={
          <>
            <Seg label="Period" options={RANGE_OPTIONS} value={range} onChange={setRange} />
            <Btn
              icon={Download}
              disabled={!figures.rows.length}
              title="Download the campaign table as a spreadsheet"
              onClick={() => downloadCsv(`campaign-reports-${from}-${to}.csv`, head, csvRows)}
            >
              Download
            </Btn>
          </>
        }
      />
      <WindowLine from={from} to={to} label={zone.label} />

      <Kpis items={kpis} />

      <div className="cx-grid2">
        <Card
          title="Campaign performance"
          icon={BarChart3}
          foot={
            <>
              <span className="grow">Reach rate = reached ÷ calls. Avg talk = talk time ÷ answered calls.</span>
              <Link className="cx-rep-link" to="/campaign/logs">
                Every call, one by one <ArrowRight aria-hidden="true" />
              </Link>
            </>
          }
        >
          <div className="cx-tblwrap">
            <table className="cx-tbl cx-rep-tbl">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Calls</th>
                  <th>Reached</th>
                  <th>Reach rate</th>
                  <th title="Outcomes don't carry a success flag on the server yet">Success</th>
                  <th title="Abandoned ÷ calls a person answered">Abandoned</th>
                  <th>Avg talk</th>
                </tr>
              </thead>
              <tbody>
                {figures.rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="empty">
                      {loading
                        ? 'Loading…'
                        : figures.isError
                          ? 'The campaign figures could not be loaded.'
                          : 'No campaign calls in this period.'}
                    </td>
                  </tr>
                ) : (
                  figures.rows.map((r) => {
                    const abandon = share(r.abandoned, r.answeredLive);
                    return (
                      <tr key={r.campaignId}>
                        <td>
                          <div className="cx-cname">
                            <b>{r.name}</b>
                            {r.dialMethod ? <span>{dialModeOf(r.dialMethod)}</span> : null}
                          </div>
                        </td>
                        <td className="cx-num">{fmtNum(r.calls)}</td>
                        <td className="cx-num">{fmtNum(r.answeredLive)}</td>
                        <td className="cx-num">{pctText(share(r.answeredLive, r.calls))}</td>
                        <td className="cx-num">
                          <Muted title="Outcomes don't carry a success flag on the server yet">Not tracked</Muted>
                        </td>
                        <td className={`cx-num ${abandon > ABANDON_CAP_PERCENT ? 'cx-rep-bad' : ''}`}>
                          {r.answeredLive ? `${abandon.toFixed(1)}%` : <Muted>No live answers</Muted>}
                        </td>
                        <td className="cx-num">
                          {r.answered ? clockText(r.talkSeconds / r.answered) : <Muted>No answers</Muted>}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card
          title="Outcomes"
          icon={TagIcon}
          right="share of leads given an outcome · all time"
          foot="Counted from the leads: one lead, one outcome — the last one an agent set. Not split by period yet."
        >
          {outcomes.isLoading ? (
            <Empty title="Counting…" />
          ) : outcomes.isError ? (
            <Empty title="The outcomes could not be loaded" />
          ) : outcomes.rows.length ? (
            <OutcomeBars rows={outcomes.rows} total={outcomes.total} />
          ) : (
            <Empty
              title={outcomes.configured ? 'No lead has an outcome yet' : 'No outcomes set up'}
              text={
                outcomes.configured
                  ? 'Outcomes appear here once agents pick them at wrap-up.'
                  : 'Add outcomes under Campaign › Outcomes.'
              }
            />
          )}
        </Card>
      </div>

      <Card
        title="Agents"
        icon={Users}
        className="cx-gap"
        right={cut || undefined}
        foot="On duty and breaks come from the duty history. Reached = campaign calls that connected to the agent; wrap-up is what the agent’s screen reported."
      >
        <div className="cx-tblwrap">
          <table className="cx-tbl cx-rep-tbl">
            <thead>
              <tr>
                <th>Agent</th>
                <th>On duty</th>
                <th>Reached</th>
                <th>Talk time</th>
                <th>Avg wrap-up</th>
                <th>Breaks</th>
              </tr>
            </thead>
            <tbody>
              {people.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty">
                    {summary.isPending || preview.isPending
                      ? 'Loading…'
                      : summary.isError && preview.isError
                        ? 'The agent figures could not be loaded.'
                        : 'No agent was on duty or on a campaign call in this period.'}
                  </td>
                </tr>
              ) : (
                people.map((p) => (
                  <tr key={p.user_uuid}>
                    <td>
                      <b>{personName(p.row, users)}</b>
                    </td>
                    <td className="cx-num">{spanText(p.onDuty)}</td>
                    <td className="cx-num">{fmtNum(p.reached)}</td>
                    <td className="cx-num">{clockText(p.talk)}</td>
                    <td className="cx-num">
                      {p.reached ? clockText(p.wrapup / p.reached) : <Muted>No calls</Muted>}
                    </td>
                    <td className="cx-num">{spanText(p.breaks)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </CxPage>
  );
};

/* ── agent: their own figures only ───────────────────────────────────── */

const MyResults = ({ range, setRange }: { range: RangeKey; setRange: (r: RangeKey) => void }) => {
  const zone = useCompanyTimeZone();
  const timeZone = canonicalTimeZone(zone.timeZone) || 'UTC';
  const { from, to } = rangeDates(range, timeZone);

  /* The agent-day routes answer an agent with their own rows only, whatever
     is asked. No other source on this page can be narrowed to one person, so
     nothing else is read here. */
  const summary = useAgentDay(
    'summary',
    { date_from: from, date_to: to, timezone: timeZone },
    { enabled: !zone.isPending },
  );
  const preview = useAgentDay(
    'preview',
    { date_from: from, date_to: to, timezone: timeZone },
    { enabled: !zone.isPending },
  );
  const campaigns = useMemo(() => byCampaign(preview.rows), [preview.rows]);

  const reached = campaigns.reduce((s, c) => s + c.reached, 0);
  const talk = campaigns.reduce((s, c) => s + c.talk, 0);
  const wrapup = campaigns.reduce((s, c) => s + c.wrapup, 0);
  const onDuty = summary.rows.reduce((s, r) => s + (Number(r?.on_duty_s) || 0), 0);
  const unavailable = summary.isError && preview.isError;
  const loading = summary.isPending || preview.isPending;

  const head = ['Campaign', 'Reached', 'Talk time', 'Avg handle', 'Avg wrap-up'];
  const csvRows = campaigns.map((c) => [
    c.name,
    c.reached,
    clockText(c.talk),
    c.reached ? clockText((c.talk + c.wrapup) / c.reached) : '',
    c.reached ? clockText(c.wrapup / c.reached) : '',
  ]);

  return (
    <CxPage className="cx-rep">
      <PageHead
        eyebrow="Campaign · my work"
        title="My results"
        desc="Your own calls and outcomes across the campaigns you're on. Nobody else's figures are shown to you."
        actions={
          <>
            <Seg label="Period" options={RANGE_OPTIONS} value={range} onChange={setRange} />
            <Btn
              icon={Download}
              disabled={!campaigns.length}
              title="Download your table as a spreadsheet"
              onClick={() => downloadCsv(`my-results-${from}-${to}.csv`, head, csvRows)}
            >
              Download
            </Btn>
          </>
        }
      />
      <WindowLine from={from} to={to} label={zone.label} />

      {unavailable ? (
        <Card>
          <Empty
            icon={BarChart3}
            title="Your own results aren't available yet"
            text="The server couldn't give your own figures just now, and other people's are never shown here instead."
          />
        </Card>
      ) : (
        <>
          <Kpis
            items={[
              {
                label: 'My calls',
                value: 'Not tracked',
                compact: true,
                sub: 'calls placed for you aren’t counted per agent yet',
              },
              {
                label: 'Reached',
                value: loading ? '…' : fmtNum(reached),
                sub: 'campaign calls that connected to you',
              },
              {
                label: 'Right person',
                value: 'Not tracked',
                compact: true,
                sub: 'outcomes aren’t marked as right person yet',
              },
              { label: 'Talk time', value: loading ? '…' : clockText(talk) },
              {
                label: 'Avg wrap-up',
                value: loading ? '…' : clockText(reached ? wrapup / reached : 0),
                sub: 'per call that reached you',
              },
              { label: 'On duty', value: loading ? '…' : spanText(onDuty), sub: 'from your duty history' },
            ]}
          />

          <div className="cx-grid2">
            <Card
              title="By campaign"
              icon={BarChart3}
              foot="Avg handle = (talk time + wrap-up) ÷ calls that reached you."
            >
              <div className="cx-tblwrap">
                <table className="cx-tbl cx-rep-tbl">
                  <thead>
                    <tr>
                      <th>Campaign</th>
                      <th>Reached</th>
                      <th title="Outcomes don't carry a success flag on the server yet">Success</th>
                      <th>Talk time</th>
                      <th>Avg handle</th>
                      <th>Avg wrap-up</th>
                    </tr>
                  </thead>
                  <tbody>
                    {campaigns.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="empty">
                          {loading
                            ? 'Loading…'
                            : preview.isError
                              ? 'Your campaign figures could not be loaded.'
                              : 'No campaign call reached you in this period.'}
                        </td>
                      </tr>
                    ) : (
                      campaigns.map((c) => (
                        <tr key={c.campaignId}>
                          <td>
                            <b>{c.name}</b>
                          </td>
                          <td className="cx-num">{fmtNum(c.reached)}</td>
                          <td className="cx-num">
                            <Muted title="Outcomes don't carry a success flag on the server yet">Not tracked</Muted>
                          </td>
                          <td className="cx-num">{clockText(c.talk)}</td>
                          <td className="cx-num">
                            {c.reached ? clockText((c.talk + c.wrapup) / c.reached) : <Muted>No calls</Muted>}
                          </td>
                          <td className="cx-num">
                            {c.reached ? clockText(c.wrapup / c.reached) : <Muted>No calls</Muted>}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card title="Outcomes" icon={TagIcon}>
              <Empty
                title="Your outcomes aren't counted per person yet"
                text="The server counts outcomes per lead, not per agent, so this stays empty rather than showing the company's figures."
              />
            </Card>
          </div>
        </>
      )}
    </CxPage>
  );
};

const CampaignReportsPage = () => {
  const access = useCampaignAccess();
  const [range, setRange] = useState<RangeKey>('7d');
  return access.isAgent ? (
    <MyResults range={range} setRange={setRange} />
  ) : (
    <TeamReports range={range} setRange={setRange} isOwner={access.isOwner} />
  );
};

export default CampaignReportsPage;
