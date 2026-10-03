import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getDepartmentList } from '@/services/api';
import CustomAvatar from '@/components/custom/custom-avatar';
import { Ic } from '@/components/mcm/icons';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { useCompanyFeatures } from '@/hooks/rbac';
import NewDepartment from '@/pages/admin-settings/phone-systems/departments/new-department';
import { DirectoryPage, EmptyRow, SearchChip } from './page-shell';
import { DEFAULT_PAGE_SIZE, DirectoryPager, pageSlice } from './pager';

/**
 * Directory ▸ Groups — the departments people belong to.
 *
 * The console's Groups view; the platform calls the same records Departments.
 * Reads the existing `getDepartmentList`, so the data and permissions are
 * unchanged — only the presentation is the console's.
 */

const parseMembers = (members: unknown): any[] => {
  try {
    const parsed = typeof members === 'string' ? JSON.parse((members as string) || '[]') : members;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const managerName = (manager: unknown) => {
  try {
    const parsed = typeof manager === 'string' ? JSON.parse((manager as string) || '{}') : manager;
    const value = parsed as any;
    const name = `${value?.first_name || ''} ${value?.last_name || ''}`.trim();
    return name || value?.name || '';
  } catch {
    return '';
  }
};

const Groups = () => {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);

  /* Same gate the Department page puts on New Department. */
  const { features } = useCompanyFeatures();
  const phoneSystem = features?.plan_features?.phone_system_action;
  const canCreateGroup = Boolean(phoneSystem?.access?.DEPARTMENT && phoneSystem?.action?.add);

  /* One page of groups at a time, like the contacts table beside it. */
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const { data: rows = [], isPending, refetch, isFetching } = useQuery({
    /* The platform's department writes invalidate ['getDepartmentList']; keying
       this list anything else meant a newly created group never appeared. */
    queryKey: ['getDepartmentList', 'directoryGroups'],
    queryFn: () => getDepartmentList({ page: 1, limit: 200 }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
  });

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row: any) =>
      [row?.name, row?.extension, managerName(row?.manager)]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle)),
    );
  }, [rows, search]);

  return (
    <DirectoryPage
      title="Groups"
      description="Teams that answer calls together, each with an extension and a manager."
      actions={
        canCreateGroup ? (
          <button type="button" className="btn primary" onClick={() => setCreating(true)}>
            <Ic n="plus" />
            New group
          </button>
        ) : null
      }
      pager={
        <DirectoryPager
          total={visible.length}
          page={page}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={setPageSize}
          onRefresh={refetch}
          isRefreshing={isFetching}
          noun="group"
        />
      }
      filters={
        <>
          <SearchChip value={search} onChange={setSearch} placeholder="Search groups" />
          <span className="mcm-stat is-live" style={{ marginLeft: 'auto' }}>
            <span className="num">{rows.length}</span> groups
          </span>
        </>
      }
    >
      <table>
        <thead>
          <tr>
            <th>Group</th>
            <th>Manager</th>
            <th>People</th>
            <th>Extension</th>
            <th>Open</th>
          </tr>
        </thead>
        <tbody>
          {isPending ? (
            <EmptyRow span={5} message="Loading groups…" />
          ) : visible.length ? (
            pageSlice(visible, page, pageSize).map((row: any) => {
              const members = parseMembers(row?.members);
              const manager = managerName(row?.manager);
              return (
                <tr key={row?.uuid}>
                  <td>
                    <span className="flex items-center gap-2.5">
                      <CustomAvatar name={row?.name || 'Group'} size="30" />
                      <span style={{ fontWeight: 700 }}>{row?.name || '—'}</span>
                    </span>
                  </td>
                  <td>{manager || <span style={{ color: 'var(--ink-4)' }}>—</span>}</td>
                  <td>
                    <span className="tag acc num">{members.length}</span>
                  </td>
                  <td className="num">{row?.extension || '—'}</td>
                  <td>
                    <button
                      type="button"
                      className="mini"
                      onClick={() => navigate(`/department/organization/${row?.uuid}`)}
                    >
                      <Ic n="chev" size={12} />
                      Open
                    </button>
                  </td>
                </tr>
              );
            })
          ) : (
            <EmptyRow
              span={5}
              message={rows.length ? 'No groups match that search.' : 'No groups yet.'}
            />
          )}
        </tbody>
      </table>

      {/* The platform's own department form, opened in place. `rowData` empty
          means create rather than edit. */}
      {creating && (
        <Dialog open={creating} onOpenChange={(open) => !open && setCreating(false)}>
          <DialogContent
            showCloseButton={false}
            overlayClassName="bg-slate-950/30 backdrop-blur-[1px]"
            className="flex max-h-[min(88vh,860px)] w-[min(920px,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-0 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.35)]"
          >
            <div className="flex items-start gap-3 border-b border-gray-100 px-6 pt-5 pb-4">
              <span
                aria-hidden="true"
                className="flex size-10 flex-none items-center justify-center rounded-xl bg-primary/10 text-primary"
              >
                <Ic n="users" size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-[17px] leading-tight font-semibold text-gray-900">
                  Create a group
                </DialogTitle>
                {/* The old blurb ran four lines and said "department" - a word
                    this product retired. One line, in the word we use. */}
                <DialogDescription className="mt-1 text-[13px] text-gray-500">
                  A team that answers together on one extension, with its own ring order and
                  greeting.
                </DialogDescription>
              </div>
              <button
                type="button"
                onClick={() => setCreating(false)}
                aria-label="Close"
                className="-mt-1 -mr-1.5 flex size-9 flex-none items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
              >
                <Ic n="x" size={14} />
              </button>
            </div>
            {/* The form scrolls its own panel and keeps its tab strip fixed -
                it was built for a bounded box. Letting this wrapper scroll
                instead dragged the strip up under the window's edge and sliced
                the labels in half. */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 pt-2 pb-4">
              <NewDepartment rowData={{}} setDrawerState={setCreating} />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </DirectoryPage>
  );
};

export default Groups;
