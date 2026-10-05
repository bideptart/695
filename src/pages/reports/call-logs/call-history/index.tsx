import { normalizeCallNumber, pickCounterpartNumber } from '@/lib/call-number';
import TableManager from '@/components/custom/table-manager';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Icon } from '@/assets/icons/icon';
import { useNavigate } from 'react-router-dom';
import { ReportsPageLayout } from '../../reports-content-layout';
import { convertDateFormateApis, formatSecondsToMMSS, handleAlert, MEDIA_URL } from '@/lib/utils';
import { downloadCSV } from '@/pages/admin-settings/billing/invoice/constants';
import { useUser } from '@/hooks/use-user';
import { SearchLine } from '@/assets/icons';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { callList, callListById, forwardActionType, getSessionList } from '@/services/api';
import CallQualityBadge from '@/components/custom/call-quality-badge';
import { CALL_DIRECTIONS, FORWARD_ICONS } from '@/pages/dashboard/constant';
import CustomTooltip from '@/components/custom/custom-tooltip';
import NumberWithFlag from '@/components/custom/number-with-flag';
import ContactNumber from '@/components/custom/contact-number';
import BlockNumberButton from '@/components/custom/block-number-button';
import AudioModal from '@/pages/phone/audio-dialog';
import { transFilterObject } from '@/components/custom/custom-filter';
import DateDropdown from '@/components/custom/date-dropdown';
import { dropdownCallInitialVal, handleDate } from '@/components/custom/date-dropdown/constant';
import {
  Ban,
  Bot,
  Download,
  FileText,
  History,
  ListFilter,
  Loader2,
  Merge,
  MessageSquareText,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Play,
  RefreshCw,
  Sparkles,
  Voicemail,
  type LucideIcon,
} from 'lucide-react';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useQueries, useQuery } from '@tanstack/react-query';
import { ACTIVITYLIST } from '@/components/activity-list/constants';

import { CALL_TYPE, FORWARD_TYPES_ARR, handleStatus, STATUS_TYPE } from '../constant';
import SideDrawer from '@/components/custom/side-drawer';
import AiCallRecap from '@/components/custom/ai-call-recap';
import IVRDetailsView from '@/components/activity-list/side-drawers/ivr-details-view';
import DepartmentDetailsView from '@/components/activity-list/side-drawers/department-details-view';
import QueueDetailsView from '@/components/activity-list/side-drawers/queue-details-view';
import { useDialpad } from '@/hooks/use-dialpad';
import { getUserNameByExtension } from '@/lib/extension-utility';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import TranscriptInfo from '@/pages/phone/transcript-info';
import AiSessionDetailDrawer from '@/components/custom/ai-session-detail-drawer';
import { useRecordingAccess } from '@/hooks/use-recording-access';
import { formatCallWaitTime } from '@/hooks/use-call-stats';
import './call-history.css';

type CallHistoryDateFilter = {
  from?: string;
  to?: string;
};

type CallHistoryProps = {
  embedded?: boolean;
  tableOnly?: boolean;
  initialActiveTab?: string;
  initialDateFilter?: CallHistoryDateFilter;
  initialFilters?: { key: string; value: string }[];
  fetcherKey?: string;
  tableMaxHeight?: string;
  tableCustomClass?: string;
};

/* Picture and colour of each count above the call table. */
/* `short` is the wording on the card; the full name stays the tab's key and
   its tooltip. The full names were cut off on a laptop ("ANSWER..."). */
const CALL_TAB_LOOK: Record<string, { icon: LucideIcon; chip: string; short: string }> = {
  'Total Calls': {
    icon: PhoneCall,
    short: 'All calls',
    chip: 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300',
  },
  'Answered Calls': {
    icon: PhoneIncoming,
    short: 'Answered',
    chip: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300',
  },
  'Outgoing Calls': {
    icon: PhoneOutgoing,
    short: 'Outgoing',
    chip: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300',
  },
  'Missed Calls': {
    icon: PhoneMissed,
    short: 'Missed',
    chip: 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300',
  },
  Voicemails: {
    icon: Voicemail,
    short: 'Voicemail',
    chip: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
  },
  Blocked: {
    icon: Ban,
    short: 'Blocked',
    chip: 'bg-slate-100 text-slate-600 dark:bg-slate-500/20 dark:text-slate-300',
  },
};

/* Row action button: grey until hovered, then its own colour; faded when the
   action is not available for this call. */
const CALL_ACTION_TONES: Record<string, string> = {
  green: 'hover:bg-emerald-50 hover:text-emerald-600',
  blue: 'hover:bg-blue-50 hover:text-blue-600',
  sky: 'hover:bg-sky-50 hover:text-sky-600',
  purple: 'hover:bg-purple-50 hover:text-purple-600',
  amber: 'hover:bg-amber-50 hover:text-amber-600',
  indigo: 'hover:bg-indigo-50 hover:text-indigo-600',
};
const callActionClass = (tone: string, unavailable = false) =>
  `flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
    unavailable
      ? 'cursor-not-allowed text-gray-300 dark:text-gray-600'
      : `cursor-pointer text-gray-500 dark:text-gray-400 ${CALL_ACTION_TONES[tone] || ''}`
  }`;

const REPORT_TOOL_BUTTON =
  'flex h-9 w-9 min-h-9 min-w-9 cursor-pointer items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 shadow-none transition-colors hover:border-primary hover:bg-primary/5 hover:text-primary dark:border-gray-700 dark:bg-transparent dark:text-gray-300';

const EMPTY_CALL_HISTORY_FILTERS: { key: string; value: string }[] = [];

const getCallHistoryDropdownValue = (dateFilter?: CallHistoryDateFilter) => {
  if (!dateFilter) return dropdownCallInitialVal;

  const value: { from: string; to: string; timezone?: string } = {
    from: dateFilter.from || '',
    to: dateFilter.to || '',
    timezone: handleDate('Today').timezone,
  };
  const matchedDateOption = dropdownCallInitialVal.dateOptions.find((option: any) => {
    const optionValue = handleDate(option.value);
    return optionValue.from === value.from && optionValue.to === value.to;
  });

  return {
    ...dropdownCallInitialVal,
    date_type: matchedDateOption?.value || 'Custom',
    value,
  };
};

const timeStringToSeconds = (value: string | null | undefined) => {
  const trimmedValue = String(value || '').trim();
  if (!trimmedValue) return null;

  if (/^-?\d+(\.\d+)?$/.test(trimmedValue)) {
    const seconds = Number(trimmedValue);
    return Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : null;
  }

  const parts = trimmedValue.split(':').map((part) => Number(part));
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isFinite(part))) {
    return null;
  }

  const seconds = parts.reduceRight((total, part, index) => {
    const multiplier = Math.pow(60, parts.length - 1 - index);
    return total + part * multiplier;
  }, 0);

  return Math.max(0, Math.floor(seconds));
};

const TERMINAL_DIALPAD_SESSION_STATUSES = new Set(['ended', 'failed']);

const normalizeCallTarget = (value: unknown) =>
  normalizeCallNumber(value).toLowerCase().replace(/^\+/, '');

const getCallHistoryDialTarget = (data: any) => pickCounterpartNumber(data || {});

const isLiveDialpadSession = (session: any) =>
  !TERMINAL_DIALPAD_SESSION_STATUSES.has(String(session?.status || '').toLowerCase());

const CallHistory = ({
  embedded = false,
  tableOnly = false,
  initialActiveTab = 'Total Calls',
  initialDateFilter,
  initialFilters = EMPTY_CALL_HISTORY_FILTERS,
  fetcherKey = 'callListingLog',
  tableMaxHeight,
  tableCustomClass = '',
}: CallHistoryProps = {}) => {
  const tableRef = useRef<any>(null);
  const { user } = useUser();
  const navigate = useNavigate();

  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>(initialFilters);
  const [dropdownVal, setDropdownVal] = useState(() =>
    getCallHistoryDropdownValue(initialDateFilter),
  );
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState(initialActiveTab);

  const [drawerState, setDrawerState] = useState({
    department: false,
    IVR: false,
    QUEUE: false,
    transcription: false,
    recap: false,
  });
  const [transcriptionState, setTranscriptionState] = useState({ url: '', src: '', callUuid: '' });
  /* The call the AI Recap drawer is showing. Holds the transcript file too,
     because a recap can only be generated for a call that was transcribed. */
  const [recapState, setRecapState] = useState<{ callUuid: string; transcriptFile: string }>({
    callUuid: '',
    transcriptFile: '',
  });

  const [rowData, setRowData] = useState({});
  const [recordingUrl, serRecordingUrl] = useState<any>('');
  const [modalState, setModalState] = useState<any>(false);
  const [selectedAiCallUuid, setSelectedAiCallUuid] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const { features } = useCompanyFeatures();
  const canShowTranscriptionAction = Boolean(
    features?.plan_features?.advance_call_management?.access?.TRANSCRIPTION,
  );
  const [selectedFilters, setSelectedFilters] = useState<any>({});
  const SITE_UUID_TEMP = selectedFilters?.site?.value;
  const callLogActionAccess = features?.plan_features?.reports?.action || {};
  const filterRef = useRef<any>(null);
  const { makeCall, sessions } = useDialpad();
  /* Whether this person may play this particular recording, on top of the
     plan permission above. */
  const { canPlayRecording } = useRecordingAccess();
  const activeDialpadSessions = useMemo(
    () => Object.values(sessions || {}).filter(isLiveDialpadSession),
    [sessions],
  );
  const activeDialpadTargets = useMemo(() => {
    const targets = new Set<string>();
    activeDialpadSessions.forEach((session: any) => {
      const remoteNumber = normalizeCallTarget(session?.remoteNumber);
      const extension = normalizeCallTarget(session?.extension);
      if (remoteNumber) targets.add(remoteNumber);
      if (extension) targets.add(extension);
    });
    return targets;
  }, [activeDialpadSessions]);
  const iamOnCall = activeDialpadSessions.length > 0;

  const isOnCallWithUser = useCallback(
    (data: any) => {
      const target = normalizeCallTarget(getCallHistoryDialTarget(data));
      return Boolean(target && activeDialpadTargets.has(target));
    },
    [activeDialpadTargets],
  );

  const handleMakeCall = useCallback(
    (data: any) => {
      if (iamOnCall || isOnCallWithUser(data)) return;

      const normalizedNumber = pickCounterpartNumber(data || {});
      if (!normalizedNumber) return;

      const displayCallerNumber = String(data?.display_caller_number ?? '').trim();
      const extraHeaders = [
        data?.via_did ? `X-CallerId: ${data?.via_did}` : '',
        data?.caller_id_number !== data?.display_caller_number && displayCallerNumber
          ? `X-DisplayNumber: ${displayCallerNumber}`
          : '',
      ].filter(Boolean) as string[];

      makeCall(normalizedNumber, { extraHeaders });
    },
    [iamOnCall, isOnCallWithUser, makeCall],
  );
  const { users: extensionUsers = [] } = useUsersDirectory();
  const { data: selectedAiSession = null, isFetching: isLoadingAiSession } = useQuery({
    queryKey: ['callHistoryAiSession', selectedAiCallUuid],
    queryFn: () =>
      getSessionList({
        channel: 'call',
        callUuid: selectedAiCallUuid,
        limit: 1,
      }),
    select: (data) => data?.data?.data?.result?.rows?.[0] || null,
    enabled: Boolean(selectedAiCallUuid),
  });
  const filterFields = useMemo(
    () =>
      [
        {
          type: 'select',
          key: 'direction',
          label: 'Call Type',
          placeholder: 'Select Call Type',
          options: CALL_TYPE,
        },

        {
          type: 'text',
          key: 'contact_name',
          label: 'Contact Name',
          placeholder: 'Enter Contact name',
        },
        {
          type: 'text',
          key: 'phone',
          label: 'Contact Phone Number',
          placeholder: 'Enter Phone Number',
        },
        {
          type: 'select',
          key: 'status',
          label: 'Status',
          placeholder: 'Select Status',
          options: STATUS_TYPE,
        },
      ].filter(Boolean),
    [],
  );

  const handleFilterChange = useCallback((data: any) => {
    const transformed = transFilterObject(data);
    const cleaned = transformed.map((item) => {
      if (item?.key === 'phone' && typeof item?.value === 'string') {
        return { ...item, value: item.value.replace(/\s+/g, '') };
      }
      return item;
    });
    setFilters(cleaned);
  }, []);

  const handleFilterSelect = useCallback((data: any) => {
    setSelectedFilters(data);
  }, []);

  const handleRefetchTableData = async () => {
    if (tableRef?.current) {
      setIsLoading(true);
      try {
        await tableRef.current.refetchTable();
      } finally {
        setIsLoading(false);
      }
    }
  };

  const formatCallLogsForCSV = (data = []) => {
    return data?.map((row: any) => ({
      Date: convertDateFormateApis(row?.start_stamp, 'MMM DD hh:mm A'),
      From: normalizeCallNumber(row?.caller_id_number) || '',
      DID: row?.via_did || '',
      To:
        row?.direction === 'Outbound'
          ? normalizeCallNumber(row?.destination_number)
          : row?.forward_name
            ? `${row?.forward_name} (${row?.forward_value || ''})`
            : normalizeCallNumber(row?.destination_number) || 'Unknown',
      Status: row?.status?.toLowerCase()?.replaceAll('_', ' ') || '---',
      Duration: row?.billsectotal
        ? formatSecondsToMMSS(Number(row?.billsectotal))
        : row?.billsec?.slice(3) || '00:00',
      'Wait Time': formatCallWaitTime(row),
      Charge: row?.charge || '0.00',
    }));
  };

  const handleDownloadCSV = () => {
    if (!tableRef.current) return;

    const tableData = tableRef.current.getTableData();

    if (!tableData || tableData.length === 0) {
      handleAlert({ text: 'No data to download', type: 'success' });
      return;
    }
    const formattedData = formatCallLogsForCSV(tableData);

    downloadCSV(formattedData, 'call');
  };

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
    setFilters([]);
    setSelectedFilters({});
  };

  const handleOpenAudio = useCallback((src: string) => {
    serRecordingUrl(src);
    setModalState(true);
  }, []);
  const handleReset = useCallback(() => {
    setDropdownVal(getCallHistoryDropdownValue(initialDateFilter));
    filterRef?.current?.resetForm();
    setFilters(initialFilters);
    setSelectedFilters({});
    setActiveTab(initialActiveTab);
  }, [initialActiveTab, initialDateFilter, initialFilters]);
  const queries = useQueries({
    queries: FORWARD_TYPES_ARR.map((type) => ({
      queryKey: ['forwardActionType-call-forwarding', SITE_UUID_TEMP, type],
      queryFn: () =>
        forwardActionType({
          page: 1,
          limit: 1000,
          filters: [],
          search: '',
          site_uuid: SITE_UUID_TEMP,
          type,
        }),
      enabled: !!SITE_UUID_TEMP,
      select: (data: any) => data?.data?.data?.result?.rows || [],
    })),
  });
  const forwardActionTypeData: any = queries?.map((query) => query.data);

  const [
    // extensionList = [],
    departmentList = [],
    //  IVRList = [],
    //   queueList = []
  ] = forwardActionTypeData;

  const tableExtraParams = useMemo(
    () => ({
      filter: filters,
      filter_date: {
        from: dropdownVal?.value?.from,
        to: dropdownVal?.value?.to,
        timezone: dropdownVal?.value?.timezone,
      },
    }),
    [dropdownVal?.value?.from, dropdownVal?.value?.to, filters],
  );

  // Badge counts must stay stable across tabs, so they're fetched from an
  // unfiltered query — the main table's call_stats response is scoped to
  // whatever `direction` filter the active tab applies, which would zero out
  // every other tab's count.
  const { data: callStats = null } = useQuery({
    queryKey: ['callHistoryStats', dropdownVal?.value?.from, dropdownVal?.value?.to],
    queryFn: () =>
      callList({
        page: 1,
        limit: 1,
        filter_date: {
          from: dropdownVal?.value?.from,
          to: dropdownVal?.value?.to,
          timezone: dropdownVal?.value?.timezone,
        },
      }),
    select: (res: any) => res?.data?.data?.result?.call_stats || null,
    enabled: !tableOnly,
  });

  const showMoreCallRows = useCallback((row: any) => row?.count > 1, []);

  const makeCallSubRowPayload = useCallback((row: any) => ({ sipcall_id: row?.sipcall_id }), []);

  const columns = useMemo(
    () => [
      {
        header: 'Date',
        accessorKey: 'start_stamp',
        cell: ({ row }: any) => {
          const data = row?.original;
          const type = data?.forward_type;
          let displayDirection = data?.direction;

          if (type === ACTIVITYLIST?.VOICEMAIL) {
            displayDirection = ACTIVITYLIST?.Voicemail;
          } else if (type === ACTIVITYLIST?.MESSAGE) {
            displayDirection = ACTIVITYLIST?.Announcement;
          } else if (
            data?.direction === ACTIVITYLIST?.Inbound &&
            (timeStringToSeconds(data?.billsec) ?? 0) === 0 &&
            data?.is_voicemail === 0
          ) {
            displayDirection = ACTIVITYLIST?.Missed;
          } else {
            displayDirection = data?.direction;
          }

          return (
            <CustomTooltip text={displayDirection} side="right">
              <span className="inline-flex items-center gap-2 w-fit">
                {CALL_DIRECTIONS[displayDirection]}
                {convertDateFormateApis(data?.start_stamp, 'MMM DD, hh:mm A')}
              </span>
            </CustomTooltip>
          );
        },
      },
      {
        header: 'From',
        accessorKey: 'caller_id_number',
        cell: ({ row }: any) => {
          const data = row?.original;

          return (
            <span>
              {data?.caller_id_number !== data?.display_caller_number ? (
                data?.direction === 'Outbound' ? (
                  <span className="flex flex-col">
                    {data?.from_display_name || 'Unknown'}
                    <span className="flex items-center">
                      <Icon name="Grid" className="w-3 h-3 text-grey-500" />
                      <small className="italic">{`(${data?.extension || 'Unknown'})`}</small>
                    </span>
                  </span>
                ) : (
                  <ContactNumber number={data?.display_caller_number} />
                )
              ) : (
                <span className="flex items-center gap-1">
                  <ContactNumber number={data?.display_caller_number} />
                </span>
              )}
            </span>
          );

          //commented as per internal discussion do no delete
          // return data?.forward_type == 'CAMPAIGN' || data?.forward_type == 'QUEUE' ? (
          //   <span>{data?.forward_name}</span>
          // ) : (
          //   <span>
          //     {data?.caller_id_number !== data?.display_caller_number ? (
          //       data?.direction === 'Outbound' ? (
          //         <span className="flex flex-col">
          //           {extensionObj[data?.extension] || 'Unknown'}
          //           <span className="flex items-center">
          //             <Icon name="Grid" className="w-3 h-3 text-grey-500" />
          //             <small className="italic">{`(${data?.extension || 'Unknown'})`}</small>
          //           </span>
          //         </span>
          //       ) : (
          //         <NumberWithFlag number={data?.display_caller_number} />
          //       )
          //     ) : (
          //       <span className="flex items-center gap-1">
          //         <NumberWithFlag number={data?.display_caller_number} />
          //       </span>
          //     )}
          //   </span>
          // );
        },
      },
      {
        header: 'DID',
        accessorKey: 'via_did',
        cell: ({ row }: any) => {
          const data = row?.original;
          return data?.via_did?.length === 4 ? (
            <span className="flex flex-col">
              <div className="flex gap-1 items-center">
                <Icon name="Grid" className="w-3 h-3 text-grey-500" />
                {data?.caller_id_number
                  ? getUserNameByExtension(
                      extensionUsers,
                      data.caller_id_number,
                      data.caller_id_number,
                    )
                  : '---'}
              </div>

              <small className="italic">{`(${data?.caller_id_number || 'Unknown'})`}</small>
            </span>
          ) : (
            <NumberWithFlag number={data?.via_did} />
          );
        },
      },
      {
        header: 'To',
        accessorKey: 'display_caller_number',
        cell: ({ row }: any) => {
          const data = row?.original;

          const selectedDepartment =
            data?.forward_type === 'DEPARTMENT'
              ? departmentList?.find((item: any) => item?.uuid === data?.forward_value)
              : null;
          const callDirection = data?.direction;

          if (callDirection === 'Outbound') {
            return (
              <span className="flex flex-col gap-0.5">
                {data?.contact_name ? (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-medium text-[#091A3A]">{data?.contact_name}</span>
                    {data?.contact_type ? (
                      <span className="inline-flex items-center rounded bg-[#EFF8FF] border border-[#B2DDFF] px-1.5 py-0.5 text-[10px] font-bold text-[#175CD3] uppercase tracking-wider">
                        {data?.contact_type}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                <div className="flex gap-1 items-center">
                  {data?.forward_type === 'CAMPAIGN' && (
                    <span className="flex justify-center">{FORWARD_ICONS[data?.forward_type]}</span>
                  )}
                  <ContactNumber number={data?.display_caller_number} />
                  {data?.forward_type?.toLowerCase() === 'conference' && (
                    <CustomTooltip text="Conference">
                      <span className="flex items-center text-[#175CD3] cursor-pointer ml-1">
                        <Merge className="w-4 h-4" />
                      </span>
                    </CustomTooltip>
                  )}
                </div>
              </span>
            );
          } else {
            if (!data?.forward_type) {
              return (
                <span className="flex flex-col">
                  {data?.to_display_name || 'Unknown'}
                  <span className="flex items-center">
                    <Icon name="Grid" className="w-3 h-3 text-grey-500" />
                    <small className="italic">{`(${data?.display_caller_number || 'Unknown'})`}</small>
                  </span>
                </span>
              );
            }
            const type =
              data?.forward_type === ACTIVITYLIST?.MESSAGE
                ? ACTIVITYLIST.ANNOUNCEMENT
                : data?.forward_type;
            return (
              <span className="flex flex-col  items-start">
                <div className="flex gap-1 items-center">
                  <span className="flex justify-center">{FORWARD_ICONS[type]}</span>
                  {data?.forward_type === 'DEPARTMENT' && data?.destination_number ? (
                    data?.to_display_name || data?.forward_name
                  ) : selectedDepartment?.name ? (
                    selectedDepartment?.name
                  ) : data?.forward_type === 'DEPARTMENT' ||
                    data?.forward_type === 'IVR' ||
                    data?.forward_type === 'QUEUE' ? (
                    <span
                      className={
                        data?.forward_type === 'DEPARTMENT'
                          ? ''
                          : 'text-ucass-active hover:underline cursor-pointer'
                      }
                      onClick={() => {
                        if (data?.forward_type === 'DEPARTMENT') {
                          // setDrawerState((prev) => ({ ...prev, department: true }));
                        } else if (data?.forward_type === 'IVR') {
                          setDrawerState((prev) => ({ ...prev, IVR: true }));
                        } else if (data?.forward_type === 'QUEUE') {
                          setDrawerState((prev) => ({ ...prev, QUEUE: true }));
                        }

                        setRowData({
                          ...row?.original,
                          contactId: row?.original?.sipcall_id,
                          callID: row?.original?.sipcall_id,
                        });
                      }}
                    >
                      {data?.forward_name}
                    </span>
                  ) : (
                    data?.forward_name
                  )}
                  {data?.forward_type?.toLowerCase() === 'conference' && (
                    <CustomTooltip text="Conference">
                      <span className="flex items-center text-[#175CD3] cursor-pointer ml-1">
                        <Merge className="w-4 h-4" />
                      </span>
                    </CustomTooltip>
                  )}
                </div>
                {data?.forward_type === 'EXTENSION' || data?.forward_type === 'VOICEMAIL' ? (
                  <small className="italic">{`(${data?.forward_value})`}</small>
                ) : data?.forward_type === 'DEPARTMENT' && data?.destination_number ? (
                  <small className="italic">{`(${data?.destination_number})`}</small>
                ) : null}
              </span>
            );
          }
        },
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }: any) => {
          const data = row?.original;
          const status =
            data?.status === 'SUCCESS'
              ? 'answered'
              : data?.status?.toLowerCase()?.replaceAll('_', ' ') || '---';
          /* Call monitoring's verdict on the call, written by the API once the
             transcript has been read through. Shown only when it exists, so
             a call that was never transcribed looks exactly as before. */
          const sentiment = String(data?.sentiment || '')
            .trim()
            .toLowerCase();
          const sentimentTone =
            sentiment === 'negative'
              ? 'bg-red-50 text-red-700 border-red-200'
              : sentiment === 'positive'
                ? 'bg-green-50 text-green-700 border-green-200'
                : 'bg-gray-50 text-gray-600 border-gray-200';
          return (
            <div className="w-full flex items-center gap-1.5 flex-wrap">
              <div
                className={`flex items-center gap-1 text-[12px] text capitalize rounded-full px-2 py-0.5 ${handleStatus(status)}`}
              >
                {status}
              </div>
              {['positive', 'neutral', 'negative'].includes(sentiment) ? (
                <span
                  title="Call monitoring: how the call read overall"
                  className={`text-[11px] capitalize rounded-full border px-2 py-0.5 ${sentimentTone}`}
                >
                  {sentiment}
                </span>
              ) : null}
            </div>
          );
        },
      },
      {
        /* What the call sounded like, from the switch's own RTP figures
           (call-quality.ts). A call the switch never measured - never
           connected, or before 9 Sep 2026 - shows a dash, not a guess. */
        header: 'Quality',
        accessorKey: 'mos',
        cell: ({ row }: any) => <CallQualityBadge row={row?.original} />,
      },
      {
        header: 'Duration',
        accessorKey: 'billsectotal',
        cell: ({ row }: any) => {
          const data = row?.original;
          return data?.billsectotal ? (
            formatSecondsToMMSS(Number(data?.billsectotal || 0))
          ) : (
            <span>{data?.billsec?.slice(3)}</span>
          );
        },
      },
      {
        header: 'Wait Time',
        accessorKey: 'wait_time',
        cell: ({ row }: any) => {
          return <span>{formatCallWaitTime(row?.original)}</span>;
        },
      },
      {
        header: 'Charge',
        accessorKey: 'chargeTotal',
        cell: ({ row }: any) => {
          const data = row?.original;
          return data?.chargeTotal ? data?.chargeTotal : data?.charge ? data?.charge : 0.0;
        },
      },
      {
        header: 'Actions',
        accessorKey: 'action',
        cell: ({ row }: any) => {
          const data = row?.original;
          const number = pickCounterpartNumber(data || {});
          const hasRecording = data?.recording_file || null;
          /* Same reasoning as canTryRecap just below, and for the same
             reason: transcript_file is NULL for most real calls (the
             upload callback that fills it in 404s), but the transcript
             usually exists on the switch's disk regardless - the recap
             backend derives the file name from the call id and finds it
             either way. Gating on the column would greyed-out this icon on
             exactly the calls people just made.
             *
             * NOT answer_stamp: this endpoint (CallListRepository.getCallListNew)
             * never selects that column at all - verified directly against the
             * deployed repository, it is simply absent from every row - so a
             * check like `Boolean(data?.answer_stamp)` is always false here and
             * would silently disable this for every real call. billsec on this
             * endpoint is SEC_TO_TIME-formatted ("00:00:54"), which is why this
             * goes through timeStringToSeconds rather than a bare Number(). */
          const hasTranscription = (timeStringToSeconds(data?.billsec) ?? 0) > 0;
          /* A recap needs a transcript, but NOT a transcript_file column.
             That column is filled in by a callback that currently 404s, so
             recent calls have a transcript sitting on the switch's disk and
             an empty column. The server derives the file name from the call
             id and finds it either way, so gating the button on the column
             would hide the feature on exactly the calls people just made.
             Answered calls are offered instead; the panel says plainly when
             no transcript turns up. */
          const canTryRecap = (timeStringToSeconds(data?.billsec) ?? 0) > 0;

          const recordingSrcUrl = data?.recording_file
            ? `${MEDIA_URL}/${user?.company_info?.uuid}/recording/${data.recording_file}`
            : '';

          return (
            /* One quiet toolbar per row. The actions used to be up to seven
               differently coloured circles, with unavailable ones as grey
               blobs, so every row shouted. Now: grey icons on a light pill,
               each turns its own colour on hover, unavailable ones are faded
               (the tooltip says why), the most used (call, message) come
               first and Block sits last behind a divider. They are real
               buttons, so Tab and Enter reach them. */
            <span className="mcm-call-actions">
              {callLogActionAccess?.call && (
                <CustomTooltip text={'Call'} side="top">
                  <button
                    type="button"
                    aria-label="Call"
                    aria-disabled={iamOnCall || isOnCallWithUser(data)}
                    className={callActionClass('green', iamOnCall || isOnCallWithUser(data))}
                    onClick={() => handleMakeCall(data)}
                  >
                    <Phone className="h-4 w-4" strokeWidth={2} />
                  </button>
                </CustomTooltip>
              )}
              {callLogActionAccess?.sms && (
                <CustomTooltip text="SMS" side="top">
                  <button
                    type="button"
                    aria-label="SMS"
                    className={callActionClass('blue')}
                    onClick={() => {
                      navigate(`/inbox?formState=contact&number=${number}`);
                    }}
                  >
                    <MessageSquareText className="h-4 w-4" strokeWidth={2} />
                  </button>
                </CustomTooltip>
              )}
              {callLogActionAccess?.call_recording_listen && canPlayRecording(data).allowed && (
                <CustomTooltip text={hasRecording ? 'Play' : 'No recording available'} side="top">
                  <button
                    type="button"
                    aria-label="Play recording"
                    aria-disabled={!hasRecording}
                    className={callActionClass('sky', !hasRecording)}
                    onClick={() => {
                      if (!hasRecording) return;
                      handleOpenAudio(recordingSrcUrl);
                    }}
                  >
                    <Play className="h-4 w-4" strokeWidth={2} />
                  </button>
                </CustomTooltip>
              )}
              {canShowTranscriptionAction && (
                <CustomTooltip
                  text={
                    hasTranscription
                      ? 'Call Intelligence'
                      : 'Call was not answered, so no transcript'
                  }
                  side="top"
                >
                  <button
                    type="button"
                    aria-label="Call Intelligence"
                    aria-disabled={!hasTranscription}
                    onClick={() => {
                      if (!hasTranscription) return;
                      const url = `${MEDIA_URL}/${user?.company_info?.uuid}/recording/${data?.transcript_file}`;
                      const src = data?.recording_file
                        ? `${MEDIA_URL}/${user?.company_info?.uuid}/recording/${data.recording_file}`
                        : '';
                      setTranscriptionState({
                        url,
                        src,
                        callUuid: String(data?.xml_cdr_uuid || '').trim(),
                      });
                      setDrawerState((prev) => ({ ...prev, transcription: true }));
                    }}
                    className={callActionClass('purple', !hasTranscription)}
                  >
                    <FileText className="h-4 w-4" strokeWidth={2} />
                  </button>
                </CustomTooltip>
              )}
              {canShowTranscriptionAction && (
                <CustomTooltip
                  text={canTryRecap ? 'AI Recap' : 'Call was not answered, so no recap'}
                  side="top"
                >
                  <button
                    type="button"
                    aria-label="AI Recap"
                    aria-disabled={!canTryRecap}
                    onClick={() => {
                      if (!canTryRecap) return;
                      setRecapState({
                        callUuid: String(data?.xml_cdr_uuid || '').trim(),
                        transcriptFile: String(data?.transcript_file || '').trim(),
                      });
                      setDrawerState((prev) => ({ ...prev, recap: true }));
                    }}
                    className={callActionClass('amber', !canTryRecap)}
                  >
                    <Sparkles className="h-4 w-4" strokeWidth={2} />
                  </button>
                </CustomTooltip>
              )}
              {data?.ai_session_id && (
                <CustomTooltip text={'AI Conversation'} side="top">
                  <button
                    type="button"
                    aria-label="AI Conversation"
                    className={callActionClass('indigo')}
                    onClick={() => setSelectedAiCallUuid(String(data.ai_session_id || '').trim())}
                  >
                    <Bot className="h-4 w-4" strokeWidth={2} />
                  </button>
                </CustomTooltip>
              )}
              <span className="mcm-call-actions__divider" aria-hidden="true" />
              {/* Block the outside party of this call, the way the reference
                  products block from the conversation in front of you. */}
              <BlockNumberButton
                number={number}
                source="call-history"
                className="!h-8 !w-8 !rounded-md !bg-transparent !text-gray-500 hover:!bg-red-50 hover:!text-red-600"
              />
            </span>
          );
        },
      },
    ],
    [
      canShowTranscriptionAction,
      callLogActionAccess?.call,
      callLogActionAccess?.call_recording_listen,
      callLogActionAccess?.sms,
      departmentList,
      extensionUsers,
      handleMakeCall,
      handleOpenAudio,
      iamOnCall,
      isOnCallWithUser,
      navigate,
      user?.company_info?.uuid,
    ],
  );
  const tabs = [
    { label: 'Total Calls', count: callStats?.total_calls || 0 },
    { label: 'Answered Calls', count: callStats?.inbound_calls || 0 },
    { label: 'Outgoing Calls', count: callStats?.outbound_calls || 0 },
    { label: 'Missed Calls', count: callStats?.missed_calls || 0 },
    { label: 'Voicemails', count: callStats?.voicemail || 0 },
    /* Calls the block list stopped. Kept out of Missed on the server, so a
       blocked caller never looks like somebody the team failed to answer. */
    { label: 'Blocked', count: callStats?.blocked_calls || 0 },
  ];
  const handleTabClick = (tab: string) => {
    let temp = '';
    if (tab === 'Total Calls') {
      temp = '';
    } else if (tab === 'Answered Calls') {
      temp = 'Inbound';
    } else if (tab === 'Outgoing Calls') {
      temp = 'Outbound';
    } else if (tab === 'Missed Calls') {
      temp = 'Missed';
    } else if (tab === 'Voicemails') {
      temp = 'Voicemail';
    } else if (tab === 'Blocked') {
      temp = 'Blocked';
    }
    if (temp) {
      setFilters([
        {
          key: 'direction',
          value: temp,
        },
      ]);
    } else {
      setFilters([]);
    }
    setActiveTab(tab);
  };

  const Filters = (
    <div className="flex gap-2 filters ">
      <div className="w-full sm:w-52 lg:w-60">
        <Input
          placeholder="Search calls"
          className="pl-10 h-9 min-h-9 rounded-lg"
          value={search}
          onChange={(e) => {
            const value = e.target.value;
            if (value.startsWith(' ')) return;
            setSearch(e.target.value);
          }}
          IconPosition="left-0 pl-2 inset-y-0"
          // maxLength={50}
          Icon={<SearchLine className="text-gray-500" />}
        />
      </div>
      <DateDropdown
        {...{
          dropdownVal,
          setDropdownVal,
        }}
      />
      {/* Quiet outline buttons, each named on hover; they used to be three
          blue-bordered squares louder than the report itself. Filter stays
          lit while its row is open. */}
      <Button
        type="button"
        variant="outline"
        title="Refresh"
        aria-label="Refresh"
        onClick={() => handleRefetchTableData()}
        className={REPORT_TOOL_BUTTON}
      >
        {isLoading ? (
          <Loader2 className="h-[18px] w-[18px] animate-spin" />
        ) : (
          <RefreshCw className="h-[18px] w-[18px]" strokeWidth={2} />
        )}
      </Button>
      <Button
        type="button"
        variant="outline"
        title="Download CSV"
        aria-label="Download CSV"
        onClick={handleDownloadCSV}
        className={REPORT_TOOL_BUTTON}
      >
        <Download className="h-[18px] w-[18px]" strokeWidth={2} />
      </Button>
      <Button
        type="button"
        variant="outline"
        title={isFilter ? 'Hide filters' : 'Filters'}
        aria-label="Filters"
        aria-pressed={isFilter}
        onClick={handleFilter}
        className={`${REPORT_TOOL_BUTTON} ${isFilter ? '!border-primary !bg-primary/10 !text-primary' : ''}`}
      >
        <ListFilter className="h-[18px] w-[18px]" strokeWidth={2} />
      </Button>
    </div>
  );

  const callHistoryContent = (
    <div className={`w-full flex flex-col gap-2 ${embedded ? '' : 'p-3'}`}>
      {!tableOnly && (
        /* The six counts sit on one row on a laptop (they used to wrap, leaving
           Blocked alone on a second line and pushing the table down to a
           single visible row). Each has its own picture and colour so the
           row can be read at a glance; the chosen one is outlined. Columns
           follow the card's own width (container query), not the window:
           this app's xl breakpoint is 1500px, so a 1280px laptop got two
           rows of three. */
        <div className="@container mb-1">
          <div className="grid grid-cols-2 gap-2.5 @lg:grid-cols-3 @3xl:grid-cols-6">
            {tabs.map((tab) => {
              const look = CALL_TAB_LOOK[tab.label] || CALL_TAB_LOOK['Total Calls'];
              const Glyph = look.icon;
              const isActive = activeTab === tab.label;
              return (
                <button
                  type="button"
                  key={tab.label}
                  aria-pressed={isActive}
                  onClick={() => handleTabClick(tab.label)}
                  title={tab.label}
                  className={`group flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-left transition-all duration-200 ${
                    isActive
                      ? 'border-primary bg-primary/5 ring-2 ring-primary/15 dark:bg-primary/10'
                      : 'border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm dark:border-gray-700 dark:bg-transparent dark:hover:border-gray-600'
                  }`}
                >
                  <span className="flex min-w-0 items-center justify-between gap-2">
                    <span
                      className={`truncate text-xs font-semibold ${
                        isActive ? 'text-primary' : 'text-gray-600 dark:text-muted-foreground'
                      }`}
                    >
                      {look.short}
                    </span>
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${look.chip}`}
                    >
                      <Glyph className="h-4 w-4" strokeWidth={2} aria-hidden />
                    </span>
                  </span>
                  <span className="text-[22px] font-bold leading-tight tabular-nums text-gray-900 dark:text-foreground">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <TableManager
        {...{
          tableRef,
          fetcherKey,
          fetcherFn: callList,
          columns,
          search,
          extraParams: tableExtraParams,
          emptyTablePlaceholder: 'No call records found',
          descriptionEmptyTable: 'Start making or receiving calls to generate call logs.',
          /* On its own page the table is nearly a window tall and scrolls
             inside; the page scrolls to bring it up. Embedded callers keep
             the height they pass. */
          tableMaxHeight:
            tableMaxHeight ?? (embedded ? undefined : 'max(400px, calc(100vh - 230px))'),
          customClass: `mcm-call-history-table ${tableCustomClass}`,

          //for extra row
          hasSubRows: true,
          showMoreData: showMoreCallRows,
          makeSubRowPayload: makeCallSubRowPayload,
          subRowsMutateFn: callListById,
          subRowsMutateKey: 'callListById',
          isFilter,
          filterFields,
          handleFilterChange,
          handleReset,
          filterRef,
          handleFilterSelect,
        }}
      />
      <AudioModal
        modalState={modalState}
        setModalState={setModalState}
        srcUrl={recordingUrl}
        serRecordingUrl={serRecordingUrl}
      />
      {drawerState?.IVR && (
        <SideDrawer
          isTab
          isOpen={drawerState?.IVR}
          handleClose={() => setDrawerState((prev) => ({ ...prev, IVR: false }))}
          content={<IVRDetailsView rowData={rowData} />}
        />
      )}
      {drawerState?.department && (
        <SideDrawer
          isTab
          isOpen={drawerState?.department}
          handleClose={() => setDrawerState((prev) => ({ ...prev, department: false }))}
          content={
            <DepartmentDetailsView
              notesTab={false}
              showOnlyDepartmentInfo={true}
              rowData={rowData}
            />
          }
        />
      )}
      {drawerState?.QUEUE && (
        <SideDrawer
          isTab
          isOpen={drawerState?.QUEUE}
          handleClose={() => setDrawerState((prev) => ({ ...prev, QUEUE: false }))}
          content={<QueueDetailsView rowData={rowData} />}
        />
      )}
      {drawerState?.recap && (
        <SideDrawer
          isHeader
          isOpen={drawerState?.recap}
          title="AI Recap"
          backgroundStyle="bg-transparent"
          handleClose={() => setDrawerState((prev) => ({ ...prev, recap: false }))}
          content={
            <div className="p-3">
              <AiCallRecap
                callUuid={recapState.callUuid}
                transcriptFile={recapState.transcriptFile}
              />
            </div>
          }
        />
      )}

      {drawerState?.transcription && (
        <SideDrawer
          isHeader
          isOpen={drawerState?.transcription}
          title="Call Intelligence"
          backgroundStyle="bg-transparent"
          handleClose={() => setDrawerState((prev) => ({ ...prev, transcription: false }))}
          content={
            <TranscriptInfo
              initialData={transcriptionState.src}
              transcriptSrcURL={transcriptionState.url}
              callUuid={transcriptionState.callUuid}
              setTranscriptionState={setTranscriptionState}
            />
          }
        />
      )}
      {selectedAiCallUuid ? (
        <AiSessionDetailDrawer
          session={selectedAiSession}
          isLoading={isLoadingAiSession}
          onClose={() => setSelectedAiCallUuid('')}
        />
      ) : null}
    </div>
  );

  if (embedded) {
    return (
      <div className="flex min-h-0 w-full flex-col gap-3">
        {!tableOnly && (
          <div className="flex flex-wrap items-center justify-end gap-2">{Filters}</div>
        )}
        {callHistoryContent}
      </div>
    );
  }

  return (
    <ReportsPageLayout filters={Filters} compact icon={History}>
      {callHistoryContent}
    </ReportsPageLayout>
  );
};

export default CallHistory;
