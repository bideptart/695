/* Phone System › Flow Builder: every call number with where its calls go,
   and a way into its Call Flow canvas. The rows are the same numbers list
   All Numbers shows (fax lines left out: they take no calls), and "Open flow"
   opens the same Update Forwarding drawer on its Call Flow tab, so nothing
   is edited or stored differently from the Numbers screen. */
import { useState } from 'react';
import { AdminPage } from '@/pages/admin-settings/page-shell';
import TableManager from '@/components/custom/table-manager';
import SideDrawer from '@/components/custom/side-drawer';
import NumberWithFlag from '@/components/custom/number-with-flag';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { allNumbersList } from '@/services/api';
import { isFaxLine } from '@/lib/number-labels';
import { flowSummary } from '@/lib/call-flow';
import UpsertCallForwarding from '@/pages/admin-settings/numbers/set-number-forwarding';
import { CALL_FORWARDING_TAB_CONSTANT } from '@/pages/admin-settings/numbers/set-number-forwarding/constants';

export const FLOW_BUILDER_PATH = '/admin-settings/phone/flow-builder';

const STATE_CHIP: Record<string, { text: (n: number) => string; className: string }> = {
  complete: { text: () => 'Complete', className: 'bg-emerald-100 text-emerald-800' },
  open: { text: (n) => `${n} open branch${n > 1 ? 'es' : ''}`, className: 'bg-amber-100 text-amber-800' },
  unrouted: { text: () => 'Not routed', className: 'bg-amber-100 text-amber-800' },
};

const FlowBuilder = () => {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<any>(null);

  const columns = [
    {
      header: 'Number',
      accessorKey: 'did_number',
      cell: ({ row }: any) => <NumberWithFlag number={row?.original?.did_number} />,
    },
    { header: 'Name', accessorKey: 'did_name', cell: ({ row }: any) => <span className="text-sm">{row?.original?.did_name || '—'}</span> },
    { header: 'Site', accessorKey: 'Site.name', cell: ({ row }: any) => <span className="text-sm text-gray-600">{row?.original?.Site?.name || '—'}</span> },
    {
      header: 'Calls go to',
      accessorKey: 'forward_call_actions',
      cell: ({ row }: any) => <span className="text-sm text-gray-700">{flowSummary(row?.original).text}</span>,
    },
    {
      header: 'Flow',
      accessorKey: 'uuid',
      cell: ({ row }: any) => {
        const s = flowSummary(row?.original);
        const chip = STATE_CHIP[s.state];
        return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${chip.className}`} data-testid={`flow-state-${row?.original?.uuid}`}>{chip.text(s.openCount)}</span>;
      },
    },
    {
      header: 'Action',
      accessorKey: 'action',
      cell: ({ row }: any) => (
        <Button type="button" variant="outline" size="sm" onClick={() => setSelected(row?.original)} data-testid={`open-flow-${row?.original?.uuid}`}>
          Open flow
        </Button>
      ),
    },
  ];

  return (
    <AdminPage
      crumbs={[{ label: 'Admin settings', to: '/admin-settings' }, { label: 'Phone System' }, { label: 'Flow Builder' }]}
      section="Phone System"
      title="Flow Builder"
      description="Every number's call flow: where its calls go, drawn as steps and branches. Open a number to change it."
      filters={
        <Input
          id="flow-builder-search"
          placeholder="Search numbers"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
      }
    >
      <section className="w-full flex flex-col" data-testid="flow-builder-list">
        <TableManager
          fetcherKey="flowBuilderNumbers"
          fetcherFn={allNumbersList}
          select={(res: any) => (res?.data?.data?.result?.rows || []).filter((d: any) => !isFaxLine(d))}
          columns={columns}
          search={search}
          emptyTablePlaceholder="No numbers yet"
          descriptionEmptyTable="Buy or assign a number under Numbers, then draw its call flow here."
        />
      </section>
      {selected ? (
        <SideDrawer
          width="min(1040px, 84vw)"
          isOpen={!!selected}
          title={`Call flow · ${selected?.did_name || selected?.did_number || ''}`}
          handleClose={() => setSelected(null)}
          isTab={false}
          content={
            <UpsertCallForwarding
              drawerState={!!selected}
              setDrawerState={(open: boolean) => { if (!open) setSelected(null); }}
              initialType="SELECT_TEMPLATE"
              isUser={false}
              initialData={selected}
              initialTab={CALL_FORWARDING_TAB_CONSTANT.CALL_FLOW}
            />
          }
        />
      ) : null}
    </AdminPage>
  );
};

export default FlowBuilder;
