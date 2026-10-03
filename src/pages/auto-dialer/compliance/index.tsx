import CustomSelect from '@/components/custom/custom-select';
import { DateField } from '@/components/custom/date-field';
import { Button } from '@/components/ui/button';
import { ISELECTVALUE } from '@/interfaces/api-interfaces';
import { dropdownList, getCampaignComplianceReport } from '@/services/api';
import { browserTimeZone } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { useEffect, useMemo, useState } from 'react';
/* The same bar the Directory tables use. It pages rows that are already on the
   client - no call changes, no new fields - which is all this page needs: the
   report arrives whole and three tables of it ran to 8305px of scrolling. */
import { DEFAULT_PAGE_SIZE, DirectoryPager, pageSlice } from '@/pages/directory/pager';
import '../campaign-admin-polish.css';
import { csvCellText } from '@/lib/csv-download';

/**
 * The figures a regulator asks for, read from the campaign call log:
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

const Compliance = () => {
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
  const [campPage, setCampPage] = useState(0);
  const [campSize, setCampSize] = useState(DEFAULT_PAGE_SIZE);
  const [dayPage, setDayPage] = useState(0);
  const [daySize, setDaySize] = useState(DEFAULT_PAGE_SIZE);
  const [numPage, setNumPage] = useState(0);
  const [numSize, setNumSize] = useState(DEFAULT_PAGE_SIZE);
  /* Some browsers report the legacy `Asia/Calcutta` spelling; the report
     endpoint validates against the current IANA names and rejected it
     outright, which is why the report never loaded for anyone on that zone. */
  const timezone = browserTimeZone() || 'UTC';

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
  const byCampaign = useMemo(() => {
    const acc = new Map<string, DayRow>();
    for (const r of byDay) {
      const key = r.campaignId || '';
      const cur = acc.get(key) || { ...r, calls: 0, answered: 0, abandoned: 0, machine: 0, busy: 0, noAnswer: 0, callbacks: 0, talkSeconds: 0, answeredLive: 0, abandonRatePercent: 0, overCap: false };
      for (const k of ['calls', 'answered', 'abandoned', 'machine', 'busy', 'noAnswer', 'callbacks', 'talkSeconds', 'answeredLive'] as const) {
        cur[k] = (cur[k] || 0) + (r[k] || 0);
      }
      acc.set(key, cur);
    }
    return Array.from(acc.values()).map((r) => {
      const denominator = basis === 'answered' ? r.answeredLive : r.calls;
      const rate = denominator > 0 ? (r.abandoned / denominator) * 100 : 0;
      /* The cap is written against answered calls; measured on all calls it
         is not the same test, so the over-cap flag only speaks on that basis. */
      return { ...r, abandonRatePercent: Math.round(rate * 100) / 100, overCap: basis === 'answered' && r.answeredLive > 0 && rate > ABANDON_CAP_PERCENT, abandonRateBasis: basisText };
    });
  }, [byDay, basis, basisText]);

  /* Change the dates or the campaign and you are looking at a different
     report, so page five of the old one is not a place that still exists. */
  useEffect(() => {
    setCampPage(0);
    setDayPage(0);
    setNumPage(0);
  }, [from, to, campaign, data]);

  const cell = 'px-3 py-2 text-sm text-gray-800 whitespace-nowrap tabular-nums';
  const head = 'px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500 text-left whitespace-nowrap';

  return (
    <div className="mcm-cadm mcm-cadm--compliance flex flex-col w-full">
      <div className="mcm-cadm-head flex items-center justify-between p-3 border-b border-gray-200 min-h-[65px] bg-white flex-wrap gap-2">
        <div className="mcm-cadm-titlewrap">
          <p className="mcm-cadm-title text-gray-900 font-semibold text-lg">Compliance</p>
          <p className="mcm-cadm-sub text-xs text-gray-500">
            Abandon rate per campaign against the {ABANDON_CAP_PERCENT}% cap, and calls per outgoing number. Days in {timezone}.
          </p>
          <p className="mcm-cadm-basis text-xs text-gray-700">
            Abandon rate = <strong>{basisText}</strong>, over {from} to {to}. The {ABANDON_CAP_PERCENT}% cap is measured against answered calls.
          </p>
        </div>
        <div className="flex items-center gap-2 filters flex-wrap">
          <select
            aria-label="What the abandon rate is a share of"
            className="mcm-cadm-basis-select h-9 rounded-md border border-gray-200 px-2 text-sm"
            value={basis}
            onChange={(e) => setBasis(e.target.value as 'answered' | 'all')}
          >
            <option value="answered">Rate of answered calls</option>
            <option value="all">Rate of all calls placed</option>
          </select>
          {/* The platform's own calendar, not the browser's. A native date
              input draws Chrome's grey picker with its own fonts, its own
              Clear/Today row and no relation to anything else on the page -
              next to the styled campaign select beside it, the filter bar read
              as two different products. */}
          <DateField
            className="w-[170px]"
            value={from}
            max={to}
            onChange={setFrom}
            placeholder="From"
            clearable={false}
          />
          <span className="text-gray-400 text-sm">to</span>
          <DateField
            className="w-[170px]"
            value={to}
            min={from}
            onChange={setTo}
            placeholder="To"
            clearable={false}
          />
          <div className="min-w-[220px]">
            <CustomSelect isClearable placeholder="All campaigns" options={campaignOptions} handleChange={(e: ISELECTVALUE) => setCampaign(e || undefined)} value={campaign} inputClass="team_chat" />
          </div>
        </div>
      </div>

      <div className="mcm-cadm-body p-3 flex flex-col gap-4 overflow-auto">
        {isError ? (
          <div className="mcm-cadm-alert rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            Could not load the report: {(error as any)?.response?.data?.error?.message || (error as any)?.message || 'unknown error'}
          </div>
        ) : null}

        <div className="mcm-cadm-kpis grid grid-cols-2 md:grid-cols-6 gap-2">
          {[
            ['Calls', totals?.calls ?? '—'],
            ['Answered by a person', totals?.answeredLive ?? '—'],
            ['Abandoned', totals?.abandoned ?? '—'],
            ['Abandon rate', totals ? pct(totals.abandonRatePercent) : '—'],
            ['Answering machines', totals?.machine ?? '—'],
            ['Days over the cap', data?.daysOverCap ?? '—'],
          ].map(([label, value]) => (
            <div key={String(label)} className="mcm-cadm-kpi rounded-md border border-gray-200 bg-white p-3">
              <p className="mcm-cadm-kpi-k text-[11px] uppercase tracking-wide text-gray-500">{label}</p>
              <p className={`mcm-cadm-kpi-v text-xl font-semibold tabular-nums ${(label === 'Abandon rate' && totals?.overCap) || (label === 'Days over the cap' && Number(data?.daysOverCap ?? 0) > 0) ? 'text-red-600' : 'text-gray-900'}`}>{isLoading ? '…' : String(value)}</p>
            </div>
          ))}
        </div>

        <section className="mcm-cadm-card rounded-md border border-gray-200 bg-white">
          <div className="mcm-cadm-card-head flex items-center justify-between px-3 py-2 border-b border-gray-100">
            <p className="text-sm font-semibold text-gray-900">Per campaign, whole date range</p>
            <Button variant="secondary" size="sm" type="button" disabled={!byCampaign.length} onClick={() => download(`abandon-by-campaign-${basis}-${from}-${to}.csv`, toCsv(byCampaign, ['campaignName', 'dialMethod', 'calls', 'answeredLive', 'abandoned', 'abandonRatePercent', 'abandonRateBasis', 'machine', 'noAnswer', 'busy', 'callbacks', 'talkSeconds']))}>
              Download CSV
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-gray-50 sticky top-0"><tr>
                {['Campaign', 'Mode', 'Calls', 'Answered by a person', 'Abandoned', `Abandon rate (${basisText})`, 'Machines', 'No answer', 'Busy', 'Callbacks', 'Talk time'].map((h) => <th key={h} className={head}>{h}</th>)}
              </tr></thead>
              <tbody>
                {byCampaign.length === 0 ? (
                  <tr><td className={`${cell} text-gray-500`} colSpan={11}>{isLoading ? 'Loading…' : 'No campaign calls in this window.'}</td></tr>
                ) : pageSlice(byCampaign, campPage, campSize).map((r) => (
                  <tr key={r.campaignId || 'none'} className={r.overCap ? 'bg-red-50' : ''}>
                    <td className={cell}>{r.campaignName || r.campaignId || '—'}</td>
                    <td className={cell}>{r.dialMethod || '—'}</td>
                    <td className={cell}>{r.calls}</td>
                    <td className={cell}>{r.answeredLive}</td>
                    <td className={cell}>{r.abandoned}</td>
                    <td className={`${cell} ${r.overCap ? 'text-red-700 font-semibold' : ''}`}>{pct(r.abandonRatePercent)}{r.overCap ? ' over cap' : ''}</td>
                    <td className={cell}>{r.machine}</td>
                    <td className={cell}>{r.noAnswer}</td>
                    <td className={cell}>{r.busy}</td>
                    <td className={cell}>{r.callbacks}</td>
                    <td className={cell}>{mins(r.talkSeconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DirectoryPager
            total={byCampaign.length}
            page={campPage}
            pageSize={campSize}
            onPage={setCampPage}
            onPageSize={(next) => { setCampSize(next); setCampPage(0); }}
            onRefresh={() => refetch()}
            isRefreshing={isFetching}
            noun="campaign"
            nounPlural="campaigns"
          />
        </section>

        <section className="mcm-cadm-card rounded-md border border-gray-200 bg-white">
          <div className="mcm-cadm-card-head flex items-center justify-between px-3 py-2 border-b border-gray-100">
            <p className="text-sm font-semibold text-gray-900">Per campaign, per day</p>
            <Button variant="secondary" size="sm" type="button" disabled={!byDay.length} onClick={() => download(`abandon-by-day-${basis}-${from}-${to}.csv`, toCsv(byDay, ['day', 'campaignName', 'dialMethod', 'calls', 'answeredLive', 'abandoned', 'abandonRatePercent', 'abandonRateBasis', 'overCap', 'machine', 'noAnswer', 'busy', 'callbacks', 'talkSeconds']))}>
              Download CSV
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-gray-50 sticky top-0"><tr>
                {['Day', 'Campaign', 'Calls', 'Answered by a person', 'Abandoned', `Abandon rate (${basisText})`, 'Machines', 'No answer', 'Busy', 'Callbacks'].map((h) => <th key={h} className={head}>{h}</th>)}
              </tr></thead>
              <tbody>
                {byDay.length === 0 ? (
                  <tr><td className={`${cell} text-gray-500`} colSpan={10}>{isLoading ? 'Loading…' : 'Nothing in this window.'}</td></tr>
                ) : pageSlice(byDay, dayPage, daySize).map((r) => (
                  <tr key={`${r.day}-${r.campaignId}`} className={r.overCap ? 'bg-red-50' : ''}>
                    <td className={cell}>{r.day}</td>
                    <td className={cell}>{r.campaignName || r.campaignId || '—'}</td>
                    <td className={cell}>{r.calls}</td>
                    <td className={cell}>{r.answeredLive}</td>
                    <td className={cell}>{r.abandoned}</td>
                    <td className={`${cell} ${r.overCap ? 'text-red-700 font-semibold' : ''}`}>{pct(r.abandonRatePercent)}</td>
                    <td className={cell}>{r.machine}</td>
                    <td className={cell}>{r.noAnswer}</td>
                    <td className={cell}>{r.busy}</td>
                    <td className={cell}>{r.callbacks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DirectoryPager
            total={byDay.length}
            page={dayPage}
            pageSize={daySize}
            onPage={setDayPage}
            onPageSize={(next) => { setDaySize(next); setDayPage(0); }}
            onRefresh={() => refetch()}
            isRefreshing={isFetching}
            noun="day"
            nounPlural="days"
          />
        </section>

        <section className="mcm-cadm-card rounded-md border border-gray-200 bg-white">
          <div className="mcm-cadm-card-head flex items-center justify-between px-3 py-2 border-b border-gray-100">
            <div>
              <p className="text-sm font-semibold text-gray-900">Per outgoing number, per day</p>
              <p className="text-xs text-gray-500">Complaints are not tracked yet; that column will appear once the carrier feed is in.</p>
            </div>
            <Button variant="secondary" size="sm" type="button" disabled={!byNumber.length} onClick={() => download(`calls-by-number-${from}-${to}.csv`, toCsv(byNumber, ['day', 'didNumber', 'calls', 'answeredLive', 'abandoned', 'machine', 'noAnswer', 'busy', 'callbacks', 'talkSeconds']))}>
              Download CSV
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-gray-50 sticky top-0"><tr>
                {['Day', 'Number shown', 'Calls', 'Answered by a person', 'Answer rate', 'Callbacks', 'Machines', 'No answer'].map((h) => <th key={h} className={head}>{h}</th>)}
              </tr></thead>
              <tbody>
                {byNumber.length === 0 ? (
                  <tr><td className={`${cell} text-gray-500`} colSpan={8}>{isLoading ? 'Loading…' : 'Nothing in this window.'}</td></tr>
                ) : pageSlice(byNumber, numPage, numSize).map((r) => (
                  <tr key={`${r.day}-${r.didNumber}`}>
                    <td className={cell}>{r.day}</td>
                    <td className={cell}>{r.didNumber || '—'}</td>
                    <td className={cell}>{r.calls}</td>
                    <td className={cell}>{r.answeredLive}</td>
                    <td className={cell}>{r.calls > 0 ? pct((r.answeredLive / r.calls) * 100) : '—'}</td>
                    <td className={cell}>{r.callbacks}</td>
                    <td className={cell}>{r.machine}</td>
                    <td className={cell}>{r.noAnswer}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DirectoryPager
            total={byNumber.length}
            page={numPage}
            pageSize={numSize}
            onPage={setNumPage}
            onPageSize={(next) => { setNumSize(next); setNumPage(0); }}
            onRefresh={() => refetch()}
            isRefreshing={isFetching}
            noun="row"
            nounPlural="rows"
          />
        </section>
      </div>
    </div>
  );
};

export default Compliance;
