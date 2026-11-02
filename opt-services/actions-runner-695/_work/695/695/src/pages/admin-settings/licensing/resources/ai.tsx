/* License Assignment › AI: what each AI agent has used and cost this period.
   Read from the same list the AI billing page used (getAgentBillingList). */

import { useQuery } from '@tanstack/react-query';

import { UNAVAILABLE, knownNumber } from '@/lib/billing-money';
import { getAgentBillingList } from '@/services/api';

import type { TabProps } from '../tab-props';
import { Card, Chip, Empty, Kpi, KpiRow, Note } from '../parts-b/kit';
import { DataTable, type Column } from '../parts-b/data-table';

interface AgentRow {
  id: string;
  name: string;
  channel: string;
  deleted: boolean;
  cost: number | null;
  minutes: number | null;
  messages: number | null;
}

const rowsOf = (response: any): any[] => {
  const result = response?.data?.data?.result ?? response?.data?.result ?? response?.result ?? response?.data?.agents ?? response?.data ?? [];
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.rows)) return result.rows;
  if (Array.isArray(result?.agents)) return result.agents;
  return [];
};

const toRow = (a: any): AgentRow => ({
  id: String(a?.agent_uuid ?? a?.agentName ?? Math.random()),
  name: a?.agentName || 'Unknown',
  channel: a?.channel || '',
  deleted: Boolean(a?.deletedAt || a?.deleted_at),
  cost: knownNumber(a?.cost_total_usd),
  minutes: knownNumber(a?.used_minutes),
  messages: knownNumber(a?.used_messages),
});

export default function AiResource({ s }: TabProps) {
  const q = useQuery({ queryKey: ['getAgentBillingList'], queryFn: getAgentBillingList, select: (r) => rowsOf(r).map(toRow), retry: 1 });
  const rows = q.data ?? [];
  const money = s.showPrices;
  const total = rows.reduce((n, r) => n + (r.cost ?? 0), 0);
  const minutes = rows.reduce((n, r) => n + (r.minutes ?? 0), 0);
  const messages = rows.reduce((n, r) => n + (r.messages ?? 0), 0);

  const cols: Column<AgentRow>[] = [
    {
      key: 'agent',
      label: 'AI agent',
      minWidth: 220,
      sortValue: (r) => r.name,
      render: (r) => (
        <span className="flex items-center gap-2">
          <span className="font-semibold">{r.name}</span>
          {r.deleted ? <Chip tone="bad">Deleted</Chip> : null}
        </span>
      ),
    },
    { key: 'type', label: 'Type', width: 130, sortValue: (r) => r.channel, render: (r) => <span className="capitalize">{r.channel || UNAVAILABLE}</span> },
    { key: 'minutes', label: 'Minutes used', align: 'right', width: 140, sortValue: (r) => r.minutes ?? 0, render: (r) => (r.minutes === null ? UNAVAILABLE : r.minutes.toLocaleString()) },
    { key: 'messages', label: 'Messages used', align: 'right', width: 150, sortValue: (r) => r.messages ?? 0, render: (r) => (r.messages === null ? UNAVAILABLE : r.messages.toLocaleString()) },
    ...(money
      ? ([
          {
            key: 'cost',
            label: 'Cost (USD)',
            align: 'right',
            width: 140,
            sortValue: (r: AgentRow) => r.cost ?? 0,
            /* AI usage is priced in fractions of a cent; an agent whose cost did not come back has not cost nothing. */
            render: (r: AgentRow) => (r.cost === null ? UNAVAILABLE : `$${r.cost.toFixed(5)}`),
          },
        ] satisfies Column<AgentRow>[])
      : []),
  ];

  return (
    <Card title="AI agents">
      <KpiRow>
        <Kpi label="AI agents" value={rows.length} sub="with usage this period" />
        <Kpi label="Minutes used" value={minutes.toLocaleString()} sub="voice agents" />
        <Kpi label="Messages used" value={messages.toLocaleString()} sub="chat agents" />
        {money ? <Kpi label="Cost so far" value={`$${total.toFixed(2)}`} sub="all agents, USD" /> : null}
      </KpiRow>
      {q.isError ? (
        <div className="px-4 pb-4">
          <Note tone="warn">AI usage could not be read just now. Nothing about your agents has changed.</Note>
        </div>
      ) : null}
      {q.isPending ? (
        <div className="px-4 pb-4 text-sm text-gray-500">Reading AI usage…</div>
      ) : (
        <DataTable
          label="AI agents"
          columns={cols}
          rows={rows}
          rowKey={(r) => r.id}
          noun={['agent', 'agents']}
          search={{ placeholder: 'Search agents', text: (r) => `${r.name} ${r.channel}` }}
          empty={<Empty title="No AI usage yet">Agents appear here once they have taken calls or messages.</Empty>}
        />
      )}
    </Card>
  );
}
