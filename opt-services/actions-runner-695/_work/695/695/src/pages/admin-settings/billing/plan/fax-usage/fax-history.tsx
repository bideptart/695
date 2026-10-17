import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCompanyFeatures } from '@/hooks/rbac';
import { getFaxLedger } from '@/services/api';
import type { FaxUsageLine } from '@/lib/fax-billing';
import {
  LEDGER_DIRECTIONS,
  LEDGER_PAGE_SIZE,
  LEDGER_STATUSES,
  collectLedger,
  defaultLedgerFilters,
  ledgerBody,
  ledgerCountText,
  ledgerCsv,
  ledgerCsvFileName,
  ledgerDay,
  ledgerPageCount,
  ledgerRangeProblem,
  ledgerScopeText,
  ledgerView,
  readLedger,
  seesWholeLedger,
  type LedgerDirection,
  type LedgerFilters,
  type LedgerStatus,
  type LedgerTone,
} from '@/lib/fax-ledger';
import { usePublishReportRange } from '@/pages/reports/report-range';

/* Billing ▸ Licences & resources ▸ Fax ▸ History.
 *
 * Every fax in a range of days: when, which line and whose, which way, to or
 * from whom, how it ended, its pages and what it cost. One row per fax, from
 * `POST /api/fax/ledger` (docs/FAX-ROUND-3.md, section C), newest first.
 *
 * It is a record of what happened and nothing more: no file name, no document
 * and no preview is asked for or shown. Somebody who may buy numbers is sent
 * every line's faxes; anybody else is sent their own, and the section says
 * which it is showing.
 *
 * Every figure is the server's and is printed as it came. One it did not send
 * is said in words. The request, the reading, the words and the file are in
 * lib/fax-ledger.ts, where they are tested; this file draws them.
 */

const TONE: Record<LedgerTone, string> = {
  ok: 'text-gray-900',
  bad: 'font-semibold text-red-700',
  wait: 'text-amber-800',
  plain: 'text-gray-700',
};

const FIELD = 'h-8 min-w-0 rounded-md border border-gray-300 bg-white px-2 text-xs text-gray-900';
const LABEL = 'flex min-w-0 flex-col gap-1 text-[11px] font-semibold text-gray-700';

/* Hands the browser a file to save. The text is made in lib/fax-ledger.ts. */
const saveCsv = (fileName: string, text: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const FaxHistory = ({ lines }: { lines: FaxUsageLine[] }) => {
  const { features } = useCompanyFeatures();
  /* The same permission the server goes by when it decides whose faxes to send. */
  const mayBuyNumbers = Boolean(features?.plan_features?.virtual_numbers?.action?.buy);

  const [filters, setFilters] = useState<LedgerFilters>(() => defaultLedgerFilters());
  /* Analytics draws the figures for these days above the list. */
  usePublishReportRange(ledgerRangeProblem(filters) ? null : { from: filters.from, to: filters.to });
  const [page, setPage] = useState(1);
  const [download, setDownload] = useState<{ busy: boolean; note: string | null; failed: boolean }>({
    busy: false,
    note: null,
    failed: false,
  });

  /* Any change of range or filter starts again from the first page. */
  const change = (next: Partial<LedgerFilters>) => {
    setFilters((held) => ({ ...held, ...next }));
    setPage(1);
    setDownload({ busy: false, note: null, failed: false });
  };

  const rangeProblem = ledgerRangeProblem(filters);
  const body = useMemo(() => ledgerBody(filters, page), [filters, page]);

  const {
    data: ledger,
    isPending,
    isError,
    isFetching,
  } = useQuery({
    queryKey: ['faxLedger', body],
    queryFn: async () => readLedger(await getFaxLedger(body)),
    enabled: !rangeProblem,
    retry: false,
    /* The page on screen stays while the next one is fetched, so the table
       does not collapse to nothing between two pages. */
    placeholderData: keepPreviousData,
  });

  const rows = useMemo(() => (ledger?.rows ?? []).map(ledgerView), [ledger]);
  const pageCount = ledgerPageCount(ledger);
  const unreadable = !rangeProblem && !isPending && (isError || !ledger);
  const isLastPage = pageCount !== null ? page >= pageCount : rows.length < LEDGER_PAGE_SIZE;

  const downloadCsv = async () => {
    if (download.busy || rangeProblem) return;
    setDownload({ busy: true, note: null, failed: false });
    try {
      const all = await collectLedger(filters, (pageBody) => getFaxLedger(pageBody));
      saveCsv(ledgerCsvFileName(filters), ledgerCsv(all.rows));
      const count = all.rows.length.toLocaleString('en-US');
      setDownload({
        busy: false,
        failed: false,
        note: all.truncated
          ? `The file holds the first ${count} faxes of this range. Choose a shorter range for the rest.`
          : `${count} ${all.rows.length === 1 ? 'fax' : 'faxes'} written to the file.`,
      });
    } catch {
      setDownload({
        busy: false,
        failed: true,
        note: 'The history could not be read all the way through, so no file was made. Try again.',
      });
    }
  };

  return (
    <section className="mcm-soa-card mt-3 min-w-0" data-testid="fax-history">
      <div className="mcm-soa-card-h">
        <div className="min-w-0">
          <h2>History</h2>
          <p>
            Every fax in the days chosen, newest first. Days and times are in UTC, the clock a
            line's monthly pages are counted by.
          </p>
        </div>
        <div className="mcm-soa-period">
          <span className="mcm-soa-fig-l">Showing</span>
          <span className="mcm-soa-period-v" data-testid="fax-history-range">
            {ledger?.from && ledger?.to
              ? `${ledgerDay(ledger.from) ?? ledger.from} to ${ledgerDay(ledger.to) ?? ledger.to}`
              : '—'}
          </span>
        </div>
      </div>

      <p className="mcm-soa-note px-[18px] pt-2" data-testid="fax-history-scope">
        {ledgerScopeText(seesWholeLedger(ledger, mayBuyNumbers))}
      </p>

      <div className="flex min-w-0 flex-wrap items-end gap-x-3 gap-y-2 px-[18px] py-3">
        <label className={LABEL}>
          First day
          <input
            type="date"
            className={FIELD}
            value={filters.from}
            max={filters.to || undefined}
            onChange={(event) => change({ from: event.target.value })}
            data-testid="fax-history-from"
          />
        </label>
        <label className={LABEL}>
          Last day
          <input
            type="date"
            className={FIELD}
            value={filters.to}
            min={filters.from || undefined}
            onChange={(event) => change({ to: event.target.value })}
            data-testid="fax-history-to"
          />
        </label>
        <label className={LABEL}>
          Fax line
          <select
            className={FIELD}
            value={filters.line}
            onChange={(event) => change({ line: event.target.value })}
            data-testid="fax-history-line"
          >
            <option value="">Every line</option>
            {lines.map((line) => (
              <option key={line.didNumber} value={line.didNumber}>
                {line.didNumber}
                {line.userName ? ` · ${line.userName}` : ''}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Direction
          <select
            className={FIELD}
            value={filters.direction}
            onChange={(event) => change({ direction: event.target.value as LedgerDirection })}
            data-testid="fax-history-direction"
          >
            {LEDGER_DIRECTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Status
          <select
            className={FIELD}
            value={filters.status}
            onChange={(event) => change({ status: event.target.value as LedgerStatus })}
            data-testid="fax-history-status"
          >
            {LEDGER_STATUSES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="h-8 rounded-md border border-gray-300 bg-white px-3 text-xs font-semibold text-gray-900 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
          onClick={downloadCsv}
          disabled={download.busy || Boolean(rangeProblem)}
          data-testid="fax-history-download"
        >
          {download.busy ? 'Preparing the file…' : 'Download CSV'}
        </button>
      </div>

      {download.note ? (
        <p
          role="status"
          className={`mcm-soa-note px-[18px] pb-2 ${download.failed ? 'font-medium text-red-700' : ''}`}
          data-testid="fax-history-download-note"
        >
          {download.note}
        </p>
      ) : null}

      {rangeProblem ? (
        <p className="mcm-soa-note px-[18px] pb-4 font-medium text-red-700" role="alert" data-testid="fax-history-range-problem">
          {rangeProblem}
        </p>
      ) : isPending ? (
        <p className="mcm-soa-note px-[18px] pb-4">Reading the fax history…</p>
      ) : unreadable ? (
        <p className="mcm-soa-note px-[18px] pb-4" data-testid="fax-history-unreadable">
          The fax history could not be read just now, so nothing is listed. Nothing about your
          faxes has changed.
        </p>
      ) : !rows.length ? (
        <p className="mcm-soa-note px-[18px] pb-4" data-testid="fax-history-empty">
          No faxes in these days with these filters.
        </p>
      ) : (
        /* Thirteen columns do not fit a phone, so the table keeps its width
           and scrolls sideways inside this box; the page itself does not. */
        <div className="tbl-wrap max-w-full" data-testid="fax-history-scroll" tabIndex={0} role="region" aria-label="Fax history">
          <table className="w-full min-w-[72rem] text-xs" aria-busy={isFetching}>
            <thead>
              <tr>
                <th>Date (UTC)</th>
                <th>Line</th>
                <th>Direction</th>
                <th>To / from</th>
                <th>Status</th>
                <th className="num">Pages</th>
                <th className="num">Settled pages</th>
                <th className="num">Included</th>
                <th className="num">Charged</th>
                <th className="num">Rate a page</th>
                <th className="num">Cost</th>
                <th>Refunded</th>
                <th>Finished (UTC)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} data-testid="fax-history-row">
                  <td className="whitespace-nowrap">{row.created}</td>
                  <td>
                    <span className="whitespace-nowrap font-medium text-gray-900">{row.line}</span>
                    <span className="block text-gray-600">{row.person}</span>
                  </td>
                  <td>{row.direction}</td>
                  <td>
                    <span className="block text-[10.5px] uppercase tracking-wide text-gray-500">{row.remoteLabel}</span>
                    <span className="whitespace-nowrap">{row.remote}</span>
                  </td>
                  <td>
                    <span className={TONE[row.tone]}>{row.status}</span>
                    {row.failure ? <span className="block break-words text-gray-600">{row.failure}</span> : null}
                  </td>
                  <td className="num" data-testid="fax-history-pages">{row.pages}</td>
                  <td className="num">{row.settledPages}</td>
                  <td className="num">{row.allowancePages}</td>
                  <td className="num">{row.chargedPages}</td>
                  <td className="num" data-testid="fax-history-rate">{row.rate}</td>
                  <td className="num" data-testid="fax-history-cost">{row.cost}</td>
                  <td>{row.refunded}</td>
                  <td className="whitespace-nowrap">{row.finished}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!rangeProblem && !isPending && !unreadable ? (
        <div className="mcm-tblfoot flex flex-wrap items-center justify-between gap-2">
          <span data-testid="fax-history-count">{ledgerCountText(ledger)}</span>
          <span className="flex items-center gap-2">
            <button
              type="button"
              className="rounded-md border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-900 disabled:opacity-50"
              onClick={() => setPage((held) => Math.max(1, held - 1))}
              disabled={page <= 1 || isFetching}
            >
              Previous
            </button>
            <span data-testid="fax-history-page">
              Page {page.toLocaleString('en-US')}
              {pageCount !== null ? ` of ${pageCount.toLocaleString('en-US')}` : ''}
            </span>
            <button
              type="button"
              className="rounded-md border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-900 disabled:opacity-50"
              onClick={() => setPage((held) => held + 1)}
              disabled={isLastPage || isFetching}
            >
              Next
            </button>
          </span>
        </div>
      ) : null}
    </section>
  );
};

export default FaxHistory;
