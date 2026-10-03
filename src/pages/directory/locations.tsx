import { lazy, Suspense, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ic } from '@/components/mcm/icons';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import AlertConfirm from '@/components/custom/alert-confirm';
/* Loaded only when somebody opens the form. Its address step imports the
   `country-state-city` dataset - 8.6MB of world cities, 2.4MB over the wire -
   and a static import here put that on the critical path of every Directory
   page: Contacts, People, Groups and Roles all paid seven seconds for a city
   list none of them show. */
const NewSiteSteps = lazy(() => import('@/pages/admin-settings/company/new-site-steps'));
import { siteDelete, siteList } from '@/services/api';
import { useCompanyFeatures } from '@/hooks/rbac';
import { handleAlert } from '@/lib/utils';
import { useDiscardConfirm } from '@/hooks/use-discard-confirm';
import { DirectoryDrawer, DirectoryPage, EmptyRow, FilterChip, SearchChip } from './page-shell';
import { DEFAULT_PAGE_SIZE, DirectoryPager, pageSlice } from './pager';
import { usePeopleRows } from './people-rows';

/**
 * Directory ▸ Locations — the organisation's sites.
 *
 * The platform calls these "sites" and already exposes full CRUD
 * (`/api/site/list`, `/api/site/upsert`, `/api/site/delete`) behind the
 * `account_setting.access.SITE` permissions. This is the same data the
 * Company Info screen manages and the same form, surfaced in Directory
 * where you look for people and places — nothing new server-side.
 */

type Site = {
  uuid?: string;
  site_id?: string;
  id?: string;
  name?: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  postal_code?: string;
  timezone?: string;
  is_default?: string;
};

const Locations = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [country, setCountry] = useState('All');
  const [open, setOpen] = useState<Site | null>(null);
  const [editing, setEditing] = useState<Site | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Site | null>(null);

  const { features } = useCompanyFeatures();
  const siteAccess = features?.plan_features?.account_setting?.access?.SITE?.action;
  const canView = Boolean(siteAccess?.view);
  const canAdd = Boolean(siteAccess?.add);
  const canEdit = Boolean(siteAccess?.edit);
  const canDelete = Boolean(siteAccess?.delete);

  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const { data: sites = [], isLoading, refetch, isFetching } = useQuery({
    queryKey: ['siteList'],
    queryFn: () => siteList({ page: 1, limit: 1000 }),
    enabled: canView,
    select: (data: any) => data?.data?.data?.result?.rows || [],
  });

  /* People already carry their site name, so the roster answers "who works
     here" without another request. */
  const { rows: people } = usePeopleRows();
  const headcount = useMemo(() => {
    const counts: Record<string, number> = {};
    people.forEach((person) => {
      if (person.location && person.location !== '—') {
        counts[person.location] = (counts[person.location] || 0) + 1;
      }
    });
    return counts;
  }, [people]);

  const { mutate: removeSite, isPending: isDeleting } = useMutation({
    mutationKey: ['siteDelete'],
    mutationFn: siteDelete,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['siteList'] });
      queryClient.invalidateQueries({ queryKey: ['useGetSite'] });
      handleAlert({ text: 'Location deleted successfully', type: 'success' });
      setDeleting(null);
    },
  });

  const countries = useMemo(() => {
    const found = new Set<string>();
    sites.forEach((site: Site) => site?.country && found.add(site.country));
    return ['All', ...Array.from(found).sort()];
  }, [sites]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return sites.filter((site: Site) => {
      if (country !== 'All' && site?.country !== country) return false;
      if (!needle) return true;
      return [site?.name, site?.city, site?.state, site?.country, site?.address]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
  }, [sites, search, country]);

  const closeForm = () => {
    setCreating(false);
    setEditing(null);
    queryClient.invalidateQueries({ queryKey: ['siteList'] });
    queryClient.invalidateQueries({ queryKey: ['useGetSite'] });
  };
  const [isSiteFormDirty, setIsSiteFormDirty] = useState(false);
  const { attemptClose: attemptCloseSiteForm, discardConfirmProps: siteDiscardConfirmProps } =
    useDiscardConfirm({
      isDirty: isSiteFormDirty,
      onClose: closeForm,
      headerText: 'Discard this location?',
      message: "What you've entered for this location hasn't been saved.",
    });

  if (!canView) {
    return (
      <DirectoryPage title="Locations" description="The sites your organisation operates from.">
        <table>
          <tbody>
            <EmptyRow span={1} message="You do not have permission to view locations." />
          </tbody>
        </table>
      </DirectoryPage>
    );
  }

  return (
    <>
      <DirectoryPage
        title="Locations"
        description="The sites your organisation operates from — address, timezone and people."
        actions={
          canAdd ? (
            <button type="button" className="btn primary" onClick={() => setCreating(true)}>
              <Ic n="plus" />
              New location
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
          noun="location"
        />
      }
        filters={
          <>
            <FilterChip label="Country" value={country} options={countries} onChange={setCountry} />
            <SearchChip value={search} onChange={setSearch} placeholder="Search locations" />
            <span className="mcm-stat is-live" style={{ marginLeft: 'auto' }}>
              {visible.length} of {sites.length}
            </span>
          </>
        }
      >
        <table>
          <thead>
            <tr>
              <th>Location</th>
              <th>Address</th>
              <th>City / State</th>
              <th>Country</th>
              <th>Timezone</th>
              <th>People</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <EmptyRow span={7} message="Loading locations…" />
            ) : visible.length ? (
              pageSlice<Site>(visible, page, pageSize).map((site) => (
                <tr key={site?.uuid || site?.site_id} onClick={() => setOpen(site)}>
                  <td>
                    <div className="list-row-name">
                      {site?.name || '—'}
                      {site?.is_default === '1' ? (
                        <span className="tag acc" style={{ marginLeft: 8 }}>
                          Default
                        </span>
                      ) : null}
                    </div>
                    <div className="list-row-sub">{site?.postal_code || '—'}</div>
                  </td>
                  <td>{site?.address || '—'}</td>
                  <td>{[site?.city, site?.state].filter(Boolean).join(', ') || '—'}</td>
                  <td>{site?.country || '—'}</td>
                  <td>
                    <span className="mono">{site?.timezone || '—'}</span>
                  </td>
                  <td>{headcount[site?.name || ''] || 0}</td>
                  <td onClick={(event) => event.stopPropagation()}>
                    <span className="flex items-center gap-1">
                      {canEdit ? (
                        <button
                          type="button"
                          className="mcm-rowact"
                          title={`Edit ${site?.name || 'location'}`}
                          aria-label={`Edit ${site?.name || 'location'}`}
                          onClick={() => setEditing(site)}
                        >
                          <Ic n="sliders" size={20} />
                        </button>
                      ) : null}
                      {/* The default site anchors numbers and users, so the
                          platform does not allow removing it. */}
                      {canDelete && site?.is_default !== '1' ? (
                        <button
                          type="button"
                          className="mcm-rowact is-danger"
                          title={`Delete ${site?.name || 'location'}`}
                          aria-label={`Delete ${site?.name || 'location'}`}
                          onClick={() => setDeleting(site)}
                        >
                          <Ic n="trash" size={20} />
                        </button>
                      ) : null}
                    </span>
                  </td>
                </tr>
              ))
            ) : (
              <EmptyRow
                span={7}
                message={sites.length ? 'No locations match those filters.' : 'No locations yet.'}
              />
            )}
          </tbody>
        </table>

        {open ? (
          <DirectoryDrawer
            title={open?.name || 'Location'}
            onClose={() => setOpen(null)}
            footer={
              <>
                <button type="button" className="btn ghost" onClick={() => setOpen(null)}>
                  Close
                </button>
                {canEdit ? (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      setEditing(open);
                      setOpen(null);
                    }}
                  >
                    <Ic n="sliders" />
                    Edit
                  </button>
                ) : null}
              </>
            }
          >
            <div className="kv">
              <span className="k">Address</span>
              <span className="v">{open?.address || '—'}</span>
            </div>
            <div className="kv">
              <span className="k">City</span>
              <span className="v">{open?.city || '—'}</span>
            </div>
            <div className="kv">
              <span className="k">State</span>
              <span className="v">{open?.state || '—'}</span>
            </div>
            <div className="kv">
              <span className="k">Country</span>
              <span className="v">{open?.country || '—'}</span>
            </div>
            <div className="kv">
              <span className="k">Postal code</span>
              <span className="v">{open?.postal_code || '—'}</span>
            </div>
            <div className="kv">
              <span className="k">Timezone</span>
              <span className="v">{open?.timezone || '—'}</span>
            </div>
            <div className="kv">
              <span className="k">People</span>
              <span className="v">{headcount[open?.name || ''] || 0}</span>
            </div>
          </DirectoryDrawer>
        ) : null}
      </DirectoryPage>

      {/* The platform's own site form — `data` empty means create. */}
      {(creating || editing) && (
        <Dialog
          open={creating || Boolean(editing)}
          onOpenChange={(open) => !open && attemptCloseSiteForm()}
        >
          <DialogContent
            showCloseButton={false}
            overlayClassName="bg-slate-950/30 backdrop-blur-[1px]"
            className="flex max-h-[min(88vh,860px)] w-[min(880px,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-0 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.35)]"
          >
            <div className="flex items-start gap-3 border-b border-gray-100 px-6 pt-5 pb-4">
              <span
                aria-hidden="true"
                className="flex size-10 flex-none items-center justify-center rounded-xl bg-primary/10 text-primary"
              >
                <Ic n="pin" size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-[17px] leading-tight font-semibold text-gray-900">
                  {editing ? `Update ${editing?.name || 'location'}` : 'New location'}
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] text-gray-500">
                  An office or site your company works from — its address, its timezone and the
                  people who work there.
                </DialogDescription>
              </div>
              <button
                type="button"
                onClick={attemptCloseSiteForm}
                aria-label="Close"
                className="-mt-1 -mr-1.5 flex size-9 flex-none items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
              >
                <Ic n="x" size={14} />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 pt-2 pb-4">
              <Suspense fallback={<div className="p-6 text-sm text-gray-500">Loading…</div>}>
                <NewSiteSteps
                  data={editing || {}}
                  handleClose={closeForm}
                  onCancel={attemptCloseSiteForm}
                  onDirtyChange={setIsSiteFormDirty}
                />
              </Suspense>
            </div>
          </DialogContent>
        </Dialog>
      )}

      <AlertConfirm {...siteDiscardConfirmProps} />

      <AlertConfirm
        {...{
          apiLoading: isDeleting,
          open: Boolean(deleting),
          setOpen: (value: boolean) => !value && setDeleting(null),
          /* Rows may be keyed by site_id when uuid is absent; guarding on uuid
             alone made Delete do nothing at all, with no error shown. */
          onConfirm: () => {
            const id = deleting?.uuid || deleting?.site_id || deleting?.id;
            if (!id) {
              handleAlert({ text: 'This location has no id to delete.', type: 'error' });
              setDeleting(null);
              return;
            }
            removeSite(id);
          },
          onCancel: () => setDeleting(null),
          onClose: () => setDeleting(null),
          confirmBtnText: 'Delete',
          closeBtnText: 'Cancel',
          descriptionTextComp: (
            <div className="text-md">
              Delete <strong>{deleting?.name}</strong>? People and numbers assigned to this location
              will need to be moved.
            </div>
          ),
        }}
      />
    </>
  );
};

export default Locations;
