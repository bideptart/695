/* License Assignment › Numbers: every phone number the company holds, what it
   costs a month and when it renews. Read from the same list the Numbers pages
   use (POST /api/numbers/list), so the two cannot disagree. */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';

import NumberWithFlag from '@/components/custom/number-with-flag';
import { UNAVAILABLE, knownNumber } from '@/lib/billing-money';
import { isFaxLine } from '@/lib/number-labels';
import { allNumbersList } from '@/services/api';

import type { TabProps } from '../tab-props';
import { Card, Chip, Empty, Kpi, KpiRow, Note, fmtDay, plural } from '../parts-b/kit';
import { DataTable, type Column } from '../parts-b/data-table';

const PAGE = 200;
const MAX_PAGES = 5;

const loadNumbers = async (): Promise<any[]> => {
  const rows: any[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const res: any = await allNumbersList({ page, limit: PAGE });
    const result = res?.data?.data?.result;
    rows.push(...(Array.isArray(result?.rows) ? result.rows : []));
    if (!result?.totalPages || page >= Number(result.totalPages)) break;
  }
  return rows;
};

const daysUntil = (iso?: string | null): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.ceil((t - Date.now()) / 86_400_000) : null;
};

const cost = (r: any): number | null => knownNumber(r?.monthly_cost);

export default function NumbersResource({ s }: TabProps) {
  const q = useQuery({ queryKey: ['licensingNumbers'], queryFn: loadNumbers, retry: 1, staleTime: 30_000 });
  const rows = q.data ?? [];
  const money = s.showPrices;

  const stats = useMemo(() => {
    const fax = rows.filter(isFaxLine).length;
    const monthly = rows.reduce((n, r) => n + (isFaxLine(r) ? 0 : (cost(r) ?? 0)), 0);
    const soon = rows.filter((r) => {
      const d = daysUntil(r?.renewal_date);
      return d !== null && d >= 0 && d <= 30;
    }).length;
    return { fax, voice: rows.length - fax, monthly, soon };
  }, [rows]);

  const cols: Column<any>[] = [
    { key: 'number', label: 'Number', minWidth: 200, sortValue: (r) => String(r?.did_number ?? ''), render: (r) => <NumberWithFlag number={r?.did_number} /> },
    {
      key: 'type',
      label: 'Used for',
      width: 130,
      sortValue: (r) => (isFaxLine(r) ? 'Fax' : 'Voice'),
      render: (r) => (isFaxLine(r) ? <Chip tone="info">Fax line</Chip> : <Chip>Voice</Chip>),
    },
    { key: 'where', label: 'Location', minWidth: 140, sortValue: (r) => String(r?.Site?.name ?? ''), render: (r) => r?.Site?.name || <span className="text-gray-400">{UNAVAILABLE}</span> },
    { key: 'bought', label: 'Bought', width: 130, sortValue: (r) => String(r?.buy_date ?? ''), render: (r) => fmtDay(r?.buy_date) },
    {
      key: 'renews',
      label: 'Renews',
      width: 150,
      sortValue: (r) => String(r?.renewal_date ?? ''),
      render: (r) => {
        const d = daysUntil(r?.renewal_date);
        return (
          <>
            {fmtDay(r?.renewal_date)}
            {d !== null && d >= 0 && d <= 30 ? <div className="text-xs text-amber-700">in {plural(d, 'day')}</div> : null}
          </>
        );
      },
    },
    ...(money
      ? ([
          {
            key: 'cost',
            label: 'Monthly cost',
            align: 'right',
            width: 150,
            sortValue: (r: any) => cost(r) ?? 0,
            render: (r: any) =>
              isFaxLine(r) ? (
                <span className="text-xs text-gray-600">With its fax licence</span>
              ) : cost(r) === null ? (
                UNAVAILABLE
              ) : (
                `$${(cost(r) as number).toFixed(2)}`
              ),
          },
        ] satisfies Column<any>[])
      : []),
  ];

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <Card title="Numbers" right={<Link to="/admin-settings/numbers/all" className="text-sm font-semibold text-primary hover:underline">Manage numbers</Link>}>
        <KpiRow>
          <Kpi label="Numbers held" value={rows.length} sub={`${stats.voice} voice · ${stats.fax} fax`} />
          {money ? <Kpi label="Monthly cost" value={`$${stats.monthly.toFixed(2)}`} sub="voice numbers; fax lines bill with their licence" /> : null}
          <Kpi label="Renewing in 30 days" value={stats.soon} sub={stats.soon ? 'check the dates below' : 'nothing due soon'} />
        </KpiRow>
        {q.isError ? (
          <div className="px-4 pb-4">
            <Note tone="warn">The list of numbers could not be read just now. Nothing about your numbers has changed; try again in a moment.</Note>
          </div>
        ) : null}
        {q.isPending ? (
          <div className="px-4 pb-4 text-sm text-gray-500">Reading your numbers…</div>
        ) : (
          <DataTable
            label="Numbers"
            columns={cols}
            rows={rows}
            rowKey={(r) => String(r?.uuid ?? r?.did_number)}
            noun={['number', 'numbers']}
            search={{ placeholder: 'Search numbers', text: (r) => `${r?.did_number ?? ''} ${r?.Site?.name ?? ''}` }}
            empty={<Empty title="No numbers yet">Numbers you buy are listed here with what each one costs and when it renews.</Empty>}
          />
        )}
      </Card>
    </div>
  );
}
