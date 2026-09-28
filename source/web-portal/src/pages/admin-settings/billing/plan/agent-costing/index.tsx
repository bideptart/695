import CustomSelect from '@/components/custom/custom-select';
import TableManager from '@/components/custom/table-manager';
import { getAgentBillingList } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

type AgentBillingApiRow = {
  agent_uuid?: string;
  agentName?: string;
  channel?: string;
  cost_total_usd?: number;
  used_minutes?: number;
  used_messages?: number;
};

type AgentUsage = {
  id: string;
  agentId?: string;
  agentName?: string;
  channel?: string;
  totalCostUSD?: number;
  usedMinutes?: number;
  usedMessages?: number;
};

type SelectOption = {
  label: string;
  value: string;
};

const getAgentBillingRows = (response: any): AgentBillingApiRow[] => {
  const result =
    response?.data?.data?.result ??
    response?.data?.result ??
    response?.result ??
    response?.data?.agents ??
    response?.data ??
    [];

  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.rows)) return result.rows;
  if (Array.isArray(result?.agents)) return result.agents;

  return [];
};

const columns = [
  {
    header: 'Agent Name',
    accessorKey: 'agentName',
    cell: ({ row }: any) => {
      const isDeleted = row?.original?.deletedAt || row?.original?.deleted_at;
      return (
        <span className="flex items-center gap-2 max-w-full overflow-hidden">
          <span
            className="font-medium text-gray-900 truncate max-w-[170px] inline-block"
            title={row?.original?.agentName || 'Unknown'}
          >
            {row?.original?.agentName || 'Unknown'}
          </span>
          {isDeleted ? (
            <span className="inline-flex shrink-0 items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-ucass-red/10 text-ucass-red border border-ucass-red/20 select-none">
              Deleted
            </span>
          ) : null}
        </span>
      );
    },
  },
  {
    header: 'Type',
    accessorKey: 'channel',
    cell: ({ row }: any) => (
      <span className="capitalize">{row?.original?.channel || '--'}</span>
    ),
  },
  {
    header: 'Total USD',
    accessorKey: 'totalCostUSD',
    cell: ({ row }: any) => {
      const amount = Number(row?.original?.totalCostUSD || 0);
      return <span>${amount.toFixed(5)}</span>;
    },
  },
  {
    header: 'Used Minutes',
    accessorKey: 'usedMinutes',
    cell: ({ row }: any) => {
      const minutes = Number(row?.original?.usedMinutes || 0);
      return <span>{minutes.toLocaleString()}</span>;
    },
  },
  {
    header: 'Used Messages',
    accessorKey: 'usedMessages',
    cell: ({ row }: any) => {
      const messages = Number(row?.original?.usedMessages || 0);
      return <span>{messages.toLocaleString()}</span>;
    },
  },
];

const AgentCosting = () => {
  const [filterType, setFilterType] = useState<SelectOption | null>(null);
  const [sortBy, setSortBy] = useState<SelectOption | null>(null);

  const { data: agentList = [], isLoading } = useQuery({
    queryKey: ['getAgentBillingList'],
    queryFn: getAgentBillingList,
    select: getAgentBillingRows,
  });

  const rows = useMemo<AgentUsage[]>(() => {
    let list = agentList.map((agent) => ({
      ...agent,
      id: agent?.agent_uuid || '',
      agentId: agent?.agent_uuid || '',
      agentName: agent?.agentName || '--',
      channel: agent?.channel || '--',
      totalCostUSD: Number(agent?.cost_total_usd ?? 0),
      usedMinutes: Number(agent?.used_minutes ?? 0),
      usedMessages: Number(agent?.used_messages ?? 0),
    }));

    if (filterType?.value) {
      list = list.filter(
        (agent) => agent.channel.toLowerCase() === filterType.value.toLowerCase(),
      );
    }

    if (sortBy?.value === 'usd_asc') {
      list.sort((a, b) => a.totalCostUSD - b.totalCostUSD);
    } else if (sortBy?.value === 'usd_desc') {
      list.sort((a, b) => b.totalCostUSD - a.totalCostUSD);
    } else if (sortBy?.value === 'minutes_asc') {
      list.sort((a, b) => a.usedMinutes - b.usedMinutes);
    } else if (sortBy?.value === 'minutes_desc') {
      list.sort((a, b) => b.usedMinutes - a.usedMinutes);
    } else if (sortBy?.value === 'messages_asc') {
      list.sort((a, b) => a.usedMessages - b.usedMessages);
    } else if (sortBy?.value === 'messages_desc') {
      list.sort((a, b) => b.usedMessages - a.usedMessages);
    }

    return list;
  }, [agentList, filterType, sortBy]);

  return (
    <div className="h-full w-full flex flex-col gap-2">
      <div className="flex w-full items-center justify-end gap-2 px-1 pt-1">
        <div className="w-[200px]">
          <CustomSelect
            value={filterType}
            handleChange={setFilterType}
            options={[
              { label: 'All', value: '' },
              { label: 'Call', value: 'call' },
              { label: 'Chat', value: 'chat' },
            ]}
            placeholder="Filter by Type"
          />
        </div>
        <div className="w-[200px]">
          <CustomSelect
            value={sortBy}
            handleChange={setSortBy}
            options={[
              { label: 'None', value: '' },
              { label: 'Total USD (High to Low)', value: 'usd_desc' },
              { label: 'Total USD (Low to High)', value: 'usd_asc' },
              { label: 'Used Minutes (High to Low)', value: 'minutes_desc' },
              { label: 'Used Minutes (Low to High)', value: 'minutes_asc' },
              { label: 'Used Messages (High to Low)', value: 'messages_desc' },
              { label: 'Used Messages (Low to High)', value: 'messages_asc' },
            ]}
            placeholder="Sort by"
          />
        </div>
      </div>
      <TableManager
        {...{
          columns,
          staticData: rows,
          enabled: false,
          loading: isLoading,
          showPagination: false,
          customClass: 'h-full',
          emptyTablePlaceholder: 'No Agent Usage Found!',
        }}
      />
    </div>
  );
};

export default AgentCosting;
