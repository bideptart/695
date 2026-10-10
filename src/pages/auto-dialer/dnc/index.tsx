import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ShieldCheck, ShieldOff, Trash2, Upload } from 'lucide-react';

import { handleAlert } from '@/lib/utils';
import { deleteDncCampaign, getDncCampaign } from '@/services/api';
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
  Soon,
  Tag,
  fmtNum,
} from '../shared/cx';
import AddDncModal from './addDnc';
import UploadDnc from './uploadDnc';
import './dnc.css';

/* Campaign › Setup › Do-not-call, drawn to the owner's campaigns-role
 * prototype (scrDnc).
 *
 * What the server keeps (campaign-api, collection dnc_numbers): the number,
 * a name, an optional email, an optional expiry date, the type (PERSONAL for
 * a company's own entry, SYSTEM for the national registry) and when it was
 * added. It also stores who added it, but the list does not send that back,
 * and it sends neither the expiry date nor any "how" - a number typed in and
 * a number uploaded look the same. There is no reason field and a removal is
 * a plain delete with no record. So the prototype's By and Reason columns,
 * its source filter and its "every addition and removal is recorded" footer
 * are not drawn: they would be invented. Each gap is named on the screen. */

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
};

const LIST_KEY = 'getPersonalDncList';
const NOT_LIVE = 'Not live yet — needs the server';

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

/* The list leaves `expires_at` out of its reply today. A row without the key
   at all is "we were not told", not "never". */
const expiresCell = (row: DncRow) => {
  if (!('expires_at' in row)) {
    return (
      <span className="cx-dnc-muted" title="The list doesn't send expiry dates yet — needs the server. An expiry set when adding a number is still saved and applied.">
        Not shown yet
      </span>
    );
  }
  if (!row.expires_at) return <span className="cx-dnc-small">Never</span>;
  const d = new Date(row.expires_at);
  return (
    <span className="cx-dnc-small">
      {Number.isNaN(d.getTime()) ? 'Not recorded' : dayText(d)}
    </span>
  );
};

const howCell = (row: DncRow) =>
  row.type === 'SYSTEM' ? (
    <Tag title="Added by the platform, not by your company">System</Tag>
  ) : (
    <Tag title="The server doesn't record whether a number was typed in or uploaded">By hand or upload</Tag>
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
    queryKey: [LIST_KEY, 'cx', page, pageSize, search],
    queryFn: () =>
      getDncCampaign({
        page: page + 1,
        limit: pageSize,
        ...(search ? { search } : {}),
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

  const { mutate: removeNumber, isPending: isRemoving } = useMutation({
    mutationFn: deleteDncCampaign,
    onSuccess: (data) => {
      if (data?.data?.success) {
        handleAlert({ text: data?.data?.message || 'Number removed from do-not-call', type: 'success' });
        setConfirm(null);
        queryClient.invalidateQueries({ queryKey: [LIST_KEY] });
      }
    },
  });

  const rows = list.data?.rows || [];
  const listTotal = list.data?.total || 0;

  return (
    <CxPage className="cx-dnc">
      <PageHead
        eyebrow="Campaign · setup"
        title="Do-not-call"
        desc="Numbers no campaign will ever dial. Checked when a list is uploaded and again just before every call, for every campaign in the company."
        actions={
          <>
            <Btn icon={ShieldCheck} reason={uploadWhy || NOT_LIVE}>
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
        cols={4}
        items={[
          {
            label: 'Numbers blocked',
            value: total.isPending ? '…' : total.isError ? 'Not loaded' : fmtNum(total.data),
            compact: total.isError,
            sub: 'whole company',
          },
          {
            label: 'Added in the last 7 days',
            value: week.isPending ? '…' : week.isError ? 'Not loaded' : fmtNum(week.data),
            compact: week.isError,
            sub: 'typed in or uploaded',
          },
          {
            label: 'Calls prevented today',
            value: 'Not recorded yet',
            compact: true,
            sub: <Soon title="The dialler doesn't count the calls it holds back because of this list yet — needs the server." />,
          },
          {
            label: 'Expiring in 30 days',
            value: 'Not shown yet',
            compact: true,
            sub: <Soon title="The list doesn't send expiry dates yet — needs the server." />,
          },
        ]}
      />

      <div className="cx-toolbar">
        <SearchBox value={typed} onChange={setTyped} placeholder="Search a number or name" />
        {/* The prototype filters by how a number got here. The server keeps no
            "how", so only All works; the others are drawn and switched off. */}
        <div className="cx-seg" role="group" aria-label="How it was added">
          <button type="button" aria-pressed="true">
            All
          </button>
          {['Agents', 'Uploads', 'Registry', 'Texted STOP'].map((label) => (
            <button key={label} type="button" aria-pressed="false" disabled title={NOT_LIVE}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <Card
        className="cx-dnc-card"
        foot="The server keeps the number, name, email and when it was added. Who added it, why, and every removal are not recorded yet."
      >
        <div className="cx-tblwrap">
          <table className="cx-tbl cx-dnc-tbl">
            <thead>
              <tr>
                <th>Number</th>
                <th>Name</th>
                <th>How it was added</th>
                <th>
                  By <Soon title="The server doesn't record who added a number yet.">Not live yet</Soon>
                </th>
                <th>When</th>
                <th>Expires</th>
                <th>
                  Reason <Soon title="The server has no reason field yet.">Not live yet</Soon>
                </th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="empty">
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
                    <td className="mono cx-dnc-num">
                      <b>{row.phone || 'Not recorded'}</b>
                    </td>
                    <td>
                      {row.name || <span className="cx-dnc-muted">No name</span>}
                      {row.email ? <span className="cx-dnc-email">{row.email}</span> : null}
                    </td>
                    <td>{howCell(row)}</td>
                    <td className="cx-dnc-muted">Not recorded</td>
                    <td className="cx-dnc-muted">{whenText(row.createdAt)}</td>
                    <td>{expiresCell(row)}</td>
                    <td className="cx-dnc-muted">Not recorded</td>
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
              onClick={() => confirm && removeNumber({ dncId: confirm._id })}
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
          <p className="cx-dnc-note">The server doesn&apos;t record who removed a number or why.</p>
        </div>
      </Modal>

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
