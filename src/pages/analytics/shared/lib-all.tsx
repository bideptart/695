import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ReportsTab from '@/pages/performance/reports-tab';
import { Ic } from '@/components/mcm/icons';
import { handleAlert } from '@/lib/utils';
import { useAnalyticsAccess } from '../access';
import { PRODUCTS, type AnalyticsItem } from '../nav';
import { useAnalyticsRange } from '../kit/range';
import { FilterBar, PageHead, TabBar } from '../kit/ui';
import { useAnalyticsStore } from './analytics-store';
import '../phone/kpi.css';

/* All reports, as the prototype draws it: every Analytics report this person
   can open, as cards to search, filter by product and star. The catalogue of
   reports the old Performance › Reports view held is the second tab; a link
   with ?report=<id> opens that tab on that report directly, and its date
   range sits in the address like every other page. */

type LibTab = 'reports' | 'catalogue';

const kindOf = (item: AnalyticsItem) =>
  item.sub === 'Live'
    ? { key: 'live', label: 'LIVE' }
    : item.sub === 'Records'
      ? { key: 'rec', label: 'RECORDS' }
      : { key: 'hist', label: 'HISTORY' };

const FAV = '★ Favourites';

const ReportCards = ({ reports }: { reports: AnalyticsItem[] }) => {
  const { isAgent } = useAnalyticsAccess();
  const store = useAnalyticsStore();
  const [q, setQ] = useState('');
  const [chip, setChip] = useState('All');
  const [busy, setBusy] = useState<string | null>(null);

  const productOf = (item: AnalyticsItem) => PRODUCTS.find((p) => p.key === item.product);
  const nameOf = (item: AnalyticsItem) => (isAgent && item.ownLabel) || item.label;
  const chips = ['All', FAV, ...PRODUCTS.filter((p) => reports.some((r) => r.product === p.key)).map((p) => p.label)];

  const needle = q.trim().toLowerCase();
  const list = reports
    .filter(
      (item) =>
        !needle ||
        `${nameOf(item)} ${item.label} ${item.desc} ${productOf(item)?.label || ''} ${item.sub || ''}`.toLowerCase().includes(needle),
    )
    .filter((item) =>
      chip === 'All' ? true : chip === FAV ? store.favourites.includes(item.path) : productOf(item)?.label === chip,
    );

  const star = async (item: AnalyticsItem) => {
    const on = !store.favourites.includes(item.path);
    setBusy(item.id);
    try {
      await store.setFavourite(item.path, on);
      handleAlert({ text: on ? 'Added to your favourites. Find it on the Overview.' : 'Removed from your favourites.', type: 'success' });
    } catch (error: any) {
      handleAlert({ text: error?.message || 'Your favourites could not be saved. Nothing was changed.', type: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="ab-fbar">
        <div className="ab-fbar-box">
          <label className="ab-fld ab-lib-search">
            <span>
              <Ic n="search" size={13} />
            </span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search reports, for example “missed”, “voicemail”, “agent time”"
              aria-label="Search reports"
            />
          </label>
        </div>
      </div>
      <div className="ab-chips" role="group" aria-label="Show reports">
        {chips.map((c) => (
          <button key={c} type="button" className="ab-chip" aria-pressed={chip === c} onClick={() => setChip(c)}>
            {c}
          </button>
        ))}
      </div>
      {list.length ? (
        <div className="ab-lib">
          {list.map((item) => {
            const kind = kindOf(item);
            const fav = store.favourites.includes(item.path);
            return (
              <div key={item.id} className="ab-lc" data-testid="lib-card">
                <div className="ab-lc-top">
                  <span className={`ab-lc-tag ${kind.key}`}>{kind.label}</span>
                  <button
                    type="button"
                    className="ab-lc-star"
                    aria-pressed={fav}
                    aria-label={`Favourite ${nameOf(item)}`}
                    disabled={busy === item.id || store.loading}
                    onClick={() => star(item)}
                  >
                    <Ic n="star" size={15} />
                  </button>
                </div>
                <b>{nameOf(item)}</b>
                <p>{item.desc}</p>
                <span className="ab-lc-opens">{[productOf(item)?.label, item.sub, nameOf(item)].filter(Boolean).join(' › ')}</span>
                <Link to={item.path} className="ab-btn sm">
                  Open
                  <Ic n="chev" size={11} />
                </Link>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="ab-panel ab-lib-empty">
          {chip === FAV && !needle ? 'No favourites yet. Star a report to keep it here.' : 'No reports match. Try another word, or clear the filter.'}
        </div>
      )}
    </>
  );
};

const LibAllPage = () => {
  const range = useAnalyticsRange('7d');
  const { visibleItems } = useAnalyticsAccess();
  const [params, setParams] = useSearchParams();
  /* Reports are the product pages; Overview, Dashboards, Library and Settings are not. */
  const reports = useMemo(() => visibleItems.filter((item) => item.product), [visibleItems]);
  const raw = params.get('tab');
  const tab: LibTab = raw === 'catalogue' || (params.get('report') && raw !== 'reports') ? 'catalogue' : 'reports';
  const setTab = (next: LibTab) => {
    const p = new URLSearchParams(params);
    if (next === 'reports') {
      p.delete('tab');
      p.delete('report');
    } else p.set('tab', next);
    setParams(p, { replace: true });
  };

  return (
    <div className="ab-page">
      <PageHead
        saveView
        title="All reports"
        sub={`${reports.length} reports you can open. Search, star the ones you use, or open one from the header search.`}
      />
      <TabBar
        tabs={[
          { key: 'reports' as LibTab, label: 'Analytics reports', count: reports.length },
          { key: 'catalogue' as LibTab, label: 'Report catalogue' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'reports' ? (
        <ReportCards reports={reports} />
      ) : (
        <>
          <FilterBar interval={false} />
          <ReportsTab selectedRange={{ from: range.value.from, to: range.value.to }} />
        </>
      )}
    </div>
  );
};

export default LibAllPage;
