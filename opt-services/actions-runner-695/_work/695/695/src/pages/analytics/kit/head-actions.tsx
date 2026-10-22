import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { csvFileName, downloadCsv, type CsvCell } from '@/lib/csv-download';
import { handleAlert } from '@/lib/utils';
import type { ReportTable } from '@/pages/performance/reports/builders';
import { useAnalyticsAccess } from '../access';
import { itemForPath } from '../nav';
import { newId, useAnalyticsStore } from '../shared/analytics-store';
import { libraryLabelFor } from '../shared/library-catalogue';
import '../dash.css';

/**
 * The actions at the top of a report page, beside Save view: Favourite
 * and Export. (Copy link was taken out at the owner's request: the address
 * bar already carries the page and its filters.)
 *
 * Export works from a registration: a page hands its main table to
 * `useExportRows` and the page head offers Export only while one is
 * registered. The file is written by the portal's one CSV writer
 * (lib/csv-download), which guards every cell against spreadsheet formulas.
 * Pages that embed an older screen with its own download are left as they are.
 *
 * Every export is noted on the person's account (users.settings.analytics
 * .exports): the file is made here in the browser, so no server keeps a
 * history of it, and Library › Scheduled & exports lists these notes with
 * "Export again". That opens the page with the same address and the state
 * `{ exportAgain: true }`, and the button below exports once the page has
 * registered its rows again.
 */

export interface ExportTable {
  name: string;
  columns: string[];
  rows: CsvCell[][];
  /** Every row in the range when the page shows only a page of them (a paged list); `rows` is then that page. */
  loadAll?: () => Promise<CsvCell[][]>;
}

export interface ExportOptions {
  /** How many rows Export will write: the list's total, when the page holds only one page of it. */
  total?: number;
  loadAll?: () => Promise<CsvCell[][]>;
}

interface ExportRegistry {
  ref: { current: ExportTable | null };
  setState: (s: { name: string; count: number } | null) => void;
  state: { name: string; count: number } | null;
}

const ExportContext = createContext<ExportRegistry | null>(null);

export const ExportProvider = ({ children }: { children: ReactNode }) => {
  const ref = useRef<ExportTable | null>(null);
  const [state, setState] = useState<{ name: string; count: number } | null>(null);
  const value = useMemo(() => ({ ref, setState, state }), [state]);
  return <ExportContext.Provider value={value}>{children}</ExportContext.Provider>;
};

/**
 * Registers the page's main table for Export. `rows` may be a new array on
 * every render: only the name and the row count are kept in state, the rows
 * themselves sit in a ref, so registering never makes the page draw again.
 */
export const useExportRows = (name: string, columns: string[], rows: CsvCell[][] | null | undefined, opts: ExportOptions = {}) => {
  const ctx = useContext(ExportContext);
  const setState = ctx?.setState;
  const ref = ctx?.ref;
  /* null means "nothing to offer yet" (still loading, or another part of the
     page owns the table): it neither registers nor clears anyone else's. */
  const active = rows !== null && rows !== undefined;
  const count = opts.total ?? rows?.length ?? 0;
  useEffect(() => {
    if (ref && active) ref.current = { name, columns, rows: rows as CsvCell[][], loadAll: opts.loadAll };
  });
  useEffect(() => {
    if (!setState || !ref || !active) return undefined;
    setState({ name, count });
    return () => {
      ref.current = null;
      setState(null);
    };
  }, [setState, ref, name, count, active]);
};

/** The same, for a report builder's table (head + rows of text). */
export const useExportTable = (name: string, table: ReportTable | null | undefined) =>
  useExportRows(name, table?.head || [], table ? (table.rows as CsvCell[][]) : null);

const stamp = () => new Date().toISOString().slice(0, 10);

export const ExportButton = () => {
  const ctx = useContext(ExportContext);
  const { isAgent } = useAnalyticsAccess();
  const store = useAnalyticsStore();
  const location = useLocation();
  const navigate = useNavigate();
  const blocked = isAgent;
  const count = ctx?.state?.count ?? 0;
  const [busy, setBusy] = useState(false);

  const run = async () => {
    const t = ctx?.ref.current;
    if (!t || (!t.rows.length && !t.loadAll)) return;
    let rows = t.rows;
    if (t.loadAll) {
      /* A paged list: every row in the range, not the page on screen. */
      setBusy(true);
      try {
        rows = await t.loadAll();
      } catch (error: any) {
        handleAlert({ text: error?.message || 'Not every row could be read, so nothing was exported. Try again in a moment.', type: 'error' });
        return;
      } finally {
        setBusy(false);
      }
      if (!rows.length) return;
    }
    const name = `${t.name}-${stamp()}`;
    downloadCsv(name, t.columns, rows);
    /* The note is a convenience: a failed write never stops the download. */
    store
      .recordExport({
        id: newId('export'),
        name: libraryLabelFor(location.pathname, location.search, isAgent),
        path: location.pathname,
        query: location.search.replace(/^\?/, ''),
        file: csvFileName(name),
        rows: rows.length,
        at: new Date().toISOString(),
      })
      .catch(() => undefined);
  };

  /* "Export again": wait until the rows have stopped arriving, then once. */
  const again = Boolean((location.state as { exportAgain?: boolean } | null)?.exportAgain);
  useEffect(() => {
    if (!again || blocked || count === 0) return undefined;
    const id = window.setTimeout(() => {
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
      void run();
    }, 700);
    return () => window.clearTimeout(id);
  }, [again, count, blocked]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ctx?.state) return null;
  const empty = ctx.state.count === 0;
  return (
    <button
      type="button"
      className="ab-btn pri"
      onClick={() => void run()}
      disabled={empty || blocked || busy}
      aria-busy={busy}
      title={blocked ? 'Your role cannot export' : empty ? 'Nothing to export in this range' : `Download ${ctx.state.count.toLocaleString('en-GB')} rows as a CSV file`}
    >
      <Ic n="dl" size={13} />
      {busy ? 'Exporting…' : 'Export'}
    </button>
  );
};

export const FavouriteButton = () => {
  const { pathname } = useLocation();
  const store = useAnalyticsStore();
  const [busy, setBusy] = useState(false);
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const item = itemForPath(pathname);
  /* A favourite is the report, not one queue or one person inside it. */
  const path = item?.path || pathname;
  const saved = store.favourites.includes(path);
  const on = optimistic ?? saved;
  useEffect(() => setOptimistic(null), [saved]);
  const toggle = async () => {
    setBusy(true);
    setOptimistic(!on);
    try {
      await store.setFavourite(path, !on);
      handleAlert({ text: on ? 'Removed from your favourites.' : 'Added to your favourites. Find it on the Overview.', type: 'success' });
    } catch (error: any) {
      setOptimistic(null);
      handleAlert({ text: error?.message || 'Your favourites could not be saved. Nothing was changed.', type: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      className={`ab-btn ab-fav ${on ? 'on' : ''}`}
      aria-pressed={on}
      disabled={busy || store.loading}
      onClick={toggle}
      title={on ? 'Remove from your favourite reports' : 'Add to your favourite reports on the Overview'}
    >
      <Ic n="star" size={13} fill={on} />
      Favourite
    </button>
  );
};

/** Report pages: anything in a product's menu, and People. */
export const isReportPath = (pathname: string) => {
  const item = itemForPath(pathname);
  return Boolean(item?.product || item?.report);
};
