import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Info, LayoutGrid, Lock } from 'lucide-react';
import { useContext, useEffect } from 'react';
import Loader from '@/components/custom/loader';
import { SocketEvents } from '@/context/socket-events-context';
import { UsersDirectoryContext } from '@/context/users-directory-context';
import { useUser } from '@/hooks/use-user';
import { useCallStats } from '@/hooks/use-call-stats';
import { useCompanyTimeZone } from '@/hooks/use-company-time-zone';
import { downloadCsv } from '@/lib/csv-download';
import { canExportReport } from '@/lib/report-export-rules';
import { serviceLevelTargetsByUuid } from '@/lib/queue-service-target';
import {
  callQueueList,
  callReportAgentList,
  campaignList,
  getAgentDaySummary,
  getGroupList,
  getSmsLogList,
} from '@/services/api';
import PerfStatCard from './stat-card';
import {
  REPORT_CATALOG,
  AVAILABLE_REPORT_COUNT,
  TOTAL_REPORT_COUNT,
  findReport,
  isReportAvailable,
  type ReportDef,
} from './reports/catalog';
import KpiDefinitionsPanel from './reports/kpi-definitions-panel';

/* 10.3: the columns a report exports, read from the builder itself with no
   data - so the list on the card can never drift from the file that is
   downloaded. A report with no builder yet has no columns to show. */
const EMPTY_REPORT_CONTEXT: any = { rows: [], agentStatsRows: [], agentDayRows: [], users: [], isSampled: false };
const reportColumns = (definition: ReportDef): string[] => {
  try {
    return definition.build ? definition.build(EMPTY_REPORT_CONTEXT)?.head || [] : [];
  } catch {
    return [];
  }
};

import type { ReportTable } from './reports/builders';
import QueueSeriesReport from './reports/queue-series-report';
import ScriptAnswersReportScreen from './reports/script-answers-report';
import AiQualityReport from './reports/ai-quality-report';
import { useSearchParamManager } from '@/hooks/use-search-params';
import PickerMenu from '@/components/mcm/picker-menu';
import { smsDateFilter } from '@/pages/analytics/data/sms-figures';
import { useExportRows } from '@/pages/analytics/kit/head-actions';

/* `reportId` puts the screen in the Analytics Library's hands: the Library is
   the catalogue and the picker, so this shows that one report, and its table
   goes out through the page header's Export (which keeps a record of it)
   rather than a button of its own. Without it the screen is as it was. */
const ReportsTab = ({
  selectedRange,
  reportId,
}: {
  selectedRange: { from: string; to: string };
  reportId?: string;
}) => {
  const inLibrary = Boolean(reportId);
  const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  /* The agent-day report cuts days in the company's zone, not the browser's,
     so two people in two places read the same numbers; the note says which. */
  const companyZone = useCompanyTimeZone();
  /* A link can open a report directly (?report=script-answers&script=<id>),
     the way the script list's "Answers" action does. */
  const { getParam } = useSearchParamManager();
  const linkedReport = findReport(String(getParam('report') || ''));
  const linkedScriptId = String(getParam('script') || '').trim();
  const [pickedId, setSelectedId] = useState(
    linkedReport && isReportAvailable(linkedReport) ? linkedReport.id : 'queue-summary',
  );
  const selectedId = reportId || pickedId;
  // The dropdown is the primary picker; the full catalog opens on demand,
  // matching the console.
  const [isCatalogOpen, setIsCatalogOpen] = useState(false);
  /* The published definitions behind the numbers; opened on demand like the catalog. */
  const [isDefinitionsOpen, setIsDefinitionsOpen] = useState(false);

  const selected = findReport(selectedId);

  /* Each queue's own answering target and short-abandon floor, so a report row
     is judged by what that queue asked for rather than one number for all.
     Same query key as the live contact-centre hook, so the two share a cache
     entry instead of fetching the list twice. */
  const { data: queueRows = [] } = useQuery({
    queryKey: ['performanceQueueList'],
    queryFn: () => callQueueList({ page: 1, limit: 200, filters: [], search: '' }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
  });
  const targetsByQueue = useMemo(() => serviceLevelTargetsByUuid(queueRows), [queueRows]);
  const targetSecondsByQueue = useMemo(() => {
    const map: Record<string, number> = {};
    Object.entries(targetsByQueue).forEach(([uuid, target]) => {
      map[uuid] = target.seconds;
    });
    return map;
  }, [targetsByQueue]);

  const callStats = useCallStats(selectedRange, { targetSecondsByQueue });

  const { campaignAiLiveCallData, getAiLiveWallboardData, isSocketConnected } =
    useContext(SocketEvents);
  const { user } = useUser();

  // Agent and campaign figures only load for the reports that actually need
  // them, so switching between queue reports doesn't fire extra requests.
  const needsAgents = selectedId === 'agent-summary';
  const needsAgentDay = selectedId === 'agent-status-summary';
  const needsCampaigns = selectedId === 'campaign-performance';
  const needsAi = selectedId === 'sentiment-topics';
  const needsSms = selectedId === 'media-type';
  const needsLists = selectedId === 'contact-list-status';

  const { data: agentStatsRows = [], isPending: isAgentPending } = useQuery({
    queryKey: ['performanceReportAgentSummary', selectedRange],
    queryFn: () =>
      callReportAgentList({
        page: 1,
        limit: 200,
        timezone: browserTimezone,
        filter_date: selectedRange,
        /* See use-live-contact-centre: the agents report refuses a `filter`
           key, and an empty array was never filtering anything. */
      }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    enabled: needsAgents,
  });

  const { data: agentDayRows = [], isPending: isAgentDayPending } = useQuery({
    queryKey: ['performanceReportAgentDay', selectedRange, companyZone.timeZone],
    queryFn: () =>
      getAgentDaySummary({
        date_from: selectedRange.from,
        date_to: selectedRange.to,
        timezone: companyZone.timeZone,
      }),
    select: (res: any) => res?.data?.data?.rows || [],
    enabled: needsAgentDay,
  });

  /* Names for people whose queue rows carry none (they left every queue):
     the users directory the site already holds, asked only for this report. */
  const directory = useContext(UsersDirectoryContext);
  useEffect(() => {
    if (needsAgentDay) directory.ensureUsersDirectory();
  }, [needsAgentDay, directory.ensureUsersDirectory]);

  const { data: campaigns = [], isPending: isCampaignPending } = useQuery({
    queryKey: ['performanceReportCampaigns'],
    queryFn: () => campaignList({ page: 1, limit: 100, filters: [] }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    enabled: needsCampaigns,
  });

  const { data: smsRows = [], isPending: isSmsPending } = useQuery({
    queryKey: ['performanceReportSmsLog', selectedRange],
    queryFn: () =>
      getSmsLogList({
        page: 1,
        limit: 1000,
        filter_date: {
          from: selectedRange.from,
          to: selectedRange.to,
          timezone: (selectedRange as any).timezone,
        },
        filter: smsDateFilter(selectedRange.from, selectedRange.to),
      }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    enabled: needsSms,
  });

  const { data: contactLists = [], isPending: isListsPending } = useQuery({
    queryKey: ['performanceReportContactLists'],
    queryFn: () => getGroupList({ page: 1, limit: 200 }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    enabled: needsLists,
  });

  useEffect(() => {
    if (!needsAi) return;
    const canRefresh = Boolean(
      user?.sip_credentials?.domain &&
      user?.company_info?.uuid &&
      user?.user_info?.uuid &&
      isSocketConnected,
    );
    if (!canRefresh) return;
    getAiLiveWallboardData({
      domain: user?.sip_credentials?.domain,
      company_uuid: user?.company_info?.uuid,
      user_uuid: user?.user_info?.uuid,
    });
  }, [needsAi, isSocketConnected]);

  const report: ReportTable | null = useMemo(() => {
    if (!selected?.build) return null;
    try {
      return selected.build({
        rows: callStats.rows,
        targetsByQueue,
        isSampled: callStats.isQueueBreakdownSampled,
        agentStatsRows,
        agentDayRows,
        users: directory.users,
        timeZoneLabel: companyZone.sentence,
        campaigns,
        aiResult: campaignAiLiveCallData?.data?.result,
        smsRows,
        contactLists,
      });
    } catch {
      return null;
    }
  }, [
    selected,
    callStats.rows,
    targetsByQueue,
    agentStatsRows,
    agentDayRows,
    directory.users,
    companyZone.sentence,
    campaigns,
    campaignAiLiveCallData,
    smsRows,
    contactLists,
  ]);

  const isLoading =
    callStats.isPending ||
    (needsAgents && isAgentPending) ||
    (needsAgentDay && isAgentDayPending) ||
    (needsCampaigns && isCampaignPending) ||
    (needsSms && isSmsPending) ||
    (needsLists && isListsPending);

  /* The shared writer (lib/csv-download): one quoting rule for every screen,
     a BOM so Excel keeps the ≈ and ×. The total line, when a report has
     one, goes out as the last row. */
  const exportCsv = () => {
    if (!report || !selected) return;
    const rows = report.total ? [...report.rows, report.total] : report.rows;
    downloadCsv(`${selected.id}_${selectedRange.from}_${selectedRange.to}`, report.head, rows);
  };
  /* Agent reports leave the building only with reports.agents.export. */
  const mayExport = canExportReport(user, selected?.id);
  useExportRows(
    selected?.id || 'report',
    report?.head || [],
    inLibrary && mayExport && !selected?.custom && report && !isLoading
      ? report.total
        ? [...report.rows, report.total]
        : report.rows
      : null,
  );

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        padding: '16px 22px',
      }}
    >
      {/* ---- headline totals for the range ---- */}
      <div className="grid4">
        <PerfStatCard label="Total offered" value={String(callStats.totalCalls)} />
        <PerfStatCard label="Total handled" value={String(callStats.answeredCalls)} />
        <PerfStatCard
          label="Total abandoned"
          value={String(callStats.missedCalls)}
          tone={callStats.missedCalls > 0 ? 'warning' : 'default'}
        />
        <PerfStatCard
          label="Abandon rate"
          value={callStats.abandonRate === null ? '—' : `${Math.round(callStats.abandonRate)}%`}
          tone={callStats.abandonRate !== null && callStats.abandonRate > 5 ? 'danger' : 'default'}
        />
      </div>

      {/* ---- toolbar: pick a report, browse the catalog, export ---- */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          padding: '10px 12px',
          border: '1px solid var(--line)',
          borderRadius: 'var(--r-lg)',
          background: 'var(--surface)',
        }}
      >
        {inLibrary ? null : (
          <button
            type="button"
            className={`btn ${isCatalogOpen ? 'primary' : 'ghost'} sm`}
            onClick={() => setIsCatalogOpen((open) => !open)}
          >
            <LayoutGrid style={{ width: 14, height: 14 }} />
            All reports ({AVAILABLE_REPORT_COUNT} of {TOTAL_REPORT_COUNT})
          </button>
        )}
        <button
          type="button"
          className={`btn ${isDefinitionsOpen ? 'primary' : 'ghost'} sm`}
          onClick={() => setIsDefinitionsOpen((open) => !open)}
          title="What every measure on these screens counts, and how it is worked out"
        >
          Definitions
        </button>

        {inLibrary ? null : (
          <PickerMenu
            ariaLabel="Report"
            value={selectedId}
            onChange={setSelectedId}
            maxWidth={250}
            options={REPORT_CATALOG.flatMap((group) =>
              group.reports.map((definition) => ({
                value: definition.id,
                group: group.group,
                disabled: !isReportAvailable(definition),
                title: definition.unavailableReason,
                label: `${definition.title}${isReportAvailable(definition) ? '' : ' — no data source'}`,
              })),
            )}
          />
        )}

        <span style={{ fontSize: 12, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>
          {selectedRange.from} <span style={{ color: 'var(--ink-4)' }}>→</span> {selectedRange.to}
        </span>
        <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>(set by the date filter above)</span>
        {needsAgentDay && (
          <span style={{ fontSize: 11, color: 'var(--ink-3)' }} title="Days in this report are cut at midnight in this zone">
            {companyZone.label}
          </span>
        )}

        <span style={{ flex: 1 }} />

        {/* A custom report carries its own export, next to its own controls. */}
        {!selected?.custom && mayExport && !inLibrary && (
          <button
            type="button"
            className="btn ghost sm"
            onClick={exportCsv}
            disabled={!report || !report.rows.length}
            style={{ opacity: !report || !report.rows.length ? 0.5 : 1 }}
          >
            <Download style={{ width: 14, height: 14 }} />
            Export CSV
          </button>
        )}
      </div>

      {isDefinitionsOpen && <KpiDefinitionsPanel />}

      {/* ---- catalog (collapsed by default, like the console) ---- */}
      {isCatalogOpen && !inLibrary && (
        <div className="panel-card">
          <div className="pc-head">
            <h3>Report catalog</h3>
            <span className="pc-right" style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
              click a report to run it over the selected date range
            </span>
          </div>
          <div className="pc-body">
            {REPORT_CATALOG.map((group) => (
              <div key={group.group}>
                <div className="sect-title" style={{ margin: '14px 0 8px' }}>
                  {group.group}
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))',
                    gap: 10,
                  }}
                >
                  {group.reports.map((definition) => {
                    const isSelected = definition.id === selectedId;
                    const isAvailable = isReportAvailable(definition);
                    return (
                      <button
                        type="button"
                        key={definition.id}
                        disabled={!isAvailable}
                        title={definition.unavailableReason}
                        onClick={() => {
                          if (!isAvailable) return;
                          setSelectedId(definition.id);
                          setIsCatalogOpen(false);
                        }}
                        style={{
                          textAlign: 'left',
                          padding: '11px 14px',
                          borderRadius: 'var(--r)',
                          border: `1px ${isAvailable ? 'solid' : 'dashed'} ${
                            isSelected ? 'var(--accent)' : 'var(--line)'
                          }`,
                          background: isSelected
                            ? 'var(--accent-wash)'
                            : isAvailable
                              ? 'var(--surface)'
                              : 'var(--surface-2)',
                          cursor: isAvailable ? 'pointer' : 'not-allowed',
                          opacity: isAvailable ? 1 : 0.75,
                        }}
                      >
                        <span
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 13,
                            fontWeight: 800,
                            color: isAvailable ? 'var(--ink)' : 'var(--ink-3)',
                          }}
                        >
                          {!isAvailable && <Lock style={{ width: 12, height: 12, flex: 'none' }} />}
                          {definition.title}
                        </span>
                        {reportColumns(definition).length ? (
                          <span
                            style={{ display: 'block', marginTop: 4, fontSize: 11, color: 'var(--ink-3)', lineHeight: 1.35 }}
                            title="The columns this report exports"
                          >
                            Columns: {reportColumns(definition).join(' · ')}
                          </span>
                        ) : null}
                        <span
                          style={{
                            display: 'block',
                            marginTop: 3,
                            fontSize: 11.5,
                            lineHeight: 1.45,
                            color: 'var(--ink-3)',
                          }}
                        >
                          {isAvailable ? definition.description : definition.unavailableReason}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---- selected report ---- */}
      {selected?.custom === 'queue-series' ? (
        <QueueSeriesReport selectedRange={selectedRange} />
      ) : selected?.custom === 'script-answers' ? (
        <ScriptAnswersReportScreen selectedRange={selectedRange} initialScriptId={linkedScriptId} />
      ) : selected?.custom === 'ai-quality' ? (
        <AiQualityReport selectedRange={selectedRange} reportId={selected.id} />
      ) : (
      <div className="panel-card">
        <div className="pc-head">
          <h3>{selected?.title}</h3>
          <span className="pc-right" style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
            {selectedRange.from} – {selectedRange.to}
            {report ? ` · ${report.rows.length} row${report.rows.length === 1 ? '' : 's'}` : ''}
          </span>
        </div>
        <div className="pc-body tight">
          {report?.note && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 7,
                margin: '10px 0',
                padding: '9px 12px',
                borderRadius: 'var(--r)',
                border: '1px solid var(--accent-edge)',
                background: 'var(--accent-wash)',
                color: 'var(--accent-ink)',
                fontSize: 11.5,
                lineHeight: 1.5,
              }}
            >
              <Info style={{ width: 14, height: 14, flex: 'none', marginTop: 1 }} />
              <span>{report.note}</span>
            </div>
          )}
          {callStats.isQueueBreakdownSampled && report && (
            <p style={{ margin: '0 0 8px', fontSize: 11, color: 'var(--ink-4)' }}>
              Counted from the most recent {callStats.sampledRowCount} of {callStats.totalCount}{' '}
              calls in this range.
            </p>
          )}

          {!isLoading && selected?.build && !report && (
            <p style={{ margin: '10px 0', fontSize: 12, color: 'var(--crit)' }}>
              This report couldn't be built from the data in this range. Try a different date
              range, or pick another report.
            </p>
          )}

          {isLoading ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '40px 0' }}>
              <Loader variant="blue" size="md" />
            </div>
          ) : !report ? null : (
            <div style={{ overflowX: 'auto' }}>
              <table
                style={{
                  width: '100%',
                  minWidth: 'max-content',
                  borderCollapse: 'collapse',
                  fontSize: 12.5,
                }}
              >
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--line)' }}>
                    {report?.head.map((heading) => (
                      <th
                        key={heading}
                        style={{
                          whiteSpace: 'nowrap',
                          padding: '8px 12px',
                          textAlign: 'left',
                          fontSize: 10,
                          fontWeight: 700,
                          letterSpacing: '.09em',
                          textTransform: 'uppercase',
                          color: 'var(--ink-4)',
                        }}
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report?.rows.length ? (
                    report.rows.map((row, rowIndex) => (
                      <tr key={rowIndex} style={{ borderBottom: '1px solid var(--line-2)' }}>
                        {row.map((cell, cellIndex) => (
                          <td
                            key={cellIndex}
                            className={cellIndex === 0 ? undefined : 'num'}
                            style={{
                              whiteSpace: 'nowrap',
                              padding: '8px 12px',
                              fontWeight: cellIndex === 0 ? 700 : 500,
                              color: cellIndex === 0 ? 'var(--ink)' : 'var(--ink-2)',
                            }}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={report?.head.length || 1}
                        style={{
                          padding: '28px 12px',
                          textAlign: 'center',
                          color: 'var(--ink-4)',
                        }}
                      >
                        No data in this range
                      </td>
                    </tr>
                  )}
                  {report?.total && report.rows.length ? (
                    <tr style={{ background: 'var(--surface-2)', fontWeight: 800 }}>
                      {report.total.map((cell, cellIndex) => (
                        <td
                          key={cellIndex}
                          className={cellIndex === 0 ? undefined : 'num'}
                          style={{
                            whiteSpace: 'nowrap',
                            padding: '8px 12px',
                            color: 'var(--ink)',
                          }}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
};

export default ReportsTab;
