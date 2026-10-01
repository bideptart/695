import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { getUserList } from '@/services/api';
import useDebounce from '@/hooks/use-debounce';
import { useVideoAccess, videoTierFromRole, VIDEO_TIER_LABEL } from '@/lib/video-access';
import { roleDisplayName } from '@/pages/admin-settings/roles/role-names';
import {
  AccessDenied,
  ErrorBox,
  KpiCard,
  KpiGrid,
  PageTable,
  RoleTag,
  VideoPage,
} from './components';
import { initialsOf } from './meeting-data';

const PAGE_LIMIT = 25;

interface PersonRow {
  key: string;
  name: string;
  roleRaw: string;
  roleLabel: string;
  extension: string;
  email: string;
  location: string;
}

const toPerson = (person: any, index: number): PersonRow => {
  const name =
    `${person?.first_name || ''} ${person?.last_name || ''}`.trim() ||
    String(person?.name || person?.email || 'Unknown');
  const roleRaw = String(
    person?.custom_role_data?.name || person?.role_data?.name || person?.role || '',
  );
  return {
    key: String(person?.uuid || person?.user_uuid || person?.extension || person?.email || index),
    name,
    roleRaw: String(person?.role || roleRaw),
    roleLabel: roleRaw ? roleDisplayName(roleRaw) : '—',
    extension: String(person?.extension || ''),
    email: String(person?.email || ''),
    location: String(person?.site?.name || ''),
  };
};

const VideoDirectoryPage = () => {
  const { can, scopeLabel } = useVideoAccess();
  const allowed = can('directory.view');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebounce(search.trim(), 400);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const { data, isPending, isError, isFetching, isRefetching, refetch } = useQuery({
    queryKey: ['vmxDirectory', debouncedSearch, page, PAGE_LIMIT],
    queryFn: () =>
      getUserList({ page, limit: PAGE_LIMIT, search: debouncedSearch || undefined }),
    select: (response: any) => response?.data?.data?.result,
    placeholderData: keepPreviousData,
    enabled: allowed,
  });

  const people = useMemo<PersonRow[]>(
    () => (Array.isArray(data?.rows) ? data.rows.map(toPerson) : []),
    [data],
  );
  const hasLocation = people.some((person) => person.location);
  const totalPages = Math.max(1, Number(data?.totalPages) || 1);
  const reportedTotal = Number(data?.total ?? data?.totalItems);
  const total = Number.isFinite(reportedTotal)
    ? reportedTotal
    : totalPages > 1
      ? null
      : people.length;

  if (!allowed) return <AccessDenied pageKey="directory" />;

  const heads = ['Name', 'Role', 'Extension', ...(hasLocation ? ['Location'] : []), 'Email'];

  return (
    <VideoPage title="Directory" description={`People in your scope: ${scopeLabel}`}>
      <KpiGrid>
        <KpiCard
          label="People"
          value={total === null ? `${people.length}+` : total}
          sub={debouncedSearch ? `Matching “${debouncedSearch}”` : scopeLabel}
          loading={isPending}
        />
      </KpiGrid>

      <div className="list-toolbar">
        <label className="search-box">
          <Search size={14} aria-hidden="true" />
          <span className="sr-only">Search people</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search people..."
          />
          {search ? (
            <button
              type="button"
              className="search-clear-btn"
              aria-label="Clear search"
              onClick={() => setSearch('')}
            >
              <X size={11} />
            </button>
          ) : null}
        </label>
      </div>

      {isError ? (
        <ErrorBox text="Unable to load people." onRetry={() => refetch()} retrying={isRefetching} />
      ) : (
        <>
          <PageTable
            heads={heads}
            caption="People"
            isEmpty={!isPending && people.length === 0}
            empty={debouncedSearch ? 'No people match your search.' : 'No people in your scope.'}
          >
            {isPending ? (
              <tr>
                <td colSpan={heads.length} className="td-empty">
                  Loading people...
                </td>
              </tr>
            ) : (
              people.map((person) => {
                const tier = videoTierFromRole(person.roleRaw);
                return (
                  <tr key={person.key}>
                    <td>
                      <div className="rec-name-cell">
                        <span className="vmx-avatar" aria-hidden="true">
                          {initialsOf(person.name)}
                        </span>
                        {person.name}
                      </div>
                    </td>
                    <td>
                      {person.roleLabel === '—' ? (
                        '—'
                      ) : (
                        <span title={`Video role: ${VIDEO_TIER_LABEL[tier]}`}>
                          <RoleTag tier={tier} label={person.roleLabel} />
                        </span>
                      )}
                    </td>
                    <td className="num">{person.extension || '—'}</td>
                    {hasLocation ? <td>{person.location || '—'}</td> : null}
                    <td>
                      {person.email ? <a href={`mailto:${person.email}`}>{person.email}</a> : '—'}
                    </td>
                  </tr>
                );
              })
            )}
          </PageTable>

          {totalPages > 1 ? (
            <nav className="vmx-pager" aria-label="Directory pages">
              <span aria-live="polite">
                Page {page} of {totalPages}
              </span>
              <div className="vmx-pager-btns">
                <button
                  type="button"
                  className="vmx-btn vmx-btn-outline vmx-btn-sm"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={page <= 1 || isFetching}
                >
                  <ChevronLeft size={14} aria-hidden="true" /> Previous
                </button>
                <button
                  type="button"
                  className="vmx-btn vmx-btn-outline vmx-btn-sm"
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                  disabled={page >= totalPages || isFetching}
                >
                  Next <ChevronRight size={14} aria-hidden="true" />
                </button>
              </div>
            </nav>
          ) : null}
        </>
      )}
    </VideoPage>
  );
};

export default VideoDirectoryPage;
