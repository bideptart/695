import { useMemo, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import ReportsTab from '@/pages/performance/reports-tab';
import { Ic } from '@/components/mcm/icons';
import { handleAlert } from '@/lib/utils';
import { useAnalyticsAccess } from '../access';
import { ITEM_BY_ID, PRODUCTS, type AnalyticsItem } from '../nav';
import { useAnalyticsRange } from '../kit/range';
import { EmptyState, FilterBar, PageHead } from '../kit/ui';
import { useAnalyticsStore } from './analytics-store';
import { useScheduleTypes } from './library-hooks';
import {
  CLASSIC_ALIASES,
  CLASSIC_ITEMS,
  LIBRARY_DETAILS,
  LIBRARY_PATH,
  UNAVAILABLE_REPORTS,
  classicDef,
  classicIdOf,
  kindOf,
  libraryItemFor,
  menuReports,
} from './library-catalogue';
import '../phone/kpi.css';
import './library.css';

/**
 * Library › All reports: one catalogue of every report this person can open.
 *
 * The menu's report pages and the old Performance › Reports table reports
 * (see library-catalogue.ts) are one list here, to search, filter by product
 * and type, star, and open. Starred reports are the person's favourites
 * (users.settings.analytics.favourites, the same list the report pages' own
 * Favourite button and the Overview read); "Recently used" is the short list
 * the Analytics area keeps as reports are opened.
 *
 * A table report opens in this page at ?report=<id>, with its date range in
 * the address like every other page; an old ?report= link to a catalogue
 * report a menu page took over forwards to that page.
 */

const StarButton = ({ itemKey, name, withText = false }: { itemKey: string; name: string; withText?: boolean }) => {
  const store = useAnalyticsStore();
  const [busy, setBusy] = useState(false);
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const saved = store.favourites.includes(itemKey);
  const on = optimistic ?? saved;
  const toggle = async () => {
    setBusy(true);
    setOptimistic(!on);
    try {
      await store.setFavourite(itemKey, !on);
      handleAlert({ text: on ? 'Removed from your favourites.' : 'Added to your favourites. Find it on the Overview and here.', type: 'success' });
    } catch (error: any) {
      handleAlert({ text: error?.message || 'Your favourites could not be saved. Nothing was changed.', type: 'error' });
    } finally {
      setOptimistic(null);
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      className={withText ? `ab-btn ab-fav ${on ? 'on' : ''}` : 'ab-lc-star'}
      aria-pressed={on}
      aria-label={withText ? undefined : `Favourite ${name}`}
      title={on ? 'Remove from your favourites' : 'Add to your favourites'}
      disabled={busy || store.loading}
      onClick={toggle}
    >
      <Ic n="star" size={withText ? 13 : 15} fill={on} />
      {withText ? 'Favourite' : null}
    </button>
  );
};

type TypeFilter = 'all' | 'live' | 'hist' | 'rec';
const FAV = 'favourites';

const ReportCard = ({
  item,
  name,
  scheduleTypes,
  canSchedule,
}: {
  item: AnalyticsItem;
  name: string;
  scheduleTypes: Map<string, string>;
  canSchedule: boolean;
}) => {
  const kind = kindOf(item);
  const detail = LIBRARY_DETAILS[item.id] || {};
  const classic = classicIdOf(item);
  const product = PRODUCTS.find((p) => p.key === item.product);
  const types = (detail.schedule || []).filter((t) => scheduleTypes.has(t));
  const exportable = detail.exports || (classic !== null && !classicDef(classic)?.custom);
  return (
    <div className="ab-lc" data-testid="lib-card" data-report={item.id}>
      <div className="ab-lc-top">
        <span className={`ab-lc-tag ${kind.key}`} title={kind.words}>
          {kind.label}
        </span>
        <span className="ab-lc-where">{[product?.label || (item.report ? item.label : ''), item.sub].filter(Boolean).join(' › ')}</span>
        <StarButton itemKey={item.path} name={name} />
      </div>
      <b>{name}</b>
      <p>{item.desc}</p>
      {detail.measures && detail.measures !== item.desc ? (
        <p className="ab-lc-meas">
          <span>Measures</span> {detail.measures}
        </p>
      ) : null}
      {detail.includes?.length ? (
        <p className="ab-lc-meas">
          <span>Includes</span> {detail.includes.join(' · ')}
        </p>
      ) : null}
      {exportable || types.length ? (
        <div className="ab-lc-hints">
          {exportable ? (
            <span className="ab-lc-hint" title="The report page has Export: a CSV of its table, made in your browser">
              <Ic n="dl" size={11} />
              CSV export
            </span>
          ) : null}
          {types.length ? (
            <span className="ab-lc-hint" title={`The server can email this as: ${types.map((t) => scheduleTypes.get(t)).join(', ')}`}>
              <Ic n="send" size={11} />
              Can be emailed
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="ab-lc-acts">
        <Link to={item.path} className="ab-btn sm pri">
          Open
          <Ic n="chev" size={11} />
        </Link>
        {canSchedule && types.length ? (
          <Link
            to={`${LIBRARY_PATH}/scheduled?new=${encodeURIComponent(types[0])}`}
            className="ab-btn sm"
            title={`Email “${scheduleTypes.get(types[0])}” on a schedule`}
          >
            <Ic n="send" size={11} />
            Schedule
          </Link>
        ) : null}
      </div>
    </div>
  );
};

/** Every report this person can open: the menu's report pages, then the table reports. One list for the subtitle and the chips. */
const catalogueOf = (visibleItems: AnalyticsItem[], levelOf: (item: AnalyticsItem) => string) => [
  ...menuReports(visibleItems),
  ...CLASSIC_ITEMS.filter((item) => levelOf(item) !== 'none'),
];

const Catalogue = () => {
  const { isAgent, isAdmin, levelOf, visibleItems } = useAnalyticsAccess();
  const store = useAnalyticsStore();
  const [q, setQ] = useState('');
  const [chip, setChip] = useState<string>('all');
  const [type, setType] = useState<TypeFilter>('all');

  const reports = useMemo(
    () => catalogueOf(visibleItems, levelOf),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleItems.map((i) => i.id).join()],
  );
  const schedulingOn = levelOf(ITEM_BY_ID['lib-scheduled']) !== 'none';
  const scheduleTypes = useScheduleTypes(schedulingOn);
  const nameOf = (item: AnalyticsItem) => (isAgent && item.ownLabel) || item.label;

  const needle = q.trim().toLowerCase();
  const matchesText = (item: AnalyticsItem) => {
    if (!needle) return true;
    const d = LIBRARY_DETAILS[item.id] || {};
    const product = PRODUCTS.find((p) => p.key === item.product);
    return [nameOf(item), item.label, item.desc, d.measures, ...(d.includes || []), product?.label, product?.tag, item.sub]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(needle);
  };
  const base = reports.filter(matchesText).filter((item) => type === 'all' || kindOf(item).key === type);
  const list = base.filter((item) =>
    chip === 'all' ? true : chip === FAV ? store.favourites.includes(item.path) : chip === 'people' ? !item.product : item.product === chip,
  );

  const products = PRODUCTS.filter((p) => reports.some((r) => r.product === p.key));
  /* Report pages outside the products (People) come first, as in the menu. */
  const PEOPLE = 'people';
  const loose = list.filter((i) => !i.product);
  const recent = store.recent
    .map((key) => libraryItemFor(key))
    .filter((item): item is AnalyticsItem => Boolean(item) && levelOf(item as AnalyticsItem) !== 'none');

  const groups =
    chip === FAV
      ? [{ key: FAV, label: 'Favourites', items: list }].filter((g) => g.items.length)
      : [
          ...(chip === 'all' || chip === PEOPLE ? [{ key: PEOPLE, label: 'People', items: loose }] : []),
          ...products.map((p) => ({ key: p.key as string, label: p.label, items: list.filter((i) => i.product === p.key) })),
        ].filter((g) => g.items.length);

  return (
    <>
      {recent.length ? (
        <div className="ab-lib-recent" role="group" aria-label="Recently used">
          <span className="ab-lib-recent-h">
            <Ic n="clock" size={13} />
            Recently used
          </span>
          {recent.map((item) => (
            <Link key={item.id} to={item.path} className="ab-chip ab-lib-rchip">
              <Ic n={item.icon} size={12} />
              {nameOf(item)}
            </Link>
          ))}
        </div>
      ) : null}
      <div className="ab-fbar">
        <div className="ab-fbar-box">
          <label className="ab-fld ab-lib-search">
            <span>
              <Ic n="search" size={13} />
            </span>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search reports, for example “missed”, “voicemail”, “service level”"
              aria-label="Search reports"
            />
          </label>
          <label className="ab-fld">
            <span>Type</span>
            <select value={type} onChange={(e) => setType(e.target.value as TypeFilter)} aria-label="Report type">
              <option value="all">All types</option>
              <option value="live">Live: right now</option>
              <option value="hist">History: over a date range</option>
              <option value="rec">Records: one row each</option>
            </select>
          </label>
        </div>
      </div>
      <div className="ab-chips" role="group" aria-label="Show reports">
        <button type="button" className="ab-chip" aria-pressed={chip === 'all'} onClick={() => setChip('all')}>
          All <span className="ab-chip-n">{base.length}</span>
        </button>
        <button type="button" className="ab-chip" aria-pressed={chip === FAV} onClick={() => setChip(FAV)}>
          ★ Favourites <span className="ab-chip-n">{base.filter((i) => store.favourites.includes(i.path)).length}</span>
        </button>
        {base.some((i) => !i.product) ? (
          <button type="button" className="ab-chip" aria-pressed={chip === 'people'} onClick={() => setChip('people')}>
            People <span className="ab-chip-n">{base.filter((i) => !i.product).length}</span>
          </button>
        ) : null}
        {products.map((p) => (
          <button key={p.key} type="button" className="ab-chip" aria-pressed={chip === p.key} onClick={() => setChip(p.key)}>
            {p.label} <span className="ab-chip-n">{base.filter((i) => i.product === p.key).length}</span>
          </button>
        ))}
      </div>
      {groups.length ? (
        groups.map((g) => (
          <section key={g.key} className="ab-lib-grp" aria-label={g.label}>
            <h2 className="ab-lib-gh">
              {g.label} <span>{g.items.length}</span>
            </h2>
            <div className="ab-lib">
              {g.items.map((item) => (
                <ReportCard key={item.id} item={item} name={nameOf(item)} scheduleTypes={scheduleTypes} canSchedule={isAdmin} />
              ))}
            </div>
          </section>
        ))
      ) : (
        <div className="ab-panel ab-lib-empty">
          {chip === FAV && !needle
            ? 'No favourites yet. Star a report here, or choose Favourite at the top of a report page.'
            : 'No reports match. Try another word, or clear the filters.'}
        </div>
      )}
      {!isAgent && UNAVAILABLE_REPORTS.length ? (
        <details className="ab-lib-na">
          <summary>
            Not available yet <span>{UNAVAILABLE_REPORTS.length}</span>
          </summary>
          <p className="ab-muted ab-small">Reports the old catalogue listed that 695 cannot show yet: the data is missing, the report has not been built, or it has moved (the line says where). They are not offered to open, so nothing shows invented figures.</p>
          <ul>
            {UNAVAILABLE_REPORTS.map((r) => (
              <li key={r.id}>
                <b>{r.title}</b> {r.unavailableReason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
};

/* Columns the report's file holds, read from its builder with no data. */
const columnsOf = (id: string): string[] => {
  const def = classicDef(id);
  try {
    return def?.build ? def.build({ rows: [], agentStatsRows: [], agentDayRows: [], users: [], isSampled: false } as any)?.head || [] : [];
  } catch {
    return [];
  }
};

const TableReport = ({ id }: { id: string }) => {
  const { levelOf } = useAnalyticsAccess();
  const range = useAnalyticsRange('7d');
  const item = CLASSIC_ITEMS.find((i) => i.id === `classic-${id}`);
  const def = classicDef(id);
  if (!item || !def) {
    return (
      <div className="ab-page">
        <PageHead title={def?.title || 'Report'} back={{ to: LIBRARY_PATH, label: 'All reports' }} />
        <EmptyState title={def ? 'This report has no data source yet' : 'There is no report by that name'} icon="alert">
          {def?.unavailableReason || 'The link may be old. Every report you can open is listed under All reports.'}
        </EmptyState>
      </div>
    );
  }
  if (levelOf(item) === 'none') {
    return (
      <div className="ab-page">
        <PageHead title={item.label} back={{ to: LIBRARY_PATH, label: 'All reports' }} />
        <EmptyState title="Not available for your role" icon="shield">
          This report counts calls across the people you look after. Your own figures are on your own pages.
        </EmptyState>
      </div>
    );
  }
  const columns = columnsOf(id);
  return (
    <div className="ab-page">
      <PageHead
        saveView
        title={item.label}
        sub={def.description}
        back={{ to: LIBRARY_PATH, label: 'All reports' }}
        actions={<StarButton itemKey={item.path} name={item.label} withText />}
      />
      <FilterBar interval={false} defaultRange="7d" />
      {columns.length ? (
        <p className="ab-lib-cols">
          <span>Columns</span> {columns.join(' · ')}
        </p>
      ) : null}
      <ReportsTab selectedRange={{ from: range.value.from, to: range.value.to }} reportId={id} />
    </div>
  );
};

const LibAllPage = () => {
  const { visibleItems, levelOf } = useAnalyticsAccess();
  const [params] = useSearchParams();
  const report = params.get('report');
  if (report && CLASSIC_ALIASES[report]) {
    /* The page that took this report over, with the date range kept. */
    const [path, own = ''] = CLASSIC_ALIASES[report].split('?');
    const q = new URLSearchParams(own);
    params.forEach((value, key) => {
      if (!['report', 'tab'].includes(key) && !q.has(key)) q.set(key, value);
    });
    const s = q.toString();
    return <Navigate to={s ? `${path}?${s}` : path} replace />;
  }
  if (report) return <TableReport id={report} />;
  const count = catalogueOf(visibleItems, levelOf).length;
  return (
    <div className="ab-page">
      <PageHead
        title="All reports"
        sub={`Every report you can open: ${count} reports, the report pages and the table reports, with what each one measures. Star the ones you use.`}
      />
      <Catalogue />
    </div>
  );
};

export default LibAllPage;
