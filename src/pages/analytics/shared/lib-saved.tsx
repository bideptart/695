import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { handleAlert } from '@/lib/utils';
import { itemForPath } from '../nav';
import { RANGE_TYPES } from '../kit/range';
import { EmptyState, PageHead, Panel } from '../kit/ui';
import { useAnalyticsStore, type SavedView } from './analytics-store';
import { useExportRows } from '../kit/head-actions';

/**
 * My saved views: reports saved with the filters they were showing. A view is
 * only a name, a page and its address query, so opening one is just following
 * the link and the page reads its own filters back from it.
 */

const QUERY_WORDS: Record<string, string> = {
  tab: 'Tab',
  interval: 'Interval',
  queue: 'Queue',
  person: 'Person',
  rec: 'With recordings',
};

/** The filters in a saved query, in words. Nothing is guessed: unknown keys are shown as they are. */
export const describeQuery = (query: string): string => {
  const p = new URLSearchParams(query);
  const parts: string[] = [];
  const range = p.get('range');
  if (range === 'custom') parts.push(`${p.get('from') || '?'} to ${p.get('to') || '?'}`);
  else if (range) parts.push(RANGE_TYPES[range] || range);
  p.forEach((value, key) => {
    if (['range', 'from', 'to'].includes(key)) return;
    if (key === 'compare') {
      if (value === '0') parts.push('No comparison');
      return;
    }
    if (key === 'queue' || key === 'person') parts.push(`${QUERY_WORDS[key]} chosen`);
    else parts.push(`${QUERY_WORDS[key] || key}: ${value}`);
  });
  return parts.join(' · ') || 'Default filters';
};

const LibSavedPage = () => {
  const store = useAnalyticsStore();
  const [busyId, setBusyId] = useState<string | null>(null);

  const remove = async (view: SavedView) => {
    if (!window.confirm(`Delete the saved view “${view.name}”?`)) return;
    setBusyId(view.id);
    try {
      await store.removeView(view.id);
      handleAlert({ text: 'Saved view deleted.', type: 'success' });
    } catch (error: any) {
      handleAlert({ text: error?.message || 'The saved view could not be deleted.', type: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const views = [...store.savedViews].sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  useExportRows(
    'my-saved-views',
    ['Name', 'Report', 'Filters', 'Saved', 'Link'],
    store.loading
      ? null
      : views.map((v) => [
          v.name,
          itemForPath(v.path)?.label || v.path,
          describeQuery(v.query),
          v.savedAt ? String(v.savedAt).slice(0, 10) : '',
          `${window.location.origin}${v.query ? `${v.path}?${v.query}` : v.path}`,
        ]),
  );

  return (
    <div className="ab-page">
      <PageHead title="My saved views" sub="Reports saved with the filters they were showing. Only you see them." />
      {store.loading ? (
        <p className="ab-muted">Loading your saved views</p>
      ) : !views.length ? (
        <EmptyState title="No saved views yet" icon="star">
          Open a report, set its filters, then choose Save view at the top of the page.
        </EmptyState>
      ) : (
        <Panel title="Saved views" right={<span className="ab-muted ab-small">{views.length}</span>} flush>
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Report</th>
                  <th>Filters</th>
                  <th>Saved</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {views.map((v) => {
                  const item = itemForPath(v.path);
                  const to = v.query ? `${v.path}?${v.query}` : v.path;
                  return (
                    <tr key={v.id}>
                      <td><b>{v.name}</b></td>
                      <td>{item?.label || v.path}</td>
                      <td className="ab-muted">{describeQuery(v.query)}</td>
                      <td className="ab-muted ab-small">
                        {v.savedAt ? new Date(v.savedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : ''}
                      </td>
                      <td className="n">
                        <Link to={to} className="ab-btn sm">Open</Link>{' '}
                        <button type="button" className="ab-btn ghost sm" aria-label={`Delete ${v.name}`} disabled={busyId === v.id} onClick={() => remove(v)}>
                          <Ic n="trash" size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
};

export default LibSavedPage;
