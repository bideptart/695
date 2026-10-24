import { Link } from 'react-router-dom';
import { useCallback, useRef, useState } from 'react';
import { ReportsPageLayout } from '../../reports-content-layout';
import { ReportSearchContext, useReportDropdown, useReportPersonFilter } from '../../report-range';
// import { useGetExtensions } from '@/hooks/common';
import useDebounce from '@/hooks/use-debounce';
import { callReportAgentList } from '@/services/api';
import DateDropdown from '@/components/custom/date-dropdown';
import { dropdownCallInitialVal } from '@/components/custom/date-dropdown/constant';
import { Loader2 } from 'lucide-react';
import TableManager from '@/components/custom/table-manager';
import { Input } from '@/components/ui/input';
import { SearchLine } from '@/assets/icons';
import { Button } from '@/components/ui/button';
import { Icon } from '@/assets/icons/icon';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AgentBreaksTab, AgentDayTab } from './agent-day-tabs';

/* "mm:ss" from the seconds the report returns (`*_raw`); whole minutes only
   when an older backend sends no seconds. */
const mmss = (rawSeconds: unknown, minutes: unknown) => {
  const raw = Number(rawSeconds);
  const total = Number.isFinite(raw) && rawSeconds !== null && rawSeconds !== undefined ? Math.max(0, Math.round(raw)) : Math.max(0, Number(minutes) || 0) * 60;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const AgentReports = ({
  personHref,
  allRoles = false,
}: {
  personHref?: (row: { uuid?: string; extension?: string }) => string | null;
  /** Ask for every person with an extension, not only AGENT-role users: sent
      only where the gateway announces it (capability agents-all-roles), as
      tenant-api refuses unknown keys without that gateway kit. */
  allRoles?: boolean;
} = {}) => {
  const tableRef = useRef<any>(null);
  // const extensionObj: any = {};
  const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  /* Analytics hosts this screen with the page's own range (?range=), so a
     saved view reopens on its dates; elsewhere it keeps its own. */
  const [dropdownVal, setDropdownVal] = useReportDropdown(dropdownCallInitialVal);
  /* Analytics cuts the list to the people the viewer may see. */
  const personFilter = useReportPersonFilter();
  /* Calls: the existing per-agent call counts. Day: where each agent's day
     went (from the duty history). Breaks: every break with its allowance. */
  const [view, setView] = useState<'calls' | 'day' | 'breaks'>('calls');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 1000);
  // const { data: dataExtensionsList } = useGetExtensions({
  //   page: 1,
  //   limit: 99999,
  //   filters: [],
  //   search: '',
  //   displayType: 'dropdown',
  // });

  const [isLoading, setIsLoading] = useState(false);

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

  // dataExtensionsList?.forEach(
  //   (item: any) =>
  //     (extensionObj[item?.extension] =
  //       `${item?.first_name}${item?.last_name ? ` ${item?.last_name}` : ''}`),
  // );

  const selectRows = useCallback(
    (data: any) => {
      const rows: any[] = data?.data?.data?.result?.rows || [];
      const needle = debouncedSearch.trim().toLowerCase();
      return rows.filter((r) => {
        if (personFilter && !personFilter({ uuid: r?.uuid, user_uuid: r?.user_uuid, extension: r?.extension })) return false;
        if (!needle) return true;
        return [r?.first_name, r?.last_name, `${r?.first_name || ''} ${r?.last_name || ''}`, r?.extension]
          .some((v) => String(v || '').toLowerCase().includes(needle));
      });
    },
    [debouncedSearch, personFilter],
  );

  const columns = [
    {
      header: 'Name',
      accessorKey: 'first_name',
      cell: ({ row }: any) => {
        const data = row?.original;
        const name = [data?.first_name, data?.last_name].filter(Boolean).join(' ');
        const to = personHref ? personHref({ uuid: data?.user_uuid || data?.uuid, extension: data?.extension }) : null;
        return to ? (
          <Link to={to} className="ab-plink" title={`Open ${name}’s reports`}>
            {name}
          </Link>
        ) : (
          name
        );
      },
    },
    {
      header: 'Total Calls',
      accessorKey: 'stats',
      cell: ({ row }: any) => {
        const data = row?.original;
        return data?.stats?.total_calls || 0;
      },
    },
    {
      header: 'Outgoing Calls',
      accessorKey: 'stats',
      cell: ({ row }: any) => {
        const data = row?.original;
        return data?.stats?.outgoing_calls || 0;
      },
    },
    {
      header: 'Answered Calls',
      accessorKey: 'stats',
      cell: ({ row }: any) => {
        const data = row?.original;
        return data?.stats?.answered_calls || 0;
      },
    },

    {
      header: 'Time on Calls (mm:ss)',
      accessorKey: 'stats',
      cell: ({ row }: any) => {
        const data = row?.original;
        return mmss(data?.stats?.time_on_calls_raw, data?.stats?.time_on_calls_minutes);
      },
    },

    {
      header: 'Incoming Calls',
      accessorKey: 'stats',
      cell: ({ row }: any) => {
        const data = row?.original;
        return data?.stats?.incoming_calls || 0;
      },
    },
    {
      header: 'Incoming Answered Calls',
      accessorKey: 'stats',
      cell: ({ row }: any) => {
        const data = row?.original;
        return data?.stats?.incoming_answered_calls || 0;
      },
    },
    {
      header: 'Time on Incoming Calls (mm:ss)',
      accessorKey: 'stats',
      cell: ({ row }: any) => {
        const data = row?.original;
        return mmss(data?.stats?.time_on_incoming_calls_raw, data?.stats?.time_on_incoming_calls_minutes);
      },
    },
  ];
  const Filters = (
    <div className="flex gap-2 filters">
      <Tabs value={view} onValueChange={(value) => setView(value as 'calls' | 'day' | 'breaks')}>
        <TabsList className="h-9">
          <TabsTrigger value="calls">Calls</TabsTrigger>
          <TabsTrigger value="day">Day</TabsTrigger>
          <TabsTrigger value="breaks">Breaks</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="w-full sm:w-52 lg:w-60">
        <Input
          placeholder="Search"
          className="pl-10 h-9 min-h-9 rounded-lg"
          value={search}
          onChange={(e) => {
            const value = e.target.value;
            if (value.startsWith(' ')) return;
            setSearch(e.target.value);
          }}
          IconPosition="left-0 pl-2 inset-y-0"
          Icon={<SearchLine className=" text-gray-700" />}
        />
      </div>
      <DateDropdown
        {...{
          dropdownVal,
          setDropdownVal,
        }}
      />
      <Button
        type="button"
        variant="outline"
        onClick={() => handleRefetchTableData()}
        className="cursor-pointer flex items-center justify-center min-h-9 min-w-9 max-w-9 max-h-9 rounded-lg w-9 h-9 bg-white border border-primary text-primary hover:bg-primary hover:text-white"
      >
        {isLoading ? (
          <Loader2 className="animate-spin" />
        ) : (
          <Icon name="Refresh" className="w-5 h-5" />
        )}
      </Button>
    </div>
  );

  return (
    <ReportSearchContext.Provider value={debouncedSearch}>
    <ReportsPageLayout filters={Filters}>
      <div className="w-full  p-3 flex flex-col gap-2">
        {view === 'day' ? (
          <AgentDayTab from={dropdownVal?.value?.from} to={dropdownVal?.value?.to} search={debouncedSearch} />
        ) : null}
        {view === 'breaks' ? (
          <AgentBreaksTab from={dropdownVal?.value?.from} to={dropdownVal?.value?.to} search={debouncedSearch} />
        ) : null}
        {view === 'calls' ? (
        <TableManager
          {...{
            tableRef,
            fetcherKey: 'callAgentList',
            fetcherFn: callReportAgentList,
            columns,
            select: selectRows,
            /* tenant-api's report/agents schema (schemas/Calls.js reportAgents)
               takes page, limit, sort, filter, filter_date, timezone and
               extensions, and refuses any other key: `filters` (plural) made it
               answer 422 for every account. The gateway reads its name search
               from `filters` only, so the search is done here, over one page
               of up to 200 people. */
            extraParams: {
              timezone: browserTimezone,
              filter_date: {
                from: dropdownVal?.value?.from,
                to: dropdownVal?.value?.to,
              },
              ...(debouncedSearch ? { page: 1, limit: 200 } : {}),
              ...(allRoles ? { all_roles: true } : {}),
            },
            /* Rows cut here (search, reach): the count is the rows shown, not the server's total. */
            recordCount: (res: any, shown: any[]) =>
              debouncedSearch.trim() || personFilter
                ? shown.length
                : Number(res?.data?.data?.result?.totalItems ?? res?.data?.data?.result?.total) || 0,
            emptyTablePlaceholder: 'No agent reports found',
            // descriptionEmptyTable: 'Start making or receiving calls to generate call logs.',
          }}
        />
        ) : null}
      </div>
    </ReportsPageLayout>
    </ReportSearchContext.Provider>
  );
};

export default AgentReports;
