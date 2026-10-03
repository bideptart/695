/* Shared looks for the Workforce report pages (Schedules, Adherence, Time
   off, Coverage). Their tables are plain <table>s, so these classes copy the
   ones TableManager puts on every other report table (table-manager.tsx and
   table-manager-row.tsx) - and the wrapper carries `table-scroll`, so the
   report stylesheet gives them the same visible scrollbar and height cap.
   The stat cards follow Call history's count cards. */
export const WF = {
  tableWrap: 'table-scroll overflow-auto rounded-xl border border-gray-200 bg-white',
  table: 'w-full text-xs xxl:text-sm text-gray-700',
  thead: 'bg-gray-50 text-gray-90/80 sticky top-0 left-0 z-10 text-left uppercase',
  th: 'px-2 xl:px-4 py-2 font-semibold border-b border-gray-200 text-gray-900/80 whitespace-nowrap text-[11px] tracking-wide',
  tr: 'hover:bg-[#f7f9fd]',
  td: 'px-2 xl:px-4 py-2 border-b border-gray-200 h-11 text-gray-900/80 font-normal',
  empty: 'px-4 py-8 text-center text-sm text-gray-500',
  stat: 'flex min-w-0 flex-col gap-1 rounded-xl border border-gray-200 bg-white px-3 py-2.5',
  statLabel: 'truncate text-xs font-semibold text-gray-600',
  statValue: 'text-[22px] font-bold leading-tight tabular-nums text-gray-900',
  statHint: 'truncate text-[11px] text-gray-500',
  note: 'text-xs text-gray-500',
  zone: 'text-xs text-gray-500',
  notice: 'rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900',
  error: 'rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900',
  card: 'rounded-xl border border-gray-200 bg-white p-4',
  field:
    'h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 outline-none hover:border-primary focus:border-primary',
};
