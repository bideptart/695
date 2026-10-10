import { useEffect, useMemo, useState, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { ArrowDownWideNarrow, Check, ChevronDown, Filter, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { hostNameOf, matchesSearch } from './meeting-utils';

export interface SortOption<K extends string> {
  key: K;
  label: string;
  compare: (a: any, b: any) => number;
}

export interface HubFilter {
  host: string;
}
const EMPTY_FILTER: HubFilter = { host: '' };

/**
 * Search / Filter / Sort state for a loaded list. Filtering is client-side
 * over the rows already fetched (the list API has no search or filter params).
 */
export const useListControls = <K extends string>(
  rows: any[],
  sorts: SortOption<K>[],
  deepSearch = false,
) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<HubFilter>(EMPTY_FILTER);
  const [sort, setSort] = useState<K>(sorts[0].key);

  const hosts = useMemo(
    () => Array.from(new Set(rows.map((m) => hostNameOf(m)).filter(Boolean))).sort(),
    [rows],
  );

  const visible = useMemo(() => {
    const cmp = sorts.find((s) => s.key === sort)?.compare;
    const out = rows.filter(
      (m) => matchesSearch(m, search, deepSearch) && (!filter.host || hostNameOf(m) === filter.host),
    );
    return cmp ? [...out].sort(cmp) : out;
  }, [rows, search, filter, sort, sorts, deepSearch]);

  const active = (filter.host ? 1 : 0) as number;
  return { search, setSearch, filter, setFilter, sort, setSort, hosts, visible, activeFilters: active };
};

const ListToolbar = <K extends string>({
  controls,
  sorts,
  placeholder = 'Search meetings...',
  canFilter,
  clearable = false,
  children,
}: {
  controls: ReturnType<typeof useListControls<K>>;
  sorts: SortOption<K>[];
  placeholder?: string;
  canFilter: boolean;
  clearable?: boolean;
  children?: ReactNode;
}) => {
  const { search, setSearch, filter, setFilter, sort, setSort, hosts, activeFilters } = controls;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<HubFilter>(filter);
  useEffect(() => {
    if (open) setDraft(filter);
  }, [open]);

  return (
    <>
      <div className="vmx-list-toolbar">
        <div className="vmx-search-box">
          <Search size={14} aria-hidden="true" />
          <input
            type="text"
            value={search}
            placeholder={placeholder}
            aria-label={placeholder.replace(/\.+$/, '')}
            onChange={(e) => setSearch(e.target.value)}
          />
          {clearable && search && (
            <button type="button" className="vmx-search-clear" aria-label="Clear search" onClick={() => setSearch('')}>
              <X size={12} aria-hidden="true" />
            </button>
          )}
        </div>

        {canFilter && (
          <Popover.Root open={open} onOpenChange={setOpen}>
            <Popover.Trigger asChild>
              <button type="button" className="vmx-btn vmx-btn-toolbar">
                <Filter size={14} aria-hidden="true" />
                <span>{activeFilters ? `Filter (${activeFilters})` : 'Filter'}</span>
                <ChevronDown size={14} className="vmx-chevron" aria-hidden="true" />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content className="vmx vmx-popover is-filter" align="start" sideOffset={6} collisionPadding={12}>
                <div className="vmx-popover-title">Filter Meetings</div>
                <div className="vmx-popover-group">
                  <label htmlFor="vmx-filter-host">Host</label>
                  <select
                    id="vmx-filter-host"
                    value={draft.host}
                    onChange={(e) => setDraft({ ...draft, host: e.target.value })}
                  >
                    <option value="">All Hosts</option>
                    {hosts.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="vmx-popover-actions">
                  <button
                    type="button"
                    className="vmx-btn vmx-btn-ghost vmx-btn-sm"
                    onClick={() => {
                      setFilter(EMPTY_FILTER);
                      setOpen(false);
                    }}
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    className="vmx-btn vmx-btn-primary vmx-btn-sm"
                    onClick={() => {
                      setFilter(draft);
                      setOpen(false);
                    }}
                  >
                    Apply
                  </button>
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}

        <Menu.Root modal={false}>
          <Menu.Trigger asChild>
            <button type="button" className="vmx-btn vmx-btn-toolbar">
              <ArrowDownWideNarrow size={14} aria-hidden="true" />
              Sort
              <ChevronDown size={14} className="vmx-chevron" aria-hidden="true" />
            </button>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content className="vmx vmx-popover" align="start" sideOffset={6} collisionPadding={12}>
              <Menu.RadioGroup value={sort} onValueChange={(v) => setSort(v as K)}>
                {sorts.map((s) => (
                  <Menu.RadioItem key={s.key} value={s.key} className={cn('vmx-popover-option')}>
                    <span>{s.label}</span>
                    <Menu.ItemIndicator>
                      <Check size={14} aria-hidden="true" />
                    </Menu.ItemIndicator>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>

        {children && <div className="vmx-toolbar-end">{children}</div>}
      </div>

      {filter.host && (
        <div className="vmx-filter-chips">
          <span className="vmx-filter-chip">
            Host: {filter.host}
            <button type="button" aria-label="Remove host filter" onClick={() => setFilter({ ...filter, host: '' })}>
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        </div>
      )}
    </>
  );
};

export default ListToolbar;

/* ---------- shared sort definitions ---------- */
const startOf = (m: any) => new Date(m?.startUtc || m?.startTimeLocal || 0).getTime() || 0;
const createdOf = (m: any) =>
  new Date(m?.createdAt || m?.created_at || m?.createdOn || 0).getTime() || startOf(m);
const nameOf = (m: any) => String(m?.name || '').toLowerCase();
const peopleOf = (m: any) => (Array.isArray(m?.members) ? m.members.length : 0);

export const UPCOMING_SORTS: SortOption<'soonest' | 'latest' | 'recent'>[] = [
  { key: 'soonest', label: 'Soonest First', compare: (a, b) => startOf(a) - startOf(b) },
  { key: 'latest', label: 'Latest First', compare: (a, b) => startOf(b) - startOf(a) },
  { key: 'recent', label: 'Recently Created', compare: (a, b) => createdOf(b) - createdOf(a) },
];

export const ONGOING_SORTS: SortOption<'time-asc' | 'time-desc' | 'name-asc' | 'name-desc' | 'participants'>[] = [
  { key: 'time-asc', label: 'Meeting time — Earliest', compare: (a, b) => startOf(a) - startOf(b) },
  { key: 'time-desc', label: 'Meeting time — Latest', compare: (a, b) => startOf(b) - startOf(a) },
  { key: 'name-asc', label: 'Meeting name A–Z', compare: (a, b) => nameOf(a).localeCompare(nameOf(b)) },
  { key: 'name-desc', label: 'Meeting name Z–A', compare: (a, b) => nameOf(b).localeCompare(nameOf(a)) },
  { key: 'participants', label: 'Participant count', compare: (a, b) => peopleOf(b) - peopleOf(a) },
];
