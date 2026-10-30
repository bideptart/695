/* The prototype bar, for the in-memory preview only: switch the sample
   organization, who is signed in, and the account state. Never rendered with
   the production driver. */

import type { MemoryApi } from '@/lib/licensing/memory-api';
import type { AccountState, LicensingSnapshot, Role } from '@/lib/licensing/types';
import { cn } from '@/lib/utils';

const ROLES: { id: Role; label: string }[] = [
  { id: 'owner', label: 'Account Owner' },
  { id: 'location_admin', label: 'Location Admin' },
  { id: 'group_admin', label: 'Group Admin' },
  { id: 'agent', label: 'Agent' },
  { id: 'super_admin', label: 'Super Admin' },
];
const STATES: { id: AccountState; label: string }[] = [
  { id: 'active', label: 'Active' },
  { id: 'trial', label: 'Trial' },
  { id: 'hold', label: 'On hold' },
  { id: 'restricted', label: 'Restricted' },
  { id: 'suspended', label: 'Suspended' },
  { id: 'closed', label: 'Closed' },
];

const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={on}
    className={cn('rounded-full border px-3 py-1 text-xs font-semibold', on ? 'border-primary bg-primary text-white' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50')}
  >
    {children}
  </button>
);

export default function DemoBar({ demo, s, reload }: { demo: MemoryApi; s: LicensingSnapshot | null; reload: () => void }) {
  const ctx = demo.getContext();
  const orgs = demo.organizationList();
  const people = demo.peopleFor().filter((p) => p.role === ctx.role);
  const set = (c: Parameters<MemoryApi['setContext']>[0]) => {
    demo.setContext(c);
    reload();
  };
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 py-2.5 text-xs text-gray-600" data-testid="licensing-demo-bar">
      <span className="rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">Preview · sample data · nothing is charged</span>
      <label className="flex items-center gap-2 font-semibold uppercase tracking-wide">
        Sample organization
        <select className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-normal normal-case text-gray-900" value={ctx.orgId} onChange={(e) => set({ orgId: e.target.value, role: 'owner', personId: null })}>
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} · {o.code}
              {o.subscribed ? '' : ' (not subscribed)'}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold uppercase tracking-wide">Signed in as</span>
        {ROLES.map((r) => (
          <Chip key={r.id} on={ctx.role === r.id} onClick={() => set({ role: r.id, personId: null })}>
            {r.label}
          </Chip>
        ))}
        {people.length > 1 ? (
          <select className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs text-gray-900" value={s?.me.personId ?? ''} onChange={(e) => set({ personId: e.target.value })} aria-label="Which person">
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-semibold uppercase tracking-wide">Account state</span>
        {STATES.map((st) => (
          <Chip
            key={st.id}
            on={s?.org.state === st.id}
            onClick={() => {
              demo.setAccountState(st.id);
              reload();
            }}
          >
            {st.label}
          </Chip>
        ))}
      </div>
      <button
        type="button"
        className="ml-auto font-semibold text-primary hover:underline"
        onClick={() => {
          demo.reset();
          reload();
        }}
      >
        Reset samples
      </button>
    </div>
  );
}
