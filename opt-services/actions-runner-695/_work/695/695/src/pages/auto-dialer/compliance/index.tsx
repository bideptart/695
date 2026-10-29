import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import moment from 'moment';
import {
  CheckCircle2,
  Clock,
  Download,
  Megaphone,
  Pencil,
  Phone,
  RotateCcw,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

import CustomSelect from '@/components/custom/custom-select';
import { ISELECTVALUE } from '@/interfaces/api-interfaces';
import {
  campaignList,
  dropdownList,
  getCallingRules,
  getCampaignActivtyLogs,
  getCampaignComplianceReport,
  getDncStats,
  siteList,
} from '@/services/api';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import { getSection } from '@/lib/company-settings-api';
import {
  LINES_RANGE,
  QUEUE_SECTION,
  readAttemptCap,
  readAttemptWindow,
  readMaxLines,
  readTotalLines,
} from '@/lib/queue-company-settings';
import { getCountryName, readMainLocationCountry } from '@/lib/company-default-country';
import type { CallingRules } from '@/lib/campaign-compliance';
import { dialModeOf } from '@/lib/campaign-role';
import { QUEUE_SECTION_QUERY_KEY } from '@/pages/admin-settings/company/company-queue-grace';
/* The same bar the Directory tables use. It pages rows that are already on the
   client - no call changes, no new fields - which is all this page needs: the
   report arrives whole and three tables of it ran to 8305px of scrolling. */
import { DirectoryPager, pageSlice } from '@/pages/directory/pager';
import {
  Btn,
  Card,
  CxPage,
  Denied,
  Kpis,
  Notice,
  PageHead,
  Prog,
  Seg,
  ViewOnly,
  fmtNum,
} from '../shared/cx';
import { canonicalTimeZone } from '@/lib/campaign-timezone';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults } from '@/lib/company-defaults';
import './compliance.css';
import { csvCellText } from '@/lib/csv-download';

/**
 * Campaign › Setup › Compliance, drawn to the owner's campaigns-role
 * prototype (scrCompliance).
 *
 * Top: the rules, as cards. Every value is read from a real source -
 *   calling hours, abandon limit   GET /campaign/calling-rules for the
 *                                  company's main-location country: the
 *                                  module the dialler itself enforces
 *   cross-campaign attempt cap,    company-settings section `queue` (what
 *   line ceilings                  Company › Campaign timers saves)
 *   recording                      each campaign's settings.recording
 * - and where the platform has no company-wide value the card says "Set per
 * campaign", because that is where the setting lives.
 *
 * Bottom: the figures a regulator asks for, read from the campaign call log:
 *   - per campaign per day: calls, live answers, abandoned, abandon rate
 *     against the cap (3 % over 30 days is the US rule)
 *   - per outgoing number per day: calls, answers, callbacks
 * Nothing here is stored separately; it is the call log, grouped.
 */

type DayRow = {
  day: string;
  campaignId: string | null;
  campaignName: string | null;
  dialMethod: string | null;
  calls: number;
  answered: number;
  abandoned: number;
  machine: number;
  busy: number;
  noAnswer: number;
  callbacks: number;
  talkSeconds: number;
  answeredLive: number;
  abandonRatePercent: number;
  abandonRateBasis?: string;
  overCap: boolean;
};

type NumberRow = Omit<DayRow, 'campaignId' | 'campaignName' | 'dialMethod'> & { didNumber: string | null };

const ABANDON_CAP_PERCENT = 3;
/* Amber from here on the week table, as in the prototype (2.5 of 3). */
const ABANDON_WARN_PERCENT = 2.5;
const SUM_KEYS = ['calls', 'answered', 'abandoned', 'machine', 'busy', 'noAnswer', 'callbacks', 'talkSeconds', 'answeredLive'] as const;

const pct = (n: number) => `${(Number(n) || 0).toFixed(1)}%`;
const mins = (s: number) => `${Math.round((Number(s) || 0) / 60)} min`;

const toCsv = (rows: Record<string, any>[], columns: string[]) =>
  /* Each cell through the spreadsheet guard (lib/csv-download.ts); a count
     stays a number. */
  [columns.join(','), ...rows.map((r) => columns.map((c) => csvCellText(r[c])).join(','))].join('\n');

const download = (name: string, text: string) => {
  const blob = new Blob([text], { type: 'text/csv' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
};

/* One line per campaign across a window, on the chosen basis. */
const rollUpByCampaign = (byDay: DayRow[], basis: 'answered' | 'all', basisText: string): DayRow[] => {
  const acc = new Map<string, DayRow>();
  for (const r of byDay) {
    const key = r.campaignId || '';
    const cur =
      acc.get(key) ||
      ({ ...r, calls: 0, answered: 0, abandoned: 0, machine: 0, busy: 0, noAnswer: 0, callbacks: 0, talkSeconds: 0, answeredLive: 0, abandonRatePercent: 0, overCap: false } as DayRow);
    for (const k of SUM_KEYS) cur[k] = (cur[k] || 0) + (r[k] || 0);
    acc.set(key, cur);
  }
  return Array.from(acc.values()).map((r) => {
    const denominator = basis === 'answered' ? r.answeredLive : r.calls;
    const rate = denominator > 0 ? (r.abandoned / denominator) * 100 : 0;
    /* The cap is written against answered calls; measured on all calls it
       is not the same test, so the over-cap flag only speaks on that basis. */
    return {
      ...r,
      abandonRatePercent: Math.round(rate * 100) / 100,
      overCap: basis === 'answered' && r.answeredLive > 0 && rate > ABANDON_CAP_PERCENT,
      abandonRateBasis: basisText,
    };
  });
};

/* A rule card: an icon tile and title (with its scope note), then each rule as a
   label over its value - long values get the full card width instead of being
   squeezed beside their label - and one action across the foot. */
const RuleCard = ({
  title,
  icon: IconC,
  note,
  rows,
  action,
}: {
  title: string;
  icon: LucideIcon;
  note?: string;
  rows: Array<[ReactNode, ReactNode]>;
  action: ReactNode;
}) => (
  <section className="cx-card cx-comp-card">
    <header className="cx-comp-ch">
      <span className="cx-comp-ic" aria-hidden="true">
        <IconC />
      </span>
      <h3>{title}</h3>
      {note ? <span className="cx-comp-note">{note}</span> : null}
    </header>
    <dl className="cx-comp-rules">
      {rows.map(([k, v], i) => (
        <div className="cx-comp-rule" key={i}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
    <div className="cx-comp-act">{action}</div>
  </section>
);

const Muted = ({ children, title }: { children: ReactNode; title?: string }) => (
  <span className="cx-comp-muted" title={title}>
    {children}
  </span>
);

const ComplianceScreen = () => {
  const access = useCampaignAccess();
  /* The company's recording notice, as Company policies saves it. */
  const { data: companyDefaults, isError: companyDefaultsFailed } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });
  const recordingNotice = useMemo(() => {
    if (companyDefaultsFailed) return { failed: true, on: false, twoPartyOnly: false };
    if (companyDefaults === undefined) return null;
    let settings: any = companyDefaults?.settings || {};
    if (typeof settings === 'string') {
      try {
        settings = JSON.parse(settings);
      } catch {
        settings = {};
      }
    }
    const recording = settings?.company_policies?.call_recording || {};
    return {
      failed: false,
      /* Unset is on: the switch plays it unless told false. */
      on: recording?.announcement_to_caller !== false,
      twoPartyOnly: recording?.announcement_scope === 'two_party_only',
    };
  }, [companyDefaults, companyDefaultsFailed]);
  const navigate = useNavigate();
  const timezone = canonicalTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) || 'UTC';

  /* ── the rules ─────────────────────────────────────────────────────── */

  const { data: sites = [] } = useQuery({
    queryKey: ['siteList'],
    queryFn: () => siteList({ page: 1, limit: 1000 }),
    select: (response: any) => response?.data?.data?.result?.rows || [],
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  const companyCountry = readMainLocationCountry(sites);
  const countryName = getCountryName(companyCountry) || companyCountry;

  const rulesQuery = useQuery({
    queryKey: ['campaign-calling-rules', companyCountry],
    queryFn: async () => {
      const response: any = await getCallingRules(companyCountry);
      return (response?.data?.data?.result || null) as (CallingRules & Record<string, any>) | null;
    },
    enabled: Boolean(companyCountry),
    staleTime: 60 * 60 * 1000,
  });
  const rules = rulesQuery.data;

  const queueQuery = useQuery({
    queryKey: QUEUE_SECTION_QUERY_KEY,
    queryFn: () => getSection(QUEUE_SECTION),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const queueSettings = queueQuery.data?.settings;
  const maxLines = readMaxLines(queueSettings);
  const totalLines = readTotalLines(queueSettings);
  const attemptCap = readAttemptCap(queueSettings);
  const attemptWindow = readAttemptWindow(queueSettings);

  const { data: campaigns = { rows: [] as any[], total: 0 } } = useQuery({
    queryKey: ['complianceCampaignList'],
    queryFn: () => campaignList({ page: 1, limit: 100, filters: [] }),
    select: (res: any) => ({
      rows: (res?.data?.data?.result?.rows || []) as any[],
      total: Number(res?.data?.data?.result?.total) || 0,
    }),
    staleTime: 60 * 1000,
  });
  const recorded = campaigns.rows.filter((c: any) => c?.settings?.recording?.automatic?.enabled === true).length;

  const companyValue = (value: ReactNode): ReactNode =>
    queueQuery.isPending ? (
      '…'
    ) : queueQuery.isError ? (
      <Muted title="Your role may not be allowed to read company settings">Couldn&apos;t be read</Muted>
    ) : (
      value
    );

  const rulesValue = (value: () => ReactNode): ReactNode => {
    if (!companyCountry) {
      return <Muted title="Set the main location's country under Company › Locations">No company country set</Muted>;
    }
    if (rulesQuery.isPending) return '…';
    if (rulesQuery.isError || !rules) return <Muted>Couldn&apos;t be read</Muted>;
    return value();
  };

  const unconfirmed = (confirmed?: boolean) =>
    confirmed === false ? (
      <Muted title="The platform's cautious default for this country, not a checked legal rule"> · safe default</Muted>
    ) : null;

  const perCampaignAction = (
    <Btn small icon={Pencil} reason={access.why('compEdit')} onClick={() => navigate('/campaign/all-campaigns')}>
      Set per campaign in its Calling rules
    </Btn>
  );
  const ceilingsWhy = access.why('ceilings');

  /* ── this week ─────────────────────────────────────────────────────── */

  const weekTo = moment().format('YYYY-MM-DD');
  const weekFrom = moment().subtract(6, 'days').format('YYYY-MM-DD');
  const weekQuery = useQuery({
    queryKey: ['campaignComplianceReport', weekFrom, weekTo, undefined, timezone],
    queryFn: () =>
      getCampaignComplianceReport({ from: weekFrom, to: weekTo, timezone, abandonCapPercent: ABANDON_CAP_PERCENT }),
    select: (res) => res?.data?.data?.result || null,
  });
  const weekRows = useMemo(
    () =>
      rollUpByCampaign((weekQuery.data?.byDay || []) as DayRow[], 'answered', 'abandoned ÷ answered by a person')
        .filter((r) => r.campaignId)
        .sort((a, b) => b.calls - a.calls),
    [weekQuery.data],
  );

  /* The leads the dialler held back this week, per campaign: outside their
     calling hours, or no consent on file (compliance/report byCampaign,
     MCM_CAMPAIGN_TEAM_LEADS_V1). Without that update the report carries no
     byCampaign, and the cells say the count is not kept yet. */
  const skipsCounted = Array.isArray(weekQuery.data?.byCampaign);
  const skipsOf = (campaignId: unknown) =>
    (weekQuery.data?.byCampaign || []).find((row: any) => String(row?.campaignId) === String(campaignId)) || null;
  /* The national registry's last sync, from the do-not-call stats. */
  const dncStats = useQuery({
    queryKey: ['getPersonalDncList', 'cx-stats'],
    queryFn: getDncStats,
    select: (res: any) => res?.data?.data?.result || null,
    retry: false,
  });

  /* Leads on each campaign's list that are on do-not-call. The lead states
     are all-time, not this week's - the column heading says so. Same key as
     the campaign board's own count, so it is shared, not asked twice. */
  const dncCounts = useQueries({
    queries: weekRows.map((r) => ({
      queryKey: ['campaignOutcomeStates', String(r.campaignId)],
      queryFn: () =>
        getCampaignActivtyLogs({ page: 1, limit: 1, filters: [{ key: 'campaign_uuid', value: r.campaignId }] }),
      select: (response: any) => response?.data?.data?.result?.states || null,
      staleTime: 30 * 1000,
      refetchOnWindowFocus: false,
    })),
  });

  /* ── the detailed report (kept from the old page) ──────────────────── */

  /* Which calls the abandon rate is a share OF. "answered" is the regulator's
     denominator (abandoned ÷ calls a person answered) and the default; "all"
     divides by every call placed, which reads lower and is what some products
     show. Two products' "3%" are not the same 3%, so the basis is always on
     screen and in the export, never implied. */
  const [basis, setBasis] = useState<'answered' | 'all'>('answered');
  const basisText = basis === 'answered' ? 'abandoned ÷ answered by a person' : 'abandoned ÷ all calls placed';
  const [from, setFrom] = useState(moment().subtract(29, 'days').format('YYYY-MM-DD'));
  const [to, setTo] = useState(moment().format('YYYY-MM-DD'));
  const [campaign, setCampaign] = useState<ISELECTVALUE | undefined>();
  const [view, setView] = useState<'campaign' | 'day' | 'number'>('campaign');
  const [campPage, setCampPage] = useState(0);
  const [campSize, setCampSize] = useState(25);
  const [dayPage, setDayPage] = useState(0);
  const [daySize, setDaySize] = useState(25);
  const [numPage, setNumPage] = useState(0);
  const [numSize, setNumSize] = useState(25);

  const { data: campaignOptions = [] } = useQuery({
    queryKey: ['dropdownList', 'compliance'],
    queryFn: () => dropdownList({}),
    select: (data) =>
      (data?.data?.data?.result?.rows || []).map((c: any) => ({ label: c?.name, value: c?._id })),
  });

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['campaignComplianceReport', from, to, campaign?.value, timezone],
    queryFn: () =>
      getCampaignComplianceReport({
        from,
        to,
        timezone,
        campaignId: campaign?.value ? String(campaign.value) : undefined,
        abandonCapPercent: ABANDON_CAP_PERCENT,
      }),
    select: (res) => res?.data?.data?.result || null,
  });

  /* The server sends each day's rate on the answered basis. Recomputed here so
     the per-day table and its export follow the basis chosen above, and both
     carry that basis as a column: a CSV outlives its filename. */
  const byDay: DayRow[] = useMemo(
    () =>
      ((data?.byDay || []) as DayRow[]).map((r) => {
        const denominator = basis === 'answered' ? r.answeredLive : r.calls;
        const rate = denominator > 0 ? (r.abandoned / denominator) * 100 : 0;
        return {
          ...r,
          abandonRatePercent: Math.round(rate * 100) / 100,
          overCap: basis === 'answered' && r.answeredLive > 0 && rate > ABANDON_CAP_PERCENT,
          abandonRateBasis: basisText,
        } as DayRow;
      }),
    [data, basis, basisText],
  );
  const byNumber: NumberRow[] = data?.byNumber || [];
  const totals = data?.totals;

  /* One line per campaign across the whole window: this is the figure the
     rule is measured on, not any single day. */
  const byCampaign = useMemo(() => rollUpByCampaign(byDay, basis, basisText), [byDay, basis, basisText]);

  /* Change the dates or the campaign and you are looking at a different
     report, so page five of the old one is not a place that still exists. */
  useEffect(() => {
    setCampPage(0);
    setDayPage(0);
    setNumPage(0);
  }, [from, to, campaign, data]);

  const loadingRow = (span: number, empty: string) => (
    <tr>
      <td colSpan={span} className="empty">
        {isLoading ? 'Loading…' : empty}
      </td>
    </tr>
  );

  const exportCurrent = () => {
    if (view === 'campaign') {
      download(
        `abandon-by-campaign-${basis}-${from}-${to}.csv`,
        toCsv(byCampaign, ['campaignName', 'dialMethod', 'calls', 'answeredLive', 'abandoned', 'abandonRatePercent', 'abandonRateBasis', 'machine', 'noAnswer', 'busy', 'callbacks', 'talkSeconds']),
      );
    } else if (view === 'day') {
      download(
        `abandon-by-day-${basis}-${from}-${to}.csv`,
        toCsv(byDay, ['day', 'campaignName', 'dialMethod', 'calls', 'answeredLive', 'abandoned', 'abandonRatePercent', 'abandonRateBasis', 'overCap', 'machine', 'noAnswer', 'busy', 'callbacks', 'talkSeconds']),
      );
    } else {
      download(
        `calls-by-number-${from}-${to}.csv`,
        toCsv(byNumber, ['day', 'didNumber', 'calls', 'answeredLive', 'abandoned', 'machine', 'noAnswer', 'busy', 'callbacks', 'talkSeconds']),
      );
    }
  };
  const viewRows = view === 'campaign' ? byCampaign.length : view === 'day' ? byDay.length : byNumber.length;

  return (
    <CxPage className="cx-comp">
      <PageHead
        eyebrow="Campaign · setup"
        title="Compliance"
        desc="The rules that decide who may be called and when. Built once, picked by each campaign — and the company limits that no campaign can go past."
      />

      {!access.can('compEdit') ? (
        <ViewOnly>Supervisors can see every rule and this week&apos;s figures.</ViewOnly>
      ) : ceilingsWhy ? (
        <Notice>
          <b>Company limits are set by the account owner.</b> You can change calling hours, attempt limits and consent
          on each campaign, but not the company&apos;s line or cross-campaign limits.
        </Notice>
      ) : null}

      <div className="cx-grid3 cx-comp-grid">
        <RuleCard
          title="Calling hours"
          icon={Clock}
          rows={[
            [
              countryName ? `${countryName} allows` : 'Allowed hours',
              rulesValue(() => (
                <>
                  {[rules?.daysLabel, rules?.hoursLabel].filter(Boolean).join(', ') || 'Not set'}
                  {unconfirmed(rules?.hoursConfirmed)}
                </>
              )),
            ],
            ['Judged in', "Each person's own local time"],
            ['Each campaign’s hours', 'Set per campaign'],
          ]}
          action={perCampaignAction}
        />
        <RuleCard
          title="Attempt limits"
          icon={RotateCcw}
          rows={[
            ['Per person, per campaign', 'Set per campaign'],
            ['Retry after busy / no answer', 'Set per campaign'],
            [
              'Across all campaigns',
              companyValue(attemptCap ? `At most ${attemptCap} per ${attemptWindow}, per person` : 'Off'),
            ],
          ]}
          action={perCampaignAction}
        />
        <RuleCard
          title="Consent"
          icon={CheckCircle2}
          rows={[
            ['Required for', 'Each campaign that switches it on'],
            ['No consent on file', 'Held, not dialled — not an attempt'],
            [
              'National registry',
              dncStats.isError
                ? 'Not synced yet'
                : dncStats.data?.lastRegistrySync?.finishedAt || dncStats.data?.lastRegistrySync?.startedAt
                  ? `Synced ${new Date(dncStats.data.lastRegistrySync.finishedAt || dncStats.data.lastRegistrySync.startedAt).toLocaleDateString()} · US numbers`
                  : 'Never synced · sync it on the Do-not-call page',
            ],
          ]}
          action={perCampaignAction}
        />
      </div>

      <div className="cx-section-h">
        <h3>Company limits</h3>
        <span>{ceilingsWhy ? 'set by the account owner' : 'only you can change these'}</span>
      </div>
      <div className="cx-grid3 cx-comp-grid">
        <RuleCard
          title="Abandoned calls"
          icon={ShieldCheck}
          note="By law, per country"
          rows={[
            [
              countryName ? `Legal limit · ${countryName}` : 'Legal limit',
              rulesValue(() => (
                <>
                  {rules?.abandonLabel ||
                    (rules?.abandonCapPercent != null ? `${rules.abandonCapPercent}%` : 'Not set')}
                  {unconfirmed(rules?.abandonConfirmed)}
                </>
              )),
            ],
            ['This page measures against', `${ABANDON_CAP_PERCENT}% of answered calls`],
            ['Each campaign’s target', 'Set per campaign'],
            /* What the switch plays when nobody is free (dialplan
               abandoned_call_actions): the campaign's own "no agent
               available" recording, else a short apology with the number to
               ring back. Set per campaign, on its Hours & recording step. */
            ['Caller hears', "Each campaign's “no agent available” recording; without one, an apology and your number to call back"],
          ]}
          action={
            <Btn
              small
              icon={Pencil}
              reason={
                ceilingsWhy ||
                'The legal limit comes with the country. Each campaign sets its own target in its Calling rules.'
              }
            >
              Edit
            </Btn>
          }
        />
        <RuleCard
          title="Lines"
          icon={Phone}
          note="Company-wide"
          rows={[
            ['Most lines for one campaign', companyValue(maxLines ?? `Not set · platform default ${LINES_RANGE.default}`)],
            ['All campaigns together', companyValue(totalLines ?? 'Off')],
          ]}
          action={
            <Btn small icon={Pencil} reason={ceilingsWhy} onClick={() => navigate('/admin-settings/company/campaign-timers')}>
              Edit
            </Btn>
          }
        />
        <RuleCard
          title="Recording notice"
          icon={Megaphone}
          note="Company-wide"
          rows={[
            [
              'Recorded automatically',
              campaigns.total
                ? `${fmtNum(recorded)} of ${fmtNum(campaigns.rows.length)} campaigns${campaigns.total > campaigns.rows.length ? ' (first 100)' : ''}`
                : 'No campaigns yet',
            ],
            /* The switch plays it on recorded campaign calls unless the
               company policy turns it off (dialplan company_recording_notice
               reads company_policies.call_recording). */
            [
              'Announcement before the agent speaks',
              recordingNotice === null
                ? 'Loading'
                : recordingNotice.failed
                  ? 'Could not be read just now'
                  : recordingNotice.on
                  ? recordingNotice.twoPartyOnly
                    ? 'On — only where the law asks for both sides’ consent'
                    : 'On — played on every recorded call'
                  : 'Off',
            ],
          ]}
          action={
            <Btn small icon={Pencil} reason={ceilingsWhy} onClick={() => navigate('/admin-settings/company/policies')}>
              Edit
            </Btn>
          }
        />
      </div>

      <div className="cx-section-h">
        <h3>This week</h3>
        <span>
          every campaign · {weekFrom} to {weekTo}, days in {timezone}
        </span>
      </div>
      <Card
        foot={`Abandoned = abandoned ÷ calls a person answered. The bar fills at the ${ABANDON_CAP_PERCENT}% cap; amber from ${ABANDON_WARN_PERCENT}%, red over the cap.`}
      >
        <div className="cx-tblwrap">
          <table className="cx-tbl cx-comp-tbl">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Calls</th>
                <th>Abandoned</th>
                <th aria-label="Against the cap" />
                <th title="Leads held back this week because it was outside their calling hours">Held — outside hours</th>
                <th title="Leads on the campaign's list that are on do-not-call — all time, not only this week">
                  On do-not-call (all time)
                </th>
                <th title="Leads held back this week because no consent is on file">Held — no consent</th>
              </tr>
            </thead>
            <tbody>
              {weekRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="empty">
                    {weekQuery.isPending
                      ? 'Loading…'
                      : weekQuery.isError
                        ? 'This week’s figures could not be loaded.'
                        : 'No campaign calls this week.'}
                  </td>
                </tr>
              ) : (
                weekRows.map((r, i) => {
                  const over = r.overCap;
                  const warn = !over && r.abandonRatePercent >= ABANDON_WARN_PERCENT;
                  const states = dncCounts[i]?.data as any;
                  return (
                    <tr key={r.campaignId || i}>
                      <td>
                        <div className="cx-cname">
                          <b>{r.campaignName || r.campaignId}</b>
                          {r.dialMethod ? <span>{dialModeOf(r.dialMethod)}</span> : null}
                        </div>
                      </td>
                      <td className="cx-num">{fmtNum(r.calls)}</td>
                      <td className={`cx-num ${over ? 'cx-comp-bad' : warn ? 'cx-comp-warn' : ''}`}>
                        {r.answeredLive > 0 ? pct(r.abandonRatePercent) : <Muted>No live answers</Muted>}
                      </td>
                      <td className="cx-comp-barcell">
                        <Prog
                          value={Math.min(r.abandonRatePercent, ABANDON_CAP_PERCENT)}
                          total={ABANDON_CAP_PERCENT}
                          tone={over ? 'bad' : warn ? 'warn' : undefined}
                        />
                      </td>
                      <td className="cx-num">
                        {skipsCounted ? fmtNum(Number(skipsOf(r.campaignId)?.outsideHours) || 0) : <Muted>Not kept yet</Muted>}
                      </td>
                      <td className="cx-num">
                        {dncCounts[i]?.isPending ? '…' : states ? fmtNum(states.dnc) : <Muted>Not loaded</Muted>}
                      </td>
                      <td className="cx-num">
                        {skipsCounted ? fmtNum(Number(skipsOf(r.campaignId)?.heldNoConsent) || 0) : <Muted>Not kept yet</Muted>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="cx-section-h">
        <h3>Detailed report</h3>
        <span>
          Abandon rate = <b>{basisText}</b>, {from} to {to}. Days in {timezone}.
        </span>
      </div>

      <div className="cx-toolbar cx-comp-toolbar">
        <Seg
          label="Detailed report view"
          value={view}
          onChange={setView}
          options={[
            { value: 'campaign', label: 'Per campaign' },
            { value: 'day', label: 'Per campaign, per day' },
            { value: 'number', label: 'Per outgoing number' },
          ]}
        />
        <select
          aria-label="What the abandon rate is a share of"
          className="cx-inp cx-comp-ctl"
          value={basis}
          onChange={(e) => setBasis(e.target.value as 'answered' | 'all')}
        >
          <option value="answered">Rate of answered calls</option>
          <option value="all">Rate of all calls placed</option>
        </select>
        <span className="cx-comp-dates">
          <input
            type="date"
            aria-label="From"
            className="cx-inp cx-comp-ctl"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
          <span className="cx-comp-muted">to</span>
          <input
            type="date"
            aria-label="To"
            className="cx-inp cx-comp-ctl"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </span>
        <div className="cx-comp-select">
          <CustomSelect
            isClearable
            placeholder="All campaigns"
            options={campaignOptions}
            handleChange={(e: ISELECTVALUE) => setCampaign(e || undefined)}
            value={campaign}
            inputClass="team_chat"
          />
        </div>
      </div>

      {isError ? (
        <Notice tone="warn">
          Could not load the report:{' '}
          {(error as any)?.response?.data?.error?.message || (error as any)?.message || 'unknown error'}
        </Notice>
      ) : null}

      <Kpis
        cols={6}
        items={[
          { label: 'Calls', value: isLoading ? '…' : fmtNum(totals?.calls ?? 0) },
          { label: 'Answered by a person', value: isLoading ? '…' : fmtNum(totals?.answeredLive ?? 0) },
          { label: 'Abandoned', value: isLoading ? '…' : fmtNum(totals?.abandoned ?? 0) },
          {
            label: 'Abandon rate',
            value: isLoading ? '…' : pct(totals?.abandonRatePercent ?? 0),
            tone: totals?.overCap ? 'bad' : undefined,
            sub: 'of answered calls',
          },
          { label: 'Answering machines', value: isLoading ? '…' : fmtNum(totals?.machine ?? 0) },
          {
            label: 'Days over the cap',
            value: isLoading ? '…' : fmtNum(data?.daysOverCap ?? 0),
            tone: Number(data?.daysOverCap ?? 0) > 0 ? 'bad' : undefined,
          },
        ]}
      />

      <Card
        title={
          view === 'campaign'
            ? 'Per campaign, whole date range'
            : view === 'day'
              ? 'Per campaign, per day'
              : 'Per outgoing number, per day'
        }
        right={
          <Btn small icon={Download} disabled={!viewRows} onClick={exportCurrent}>
            Download CSV
          </Btn>
        }
        className="cx-comp-detail"
      >
        {view === 'number' ? (
          <p className="cx-comp-cardnote">
            Complaints are not tracked yet; that column will appear once the carrier feed is in.
          </p>
        ) : null}
        <div className="cx-tblwrap">
          {view === 'campaign' ? (
            <table className="cx-tbl cx-comp-tbl">
              <thead>
                <tr>
                  {['Campaign', 'Mode', 'Calls', 'Answered by a person', 'Abandoned', `Abandon rate (${basisText})`, 'Machines', 'No answer', 'Busy', 'Callbacks', 'Talk time'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {byCampaign.length === 0
                  ? loadingRow(11, 'No campaign calls in this window.')
                  : pageSlice(byCampaign, campPage, campSize).map((r) => (
                      <tr key={r.campaignId || 'none'} className={r.overCap ? 'cx-comp-over' : ''}>
                        <td>
                          <b>{r.campaignName || r.campaignId || 'Not a campaign call'}</b>
                        </td>
                        <td>{r.dialMethod ? dialModeOf(r.dialMethod) : <Muted>Not recorded</Muted>}</td>
                        <td className="cx-num">{r.calls}</td>
                        <td className="cx-num">{r.answeredLive}</td>
                        <td className="cx-num">{r.abandoned}</td>
                        <td className={`cx-num ${r.overCap ? 'cx-comp-bad' : ''}`}>
                          {pct(r.abandonRatePercent)}
                          {r.overCap ? ' over cap' : ''}
                        </td>
                        <td className="cx-num">{r.machine}</td>
                        <td className="cx-num">{r.noAnswer}</td>
                        <td className="cx-num">{r.busy}</td>
                        <td className="cx-num">{r.callbacks}</td>
                        <td className="cx-num">{mins(r.talkSeconds)}</td>
                      </tr>
                    ))}
              </tbody>
            </table>
          ) : view === 'day' ? (
            <table className="cx-tbl cx-comp-tbl">
              <thead>
                <tr>
                  {['Day', 'Campaign', 'Calls', 'Answered by a person', 'Abandoned', `Abandon rate (${basisText})`, 'Machines', 'No answer', 'Busy', 'Callbacks'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {byDay.length === 0
                  ? loadingRow(10, 'Nothing in this window.')
                  : pageSlice(byDay, dayPage, daySize).map((r) => (
                      <tr key={`${r.day}-${r.campaignId}`} className={r.overCap ? 'cx-comp-over' : ''}>
                        <td className="cx-num">{r.day}</td>
                        <td>{r.campaignName || r.campaignId || 'Not a campaign call'}</td>
                        <td className="cx-num">{r.calls}</td>
                        <td className="cx-num">{r.answeredLive}</td>
                        <td className="cx-num">{r.abandoned}</td>
                        <td className={`cx-num ${r.overCap ? 'cx-comp-bad' : ''}`}>{pct(r.abandonRatePercent)}</td>
                        <td className="cx-num">{r.machine}</td>
                        <td className="cx-num">{r.noAnswer}</td>
                        <td className="cx-num">{r.busy}</td>
                        <td className="cx-num">{r.callbacks}</td>
                      </tr>
                    ))}
              </tbody>
            </table>
          ) : (
            <table className="cx-tbl cx-comp-tbl">
              <thead>
                <tr>
                  {['Day', 'Number shown', 'Calls', 'Answered by a person', 'Answer rate', 'Callbacks', 'Machines', 'No answer'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {byNumber.length === 0
                  ? loadingRow(8, 'Nothing in this window.')
                  : pageSlice(byNumber, numPage, numSize).map((r) => (
                      <tr key={`${r.day}-${r.didNumber}`}>
                        <td className="cx-num">{r.day}</td>
                        <td className="mono">{r.didNumber || <Muted>Not recorded</Muted>}</td>
                        <td className="cx-num">{r.calls}</td>
                        <td className="cx-num">{r.answeredLive}</td>
                        <td className="cx-num">
                          {r.calls > 0 ? pct((r.answeredLive / r.calls) * 100) : <Muted>No calls</Muted>}
                        </td>
                        <td className="cx-num">{r.callbacks}</td>
                        <td className="cx-num">{r.machine}</td>
                        <td className="cx-num">{r.noAnswer}</td>
                      </tr>
                    ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="cx-comp-pager">
          {view === 'campaign' ? (
            <DirectoryPager
              total={byCampaign.length}
              page={campPage}
              pageSize={campSize}
              onPage={setCampPage}
              onPageSize={(next) => {
                setCampSize(next);
                setCampPage(0);
              }}
              onRefresh={() => refetch()}
              isRefreshing={isFetching}
              noun="campaign"
              nounPlural="campaigns"
            />
          ) : view === 'day' ? (
            <DirectoryPager
              total={byDay.length}
              page={dayPage}
              pageSize={daySize}
              onPage={setDayPage}
              onPageSize={(next) => {
                setDaySize(next);
                setDayPage(0);
              }}
              onRefresh={() => refetch()}
              isRefreshing={isFetching}
              noun="day"
              nounPlural="days"
            />
          ) : (
            <DirectoryPager
              total={byNumber.length}
              page={numPage}
              pageSize={numSize}
              onPage={setNumPage}
              onPageSize={(next) => {
                setNumSize(next);
                setNumPage(0);
              }}
              onRefresh={() => refetch()}
              isRefreshing={isFetching}
              noun="row"
              nounPlural="rows"
            />
          )}
        </div>
      </Card>
    </CxPage>
  );
};

const Compliance = () => {
  const access = useCampaignAccess();
  if (!access.can('compView')) {
    return (
      <CxPage>
        <Denied
          title="Compliance is handled for you"
          text="The dialler only calls people inside their allowed hours, skips do-not-call numbers and respects attempt limits — you don't need to check."
        />
      </CxPage>
    );
  }
  return <ComplianceScreen />;
};

export default Compliance;
