import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Clock,
  DollarSign,
  List,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import Loader from '@/components/custom/loader';
import { handleAlert } from '@/lib/utils';
import { getSection, saveSection } from '@/lib/company-settings-api';
import { BREAK_REASONS_SECTION, BreakReason, LIMIT_RANGE, newReasonId } from '@/lib/break-reasons';
import { ACTIVITY_CATEGORIES, categoryOf } from '@/lib/break-reasons';
import { QUEUE_SECTION, describeGrace, readGraceSeconds } from '@/lib/queue-company-settings';
import { BREAK_REASONS_QUERY_KEY, useBreakReasons } from '@/hooks/use-agent-duty';
import {
  CrBanner,
  CrCard,
  CrEmpty,
  CrField,
  CrGlance,
  CrPill,
  CrSection,
  CrStatus,
  CrToggle,
  useSaveUnit,
  type UnitChange,
} from './rules-kit';
import { CrcModal, CrcNumber, isWhole, useCrcConfirm, useDraft } from './crc-shared';
import CompanyQueueGrace, { QUEUE_SECTION_QUERY_KEY } from './company-queue-grace';

/* The server keeps a daily cap of at most 20 (normaliseBreakReasons). */
const MAX_PER_DAY = 20;
const NAME_MAX = 50;

type Flag = 'paid' | 'counts_as_work' | 'agent_may_pick';

interface EditDraft {
  id: string | null;
  name: string;
  category: BreakReason['category'];
  limit: string;
  max: string;
  paid: boolean;
  counts_as_work: boolean;
  shrinkage: BreakReason['shrinkage'];
  agent_may_pick: boolean;
  built_in: boolean;
}

/* A new reason starts as the old "Add reason" box made it: a 15-minute break,
   paid, not work, agents may pick it. */
const blankDraft = (): EditDraft => ({
  id: null,
  name: '',
  category: 'break',
  limit: '15',
  max: '',
  paid: true,
  counts_as_work: false,
  shrinkage: 'planned',
  agent_may_pick: true,
  built_in: false,
});

const toEditDraft = (r: BreakReason): EditDraft => ({
  id: r.id,
  name: r.name,
  category: r.category,
  limit: r.limit_minutes === null ? '' : String(r.limit_minutes),
  max: r.max_per_day === null ? '' : String(r.max_per_day),
  paid: r.paid,
  counts_as_work: r.counts_as_work,
  shrinkage: r.shrinkage,
  agent_may_pick: r.agent_may_pick,
  built_in: r.built_in,
});

const describeReason = (r: BreakReason) =>
  [
    categoryOf(r.category).label,
    r.limit_minutes === null ? 'no allowance' : `${r.limit_minutes} min`,
    r.max_per_day === null ? 'no cap' : `${r.max_per_day} a day`,
    r.paid ? 'paid' : 'unpaid',
    r.counts_as_work ? 'work' : 'not work',
    r.agent_may_pick ? 'agents may pick' : 'scheduled only',
  ].join(', ');

/* Company › Break reasons.
 *
 * The list an agent picks from when they step away: Lunch, Break and Busy are
 * built in and cannot be removed (renaming is fine); the company adds its own -
 * Training, Meeting, Coaching. Each reason carries a SOFT allowance in
 * minutes: the agent's clock goes amber past it and the supervisor sees
 * "over by N"; nothing forces anybody back. One list for the whole company,
 * never per queue or campaign. Laid out as the owner's prototype (12 Oct
 * 2026): glance tiles, a searchable table with inline switches, an edit
 * dialog. Saved by the header's Save settings. */
const CompanyBreakReasons = () => {
  const queryClient: any = useQueryClient();
  const { reasons: saved, version, isLoading, isError, refetch } = useBreakReasons();
  const {
    draft: reasons,
    setDraft: setReasons,
    baseline,
    dirty,
    markSaved,
    discard,
  } = useDraft<BreakReason[]>(saved);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [editing, setEditing] = useState<EditDraft | null>(null);
  const [editErrors, setEditErrors] = useState<Record<string, string>>({});
  const [confirm, confirmElement] = useCrcConfirm();

  /* The grace lives in its own section below; the glance tile reads the
     stored value from the same cache. */
  const grace = useQuery({
    queryKey: QUEUE_SECTION_QUERY_KEY,
    queryFn: () => getSection(QUEUE_SECTION),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const graceSeconds = readGraceSeconds(grace.data?.settings);

  const { mutateAsync: save, isPending } = useMutation({
    mutationFn: (list: BreakReason[]) =>
      saveSection({
        section: BREAK_REASONS_SECTION,
        settings: { schema_version: 1, reasons: list },
        ...(typeof version === 'number' ? { version } : {}),
      }),
    onSuccess: () => {
      handleAlert({ type: 'success', text: 'Break reasons saved' });
      queryClient.invalidateQueries({ queryKey: BREAK_REASONS_QUERY_KEY });
    },
  });

  const setFlag = (id: string, key: Flag, value: boolean) =>
    setReasons((prev) => prev.map((r) => (r.id === id ? { ...r, [key]: value } : r)));

  /* Two codes with one name would be one choice on the agent's chip. */
  const listProblem = useMemo(() => {
    const seen = new Set<string>();
    for (const r of reasons) {
      const k = r.name.trim().toLowerCase();
      if (!k) return 'Every activity code needs a name.';
      if (seen.has(k)) return `Two activity codes are named “${r.name}”.`;
      seen.add(k);
    }
    return null;
  }, [reasons]);

  const changes = (): UnitChange[] => {
    const out: UnitChange[] = [];
    const before = new Map(baseline.map((r) => [r.id, r]));
    const after = new Map(reasons.map((r) => [r.id, r]));
    for (const r of reasons) {
      const was = before.get(r.id);
      if (!was)
        out.push({
          label: `Activity code “${r.name}”`,
          from: 'Not there',
          to: describeReason(r),
          anchor: 'activity-codes',
        });
      else if (describeReason(was) !== describeReason(r) || was.name !== r.name)
        out.push({
          label: `Activity code “${r.name}”`,
          from: `${was.name}: ${describeReason(was)}`,
          to: `${r.name}: ${describeReason(r)}`,
          anchor: 'activity-codes',
        });
    }
    for (const r of baseline) {
      if (!after.has(r.id))
        out.push({
          label: `Activity code “${r.name}”`,
          from: describeReason(r),
          to: 'Deleted',
          anchor: 'activity-codes',
        });
    }
    return out;
  };

  useSaveUnit({
    id: 'break-reasons',
    label: 'Activity codes',
    anchor: 'activity-codes',
    dirty,
    saving: isPending,
    blockedReason: isLoading
      ? 'Still loading the break reasons.'
      : isError
        ? 'The break reasons could not be loaded. Reload the page first.'
        : null,
    invalid: listProblem,
    save: async () => {
      const list = reasons;
      try {
        await save(list);
        markSaved(list);
        return true;
      } catch {
        return false;
      }
    },
    discard,
    changes,
  });

  const openEdit = (r?: BreakReason) => {
    setEditErrors({});
    setEditing(r ? toEditDraft(r) : blankDraft());
  };

  const submitEdit = () => {
    if (!editing) return;
    const name = editing.name.trim().slice(0, NAME_MAX);
    const errs: Record<string, string> = {};
    if (name.length < 2) errs.name = 'Enter a name of at least 2 characters.';
    else if (
      reasons.some((r) => r.id !== editing.id && r.name.trim().toLowerCase() === name.toLowerCase())
    )
      errs.name = `“${name}” is already a reason.`;
    if (editing.limit.trim() !== '' && !isWhole(editing.limit, LIMIT_RANGE.min, LIMIT_RANGE.max))
      errs.limit = `Enter ${LIMIT_RANGE.min}–${LIMIT_RANGE.max} minutes, or leave it empty.`;
    if (editing.max.trim() !== '' && !isWhole(editing.max, 1, MAX_PER_DAY))
      errs.max = `Enter 1–${MAX_PER_DAY}, or leave it empty.`;
    setEditErrors(errs);
    if (Object.keys(errs).length) return;

    const fields = {
      name,
      category: editing.category,
      limit_minutes: editing.limit.trim() === '' ? null : Number(editing.limit),
      max_per_day: editing.max.trim() === '' ? null : Number(editing.max),
      paid: editing.paid,
      counts_as_work: editing.counts_as_work,
      shrinkage: editing.shrinkage,
      agent_may_pick: editing.agent_may_pick,
    };
    if (editing.id) {
      const id = editing.id;
      setReasons((prev) => prev.map((r) => (r.id === id ? { ...r, ...fields } : r)));
    } else {
      /* Same key order as the old "Add reason" row, so the saved list reads the same. */
      setReasons((prev) => [
        ...prev,
        {
          id: newReasonId(name, prev),
          name,
          limit_minutes: fields.limit_minutes,
          max_per_day: fields.max_per_day,
          built_in: false,
          category: fields.category,
          paid: fields.paid,
          counts_as_work: fields.counts_as_work,
          shrinkage: fields.shrinkage,
          agent_may_pick: fields.agent_may_pick,
        },
      ]);
    }
    setEditing(null);
  };

  const remove = async (r: BreakReason) => {
    const ok = await confirm({
      title: `Delete “${r.name}”?`,
      message: 'Agents will no longer be able to pick it once you save.',
      confirmLabel: 'Delete reason',
      danger: true,
    });
    if (ok) setReasons((prev) => prev.filter((x) => x.id !== r.id));
  };

  if (isLoading) return <Loader />;
  if (isError) {
    return (
      <CrBanner
        tone="danger"
        title="Could not load break reasons."
        actions={
          <button type="button" className="cr-btn sm" onClick={() => refetch()}>
            Try again
          </button>
        }
      />
    );
  }

  const q = query.trim().toLowerCase();
  const rows = reasons.filter(
    (r) =>
      (category === 'all' || r.category === category) && (!q || r.name.toLowerCase().includes(q)),
  );
  const builtIn = reasons.filter((r) => r.built_in).length;

  const flagCell = (r: BreakReason, key: Flag, label: string) => (
    <td>
      <CrToggle
        checked={r[key]}
        label={`${label} — ${r.name}`}
        onChange={(v) => setFlag(r.id, key, v)}
      />
    </td>
  );

  return (
    <div className="cr-stack">
      <CrGlance
        items={[
          {
            icon: <List />,
            label: 'Activity codes',
            value: `${reasons.length} codes`,
            sub: `${builtIn} built in · ${reasons.length - builtIn} custom`,
          },
          {
            icon: <User />,
            label: 'Agents may pick',
            value: `${reasons.filter((r) => r.agent_may_pick).length} of ${reasons.length}`,
            sub: 'Chosen by agents themselves',
            tone: 'info',
          },
          {
            icon: <DollarSign />,
            label: 'Paid time',
            value: `${reasons.filter((r) => r.paid).length} paid`,
            sub: `${reasons.filter((r) => r.counts_as_work).length} count as work`,
          },
          {
            icon: <RefreshCw />,
            label: 'Lost connection',
            value: describeGrace(graceSeconds),
            sub: 'Grace before sign-out',
          },
        ]}
      />

      <CrSection
        id="activity-codes"
        icon={<Clock />}
        title="Activity codes"
        badges={<CrStatus kind="active" />}
        desc="What an agent can be doing when off a call. These feed availability, staffing reports and pay calculations."
      >
        <CrCard>
          <div className="crc-card-gap">
            <div className="cr-toolbar">
              <label className="cr-tb-s">
                <Search size={14} aria-hidden />
                <input
                  type="search"
                  placeholder="Search codes…"
                  aria-label="Search activity codes"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <select
                className="cr-sel"
                aria-label="Filter by category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="all">All categories</option>
                {ACTIVITY_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
              <div className="cr-tb-r">
                <button type="button" className="cr-btn primary sm" onClick={() => openEdit()}>
                  <Plus size={14} aria-hidden />
                  Add reason
                </button>
              </div>
            </div>

            {listProblem ? (
              <CrBanner tone="danger" compact title="Fix before saving">
                {listProblem}
              </CrBanner>
            ) : null}

            {!reasons.length ? (
              <CrEmpty
                icon={<Clock />}
                title="No activity codes"
                body="Activity codes are what agents can be doing when off a call."
              />
            ) : !rows.length ? (
              <CrEmpty
                icon={<Search />}
                title="No codes match"
                body="Try a different search or category."
              />
            ) : (
              <div className="cr-tblwrap">
                <table className="cr-tbl crc-tbl">
                  <caption className="sr-only">Activity codes</caption>
                  <thead>
                    <tr>
                      <th scope="col">Code</th>
                      <th scope="col">Category</th>
                      <th scope="col">Allowance (min)</th>
                      <th scope="col">Max per day</th>
                      <th scope="col">Paid</th>
                      <th scope="col">Work</th>
                      <th scope="col">Agent may pick</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="r">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <th scope="row">{r.name}</th>
                        <td>{categoryOf(r.category).label}</td>
                        <td>{r.limit_minutes ?? <span className="cr-mut">none</span>}</td>
                        <td>{r.max_per_day ?? <span className="cr-mut">no cap</span>}</td>
                        {flagCell(r, 'paid', 'Paid')}
                        {flagCell(r, 'counts_as_work', 'Work')}
                        {flagCell(r, 'agent_may_pick', 'Agent may pick')}
                        <td>
                          {r.built_in ? <CrStatus kind="builtin" /> : <CrPill>Custom</CrPill>}
                        </td>
                        <td className="r nowrap">
                          <button
                            type="button"
                            className="crc-iconbtn"
                            aria-label={`Edit ${r.name}`}
                            onClick={() => openEdit(r)}
                          >
                            <Pencil size={14} aria-hidden />
                          </button>
                          {r.built_in ? null : (
                            <button
                              type="button"
                              className="crc-iconbtn del"
                              aria-label={`Delete ${r.name}`}
                              onClick={() => remove(r)}
                            >
                              <Trash2 size={14} aria-hidden />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <CrBanner tone="info" compact>
              Paid and Work flags matter for timesheets and for deciding who counts as available to
              take calls. <CrStatus kind="builtin" /> codes ship with the system: they can be
              renamed and their limits edited, but they cannot be removed.
            </CrBanner>
          </div>
        </CrCard>
      </CrSection>

      {/* Its own section (`queue`) and its own save unit: a break reason and the
          lost-connection window are different records, and one must not save
          the other by accident. */}
      <CompanyQueueGrace />

      <CrcModal
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        title={
          editing?.id
            ? `Edit ${reasons.find((r) => r.id === editing.id)?.name ?? 'reason'}`
            : 'Add a reason'
        }
        desc={
          editing?.built_in
            ? 'A built-in code can be renamed and its limits edited, but it cannot be removed.'
            : 'An activity code an agent can pick when off a call.'
        }
        footer={
          <>
            <button type="button" className="cr-btn" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="button" className="cr-btn primary" onClick={submitEdit}>
              {editing?.id ? 'Save reason' : 'Add reason'}
            </button>
          </>
        }
      >
        {editing ? (
          <form
            className="crc-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              submitEdit();
            }}
          >
            <div className="cr-grid2">
              <CrField label="Name" htmlFor="br-name" required error={editErrors.name}>
                <input
                  id="br-name"
                  className="cr-inp"
                  maxLength={NAME_MAX}
                  placeholder="e.g. Training"
                  value={editing.name}
                  aria-invalid={!!editErrors.name || undefined}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
              </CrField>
              <CrField
                label="Category"
                htmlFor="br-cat"
                hint="Choosing one sets Paid and Work to that category's usual values."
              >
                <select
                  id="br-cat"
                  className="cr-sel"
                  value={editing.category}
                  onChange={(e) => {
                    const c = categoryOf(e.target.value);
                    setEditing({
                      ...editing,
                      category: c.key,
                      paid: c.paid,
                      counts_as_work: c.work,
                      shrinkage: c.shrinkage,
                    });
                  }}
                >
                  {ACTIVITY_CATEGORIES.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </CrField>
            </div>
            <div className="cr-grid2">
              <CrField
                label="Allowance"
                htmlFor="br-limit"
                hint={`How long it may last, ${LIMIT_RANGE.min}–${LIMIT_RANGE.max} minutes. Empty = no limit. A soft limit: nobody is forced back.`}
                error={editErrors.limit}
              >
                <CrcNumber
                  id="br-limit"
                  value={editing.limit}
                  min={LIMIT_RANGE.min}
                  max={LIMIT_RANGE.max}
                  placeholder="No limit"
                  suffix="min"
                  invalid={!!editErrors.limit}
                  onChange={(v) => setEditing({ ...editing, limit: v })}
                />
              </CrField>
              <CrField
                label="Max per day"
                htmlFor="br-max"
                hint={`How many times a day, 1–${MAX_PER_DAY}. Empty = no cap.`}
                error={editErrors.max}
              >
                <CrcNumber
                  id="br-max"
                  value={editing.max}
                  min={1}
                  max={MAX_PER_DAY}
                  placeholder="No cap"
                  suffix="per day"
                  invalid={!!editErrors.max}
                  onChange={(v) => setEditing({ ...editing, max: v })}
                />
              </CrField>
            </div>
            <div>
              {(
                [
                  ['paid', 'Paid', 'The time counts as paid.'],
                  ['counts_as_work', 'Work', 'The time counts as work time.'],
                  ['agent_may_pick', 'Agent may pick', 'Agents can choose it themselves.'],
                ] as const
              ).map(([key, label, hint]) => (
                <div className="crc-mrow" key={key}>
                  <div>
                    <b id={`br-${key}`}>{label}</b>
                    <small>{hint}</small>
                  </div>
                  <CrToggle
                    labelledby={`br-${key}`}
                    checked={editing[key]}
                    onChange={(v) => setEditing({ ...editing, [key]: v })}
                  />
                </div>
              ))}
            </div>
          </form>
        ) : null}
      </CrcModal>
      {confirmElement}
    </div>
  );
};

export default CompanyBreakReasons;
