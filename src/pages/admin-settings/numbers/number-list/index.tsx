import NumberWithFlag from '@/components/custom/number-with-flag';
import { TabRail } from '@/components/mcm/tab-rail';
import { parseForwardActions } from '@/lib/call-standard';
import TableManager from '@/components/custom/table-manager';
import { AdminPage } from '@/pages/admin-settings/page-shell';
import { Input } from '@/components/ui/input';
import { useUser } from '@/hooks/use-user';
import { capitalizeFirstLetter, handleAlert } from '@/lib/utils';
import {
  allNumbersList,
  pendingReleaseList,
  releasedNumbersList,
  releaseDidToCarrierQuiet,
  removeAssignNumber,
  removeForwarding,
} from '@/services/api';
import { useEffect, useMemo, useState } from 'react';
import { SearchLine, Plus } from '@/assets/icons';
import UpsertCallForwarding from '../set-number-forwarding';
import AssignDIDNumber from '../assign-did';
import PendingReleasePanel from './pending-release-panel';
import ProvisioningPanel from './provisioning-panel';
import SwapNumberDialog from './swap-number-dialog';
import ReassignFaxLineDialog from './reassign-fax-line-dialog';
import AddFaxLineDialog from '@/pages/directory/add-fax-line-dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import AlertConfirm from '@/components/custom/alert-confirm';
import { useDiscardConfirm } from '@/hooks/use-discard-confirm';
import SideDrawer from '@/components/custom/side-drawer';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { Icon, IconName } from '@/assets/icons/icon';
import { useCompanyFeatures } from '@/hooks/rbac';
import AddNumber from '../all-numbers/add-number-new';
import {
  FORWARD_TYPES_WITH_EXTENSION,
  FORWARD_TYPES_WITH_NAME,
  FORWARD_TYPES_WITH_PHONE,
  getDidTypeLabel,
} from '../utils';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import { featuresLookUp } from '../all-numbers/constants';
import { useLocation, useSearchParams } from 'react-router-dom';
import {
  anyNumberCouldBeMain,
  canAssignToPerson,
  isFaxLine,
  labelOf,
  needsCallHandling,
  recordedFeatures,
} from '@/lib/number-labels';
import {
  RELEASED_TEXT,
  coolingOffDaysOf,
  canRename,
  faxLineDestination,
  numberRowActions,
  releaseConfirmation,
  releaseFailure,
  type NumberRowAction,
} from '@/lib/number-row-actions';
import { getSection, saveSection } from '@/lib/company-settings-api';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import { downloadCsv } from '@/lib/csv-download';
import {
  NUMBER_EXPORT_HEAD,
  numberExportFileName,
  numberExportRows,
} from '@/lib/number-export';
import { MAIN_NUMBER_SECTION, isMainNumber, mainNumberSettings } from '@/lib/main-number';
import { describeDestination } from '@/lib/number-destination';
import { useGetSite } from '@/hooks/common';
import EditNumberLabel from '../edit-label';
import NumbersByLine from '../by-line';

/* One screen, three views.

   "All numbers", "Numbers in use" and "Unused numbers" were three separate
   pages running the same query against the same endpoint, with the same
   columns, the same four actions and the same three confirmation dialogs —
   about 1,600 lines that differed by one request parameter and whether the
   Features column was shown. They drifted, as duplicated screens do: one of
   them shipped a column headed "Number/Name1", and only one carried the
   defensive parse that stops a single malformed row blanking the table.

   They are one component now, and the view is read from the URL the way the
   Identities / Addresses / Verifications tabs already work here. Each view
   keeps its own address so it can still be linked to and bookmarked. */

type ViewKey = 'all' | 'in-use' | 'inventory' | 'released' | 'by-line';

interface NumberView {
  key: ViewKey;
  tab: string;
  path: string;
  title: string;
  description: string;
  fetcherKey: string;
  extraParams?: Record<string, string>;
  /* Only the unfiltered view shows Features; the other two were built without
     it and adding it there would be a change of behaviour, not a merge. */
  showFeatures: boolean;
  /* Unused numbers are, by definition, not ones you buy more of from here. */
  showAddNumber: boolean;
  emptyDescription?: string;
  /* Released numbers are an archive, not live inventory: they come from a
     different table, have no owner to act on, and carry no row actions. */
  isArchive?: boolean;
  /* Not a filter of the same table but a different shape entirely: the numbers
     gathered under the shared line each one rings. */
  isGrouped?: boolean;
}

const VIEWS: Record<ViewKey, NumberView> = {
  all: {
    key: 'all',
    tab: 'All numbers',
    path: '/admin-settings/numbers/all',
    title: 'All numbers',
    description: 'Every number on the account, whether it is assigned, routed or sitting unused.',
    fetcherKey: 'allNumbersList',
    showFeatures: true,
    showAddNumber: true,
  },
  'by-line': {
    key: 'by-line',
    tab: 'By line',
    path: '/admin-settings/numbers/by-line',
    title: 'Numbers by line',
    description:
      'The numbers that ring each department, queue and menu, with what each one is called.',
    fetcherKey: 'numbersByLine',
    showFeatures: false,
    showAddNumber: false,
    isGrouped: true,
  },
  'in-use': {
    key: 'in-use',
    tab: 'In use',
    path: '/admin-settings/numbers/in-use',
    title: 'Numbers in use',
    description:
      'Numbers assigned to a person, a group or a call flow — and what each one routes to.',
    fetcherKey: 'usedNumbersList',
    extraParams: { type: 'in_use' },
    showFeatures: false,
    showAddNumber: true,
    emptyDescription: 'Numbers assigned to users, departments, or call flows will appear here.',
  },
  inventory: {
    key: 'inventory',
    tab: 'Unused',
    path: '/admin-settings/numbers/inventory',
    title: 'Unused numbers',
    description: 'Numbers you own that are not assigned to anyone and have no call forwarding set.',
    fetcherKey: 'inventoryNumbersList',
    extraParams: { type: 'inventory' },
    showFeatures: false,
    showAddNumber: false,
    emptyDescription: 'Numbers you own but have not assigned or forwarded will appear here.',
  },
  released: {
    key: 'released',
    tab: 'Released',
    path: '/admin-settings/numbers/released',
    title: 'Released numbers',
    description:
      'Numbers that have left the account, and who held them last — so a number that went with someone who left can still be traced.',
    fetcherKey: 'releasedNumbersList',
    showFeatures: false,
    showAddNumber: false,
    isArchive: true,
    emptyDescription: 'Numbers released from this account will appear here.',
  },
};

const viewFromPath = (pathname: string): ViewKey => {
  const last = pathname.replace(/\/+$/, '').split('/').pop() || '';
  if (last === 'in-use') return 'in-use';
  if (last === 'inventory') return 'inventory';
  if (last === 'released') return 'released';
  if (last === 'by-line') return 'by-line';
  return 'all';
};

interface INumberListState {
  updateForwarding: boolean;
  assignDID: boolean;
  selectedDID: any;
  deleteConfirmationAlert: boolean;
  removeConfirmationAlert: boolean;
  releaseConfirmationAlert: boolean;
  swapNumber: boolean;
  editLabel: boolean;
  reassignFaxLine: boolean;
}

const NumberList = () => {
  const { pathname } = useLocation();
  const view = VIEWS[viewFromPath(pathname)];

  const [search, setSearch] = useState<string>('');
  const [openDrawer, setOpenDrawer] = useState(false);
  const [isAddNumberFormDirty, setIsAddNumberFormDirty] = useState(false);
  const { attemptClose: attemptCloseAddNumber, discardConfirmProps: addNumberDiscardConfirmProps } =
    useDiscardConfirm({
      isDirty: isAddNumberFormDirty,
      onClose: () => setOpenDrawer(false),
      headerText: 'Discard this order?',
      message: "What you've entered hasn't been saved, and no number has been bought yet.",
    });
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useUser();
  /* `companyInfo` does not exist on the user object — the field is `company_info`
     everywhere else in the codebase. Read wrongly, this was always undefined and
     a customer with an expired subscription could still open the buy flow. */
  const isPlanExpired = user?.company_info?.plan_status === 'EXPIRED';
  const isTrial = user?.company_info?.is_trial === 'Y';
  /* Required by the released-numbers endpoint, which rejects a company_uuid
     that is not the caller's own. */
  const companyUuid = user?.company_info?.uuid;
  const [numberState, setNumberState] = useState<INumberListState>({
    updateForwarding: false,
    assignDID: false,
    selectedDID: null,
    deleteConfirmationAlert: false,
    removeConfirmationAlert: false,
    releaseConfirmationAlert: false,
    swapNumber: false,
    editLabel: false,
    reassignFaxLine: false,
  });
  /* "Add fax line": the same dialog People opens from somebody's row, here
     with nobody named, so it asks who the line is for. */
  const [addingFaxLine, setAddingFaxLine] = useState(false);
  const queryClient: any = useQueryClient();

  /* The company's main number: the caller ID the switch presents on outside
     forwards and mobile legs, and the home country for the calling rules.
     Stored as the "numbers" company-settings section; unset means the switch
     uses the company's oldest number, as it always did (lib/main-number.ts). */
  const { data: mainNumberSection } = useQuery({
    queryKey: ['companySettingsSection', MAIN_NUMBER_SECTION],
    queryFn: () => getSection(MAIN_NUMBER_SECTION),
    staleTime: 60_000,
  });
  const mainNumber = mainNumberSection?.settings || null;
  const { mutate: mutateMakeMain, isPending: isPendingMakeMain } = useMutation({
    mutationFn: (did: any) =>
      saveSection({
        section: MAIN_NUMBER_SECTION,
        settings: mainNumberSettings(did),
        version: mainNumberSection?.version,
      }),
    onSuccess: (_result, did: any) => {
      handleAlert({ type: 'success', text: `${did?.did_number} is now the main number.` });
      queryClient.invalidateQueries({ queryKey: ['companySettingsSection', MAIN_NUMBER_SECTION] });
    },
    onError: (error: any) => {
      handleAlert({
        type: 'error',
        text: error?.response?.data?.message || error?.message || 'The main number could not be saved.',
      });
    },
  });
  /* Only asked when it can change what is shown: no main number chosen, on the
     view that carries the prompt.

     The question is whether there is a number that COULD be the main number,
     and a fax line cannot: it makes no calls and is nobody's caller ID. This
     used to ask for one row and count whatever came back, so a company whose
     only number was a fax line was told to "pick one with the star" on a
     table where no row had a star. A page of rows is read now, and fax lines
     are left out of the count (lib/number-labels.ts, `anyNumberCouldBeMain`). */
  const { data: hasAnyNumber } = useQuery({
    queryKey: ['anyCallNumberExists'],
    queryFn: () => allNumbersList({ page: 1, limit: 200 }),
    select: (res: any) => anyNumberCouldBeMain(res?.data?.data?.result?.rows),
    enabled: view.key === 'all' && Boolean(mainNumberSection) && !mainNumber,
    staleTime: 60_000,
  });

  const { features } = useCompanyFeatures();
  const virtualNumberAccess = features?.plan_features?.virtual_numbers || {};

  const [isExporting, setIsExporting] = useState(false);

  /* Walks every page rather than asking for one big one: the list endpoint caps
     `limit` at 200 and rejects anything larger outright, so a single oversized
     request fails instead of truncating — the same reason Call Coverage pages
     through it. Exporting a truncated inventory would be worse than exporting
     none, because nothing on the file would say it was short. */
  const handleExport = async () => {
    setIsExporting(true);
    try {
      const rows = await fetchAllPages(allNumbersList, view.extraParams);
      if (!rows.length) {
        handleAlert({ text: 'There are no numbers in this view to export.', type: 'error' });
        return;
      }
      downloadCsv(numberExportFileName(), NUMBER_EXPORT_HEAD, numberExportRows(rows, mainNumber));
      handleAlert({
        text: `Exported ${rows.length} ${rows.length === 1 ? 'number' : 'numbers'}.`,
        type: 'success',
      });
    } catch (error: any) {
      handleAlert({
        text: error?.response?.data?.message || 'The export could not be prepared. Please try again.',
        type: 'error',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleAddNumber = () => {
    if (isTrial) {
      handleAlert({
        text: 'Buying numbers isn’t available on a trial. Upgrade your plan to add numbers.',
        type: 'error',
      });
      return;
    }

    if (isPlanExpired) {
      handleAlert({
        text: 'You cannot add numbers until your subscription is renewed.',
        type: 'error',
      });
      return;
    }
    setOpenDrawer(true);
  };

  /* Linked to from the setup guide, which sends people straight into the buy
     flow. Consumed once so a refresh does not reopen the drawer. */
  useEffect(() => {
    const shouldOpenAddNumber = searchParams.get('openAddNumber') === '1';
    if (!shouldOpenAddNumber || isTrial || !view.showAddNumber) return;

    setOpenDrawer(true);
    const params = new URLSearchParams(searchParams);
    params.delete('openAddNumber');
    setSearchParams(params, { replace: true });
  }, [isTrial, searchParams, setSearchParams, view.showAddNumber]);

  /* Search is per-view: carrying a filter across tabs makes an empty table look
     like missing data. */
  useEffect(() => {
    setSearch('');
  }, [view.key]);

  const handleNumberState = (data: any, key: string) => {
    setNumberState((prev) => ({ ...prev, [key]: true, selectedDID: data }));
  };

  const closeAlert = (key: keyof INumberListState) =>
    setNumberState((prev) => ({ ...prev, [key]: false, selectedDID: null }));

  const { mutate: mutateRemoveAssignDID, isPending: isPendingRemoveAssignDID } = useMutation({
    mutationFn: removeAssignNumber,
    onSuccess: (data: any) => {
      invalidateNumberLists(queryClient);
      handleAlert({
        text: data?.data?.data?.message || 'Assigned DID Removed Successfully.',
        type: 'success',
      });
      closeAlert('deleteConfirmationAlert');
    },
  });

  const { mutate: mutateRemoveForwarding, isPending: isPendingRemovingForwarding } = useMutation({
    mutationFn: removeForwarding,
    onSuccess: (data: any) => {
      invalidateNumberLists(queryClient);
      handleAlert({
        text: data?.data?.data?.message || 'Forwarding removed. You still have this number.',
        type: 'success',
      });
      closeAlert('removeConfirmationAlert');
    },
  });

  /* "Release Number" gives the number back to the carrier.

     It called releaseForwarding, which only unwires forwarding in our own
     database and never contacts the carrier. So the number vanished from these
     screens and stopped taking calls, while still being billed - and the dialog
     told the admin the action could not be undone. Every number released that
     way is still live at the carrier and should be checked against the invoice.

     releaseDidToCarrier sends the termination first and only then marks it
     deleted here. */
  const { mutate: mutateReleaseForwarding, isPending: isPendingReleaseForwarding } = useMutation({
    /* The whole row is handed in, not just its digits, so that what is said
       afterwards can be said about the right kind of number. */
    mutationFn: (did: any) => releaseDidToCarrierQuiet(did?.did_number),
    onSuccess: (data: any, did: any) => {
      invalidateNumberLists(queryClient);
      /* The number is now on the Released tab, for as long as it can be brought back. */
      queryClient.invalidateQueries({ queryKey: ['pendingReleaseNumbers'] });
      /* A fax line released is a licence spare again, and one line fewer in
         the usage list and in its owner's Inbox. */
      if (isFaxLine(did)) {
        queryClient.invalidateQueries({ queryKey: ['faxLicence'] });
        queryClient.invalidateQueries({ queryKey: ['faxUsage'] });
        queryClient.invalidateQueries({ queryKey: ['faxAssignedDidNumbers'] });
      }
      handleAlert({
        /* The server's own sentence: it knows what it did with the number. */
        text: data?.data?.data?.message || RELEASED_TEXT,
        type: 'success',
      });
      closeAlert('releaseConfirmationAlert');
    },
    /* A failed carrier call must not read as success - the number would carry on
       being billed while the admin believes it is gone. The request is the
       quiet one, so this is the only thing said about the failure: it used to
       be said twice, once by the request and once here. */
    onError: (error: any, did: any) => {
      const status = error?.response?.status;
      /* "That number is not on this account": the table is showing a row that
         is no longer there, so it is read again. */
      if (status === 404) invalidateNumberLists(queryClient);
      handleAlert({
        text: releaseFailure(did, error?.response?.data?.message, status),
        type: 'error',
      });
    },
  });

  const archiveColumns = useMemo(
    () => [
      {
        header: 'Number',
        accessorKey: 'did_number',
        cell: ({ row }: any) => <NumberWithFlag number={row?.original?.did_number} />,
      },
      {
        header: 'Label',
        accessorKey: 'did_name',
        cell: ({ row }: any) => labelOf(row?.original) || <span className="text-gray-500">--</span>,
      },
      {
        header: 'Last assigned to',
        accessorKey: 'user_details',
        cell: ({ row }: any) => {
          const held = row?.original?.user_details;
          const name = [held?.first_name, held?.last_name].filter(Boolean).join(' ').trim();
          /* A number can be released without ever having had an owner, so this
             says so rather than showing an empty cell that reads as missing data. */
          return name || <span className="text-gray-500">Never assigned</span>;
        },
      },
      {
        header: 'Type',
        accessorKey: 'did_type',
        cell: ({ row: { original: _val } }: any) => getDidTypeLabel(_val?.did_type),
      },
      {
        header: 'Site',
        accessorKey: 'site_data',
        cell: ({ row }: any) => row?.original?.site_data?.name ?? '--',
      },
      {
        header: 'Held from',
        accessorKey: 'buy_date',
        cell: ({ row }: any) => {
          const bought = row?.original?.buy_date;
          if (!bought) return '--';
          const parsed = new Date(bought);
          return Number.isNaN(parsed.getTime()) ? '--' : parsed.toLocaleDateString();
        },
      },
    ],
    [],
  );

  /* C12, at the C13 lane's request. The offices, so a number with no
     destination of its own can say WHERE its callers actually land.

     `office_routed` is left undefined on purpose. This screen cannot see
     whether an office has a main-line route — that is the hours-and-routing
     lane's fact and it has its own store — and an undefined value makes
     describeDestination take the cautious branch: "callers hear an error".
     Over-warning about a number that in fact falls through to a working office
     is the safe direction to be wrong in; telling an admin their number is
     fine when a customer is hearing a dead line is not. When that lane lands,
     the only change here is to pass the flag. */
  const { data: officeList = [] } = useGetSite();
  const destinationOffices = useMemo(
    () =>
      (officeList || []).map((office: any) => ({
        uuid: office?.uuid,
        name: office?.name,
        is_default: office?.is_default,
      })),
    [officeList],
  );
  const destinationNote = useMemo(
    () => (row: any) => describeDestination(row || {}, destinationOffices),
    [destinationOffices],
  );

  const columns = useMemo(() => {
    const base: any[] = [
      {
        header: 'Number',
        accessorKey: 'did_number',
        cell: ({ row }: any) => {
          const data = row?.original || {};
          return (
            <div className="flex items-center gap-2">
              <NumberWithFlag number={data?.did_number} />
              {isMainNumber(mainNumber, data) ? (
                <span
                  title="The company's main number: shown as caller ID on outside forwards and mobile legs, and used as the home country for the calling rules."
                  className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white"
                >
                  Main
                </span>
              ) : null}
              {isFaxLine(data) ? (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                  FAX
                </span>
              ) : null}
              {/* A number with no call handling at all reaches the switch, finds
                  no destination and the caller gets nothing. Eight of the
                  thirty-six numbers on this platform were in that state and
                  nothing said so until somebody rang one.

                  Asked of numbers that take calls. A fax line has no call
                  handling because it takes none, and wore this badge beside its
                  FAX one until `needsCallHandling` replaced a bare `!isRouted`. */}
              {needsCallHandling(data) ? (
                <span
                  title="This number has no call handling set, so calls to it are not answered. Open it and choose where its calls should go."
                  className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800"
                >
                  Not routed
                </span>
              ) : null}
            </div>
          );
        },
      },
      /* The name a number was bought with used to sit as small print under the
         number, where it read as decoration. It is the only thing that tells
         three numbers on the same line apart, so it gets a column of its own -
         and, for the first time, a way to change it. */
      {
        header: 'Label',
        accessorKey: 'did_name',
        cell: ({ row }: any) => {
          const data = row?.original || {};
          const label = labelOf(data);
          if (label) return label;
          return canRename(data).ok && virtualNumberAccess?.action?.update_forwarding ? (
            <span
              className="text-primary cursor-pointer"
              onClick={() => handleNumberState(data, 'editLabel')}
            >
              Add label
            </span>
          ) : (
            <span className="text-gray-500">--</span>
          );
        },
      },
      {
        header: 'Assigned to',
        id: 'assigned_to',
        cell: ({ row }: any) => {
          const data = row?.original?.User || {};
          if (data?.first_name) {
            return `${data?.first_name}${data?.last_name ? ` ${data?.last_name}` : ''}`;
          }
          const allowed = canAssignToPerson(row?.original || {});
          /* A fax line nobody holds is said to be nobody's, with the reason it
             cannot be handed over from here. "Assign to extension", even
             greyed out, describes something a fax line does not do. */
          if (isFaxLine(row?.original)) {
            return (
              <p className="text-grey" title={allowed.ok ? undefined : allowed.reason}>
                Nobody
              </p>
            );
          }
          const canAssign = allowed.ok && virtualNumberAccess?.action?.set_forwarding;
          return canAssign ? (
            <p
              className="text-primary cursor-pointer"
              onClick={() => handleNumberState(row?.original, 'assignDID')}
            >
              Assign to extension
            </p>
          ) : (
            /* "You cannot do this" and "you have no permission to do this" look
               identical when both are grey text, and only one of them is
               something the reader can act on. When there is a reason, it is
               said. */
            <p
              className="text-grey cursor-not-allowed"
              title={allowed.ok ? undefined : allowed.reason}
            >
              Assign to extension
            </p>
          );
        },
      },
      {
        header: 'Forwarded to',
        id: 'forwarded_to',
        cell: ({ row }: any) => {
          const data = row?.original || {};

          /* Not "--". A fax line is not forwarded anywhere, but something does
             happen to what arrives on it, and that is what the column is for. */
          if (isFaxLine(data)) {
            const destination = faxLineDestination(data);
            return (
              <span
                data-testid="fax-destination"
                className={destination.assigned ? 'text-gray-900' : 'text-amber-800'}
              >
                {destination.text}
              </span>
            );
          }

          /* Parsed defensively: an unguarded JSON.parse here throws during
             render, and one malformed forward_call_actions row would blank the
             entire table rather than that single cell. */
          const parsedForwardTo = parseForwardActions(data?.forward_call_actions);
          const forwardedValue = parsedForwardTo?.call_handling?.business_hours || '';
          return (
            <div>
              {FORWARD_TYPES_WITH_EXTENSION.includes(forwardedValue?.type) ? (
                <div className="flex">
                  <div className="flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-2.5 py-1 w-auto">
                    <div className="w-7 h-7 rounded-lg border border-primary/30 bg-white flex items-center justify-center text-primary text-base font-semibold leading-none">
                      #
                    </div>
                    <div className="flex flex-col gap-1 leading-tight">
                      <div className="text-[9px] font-semibold tracking-[0.08em] text-gray-500 uppercase">
                        {capitalizeFirstLetter(forwardedValue?.type)}
                      </div>
                      <small className="text-gray-900 text-xs font-semibold leading-none">
                        {forwardedValue?.name}
                        {forwardedValue?.value ? ` (${forwardedValue.value})` : ''}
                      </small>
                    </div>
                  </div>
                </div>
              ) : FORWARD_TYPES_WITH_NAME.includes(forwardedValue?.type) ? (
                <div className="flex flex-col items-start">
                  {capitalizeFirstLetter(forwardedValue?.type)}
                  <small>{forwardedValue?.name}</small>
                </div>
              ) : FORWARD_TYPES_WITH_PHONE.includes(forwardedValue?.type) ? (
                <div className="flex flex-col items-start">
                  {capitalizeFirstLetter(forwardedValue?.type)}
                  <small>
                    <NumberWithFlag number={`+${forwardedValue?.name}`} />
                  </small>
                </div>
              ) : data?.User || !virtualNumberAccess?.action?.set_forwarding ? (
                <p className="text-grey cursor-not-allowed">Set Forwarding</p>
              ) : (
                <p
                  className="text-primary cursor-pointer"
                  onClick={() => handleNumberState(data, 'updateForwarding')}
                >
                  Set Forwarding
                </p>
              )}
              {/* What a CALLER experiences right now, not what the record is
                  missing. A number is left with no destination on purpose when
                  its owner is removed (C7 keeps the routing and drops only the
                  ownership), so this is an ordinary state and not always a
                  fault — which is why it only turns red when callers would
                  actually hear an error. */}
              {destinationNote(data).message ? (
                <small
                  className={
                    destinationNote(data).warn
                      ? 'block mt-1 text-[11px] leading-tight text-red-600'
                      : 'block mt-1 text-[11px] leading-tight text-gray-500'
                  }
                >
                  {destinationNote(data).message}
                </small>
              ) : null}
            </div>
          );
        },
      },
      {
        header: 'Type',
        accessorKey: 'did_type',
        cell: ({ row: { original: _val } }: any) => getDidTypeLabel(_val?.did_type),
      },
    ];

    if (view.showFeatures) {
      base.push({
        header: 'Features',
        accessorKey: 'features',
        cell: ({ row }: any) => {
          const data = row?.original || {};
          /* An empty cell here reads as "this number has no features", which is
             a claim we cannot support: the carrier reports what a number can do
             when we buy it and nothing stores it, so the column is empty on
             every number on the account. Saying so is the honest version, and
             it is the difference between a reader trusting the column and a
             reader quietly concluding our numbers cannot text. */
          const features = recordedFeatures(data);
          if (features === null) {
            return (
              <div className="flex justify-center px-4">
                <CustomTooltip
                  text="Not recorded. The carrier reports what a number can do when it is bought, and we do not store it yet."
                  side="top"
                >
                  <span className="text-xs text-gray-500">Not recorded</span>
                </CustomTooltip>
              </div>
            );
          }
          /* "None" is a claim about the number, so it is made only when the
             record really is empty. It used to be made whenever no recorded
             feature had an icon - which turned `["fax"]` into "None". A feature
             with no icon is shown by name instead (lib/number-labels.ts). */
          if (!features.length) {
            return <div className="flex justify-center px-4 text-xs text-gray-500">None</div>;
          }
          return (
            <div className="flex flex-wrap justify-center items-center gap-2 px-4">
              {features.map((feature) =>
                featuresLookUp[feature.key] ? (
                  <CustomTooltip key={feature.key} text={feature.name} side="top">
                    <img src={featuresLookUp[feature.key]} alt={feature.name} width={24} height={24} />
                  </CustomTooltip>
                ) : (
                  <span
                    key={feature.key}
                    className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-800"
                  >
                    {feature.name}
                  </span>
                ),
              )}
            </div>
          );
        },
        meta: { textAlign: 'center' },
      });
    }

    base.push({
      header: 'Site',
      id: 'site',
      cell: ({ row: { original: _val } }: any) => _val?.Site?.name ?? '--',
    });

    base.push({
      header: 'Action',
      accessorKey: 'action',
      cell: (props: any) => {
        const data = props?.row?.original;
        const createAction = (
          id: number,
          tooltip: string,
          icon: string,
          iconClass: string,
          className: string,
          stateAction: string,
        ) => ({
          id,
          tooltipText: tooltip,
          icon,
          iconClass,
          className,
          cb: () => handleNumberState(data, stateAction),
        });

        const neutral = 'bg-gray-100 text-gray-900/80 hover:bg-primary hover:text-white';

        /* How each action is drawn. WHICH actions a row gets is decided in
           lib/number-row-actions.ts, where it is a function of the row and the
           permissions and has a test - including what a fax line is offered,
           and what it is deliberately not. */
        const drawn: Record<NumberRowAction, any> = {
          /* Swap: the person keeps a number throughout (audit row 1.2). */
          'swap-number': createAction(2, 'Swap Number', 'AssignNumberIcon', 'w-5 h-5', neutral, 'swapNumber'),
          'remove-assignment': createAction(
            2,
            'Remove Assignment',
            'RemoveAssignmentLine',
            'w-5 h-5 ',
            neutral,
            'deleteConfirmationAlert',
          ),
          'set-forwarding': createAction(
            1,
            'Set Forwarding',
            'CallForward',
            'w-5.5 h-5.5',
            neutral,
            'updateForwarding',
          ),
          'assign-number': createAction(2, 'Assign Number', 'AssignNumberIcon', 'w-5 h-5', neutral, 'assignDID'),
          'update-forwarding': createAction(
            1,
            'Update Forwarding',
            'EditStrokIcon',
            'w-5 h-5',
            neutral,
            'updateForwarding',
          ),
          'remove-forwarding': createAction(
            3,
            'Remove Forwarding',
            'CallCancel',
            'w-5.5 h-5.5',
            neutral,
            'removeConfirmationAlert',
          ),
          'edit-label': createAction(5, 'Edit Label', 'EditStrokIcon', 'w-5 h-5', neutral, 'editLabel'),
          /* A fax line changes hands through its own call, which changes whose
             line it is and nothing else - never through the number-assign a
             voice number uses. */
          'reassign-fax-line': createAction(
            6,
            'Reassign fax line',
            'AssignNumberIcon',
            'w-5 h-5',
            neutral,
            'reassignFaxLine',
          ),
          'assign-fax-line': createAction(
            6,
            'Assign fax line',
            'AssignNumberIcon',
            'w-5 h-5',
            neutral,
            'reassignFaxLine',
          ),
          'make-main': {
            id: 7,
            tooltipText: 'Make main number',
            icon: 'Star',
            iconClass: 'w-5 h-5',
            className: neutral,
            cb: () => {
              if (!isPendingMakeMain) mutateMakeMain(data);
            },
          },
          release: createAction(
            4,
            'Release Number',
            'ReleaseNumber',
            'w-5 h-5',
            'bg-red-100 text-red-500 hover:bg-red-500 hover:text-white',
            'releaseConfirmationAlert',
          ),
        };

        const actions = numberRowActions(data, virtualNumberAccess?.action, {
          isMainNumber: isMainNumber(mainNumber, data),
        }).map((key) => ({ key, ...drawn[key] }));

        if (actions?.length === 0) return '---';

        return (
          <div className="flex items-center justify-end w-full gap-2">
            {actions?.map((action: any) => (
              <CustomTooltip key={action.key} text={action.tooltipText} side="top">
                <div
                  role="button"
                  aria-label={action.tooltipText}
                  className={`cursor-pointer flex items-center justify-center rounded-full w-8 h-8 ${action.className}`}
                  onClick={action.cb}
                >
                  <Icon name={action.icon as IconName} className={action.iconClass} />
                </div>
              </CustomTooltip>
            ))}
          </div>
        );
      },
    });

    return base;
  }, [view.showFeatures, virtualNumberAccess, mainNumber, isPendingMakeMain, mutateMakeMain, destinationNote]);

  const selected = numberState.selectedDID;
  /* How long a released number can be brought back for, in the server's own
     figure - read from the same answer, and the same cache entry, as the
     Released tab. Asked for only by somebody who can release a number. With no
     answer the dialog says "for a limited time" and names no number of days. */
  const { data: coolingOffDays = null } = useQuery({
    queryKey: ['pendingReleaseNumbers'],
    queryFn: pendingReleaseList,
    select: coolingOffDaysOf,
    enabled: Boolean(virtualNumberAccess?.action?.release),
    retry: false,
  });
  /* What the Release dialog says. A fax line says two things more: whose line
     it is, and that its licence becomes spare (lib/number-row-actions.ts). */
  const releaseText = releaseConfirmation(selected, coolingOffDays);

  return (
    <>
      <AdminPage
        crumbs={[
          { label: 'Admin settings', to: '/admin-settings' },
          { label: 'Numbers', to: VIEWS.all.path },
          { label: view.tab },
        ]}
        section="Numbers"
        title={view.title}
        description={view.description}
        actions={
          <>
            {/* Reconciling the invoice against what we own is impossible from a
                paged screen, and it is the first thing a finance or compliance
                reviewer asks for. Built off the list endpoint this screen has
                already loaded, so it needs no server work and cannot disagree
                with the table beneath it. Not offered on the archive, which is
                a different table behind a different endpoint. */}
            {!view.isArchive ? (
              <button
                type="button"
                className="btn"
                onClick={handleExport}
                disabled={isExporting}
              >
                {isExporting ? 'Preparing…' : 'Export'}
              </button>
            ) : null}
            {/* A fax line is not bought like a number: it uses a fax licence, and
                the dialog sells one only when none is spare. It needs both
                permissions the server asks for - buy, and assign a number. */}
            {view.showAddNumber &&
            virtualNumberAccess?.action?.buy &&
            virtualNumberAccess?.action?.assign_number ? (
              <button type="button" className="btn" onClick={() => setAddingFaxLine(true)}>
                <Plus className="w-3 h-3" />
                Add fax line
              </button>
            ) : null}
            {view.showAddNumber && virtualNumberAccess?.action?.buy ? (
              /* Shown on trial too — the click explains why it is unavailable
                 rather than the button silently doing nothing / not appearing. */
              <button type="button" className="btn primary" onClick={handleAddNumber}>
                <Plus className="w-3 h-3" />
                Add number
              </button>
            ) : null}
          </>
        }
        filters={
          <Input
            placeholder="Search numbers"
            className="pl-10 w-full min-h-9 rounded-lg"
            IconPosition="left-0 pl-2 inset-y-0"
            value={search}
            onChange={(e) => {
              const value = e.target.value;
              if (value.startsWith(' ')) return;
              setSearch(value);
            }}
            Icon={<SearchLine className=" text-gray-700" />}
          />
        }
      >
        {/* The panel the company settings tabs sit on, so the two areas are the
            same shape: one surface, its own hairline, and the views, the note
            and the table as sections of it rather than three things stacked on
            the page with gaps between them. */}
        <section className="cs-section flex w-full flex-col">
          {/* One list, five views. Each keeps its own address so a view can be
              linked to and reloaded.

              The same strip the company settings tabs use, rather than a second
              one built to look nearly like it: one control, one active state,
              and the marker, sideways scrolling and overflow chevron come with
              it. */}
          <TabRail
            items={Object.values(VIEWS).map((item) => ({ to: item.path, label: item.tab }))}
            ariaLabel="Number views"
          />

          {/* No company on this platform has ever chosen a main number, so every
              company's outbound identity is currently whichever of its numbers
              happens to be the oldest — and it changes, without warning, the day
              that number is released. The setting has existed and been honoured
              by the switch for some time; it was simply buried in a row menu
              where nobody found it. Shown only when there is a number to choose
              and none has been chosen. */}
          {view.key === 'all' && mainNumberSection && !mainNumber && hasAnyNumber ? (
            <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-gray-900">
              <strong>No main number is set.</strong> Calls you forward to an outside line, and
              calls to a mobile, currently show whichever of your numbers is oldest — and that
              changes if you release it. Pick one with the star beside a number below to decide it
              yourself.
            </p>
          ) : null}

          {view.key === 'all' && (
            /* Was three sentences saying one thing twice: that a number is
               charged as a number, that it is not a new subscription, and that
               the monthly total goes up. The first two are the same fact from
               either side. */
            <p className="text-sm text-gray-600">
              Adding a number to an existing plan charges for the number only, not a new
              subscription. Your monthly total updates to match.
            </p>
          )}

          {view.isGrouped ? (
            <NumbersByLine
              search={search}
              canLabel={Boolean(virtualNumberAccess?.action?.update_forwarding)}
              onEditLabel={(did) => handleNumberState(did, 'editLabel')}
            />
          ) : (
            <>
            {view.isArchive ? (
              /* Bringing a number back asks the server for the same
                 permission as releasing one. */
              <PendingReleasePanel canUndo={Boolean(virtualNumberAccess?.action?.release)} />
            ) : (
              /* Numbers paid for but not yet delivered. Renders nothing when there
                 are none, so it costs an empty div on every other visit. */
              <ProvisioningPanel />
            )}
            <TableManager
              {...{
                fetcherKey: view.fetcherKey,
                fetcherFn: view.isArchive ? releasedNumbersList : allNumbersList,
                columns: view.isArchive ? archiveColumns : columns,
                search,
                ...(view.isArchive ? { extraParams: { company_uuid: companyUuid } } : {}),
                ...(view.extraParams ? { extraParams: view.extraParams } : {}),
                emptyTablePlaceholder: 'No numbers available',
                ...(view.emptyDescription ? { descriptionEmptyTable: view.emptyDescription } : {}),
              }}
            />
            </>
          )}

          {openDrawer && (
            <SideDrawer
              width="min(1040px, 84vw)"
              title="Add Number"
              isOpen={openDrawer}
              isTab={false}
              enableResponsive
              handleClose={attemptCloseAddNumber}
              content={
                <AddNumber
                  handleClose={() => setOpenDrawer(false)}
                  onCancel={attemptCloseAddNumber}
                  onDirtyChange={setIsAddNumberFormDirty}
                />
              }
            />
          )}

          <AlertConfirm {...addNumberDiscardConfirmProps} />
        </section>
      </AdminPage>

      {numberState.updateForwarding && (
        <SideDrawer
          width="min(1040px, 84vw)"
          isOpen={numberState.updateForwarding}
          title="Update Forwarding"
          handleClose={() => closeAlert('updateForwarding')}
          isTab={false}
          content={
            <UpsertCallForwarding
              drawerState={numberState.updateForwarding}
              setDrawerState={(val: boolean) =>
                setNumberState((prev) => ({
                  ...prev,
                  updateForwarding: val,
                  selectedDID: null,
                }))
              }
              initialType={'SELECT_TEMPLATE'}
              isUser={false}
              initialData={selected}
            />
          }
        />
      )}

      {numberState.editLabel && selected && (
        <EditNumberLabel
          did={selected}
          open={numberState.editLabel}
          onClose={() => closeAlert('editLabel')}
        />
      )}

      {numberState.assignDID && (
        <AssignDIDNumber
          modalState={numberState.assignDID}
          setModalState={(val: boolean) =>
            setNumberState((prev) => ({ ...prev, assignDID: val, selectedDID: null }))
          }
          selectedDidNumber={selected}
        />
      )}

      {numberState.deleteConfirmationAlert && (
        <AlertConfirm
          {...{
            apiLoading: isPendingRemoveAssignDID,
            onConfirm: () => mutateRemoveAssignDID({ did_number: selected?.did_number }),
            open: numberState.deleteConfirmationAlert,
            setOpen: () => closeAlert('deleteConfirmationAlert'),
            descriptionTextComp:
              'Are you sure you want to remove the assignment of this DID number? ',
          }}
          headerText="Remove DID Assignment"
        />
      )}

      {numberState.swapNumber && (
        <SwapNumberDialog
          open={numberState.swapNumber}
          number={selected}
          onClose={() => closeAlert('swapNumber')}
        />
      )}

      {numberState.releaseConfirmationAlert && (
        <AlertConfirm
          {...{
            apiLoading: isPendingReleaseForwarding,
            onConfirm: () => mutateReleaseForwarding(selected),
            open: numberState.releaseConfirmationAlert,
            setOpen: () => closeAlert('releaseConfirmationAlert'),
            descriptionTextComp: releaseText,
            /* A release takes the number off whoever has it, so the dialog
               and its button say what they do rather than "Confirm". */
            ...(isFaxLine(selected)
              ? { headerText: 'Release fax number', confirmBtnText: 'Release fax number' }
              : { headerText: 'Release number', confirmBtnText: 'Release number' }),
          }}
        />
      )}

      {numberState.reassignFaxLine && selected && (
        <ReassignFaxLineDialog
          open={numberState.reassignFaxLine}
          number={selected}
          onClose={() => closeAlert('reassignFaxLine')}
        />
      )}

      <AddFaxLineDialog open={addingFaxLine} person={null} onClose={() => setAddingFaxLine(false)} />

      {numberState.removeConfirmationAlert && (
        <AlertConfirm
          {...{
            apiLoading: isPendingRemovingForwarding,
            onConfirm: () => mutateRemoveForwarding({ uuid: selected?.uuid }),
            open: numberState.removeConfirmationAlert,
            setOpen: () => closeAlert('removeConfirmationAlert'),
            descriptionTextComp:
              'Are you sure you want to remove the forwarding of this DID number? This action cannot be undone.',
          }}
        />
      )}
    </>
  );
};

export default NumberList;
