import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Plus, PhoneOff, RefreshCw, ShieldBan, ShieldCheck, ShieldOff, Trash2, Upload, UserPlus } from 'lucide-react';

import { handleAlert } from '@/lib/utils';
import {
  deleteDncCampaign,
  getDncCampaign,
  getDncPreventedToday,
  getDncRemovalLog,
  getDncStats,
  syncDncRegistry,
} from '@/services/api';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import { DirectoryPager } from '@/pages/directory/pager';
import {
  Btn,
  Card,
  CxPage,
  Denied,
  Empty,
  IconAction,
  Kpis,
  Modal,
  PageHead,
  SearchBox,
  Tag,
  fmtNum,
} from '../shared/cx';
import AddDncModal from './addDnc';
import UploadDnc from './uploadDnc';
import './dnc.css';

/* Campaign › Setup › Do-not-call, drawn to the owner's campaigns-role
 * prototype (scrDnc).
 *
 * campaign-api keeps each blocked number with how it got there (origin:
 * typed in, an agent at wrap-up, an upload, the national registry or an
 * outcome), who added it, why, and an optional expiry after which it stops
 * blocking; every removal is logged with who and why (MCM_CAMPAIGN_RULES_V1,
 * 19 Oct 2026). Rows saved before that update carry none of it and say so.
 *
 * Layout: figures with icons (labels wrap, never cut off), then one list card
 * whose top bar holds the search and the "how it was added" filter. Related
 * columns share a column with their headings stacked (Number / Name, How it was
 * added / By, When / Expires), so the list fits without sideways scrolling. */

export const DNC_TABS = {
  DEFAULT: 'Default DNC',
  PERSONAL: 'Personal DNC',
};

// const columns: any = [
//   {
//     header: 'Created Date',
//     accessorKey: 'attributes.created-date',
//     cell: ({ row }: any) => {
//       const date = row?.original?.attributes?.['created-date'];
//       return <div>{date ? convertDateFormateApis(date, 'MM/DD/YYYY hh:mm A') : '---'}</div>;
//     },
//   },
//   {
//     header: 'Company Phone Number',
//     accessorKey: 'attributes.company-phone-number',
//     cell: ({ row }: any) => row?.original?.attributes?.['company-phone-number'] || '---',
//   },
//   {
//     header: 'Area Code',
//     accessorKey: 'attributes.consumer-area-code',
//     cell: ({ row }: any) => row?.original?.attributes?.['consumer-area-code'] || '---',
//   },
//   {
//     header: 'State',
//     accessorKey: 'attributes.consumer-state',
//     cell: ({ row }: any) => row?.original?.attributes?.['consumer-state'] || '---',
//   },
//   {
//     header: 'City',
//     accessorKey: 'attributes.consumer-city',
//     cell: ({ row }: any) => row?.original?.attributes?.['consumer-city'] || '---',
//   },
//   // {
//   //   header: 'Violation Date',
//   //   accessorKey: 'attributes.violation-date',
//   //   cell: ({ row }: any) => {
//   //     const date = row?.original?.attributes?.['violation-date'];
//   //     return <div>{date ? convertDateFormateApis(date, 'MM/DD/YYYY') : '---'}</div>;
//   //   },
//   // },
// ];

type DncRow = {
  _id: string;
  name?: string;
  email?: string | null;
  phone?: string;
  type?: 'SYSTEM' | 'PERSONAL' | string;
  createdAt?: string;
  expires_at?: string | null;
  expiresAt?: string | null;
  reason?: string | null;
  origin?: string | null;
  createdByName?: string | null;
};

const ORIGIN: Record<string, string> = {
  manual: 'Typed in',
  agent: 'Agent at wrap-up',
  upload: 'Upload',
  registry: 'National registry',
  sms: 'Texted STOP',
  outcome: 'From an outcome',
};
const ORIGIN_FILTERS: Array<[string, string]> = [
  ['', 'All'],
  ['agent', 'Agents'],
  ['manual', 'Typed in'],
  ['upload', 'Uploads'],
  ['registry', 'Registry'],
  ['outcome', 'Outcomes'],
];
const UPDATE_NEEDED = 'Needs the campaign service update (apply-campaign-rules.sh)';

const LIST_KEY = 'getPersonalDncList';

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* "9 Oct 2026", built from numbers: browsers disagree on short months ("Sep" / "Sept"). */
const dayText = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;

const whenText = (value?: string) => {
  if (!value) return 'Not recorded';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Not recorded';
  return `${dayText(d)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/* A row without the key at all comes from a server that does not send it:
   "we were not told", not "never". */
const expiresCell = (row: DncRow) => {
  if (!('expires_at' in row) && !('expiresAt' in row)) {
    return (
      <span className="cx-dnc-muted" title={UPDATE_NEEDED}>
        Not shown yet
      </span>
    );
  }
  const at = row.expiresAt || row.expires_at;
  if (!at) return <span className="cx-dnc-small">Never</span>;
  const d = new Date(at);
  return (
    <span className="cx-dnc-small">
      {Number.isNaN(d.getTime()) ? 'Not recorded' : dayText(d)}
    </span>
  );
};

const howCell = (row: DncRow) =>
  row.origin && ORIGIN[row.origin] ? (
    <Tag>{ORIGIN[row.origin]}</Tag>
  ) : row.type === 'SYSTEM' ? (
    <Tag title="Added by the platform, not by your company">System</Tag>
  ) : (
    <Tag title="Added before the list recorded how a number got here">Not recorded</Tag>
  );

const DncScreen = () => {
  const access = useCampaignAccess();
  const queryClient: any = useQueryClient();
  const [openAdd, setOpenAdd] = useState(false);
  const [openUpload, setOpenUpload] = useState(false);
  const [confirm, setConfirm] = useState<DncRow | null>(null);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [origin, setOrigin] = useState('');
  const [removeReason, setRemoveReason] = useState('');

  /* Ask the server once the typing stops, not on every key. */
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(typed.trim());
      setPage(0);
    }, 300);
    return () => window.clearTimeout(t);
  }, [typed]);

  /* Agents never reach this screen (see the Denied page below), so these
     only ever speak for a custom role the tier refuses. The shared why()
     text for dncRemove promises "a reason is recorded", which the server
     does not do, so it is not used here. */
  const addWhy = access.why('dncAdd');
  const removeWhy = access.can('dncRemove') ? '' : 'Only owners and supervisors can remove a number.';
  const uploadWhy = access.can('dncRemove') ? '' : 'Only owners and supervisors can upload a do-not-call file.';

  const list = useQuery({
    queryKey: [LIST_KEY, 'cx', page, pageSize, search, origin],
    queryFn: () =>
      getDncCampaign({
        page: page + 1,
        limit: pageSize,
        ...(search ? { search } : {}),
        ...(origin ? { origin } : {}),
        sort: { key: 'createdAt', desc: true },
      }),
    select: (res: any) => ({
      rows: (res?.data?.data?.result?.rows || []) as DncRow[],
      total: Number(res?.data?.data?.result?.total) || 0,
    }),
    placeholderData: (prev) => prev,
  });

  /* The two figures at the top, asked for with one row each: the list's own
     total, unfiltered, and the same total for the last seven days (the list
     filters on the date a number was added). */
  const total = useQuery({
    queryKey: [LIST_KEY, 'cx-total'],
    queryFn: () => getDncCampaign({ page: 1, limit: 1 }),
    select: (res: any) => Number(res?.data?.data?.result?.total) || 0,
  });
  const weekRange = useMemo(() => {
    const to = new Date();
    const from = new Date(to.getTime() - 6 * 86400000);
    return { from: ymd(from), to: ymd(to) };
  }, []);
  const week = useQuery({
    queryKey: [LIST_KEY, 'cx-week', weekRange.from, weekRange.to],
    queryFn: () => getDncCampaign({ page: 1, limit: 1, filter_date: weekRange }),
    select: (res: any) => Number(res?.data?.data?.result?.total) || 0,
  });

  /* The rest of the figures and the registry, from the campaign service's
     stats (a 404 = its update is not installed yet). */
  const stats = useQuery({
    queryKey: [LIST_KEY, 'cx-stats'],
    queryFn: getDncStats,
    select: (res: any) => res?.data?.data?.result || null,
    retry: false,
  });
  const removals = useQuery({
    queryKey: [LIST_KEY, 'cx-removals'],
    queryFn: () => getDncRemovalLog({ page: 1, limit: 10 }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    retry: false,
  });
  const statsMissing = stats.isError;
  /* Calls the dialler held back today because the number is on this list
     (MCM_CAMPAIGN_TEAM_LEADS_V1 counters). */
  const prevented = useQuery({
    queryKey: [LIST_KEY, 'cx-prevented'],
    queryFn: () => getDncPreventedToday({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    select: (res: any) => res?.data?.data?.result || null,
    retry: false,
    refetchInterval: 60 * 1000,
  });
  const lastSync = stats.data?.lastRegistrySync;
  const { mutate: startSync, isPending: isSyncing } = useMutation({
    mutationFn: () => syncDncRegistry({}),
    onSuccess: () => {
      handleAlert({
        text: 'The national registry sync has started for the last 7 days (US numbers only). New numbers appear here as it runs.',
        type: 'success',
      });
      window.setTimeout(() => queryClient.invalidateQueries({ queryKey: [LIST_KEY] }), 5000);
    },
  });

  const { mutate: removeNumber, isPending: isRemoving } = useMutation({
    mutationFn: deleteDncCampaign,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({ text: data?.data?.message || 'Number removed from do-not-call', type: 'success' });
        setConfirm(null);
        setRemoveReason('');
        queryClient.invalidateQueries({ queryKey: [LIST_KEY] });
      }
    },
  });

  const rows = list.data?.rows || [];
  const listTotal = list.data?.total || 0;

  return (
    <CxPage className="cx-dnc">
      <section className="cx-dnc-top">
        <PageHead
          eyebrow="Campaign · setup"
          title="Do-not-call"
          desc="Numbers no campaign will ever dial. Checked when a list is uploaded and again just before every call, for every campaign in the company."
          actions={
            <>
              <Btn
                icon={ShieldCheck}
                reason={uploadWhy || (statsMissing ? UPDATE_NEEDED : isSyncing ? 'Starting the sync…' : '')}
                title="Adds the US national do-not-call registry's new numbers from the last 7 days"
                onClick={() => startSync()}
              >
                Sync national registry
              </Btn>
              <Btn icon={Upload} reason={uploadWhy} onClick={() => setOpenUpload(true)}>
                Upload
              </Btn>
              <Btn icon={Plus} tone="primary" reason={addWhy} onClick={() => setOpenAdd(true)}>
                Add a number
              </Btn>
            </>
          }
        />

        <Kpis
          cols={5}
          items={[
            {
              label: 'Numbers blocked',
              icon: ShieldBan,
              value: total.isPending ? '…' : total.isError ? 'Not loaded' : fmtNum(total.data),
              compact: total.isError,
              sub: 'whole company',
            },
            {
              label: 'Added in the last 7 days',
              icon: UserPlus,
              value: week.isPending ? '…' : week.isError ? 'Not loaded' : fmtNum(stats.data?.addedThisWeek ?? week.data),
              compact: week.isError,
              sub:
                stats.data?.addedThisWeekByAgents != null
                  ? `${fmtNum(stats.data.addedThisWeekByAgents)} by agents at wrap-up`
                  : 'typed in or uploaded',
            },
            {
              label: 'Calls prevented today',
              icon: PhoneOff,
              value: prevented.isPending ? '…' : prevented.isError ? 'Not counted yet' : fmtNum(Number(prevented.data?.count) || 0),
              compact: prevented.isError,
              sub: prevented.isError
                ? 'Needs the campaign service update (apply-campaign-team-leads.sh)'
                : 'held back by the dialler, not attempts',
            },
            {
              label: 'Expiring in 30 days',
              icon: CalendarClock,
              value: stats.isPending ? '…' : statsMissing ? 'Not shown yet' : fmtNum(stats.data?.expiringIn30Days ?? 0),
              compact: statsMissing,
              sub: statsMissing ? UPDATE_NEEDED : 'then they stop blocking',
            },
            {
              label: 'Last registry sync',
              icon: RefreshCw,
              value: stats.isPending
                ? '…'
                : statsMissing
                  ? 'Not shown yet'
                  : lastSync?.finishedAt || lastSync?.startedAt
                    ? whenText(lastSync.finishedAt || lastSync.startedAt)
                    : 'Never',
              compact: true,
              sub: statsMissing
                ? UPDATE_NEEDED
                : lastSync
                  ? lastSync.error
                    ? `Failed: ${lastSync.error}`
                    : `${fmtNum(Number(lastSync.added) || 0)} numbers added · US only`
                  : 'US national registry',
            },
          ]}
        />
      </section>

      <Card
        className="cx-dnc-card"
        foot={
          statsMissing
            ? 'Who added a number, why, and every removal are recorded once the campaign service update is installed.'
            : 'Every addition and removal is recorded with who, when and why.'
        }
      >
        <div className="cx-toolbar cx-dnc-bar">
          <SearchBox value={typed} onChange={setTyped} placeholder="Search a number or name" />
          <div className="cx-seg" role="group" aria-label="How it was added">
            {ORIGIN_FILTERS.map(([value, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={origin === value}
                disabled={Boolean(value) && statsMissing}
                title={value && statsMissing ? UPDATE_NEEDED : undefined}
                onClick={() => {
                  setOrigin(value);
                  setPage(0);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="cx-tblwrap">
          <table className="cx-tbl cx-dnc-tbl cx-dnc-main">
            <thead>
              <tr>
                <th>
                  <span className="cx-dnc-h">Number</span>
                  <span className="cx-dnc-h2">Name</span>
                </th>
                <th>
                  <span className="cx-dnc-h">How it was added</span>
                  <span className="cx-dnc-h2">By</span>
                </th>
                <th>
                  <span className="cx-dnc-h">When</span>
                  <span className="cx-dnc-h2">Expires</span>
                </th>
                <th>Reason</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="empty">
                    {list.isPending ? (
                      'Loading…'
                    ) : list.isError ? (
                      'The list could not be loaded. Try again in a moment.'
                    ) : (
                      <Empty
                        icon={ShieldOff}
                        title={search ? 'No blocked number matches that search' : 'No numbers blocked yet'}
                        text={search ? 'Try part of the number, or the name.' : 'Numbers added here are never dialled by any campaign.'}
                      />
                    )}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row._id}>
                    <td className="cx-dnc-num">
                      <b className="mono">{row.phone || 'Not recorded'}</b>
                      <span className="cx-dnc-sub">
                        {row.name || <span className="cx-dnc-muted">No name</span>}
                        {row.email ? <span className="cx-dnc-email">{row.email}</span> : null}
                      </span>
                    </td>
                    <td>
                      {howCell(row)}
                      <span className={`cx-dnc-sub ${row.createdByName ? 'cx-dnc-small' : 'cx-dnc-muted'}`}>
                        {row.createdByName || 'Not recorded'}
                      </span>
                    </td>
                    <td>
                      <span className="cx-dnc-muted">{whenText(row.createdAt)}</span>
                      <span className="cx-dnc-sub">{expiresCell(row)}</span>
                    </td>
                    <td className={`cx-dnc-why ${row.reason ? 'cx-dnc-small' : 'cx-dnc-muted'}`}>{row.reason || 'Not recorded'}</td>
                    <td>
                      <div className="cx-acts">
                        <IconAction
                          icon={Trash2}
                          label="Remove from do-not-call"
                          reason={
                            removeWhy ||
                            (row.type === 'SYSTEM' ? 'Added by the platform — it can’t be removed here.' : '')
                          }
                          onClick={() => setConfirm(row)}
                        />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="cx-dnc-pager">
          <DirectoryPager
            total={listTotal}
            page={page}
            pageSize={pageSize}
            onPage={setPage}
            onPageSize={(next) => {
              setPageSize(next);
              setPage(0);
            }}
            onRefresh={() => list.refetch()}
            isRefreshing={list.isFetching}
            noun="number"
          />
        </div>
      </Card>

      <Modal
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        icon={Trash2}
        title="Remove from do-not-call?"
        sub={confirm?.phone}
        width={440}
        foot={
          <>
            <Btn onClick={() => setConfirm(null)}>Keep it blocked</Btn>
            <Btn
              tone="danger"
              icon={Trash2}
              disabled={isRemoving}
              onClick={() =>
                confirm && removeNumber({ dncId: confirm._id, ...(removeReason.trim() ? { reason: removeReason.trim() } : {}) })
              }
            >
              {isRemoving ? 'Removing…' : 'Remove'}
            </Btn>
          </>
        }
      >
        <div className="cx-dnc-confirm">
          <p>
            Every campaign may call <b className="mono">{confirm?.phone}</b>
            {confirm?.name ? ` (${confirm.name})` : ''} again from its next attempt.
          </p>
          <label className="cx-dnc-reason">
            <span>Why (kept in the removal log)</span>
            <input
              className="cx-inp"
              value={removeReason}
              maxLength={200}
              placeholder="e.g. Customer asked to be called again"
              onChange={(event) => setRemoveReason(event.target.value)}
            />
          </label>
        </div>
      </Modal>

      {!statsMissing ? (
        <Card className="cx-gap" title="Recently removed" right="who took a number off, and why">
          {removals.data?.length ? (
            <div className="cx-tblwrap">
              <table className="cx-tbl cx-dnc-tbl">
                <thead>
                  <tr>
                    <th>Number</th>
                    <th>Removed by</th>
                    <th>When</th>
                    <th>Why</th>
                  </tr>
                </thead>
                <tbody>
                  {removals.data.map((row: any) => (
                    <tr key={row._id}>
                      <td className="mono">{row.phone}</td>
                      <td className="cx-dnc-small">{row.removedByName || 'Not recorded'}</td>
                      <td className="cx-dnc-muted">{whenText(row.removedAt)}</td>
                      <td className={row.reason ? 'cx-dnc-small' : 'cx-dnc-muted'}>{row.reason || 'No reason given'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty icon={ShieldOff} title="Nothing removed yet" text="Every number taken off this list is recorded here." />
          )}
        </Card>
      ) : null}

      <AddDncModal modalState={openAdd} setModalState={setOpenAdd} />
      <UploadDnc drawerState={openUpload} setDrawerState={setOpenUpload} />
    </CxPage>
  );
};

const DNC = () => {
  const access = useCampaignAccess();
  if (!access.can('dncView')) {
    return (
      <CxPage>
        <Denied
          title="You add numbers to do-not-call from the call screen"
          text="If a customer asks not to be called, pick that outcome at wrap-up and the number is blocked for every campaign."
        />
      </CxPage>
    );
  }
  return <DncScreen />;
};

export default DNC;

/* Kept from the old page: the two-tab layout (a "Default DNC" complaints
   list beside the company's own list) that was switched off. The complaints
   list has no live source yet.

 <Tabs value={tabName} onValueChange={handleTabChange} className="flex w-full">
            <div className="w-full">
              <TabsList className="flex text-sm font-semibold text-center  p-0 rounded-none bg-transparent min-h-10 ">
                <TabsTrigger
                  value={DNC_TABS.DEFAULT}
                  className="data-[state=active]:border-b-2 data-[state=active]:border-b-primary data-[state=active]:text-primary border-b-2 px-6  text-gray-700 cursor-pointer h-full rounded-none w-2/4 m-auto relative flex gap-1 bg-transparent font-semibold data-[state=active]:shadow-2xs"
                >
                  {DNC_TABS.DEFAULT}
                </TabsTrigger>
                <TabsTrigger
                  value={DNC_TABS.PERSONAL}
                  className="data-[state=active]:border-b-2 data-[state=active]:border-b-primary data-[state=active]:text-primary border-b-2 px-6  text-gray-700 cursor-pointer h-full rounded-none w-2/4 m-auto relative flex gap-1 bg-transparent font-semibold data-[state=active]:shadow-2xs"
                >
                  {DNC_TABS.PERSONAL}
                </TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value={DNC_TABS.DEFAULT}>
              <section className="w-full bg-gray-200/15 flex flex-col overflow-x-auto overflow-y-hidden  h-full">
                <div className="w-full  p-3 flex flex-col gap-2 ">
                  <TableManager
                    {...{
                      columns,
                      fetcherKey: 'getDNCComplaintsList',
                      fetcherFn: getDNCComplaintsList,
                      select: (data) => data?.data?.data?.result || [],
                      emptyTablePlaceholder: 'No DNC records found',
                      descriptionEmptyTable: 'Numbers added to Do Not Call will appear here.',
                    }}
                  />
                </div>
              </section>
            </TabsContent>
            <TabsContent value={DNC_TABS.PERSONAL}>
              <section className="w-full bg-gray-200/15 flex flex-col overflow-x-auto overflow-y-hidden  h-full">
                <div className="w-full  p-3 flex flex-col gap-2 ">
                  <TableManager
                    {...{
                      columns: columnsPersonal,
                      fetcherKey: 'getPersonalDncList',
                      fetcherFn: getDncCampaign,
                      emptyTablePlaceholder: 'No DNC records found',
                      descriptionEmptyTable: 'Numbers added to Do Not Call will appear here.',
                    }}
                  />
                </div>
                <AlertConfirm
                  {...{
                    headerText:"Confirm Delete",
                    apiLoading: isPendingDeleteGroup,
                    onConfirm: () => {
                      mutateDeleteGroup({ dncId: confirmModelState?.selectedId });
                      queryClient.invalidateQueries(['getPersonalDncList'], { exact: true });
                    },
                    open: confirmModelState?.isModal,
                    setOpen: () => {
                      setConfirmState({
                        isModal: false,
                        selectedId: '',
                      });
                    },
                    descriptionTextComp:"Are you sure, you want to delete this DNC ?"
                  }}
                />
              </section>
            </TabsContent>
          </Tabs> 
*/
