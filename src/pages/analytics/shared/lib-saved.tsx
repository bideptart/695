import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { handleAlert } from '@/lib/utils';
import { useAnalyticsAccess } from '../access';
import { itemForPath } from '../nav';
import { RANGE_TYPES } from '../kit/range';
import { STATE_LABEL, type StateKey } from '../phone/presence-model';
import { EmptyState, PageHead, Panel } from '../kit/ui';
import { newId, useAnalyticsStore, type SavedView } from './analytics-store';
import { useExportRows } from '../kit/head-actions';
import { libraryLabelFor } from './library-catalogue';
import './library.css';

/**
 * My saved views: reports saved with the filters they were showing.
 *
 * A view is a name, a page and its address query, kept on the person's own
 * account (users.settings.analytics.savedViews), so only they see it and
 * opening one is following the link: the page reads its filters back from the
 * address. A view can also be a report page's default - the page then opens
 * with it whenever it is opened without filters of its own (the menu link).
 */

const QUERY_WORDS: Record<string, string> = {
  tab: 'Tab',
  interval: 'Interval',
  queue: 'Queue',
  person: 'Person',
  rec: 'With recordings',
  section: 'Section',
  kind: 'Calls',
  q: 'Search',
  office: 'Office',
  status: 'Status',
  group: 'Group',
  sort: 'Sort',
};

const INTERVAL_WORDS: Record<string, string> = { hour: 'By hour', day: 'By day' };

/* All calls' chip (?kind=) and the People list's filters (?q, office, status,
   group, sort), so a saved view or an export says what it holds. */
const KIND_WORDS: Record<string, string> = { in: 'Incoming', out: 'Outgoing', internal: 'Internal', missed: 'Missed', voicemail: 'Voicemail' };
const SORT_WORDS: Record<string, string> = { status: 'Status', name: 'Name', calls: 'Calls', missed: 'Missed', occ: 'Occupancy', adh: 'Adherence' };
const sortWords = (value: string) => {
  const [k, dir] = value.split('-');
  return `Sorted by ${SORT_WORDS[k] || tidy(k)}${dir === 'desc' ? ', reversed' : ''}`;
};

const tidy = (value: string) => value.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** The filters in a saved query, in words. Nothing is guessed: unknown keys are shown as they are. */
export const describeQuery = (query: string): string => {
  const p = new URLSearchParams(query);
  const parts: string[] = [];
  const range = p.get('range');
  if (range === 'custom') parts.push(`${p.get('from') || '?'} to ${p.get('to') || '?'}`);
  else if (range) parts.push(RANGE_TYPES[range] || range);
  p.forEach((value, key) => {
    if (['range', 'from', 'to', 'report'].includes(key)) return;
    if (key === 'compare') {
      if (value === '0') parts.push('No comparison');
      return;
    }
    if (key === 'interval') parts.push(INTERVAL_WORDS[value] || `Interval: ${value}`);
    else if (key === 'tab') parts.push(`Tab: ${tidy(value)}`);
    else if (key === 'queue' || key === 'person') parts.push(`${QUERY_WORDS[key]} chosen`);
    else if (key === 'kind') parts.push(`Calls: ${KIND_WORDS[value] || tidy(value)}`);
    else if (key === 'q') parts.push(`Search: ${value}`);
    else if (key === 'office' || key === 'group') parts.push(`${QUERY_WORDS[key]} chosen`);
    else if (key === 'status') parts.push(`Status: ${STATE_LABEL[value as StateKey] || tidy(value)}`);
    else if (key === 'sort') parts.push(sortWords(value));
    else parts.push(`${QUERY_WORDS[key] || key}: ${value}`);
  });
  return parts.join(' · ') || 'Default filters';
};

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

/* A default only makes sense for a report page itself, not a page inside one. */
const canBeDefault = (view: SavedView) => {
  const item = itemForPath(view.path);
  return Boolean(item?.product && item.path === view.path && view.query);
};

type RowMode = { id: string; mode: 'rename' | 'delete' } | null;

const LibSavedPage = () => {
  const store = useAnalyticsStore();
  const { isAgent } = useAnalyticsAccess();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [row, setRow] = useState<RowMode>(null);
  const [draft, setDraft] = useState('');

  const views = [...store.savedViews].sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  const reportOf = (v: SavedView) => libraryLabelFor(v.path, v.query ? `?${v.query}` : '', isAgent);
  const linkOf = (v: SavedView) => (v.query ? `${v.path}?${v.query}` : v.path);
  const isDefault = (v: SavedView) => store.defaultViews[v.path] === v.id;

  useExportRows(
    'my-saved-views',
    ['Name', 'Report', 'Filters', 'Saved', 'Link'],
    store.loading
      ? null
      : views.map((v) => [v.name, reportOf(v), describeQuery(v.query), v.savedAt ? String(v.savedAt).slice(0, 10) : '', `${window.location.origin}${linkOf(v)}`]),
  );

  const act = async (id: string, work: () => Promise<void>, done: string, failed: string) => {
    setBusyId(id);
    try {
      await work();
      handleAlert({ text: done, type: 'success' });
      setRow(null);
    } catch (error: any) {
      handleAlert({ text: error?.message || failed, type: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const rename = (v: SavedView) => {
    const name = draft.trim().slice(0, 60);
    if (!name || name === v.name) {
      setRow(null);
      return;
    }
    act(v.id, () => store.renameView(v.id, name), 'Saved view renamed.', 'The saved view could not be renamed.');
  };

  const duplicate = (v: SavedView) =>
    act(
      v.id,
      () => store.addView({ ...v, id: newId('view'), name: `${v.name} (copy)`.slice(0, 60), savedAt: new Date().toISOString() }),
      'Saved view copied.',
      'The saved view could not be copied.',
    );

  const toggleDefault = (v: SavedView) =>
    act(
      v.id,
      () => store.setDefaultView(v.path, isDefault(v) ? null : v.id),
      isDefault(v) ? `${reportOf(v)} opens with its own filters again.` : `${reportOf(v)} now opens with “${v.name}”.`,
      'The default could not be changed.',
    );

  return (
    <div className="ab-page">
      <PageHead title="My saved views" sub="Reports saved with the filters they were showing. They are kept on your account and only you see them." />
      {store.loading ? (
        <p className="ab-muted">Loading your saved views</p>
      ) : !views.length ? (
        <EmptyState title="No saved views yet" icon="star">
          Open a report, set its date range, tab and filters, then choose <b>Save view</b> at the top of the page and give it a name. It appears
          here, ready to open with the same filters. A view can also be made the report’s default, so the report opens that way from the menu.
        </EmptyState>
      ) : (
        <>
          <div className="ab-lib-note">
            <Ic n="star" size={13} />
            <span>
              <b>Default</b> makes a report open with that view whenever you open it from the menu or the search. A link that carries its own filters
              still opens exactly as it was copied. Relative ranges such as “Last 7 Days” are counted from the day you open the view.
            </span>
          </div>
          <Panel title="Saved views" right={<span className="ab-muted ab-small">{views.length}</span>} flush>
            <div className="ab-tw">
              <table className="ab-table ab-lib-tbl">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Report</th>
                    <th>Filters</th>
                    <th>Saved</th>
                    <th className="n">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {views.map((v) => {
                    const mode = row?.id === v.id ? row.mode : null;
                    const busy = busyId === v.id;
                    return (
                      <tr key={v.id} data-testid="saved-view" className={mode === 'delete' ? 'confirming' : undefined}>
                        <td className="wrap">
                          {mode === 'rename' ? (
                            <span className="ab-rename">
                              <input
                                aria-label={`New name for ${v.name}`}
                                value={draft}
                                maxLength={60}
                                autoFocus
                                onChange={(e) => setDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') rename(v);
                                  if (e.key === 'Escape') setRow(null);
                                }}
                              />
                            </span>
                          ) : (
                            <>
                              <b>{v.name}</b> {isDefault(v) ? <span className="ab-tag acc">Default</span> : null}
                            </>
                          )}
                        </td>
                        <td className="wrap">{reportOf(v)}</td>
                        <td className="ab-muted wrap">{describeQuery(v.query)}</td>
                        <td className="ab-muted ab-small">{v.savedAt ? when(v.savedAt) : ''}</td>
                        <td className="n">
                          {mode === 'rename' ? (
                            <span className="ab-confirm">
                              <button type="button" className="ab-btn ghost sm" onClick={() => setRow(null)}>
                                Cancel
                              </button>
                              <button type="button" className="ab-btn pri sm" disabled={busy || !draft.trim()} onClick={() => rename(v)}>
                                Save name
                              </button>
                            </span>
                          ) : mode === 'delete' ? (
                            <span className="ab-confirm" role="alert">
                              <span>
                                Delete <b>{v.name}</b>?{isDefault(v) ? ' It is also this report’s default.' : ''}
                              </span>
                              <button type="button" className="ab-btn ghost sm" onClick={() => setRow(null)}>
                                Keep it
                              </button>
                              <button
                                type="button"
                                className="ab-btn danger sm"
                                disabled={busy}
                                onClick={() => act(v.id, () => store.removeView(v.id), 'Saved view deleted.', 'The saved view could not be deleted.')}
                              >
                                Delete
                              </button>
                            </span>
                          ) : (
                            <span className="ab-lib-row-acts">
                              <Link to={linkOf(v)} className="ab-btn pri sm">
                                Open
                              </Link>
                              <button
                                type="button"
                                className="ab-btn sm"
                                disabled={busy}
                                onClick={() => {
                                  setDraft(v.name);
                                  setRow({ id: v.id, mode: 'rename' });
                                }}
                              >
                                Rename
                              </button>
                              <button type="button" className="ab-btn sm" disabled={busy} onClick={() => duplicate(v)}>
                                Duplicate
                              </button>
                              {canBeDefault(v) ? (
                                <button
                                  type="button"
                                  className="ab-btn sm"
                                  aria-pressed={isDefault(v)}
                                  disabled={busy}
                                  title={isDefault(v) ? 'Stop opening this report with this view' : 'Open this report with this view from the menu'}
                                  onClick={() => toggleDefault(v)}
                                >
                                  {isDefault(v) ? 'Unset default' : 'Set as default'}
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="ab-btn ghost sm danger-t"
                                aria-label={`Delete ${v.name}`}
                                disabled={busy}
                                onClick={() => setRow({ id: v.id, mode: 'delete' })}
                              >
                                <Ic n="trash" size={13} />
                              </button>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
};

export default LibSavedPage;
