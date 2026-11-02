/* Billing › Cost Centres: labels a finance team puts on spend so a report can
   split it by department. They never change an invoice, a total or a tax.

   Directory   the centres: code, name, external reference, active or archived.
   Allocations a percentage split (it must total exactly 100%, up to ten centres)
               set per person, per licence type or per location. The most specific
               one wins: person, then licence type, then location. Nothing set
               means Unassigned at 100%.
   Reports     Summary (cost per centre), By licence type, By person, on screen and
               as a CSV file.

   The directory and the splits are kept on the company's settings (cost_centres,
   cost_centre_allocations), through the same save every settings page uses. The
   rules are in lib/cost-centres.ts; the arithmetic and reports in
   lib/licensing/cost-centres-model.ts, with tests. */

import { useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { Button } from '@/components/ui/button';
import { COMPANY_DEFAULTS_QUERY_KEY, fetchCompanyDefaults, saveCompanyDefaults } from '@/lib/company-defaults';
import { buildCompanySectionSave } from '@/lib/company-settings-save';
import { MAX_PARTS, checkAllocation, checkCentre, isAllocationUsable, normaliseCode, type Allocation, type CostCentre } from '@/lib/cost-centres';
import {
  EMPTY_ALLOCATIONS,
  UNASSIGNED,
  licenceTable,
  locationReport,
  locationTable,
  licenceReport,
  personTable,
  personReport,
  readAllocations,
  readCentres,
  seatCosts,
  splitText,
  summaryTable,
  summaryReport,
  type Allocations,
  type SeatCost,
} from '@/lib/licensing/cost-centres-model';
import { downloadCsv } from '@/lib/csv-download';
import { handleAlert } from '@/lib/utils';

import type { TabProps } from '../tab-props';
import { PillTabs } from '../parts/ui';
import { Card, Chip, DialogFrame, Empty, Field, Kpi, KpiRow, Note, SubTabs, fmtDay, inputCls, money, pickSub, plural } from '../parts-b/kit';
import { DataTable, type Column } from '../parts-b/data-table';
import { ShareRing, StackedBars, colourFor, type Unit } from '../parts-b/cost-charts';

export const subTabs = [
  { id: 'directory', label: 'Directory' },
  { id: 'allocations', label: 'Allocations' },
  { id: 'reports', label: 'Reports' },
];

const KEY_CENTRES = 'cost_centres';
const KEY_ALLOCS = 'cost_centre_allocations';

type Level = 'person' | 'licence' | 'location';

/* ------------------------------------------------------------------ store */

const useStore = () => {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: COMPANY_DEFAULTS_QUERY_KEY, queryFn: fetchCompanyDefaults, retry: 1 });
  const settings = (q.data as { settings?: Record<string, unknown> } | undefined)?.settings ?? {};
  const centres = useMemo(() => readCentres(settings[KEY_CENTRES]), [settings]);
  const allocs = useMemo(() => readAllocations(settings[KEY_ALLOCS]), [settings]);
  const [saving, setSaving] = useState(false);

  /* Both keys travel together and everything else on the company record is left alone. */
  const save = async (next: { centres?: CostCentre[]; allocs?: Allocations }, done: string): Promise<boolean> => {
    const built = buildCompanySectionSave({
      loaded: q.data as never,
      loadFailed: q.isError,
      only: [KEY_CENTRES, KEY_ALLOCS],
      values: { [KEY_CENTRES]: next.centres ?? centres, [KEY_ALLOCS]: next.allocs ?? allocs },
    });
    if (!built.ok) {
      handleAlert({ text: built.reason, type: 'error' });
      return false;
    }
    setSaving(true);
    try {
      await saveCompanyDefaults(built.payload);
      await qc.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
      handleAlert({ text: done, type: 'success' });
      return true;
    } catch (e) {
      handleAlert({ text: (e as Error)?.message || 'It could not be saved. Nothing changed; try again.', type: 'error' });
      return false;
    } finally {
      setSaving(false);
    }
  };
  return { loading: q.isPending, failed: q.isError, centres, allocs, save, saving };
};

/* ------------------------------------------------------------------- page */

/* The one-line rule, kept out of the page's way until somebody asks for it. */
function InfoTip({ canEdit }: { canEdit: boolean }) {
  return (
    <span className="group relative inline-flex align-middle">
      <button type="button" aria-label="What cost centres are" aria-describedby="cc-info" className="inline-flex size-5 items-center justify-center rounded-full text-gray-500 hover:text-gray-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
        <Info className="size-4" aria-hidden />
      </button>
      <span
        id="cc-info"
        role="tooltip"
        className="pointer-events-none invisible absolute left-0 top-full z-30 mt-2 w-80 max-w-[80vw] rounded-lg border border-gray-200 bg-white p-3 text-xs font-normal normal-case leading-relaxed text-gray-700 opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
      >
        <b className="text-gray-900">Cost centres split costs for your reports. They don’t change your invoice.</b> Nothing here changes what is charged, the tax, or who is billed.
        {canEdit ? '' : ' Only the Account Owner changes them; you can read them and run the reports.'}
      </span>
    </span>
  );
}

export default function CostCentresTab(p: TabProps) {
  const active = pickSub(p.sub, subTabs);
  const store = useStore();
  const canEdit = p.s.me.role === 'owner';
  const costs = useMemo(() => seatCosts(p.s, store.allocs), [p.s, store.allocs]);

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <div className="min-w-0">
        <SubTabs tabs={subTabs} value={active} onChange={p.setSub} />
        {store.failed ? (
          <Card>
            <Note tone="warn">The cost centres could not be read just now, so nothing is shown and nothing can be saved. Reload the page and try again.</Note>
          </Card>
        ) : store.loading ? (
          <Card>
            <div className="p-4 text-sm text-gray-500">Reading your cost centres…</div>
          </Card>
        ) : active === 'directory' ? (
          <Directory {...p} store={store} costs={costs} canEdit={canEdit} />
        ) : active === 'allocations' ? (
          <AllocationsView {...p} store={store} costs={costs} canEdit={canEdit} />
        ) : (
          <Reports {...p} store={store} costs={costs} />
        )}
      </div>
    </div>
  );
}

type Store = ReturnType<typeof useStore>;
interface ViewProps extends TabProps {
  store: Store;
  costs: SeatCost[];
  canEdit?: boolean;
}

/* -------------------------------------------------------------- directory */

function CentreDialog({ centre, centres, close, onSave, busy }: { centre: CostCentre | null; centres: CostCentre[]; close: () => void; onSave: (c: CostCentre) => void; busy: boolean }) {
  const editing = !!centre;
  const [code, setCode] = useState(centre?.code ?? '');
  const [name, setName] = useState(centre?.name ?? '');
  const [ref, setRef] = useState(centre?.externalReference ?? '');
  const [touched, setTouched] = useState(false);
  const draft: CostCentre = { code: normaliseCode(code), name: name.trim(), externalReference: ref.trim() || undefined, archived: centre?.archived };
  const problems = checkCentre(draft, centres.filter((c) => c.code !== centre?.code));
  const err = (f: 'code' | 'name') => (touched ? problems.find((x) => x.field === f)?.message : undefined);
  return (
    <DialogFrame
      title={editing ? `Edit ${centre?.code}` : 'New cost centre'}
      desc="A label for your reports, such as a department. It changes nothing about what is charged."
      close={close}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              setTouched(true);
              if (!problems.length) onSave(draft);
            }}
          >
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Create cost centre'}
          </Button>
        </>
      }
    >
      <Field label="Code" htmlFor="cc-code" hint="Letters, numbers, hyphens and underscores, up to 20 characters. Upper-cased for you, and it can’t be changed after saving.">
        <input id="cc-code" className={inputCls} value={code} disabled={editing} onChange={(e) => setCode(normaliseCode(e.target.value))} placeholder="SALES-EU" autoComplete="off" />
        {err('code') ? <p className="text-xs text-red-600">{err('code')}</p> : null}
      </Field>
      <Field label="Name" htmlFor="cc-name">
        <input id="cc-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Sales, Europe" autoComplete="off" />
        {err('name') ? <p className="text-xs text-red-600">{err('name')}</p> : null}
      </Field>
      <Field label="External reference (optional)" htmlFor="cc-ref" hint="How your own ledger refers to it, so a report can be matched up.">
        <input id="cc-ref" className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="GL-4100" autoComplete="off" />
      </Field>
    </DialogFrame>
  );
}

function Directory({ s, store, costs, canEdit }: ViewProps) {
  const [dialog, setDialog] = useState<'new' | CostCentre | null>(null);
  const summary = useMemo(() => summaryReport(costs, store.centres), [costs, store.centres]);
  const by = new Map(summary.map((r) => [r.code, r]));
  const active = store.centres.filter((c) => !c.archived).length;
  const withSplit = costs.filter((c) => c.from !== 'none').length;
  const unassigned = by.get(UNASSIGNED);
  const showMoney = s.showPrices;

  const upsert = async (c: CostCentre) => {
    const exists = store.centres.some((x) => x.code === c.code);
    const next = exists ? store.centres.map((x) => (x.code === c.code ? c : x)) : [...store.centres, c];
    if (await store.save({ centres: next }, exists ? `${c.code} saved.` : `${c.code} created.`)) setDialog(null);
  };
  const toggle = (c: CostCentre) =>
    store.save({ centres: store.centres.map((x) => (x.code === c.code ? { ...x, archived: !x.archived } : x)) }, c.archived ? `${c.code} restored.` : `${c.code} archived. Old reports still show it.`);

  const cols: Column<CostCentre>[] = [
    { key: 'code', label: 'Code', width: 150, sortValue: (c) => c.code, render: (c) => <span className="font-mono text-[13px] font-semibold">{c.code}</span> },
    { key: 'name', label: 'Name', minWidth: 180, sortValue: (c) => c.name, render: (c) => c.name },
    { key: 'ref', label: 'External reference', width: 170, sortValue: (c) => c.externalReference ?? '', render: (c) => c.externalReference || <span className="text-gray-400">—</span> },
    { key: 'seats', label: 'Seats (by share)', align: 'right', width: 150, sortValue: (c) => by.get(c.code)?.seats ?? 0, render: (c) => (by.get(c.code)?.seats ?? 0).toFixed(1) },
    ...(showMoney ? ([{ key: 'cost', label: 'Monthly cost', align: 'right', width: 150, sortValue: (c: CostCentre) => by.get(c.code)?.monthlyCents ?? 0, render: (c: CostCentre) => money(by.get(c.code)?.monthlyCents ?? 0) }] satisfies Column<CostCentre>[]) : []),
    { key: 'status', label: 'Status', width: 120, sortValue: (c) => (c.archived ? 1 : 0), render: (c) => (c.archived ? <Chip>Archived</Chip> : <Chip tone="good">Active</Chip>) },
    ...(canEdit
      ? ([
          {
            key: 'actions',
            label: '',
            width: 190,
            align: 'right',
            render: (c: CostCentre) => (
              <span className="inline-flex gap-1.5">
                <Button size="sm" variant="secondary" disabled={store.saving} onClick={() => setDialog(c)}>
                  Edit
                </Button>
                <Button size="sm" variant="secondary" disabled={store.saving} onClick={() => void toggle(c)}>
                  {c.archived ? 'Restore' : 'Archive'}
                </Button>
              </span>
            ),
          },
        ] satisfies Column<CostCentre>[])
      : []),
  ];

  return (
    <Card
      title={
        <span className="inline-flex items-center gap-2">
          Directory <InfoTip canEdit={!!canEdit} />
        </span>
      }
      right={
        canEdit ? (
          <Button variant="primary" size="sm" onClick={() => setDialog('new')}>
            New cost centre
          </Button>
        ) : undefined
      }
    >
      <KpiRow>
        <Kpi label="Active" value={active} sub={`${store.centres.length - active} archived`} />
        <Kpi label="Seats with a split" value={`${withSplit} of ${costs.length}`} sub="the rest are Unassigned" />
        {showMoney ? <Kpi label="Not allocated" value={money(unassigned?.monthlyCents ?? 0)} sub="a month, in Unassigned" /> : null}
      </KpiRow>
      <DataTable
        label="Cost centres"
        columns={cols}
        rows={store.centres}
        rowKey={(c) => c.code}
        noun={['cost centre', 'cost centres']}
        search={{ placeholder: 'Search code or name', text: (c) => `${c.code} ${c.name} ${c.externalReference ?? ''}` }}
        empty={
          <Empty title="No cost centres yet">
            {canEdit ? 'Create the first one, then split people, licence types or locations across them under Allocations.' : 'The Account Owner creates them.'}
          </Empty>
        }
      />
      {dialog ? <CentreDialog centre={dialog === 'new' ? null : dialog} centres={store.centres} close={() => setDialog(null)} onSave={(c) => void upsert(c)} busy={store.saving} /> : null}
    </Card>
  );
}

/* ------------------------------------------------------------ allocations */

interface Target {
  id: string;
  label: string;
  sub: string;
  level: Level;
  seats: number;
  monthlyCents: number;
  /* The split that applies to this item and where it comes from. */
  text: string;
  own: Allocation[];
  from: string;
}

const FROM_WORDS: Record<string, string> = { person: 'Own split', licence: 'From licence type', location: 'From location', mixed: 'From people and locations', none: 'Not set' };

function SplitDialog({ target, centres, close, onSave, onClear, busy }: { target: Target; centres: CostCentre[]; close: () => void; onSave: (parts: Allocation[]) => void; onClear: () => void; busy: boolean }) {
  const [rows, setRows] = useState<Allocation[]>(target.own.length ? target.own.map((r) => ({ ...r })) : []);
  const usable = centres.filter((c) => !c.archived || rows.some((r) => r.code === c.code));
  const free = usable.filter((c) => !c.archived && !rows.some((r) => r.code === c.code));
  const total = rows.reduce((n, r) => n + (Number(r.percent) || 0), 0);
  const problems = checkAllocation(rows, centres);
  const ok = rows.length > 0 && isAllocationUsable(problems);
  const set = (i: number, patch: Partial<Allocation>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const even = () => {
    if (!rows.length) return;
    const base = Math.floor(100 / rows.length);
    setRows((r) => r.map((x, k) => ({ ...x, percent: k === 0 ? 100 - base * (r.length - 1) : base })));
  };
  return (
    <DialogFrame
      wide
      title={`Split for ${target.label}`}
      desc={target.level === 'person' ? 'This person’s own split beats their licence type’s and their location’s.' : target.level === 'licence' ? 'Applies to everyone on this licence type who has no split of their own.' : 'Applies to everyone here who has no split of their own and whose licence type has none.'}
      close={close}
      footer={
        <>
          {target.own.length ? (
            <Button variant="secondary" className="sm:mr-auto" disabled={busy} onClick={onClear}>
              Clear split
            </Button>
          ) : null}
          <Button variant="secondary" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy || !ok} onClick={() => onSave(rows.map((r) => ({ code: r.code, percent: Math.round(Number(r.percent)) })))}>
            {busy ? 'Saving…' : 'Save split'}
          </Button>
        </>
      }
    >
      {rows.length === 0 ? <p className="text-sm text-gray-600">No split yet. {target.from === 'mixed' ? 'Right now it is the sum of the splits set on its people and locations.' : target.from !== 'none' ? `It currently follows the ${FROM_WORDS[target.from].toLowerCase()}.` : 'Its cost shows as Unassigned.'}</p> : null}
      <div className="grid gap-2">
        {rows.map((r, i) => (
          <div key={`${r.code}-${i}`} className="flex items-center gap-2">
            <select aria-label={`Cost centre ${i + 1}`} className={`${inputCls} flex-1`} value={r.code} onChange={(e) => set(i, { code: e.target.value })}>
              {[...usable.filter((c) => c.code === r.code), ...free].map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.name}
                  {c.archived ? ' (archived)' : ''}
                </option>
              ))}
            </select>
            <div className="relative w-28">
              <input aria-label={`Percent for ${r.code}`} type="number" min={1} max={100} className={`${inputCls} pr-7 text-right`} value={r.percent || ''} onChange={(e) => set(i, { percent: Number(e.target.value) })} />
              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-sm text-gray-500">%</span>
            </div>
            <Button size="sm" variant="secondary" aria-label={`Remove ${r.code}`} onClick={() => setRows((x) => x.filter((_, k) => k !== i))}>
              Remove
            </Button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={rows.length >= MAX_PARTS || free.length === 0} onClick={() => setRows((r) => [...r, { code: free[0].code, percent: r.length ? 0 : 100 }])}>
          Add cost centre
        </Button>
        {rows.length > 1 ? (
          <Button size="sm" variant="outline" onClick={even}>
            Split evenly
          </Button>
        ) : null}
        <span className="ml-auto text-xs text-gray-500">{rows.length} of {MAX_PARTS} · {free.length ? `${plural(free.length, 'centre')} left to add` : 'no active centre left to add'}</span>
      </div>
      {rows.length ? (
        <p role="status" className={`text-sm font-semibold ${total === 100 ? 'text-emerald-700' : 'text-red-700'}`}>
          {total === 100 ? 'Total is 100%.' : `Total is ${total}%. It must be 100%.`}
        </p>
      ) : null}
      {problems.map((x) => (
        <p key={x.message} className={`text-xs ${x.blocking ? 'text-red-600' : 'text-amber-700'}`}>
          {x.message}
        </p>
      ))}
    </DialogFrame>
  );
}

function AllocationsView({ s, store, costs, canEdit }: ViewProps) {
  const [level, setLevel] = useState<Level>('person');
  const [edit, setEdit] = useState<Target | null>(null);
  const cycleWord = 'a month';

  const targets: Target[] = useMemo(() => {
    const textOf = (c: SeatCost[]) => {
      const first = c[0];
      return first ? splitText(first.split, first.monthlyCents) : '';
    };
    if (level === 'person') {
      return costs
        .filter((c) => c.personId)
        .map((c) => ({
          id: c.personId as string,
          label: c.person,
          sub: `${c.email}${c.locationName ? ` · ${c.locationName}` : ''} · ${c.planName}`,
          level,
          seats: 1,
          monthlyCents: c.monthlyCents,
          text: textOf([c]),
          own: store.allocs.person[c.personId as string] ?? [],
          from: c.from,
        }));
    }
    if (level === 'licence') {
      return licenceReport(costs).map((r) => {
        const own = store.allocs.licence[r.planUuid] ?? [];
        /* What the report shows for this licence type: its own split, or the sum of the people's and locations' splits on it. */
        const anySet = costs.some((c) => c.planUuid === r.planUuid && c.from !== 'none');
        return { id: r.planUuid, label: r.planName, sub: `${plural(r.seats, 'seat')} · ${r.free} free`, level, seats: r.seats, monthlyCents: r.monthlyCents, text: splitText(r.split, r.monthlyCents), own, from: own.length ? 'licence' : anySet ? 'mixed' : 'none' };
      });
    }
    return s.locations
      .filter((l) => l.active)
      .map((l) => {
        const mine = costs.filter((c) => c.locationId === l.id);
        const own = store.allocs.location[l.id] ?? [];
        const row = locationReport(costs).find((x) => x.locationId === l.id);
        const anySet = mine.some((c) => c.from !== 'none');
        return { id: l.id, label: l.name, sub: `${plural(mine.length, 'seat')}`, level, seats: mine.length, monthlyCents: mine.reduce((n, c) => n + c.monthlyCents, 0), text: row ? splitText(row.split, row.monthlyCents) : `${UNASSIGNED} 100%`, own, from: own.length ? 'location' : anySet ? 'mixed' : 'none' };
      });
  }, [level, costs, s.locations, store.allocs]);

  const saveSplit = async (t: Target, parts: Allocation[] | null) => {
    const next: Allocations = { ...EMPTY_ALLOCATIONS, ...store.allocs, [t.level]: { ...store.allocs[t.level] } };
    if (parts && parts.length) next[t.level][t.id] = parts;
    else delete next[t.level][t.id];
    const msg = parts?.length ? `Split saved for ${t.label}.` : `Split cleared for ${t.label}. It now follows the next level up.`;
    if (await store.save({ allocs: next }, msg)) setEdit(null);
  };

  const cols: Column<Target>[] = [
    { key: 'item', label: level === 'person' ? 'Person' : level === 'licence' ? 'Licence type' : 'Location', minWidth: 240, sortValue: (t) => t.label, render: (t) => <><div className="font-semibold">{t.label}</div><div className="text-xs text-gray-500">{t.sub}</div></> },
    ...(s.showPrices ? ([{ key: 'cost', label: 'Monthly cost', align: 'right', width: 140, sortValue: (t: Target) => t.monthlyCents, render: (t: Target) => money(t.monthlyCents) }] satisfies Column<Target>[]) : []),
    { key: 'split', label: 'Split', minWidth: 240, render: (t) => <span className="text-sm">{t.text || `${UNASSIGNED} 100%`}</span> },
    { key: 'from', label: 'Comes from', width: 170, sortValue: (t) => t.from, render: (t) => <Chip tone={t.from === 'none' ? 'warn' : t.from === level ? 'good' : 'info'}>{t.from === 'none' ? 'Unassigned 100%' : t.from === level ? 'Own split' : FROM_WORDS[t.from]}</Chip> },
    ...(canEdit ? ([{ key: 'act', label: '', width: 120, align: 'right', render: (t: Target) => <Button size="sm" variant="secondary" disabled={store.saving || !store.centres.length} onClick={() => setEdit(t)}>{t.own.length ? 'Edit split' : 'Set split'}</Button> }] satisfies Column<Target>[]) : []),
  ];

  return (
    <Card
      title={
        <span className="inline-flex items-center gap-2">
          Allocations <InfoTip canEdit={!!canEdit} />
        </span>
      }
      right={<span className="text-xs text-gray-500">A person’s split beats their licence type’s, which beats their location’s.</span>}
    >
      <div className="flex flex-wrap items-center gap-3 px-4 pt-4">
        <PillTabs
          label="Split by"
          items={[
            { id: 'person' as Level, label: 'By person' },
            { id: 'licence' as Level, label: 'By licence type' },
            { id: 'location' as Level, label: 'By location' },
          ]}
          value={level}
          onChange={setLevel}
        />
        <span className="text-xs text-gray-500">Costs are the list price of each seat, {cycleWord}.</span>
      </div>
      {!store.centres.length ? (
        <div className="p-4">
          <Note tone="warn">There are no cost centres yet. Create them under Directory first.</Note>
        </div>
      ) : null}
      <DataTable
        label="Allocations"
        columns={cols}
        rows={targets}
        rowKey={(t) => t.id}
        noun={[level === 'person' ? 'person' : level === 'licence' ? 'licence type' : 'location', level === 'person' ? 'people' : level === 'licence' ? 'licence types' : 'locations']}
        search={{ placeholder: 'Search', text: (t) => `${t.label} ${t.sub}` }}
        empty={<Empty title="Nothing to split yet">{level === 'person' ? 'People appear here once they hold a seat.' : 'Nothing is listed here yet.'}</Empty>}
      />
      {edit ? <SplitDialog target={edit} centres={store.centres} close={() => setEdit(null)} onSave={(parts) => void saveSplit(edit, parts)} onClear={() => void saveSplit(edit, null)} busy={store.saving} /> : null}
    </Card>
  );
}

/* ---------------------------------------------------------------- reports */

type ReportKind = 'summary' | 'licence' | 'location' | 'person';

function Swatch({ code, directory }: { code: string; directory: string[] }) {
  return <i className="mr-2 inline-block size-2.5 rounded-full align-middle" style={{ background: colourFor(code, directory) }} aria-hidden />;
}

function Reports({ s, store, costs }: ViewProps) {
  const [kind, setKind] = useState<ReportKind>('summary');
  const showMoney = s.showPrices;
  /* Dollars for a role that may see prices, seats for everyone else. */
  const unit: Unit = showMoney ? 'money' : 'seats';
  const directory = useMemo(() => store.centres.map((c) => c.code), [store.centres]);
  const summary = useMemo(() => summaryReport(costs, store.centres), [costs, store.centres]);
  const licence = useMemo(() => licenceReport(costs), [costs]);
  const locations = useMemo(() => locationReport(costs), [costs]);
  const people = useMemo(() => personReport(costs), [costs]);
  const stamp = s.today || new Date().toISOString().slice(0, 10);
  const total = costs.reduce((n, c) => n + c.monthlyCents, 0);
  const unassigned = summary.find((r) => r.code === UNASSIGNED);
  const inUse = summary.filter((r) => r.code !== UNASSIGNED).length;
  const allocatedPct = total > 0 ? Math.round(((total - (unassigned?.monthlyCents ?? 0)) / total) * 100) : costs.length ? Math.round(((costs.length - (unassigned?.seats ?? 0)) / costs.length) * 100) : 0;
  const val = (cents: number, share: number) => (unit === 'money' ? cents / 100 : share);

  const file = () => {
    const t = kind === 'summary' ? summaryTable(summary) : kind === 'licence' ? licenceTable(licence) : kind === 'location' ? locationTable(locations) : personTable(people);
    const name = kind === 'summary' ? 'summary' : kind === 'licence' ? 'by-licence-type' : kind === 'location' ? 'by-location' : 'by-person';
    downloadCsv(`cost-centres-${name}-${stamp}`, t.head, t.rows);
  };

  const splitCell = (split: { code: string; cents: number }[], monthly: number) => (
    <span className="text-sm">
      {split.map((p) => (
        <span key={p.code} className="mr-3 inline-block whitespace-nowrap">
          <Swatch code={p.code} directory={directory} />
          {p.code === UNASSIGNED ? 'Unassigned' : p.code} {monthly > 0 ? `${Math.round((p.cents / monthly) * 100)}%` : ''}
        </span>
      ))}
    </span>
  );

  const sumCols: Column<(typeof summary)[number]>[] = [
    { key: 'code', label: 'Cost centre', width: 190, sortValue: (r) => r.code, render: (r) => <span className="font-mono text-[13px] font-semibold"><Swatch code={r.code} directory={directory} />{r.code}</span> },
    { key: 'name', label: 'Name', minWidth: 200, sortValue: (r) => r.name, render: (r) => r.name },
    { key: 'seats', label: 'Seats (by share)', align: 'right', width: 150, sortValue: (r) => r.seats, render: (r) => r.seats.toFixed(1) },
    ...(showMoney
      ? ([
          { key: 'pct', label: 'Share of cost', align: 'right', width: 130, sortValue: (r: (typeof summary)[number]) => r.monthlyCents, render: (r: (typeof summary)[number]) => (total ? `${Math.round((r.monthlyCents / total) * 100)}%` : '—') },
          { key: 'cost', label: 'Monthly cost', align: 'right', width: 150, sortValue: (r: (typeof summary)[number]) => r.monthlyCents, render: (r: (typeof summary)[number]) => money(r.monthlyCents) },
        ] satisfies Column<(typeof summary)[number]>[])
      : []),
  ];
  const licCols: Column<(typeof licence)[number]>[] = [
    { key: 'plan', label: 'Licence type', minWidth: 200, sortValue: (r) => r.planName, render: (r) => <span className="font-semibold">{r.planName}</span> },
    { key: 'seats', label: 'Seats', align: 'right', width: 90, sortValue: (r) => r.seats, render: (r) => r.seats },
    { key: 'free', label: 'Free seats', align: 'right', width: 110, sortValue: (r) => r.free, render: (r) => r.free },
    ...(showMoney ? ([{ key: 'cost', label: 'Monthly cost', align: 'right', width: 140, sortValue: (r: (typeof licence)[number]) => r.monthlyCents, render: (r: (typeof licence)[number]) => money(r.monthlyCents) }] satisfies Column<(typeof licence)[number]>[]) : []),
    { key: 'split', label: 'Split', minWidth: 280, render: (r) => splitCell(r.split, r.monthlyCents) },
  ];
  const locCols: Column<(typeof locations)[number]>[] = [
    { key: 'loc', label: 'Location', minWidth: 200, sortValue: (r) => r.locationName, render: (r) => <span className="font-semibold">{r.locationName}</span> },
    { key: 'seats', label: 'Seats', align: 'right', width: 90, sortValue: (r) => r.seats, render: (r) => r.seats },
    ...(showMoney ? ([{ key: 'cost', label: 'Monthly cost', align: 'right', width: 140, sortValue: (r: (typeof locations)[number]) => r.monthlyCents, render: (r: (typeof locations)[number]) => money(r.monthlyCents) }] satisfies Column<(typeof locations)[number]>[]) : []),
    { key: 'split', label: 'Split', minWidth: 280, render: (r) => splitCell(r.split, r.monthlyCents) },
  ];
  const perCols: Column<SeatCost>[] = [
    { key: 'who', label: 'Person', minWidth: 220, sortValue: (r) => r.person, render: (r) => <><div className="font-semibold">{r.person}</div><div className="text-xs text-gray-500">{r.email}</div></> },
    { key: 'loc', label: 'Location', width: 150, sortValue: (r) => r.locationName, render: (r) => r.locationName || '—' },
    { key: 'plan', label: 'Licence type', width: 180, sortValue: (r) => r.planName, render: (r) => r.planName },
    ...(showMoney ? ([{ key: 'cost', label: 'Monthly cost', align: 'right', width: 130, sortValue: (r: SeatCost) => r.monthlyCents, render: (r: SeatCost) => money(r.monthlyCents) }] satisfies Column<SeatCost>[]) : []),
    { key: 'split', label: 'Split', minWidth: 260, render: (r) => splitCell(r.split, r.monthlyCents) },
    { key: 'from', label: 'Comes from', width: 150, sortValue: (r) => r.from, render: (r) => <Chip tone={r.from === 'none' ? 'warn' : 'info'}>{r.from === 'none' ? 'Not set' : r.from === 'licence' ? 'Licence type' : r.from === 'location' ? 'Location' : 'Own split'}</Chip> },
  ];

  const stackOf = <T,>(rows: T[], label: (r: T) => string, split: (r: T) => { code: string; cents: number; share: number }[]) =>
    rows.map((r) => ({ label: label(r), parts: split(r).map((p) => ({ code: p.code, value: val(p.cents, p.share) })) }));

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <Card
        title={
          <span className="inline-flex items-center gap-2">
            Reports <InfoTip canEdit={false} />
          </span>
        }
        right={
          <Button size="sm" variant="primary" onClick={file}>
            Download CSV
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-3 px-4 pt-4">
          <PillTabs
            label="Report"
            items={[
              { id: 'summary' as ReportKind, label: 'Summary' },
              { id: 'licence' as ReportKind, label: 'By licence type' },
              { id: 'location' as ReportKind, label: 'By location' },
              { id: 'person' as ReportKind, label: 'By person' },
            ]}
            value={kind}
            onChange={setKind}
          />
          <span className="text-xs text-gray-500">As of {fmtDay(stamp)}. {showMoney ? 'List price of each seat, a month. Invoices can differ (tax, add-ons, proration).' : 'Seats, by share.'}</span>
        </div>
        <KpiRow>
          {showMoney ? <Kpi label="Monthly cost" value={money(total)} sub={plural(costs.length, 'seat')} /> : <Kpi label="Seats" value={costs.length} sub="including free seats" />}
          <Kpi label="Allocated" value={`${allocatedPct}%`} sub={allocatedPct === 100 ? 'every seat has a split' : `${100 - allocatedPct}% is Unassigned`} meter={allocatedPct} />
          <Kpi label="Cost centres in use" value={inUse} sub={`of ${store.centres.filter((c) => !c.archived).length} active`} />
        </KpiRow>
      </Card>

      {kind === 'summary' ? (
        <>
          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            <Card title="Share by cost centre">
              <div className="p-4">
                <ShareRing slices={summary.map((r) => ({ code: r.code, label: r.name, value: val(r.monthlyCents, r.seats) }))} directory={directory} unit={unit} totalLabel={showMoney ? 'a month' : 'seats'} />
              </div>
            </Card>
            <Card title="Ranking">
              <div className="p-4">
                <StackedBars rows={summary.map((r) => ({ label: r.code === UNASSIGNED ? 'Unassigned' : `${r.code} · ${r.name}`, parts: [{ code: r.code, value: val(r.monthlyCents, r.seats) }] }))} directory={directory} unit={unit} />
              </div>
            </Card>
          </div>
          <Card title="Summary">
            <DataTable label="Summary" columns={sumCols} rows={summary} rowKey={(r) => r.code} noun={['cost centre', 'cost centres']} empty={<Empty title="Nothing to report yet">Seats appear here once the company has any.</Empty>} />
          </Card>
        </>
      ) : null}

      {kind === 'licence' ? (
        <>
          <Card title="Cost by licence type, split by cost centre">
            <div className="p-4">
              <StackedBars rows={stackOf(licence, (r) => r.planName, (r) => r.split)} directory={directory} unit={unit} />
            </div>
          </Card>
          <Card title="By licence type">
            <DataTable label="By licence type" columns={licCols} rows={licence} rowKey={(r) => r.planUuid} noun={['licence type', 'licence types']} empty={<Empty title="Nothing to report yet" />} />
          </Card>
        </>
      ) : null}

      {kind === 'location' ? (
        <>
          <Card title="Cost by location, split by cost centre">
            <div className="p-4">
              <StackedBars rows={stackOf(locations, (r) => r.locationName, (r) => r.split)} directory={directory} unit={unit} />
            </div>
          </Card>
          <Card title="By location">
            <DataTable label="By location" columns={locCols} rows={locations} rowKey={(r) => r.locationId} noun={['location', 'locations']} empty={<Empty title="Nothing to report yet" />} />
          </Card>
        </>
      ) : null}

      {kind === 'person' ? (
        <>
          <Card title={people.length > 10 ? 'The ten people with the highest cost' : 'Cost by person, split by cost centre'}>
            <div className="p-4">
              <StackedBars
                rows={stackOf(
                  [...people].sort((a, b) => b.monthlyCents - a.monthlyCents).slice(0, 10),
                  (r) => r.person,
                  (r) => r.split,
                )}
                directory={directory}
                unit={unit}
              />
            </div>
          </Card>
          <Card title="By person">
            <DataTable label="By person" columns={perCols} rows={people} rowKey={(r) => r.seatId} noun={['person', 'people']} search={{ placeholder: 'Search people', text: (r) => `${r.person} ${r.email} ${r.planName} ${r.locationName}` }} empty={<Empty title="Nothing to report yet" />} />
          </Card>
        </>
      ) : null}
    </div>
  );
}
