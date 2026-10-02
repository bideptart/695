/* Add or edit one add-on.
 *
 * WHAT WAS WRONG WITH THE FORM THIS REPLACES
 *
 *   - Saved before the plan list had loaded, it deleted every per-plan setting
 *     the add-on had: it found its rows by looking each stored setting up in
 *     the plan list, found none, and sent an empty list to a server that
 *     replaces the whole set with what it is sent.
 *   - The per-plan settings were a "pick a plan to add" box. Nothing showed
 *     which plans there were, which were active, on the pricing page, or able
 *     to send a fax.
 *   - Grants were one line of raw JSON. When it did not parse, Save did
 *     nothing and said nothing. The fax add-on's two figures could be set no
 *     other way.
 *   - The position in the list could not be set.
 *
 * WHAT IT DOES NOW
 *
 *   - Save is not offered until the plan list AND this add-on's own stored
 *     settings (read fresh when the form opens) have both arrived, and the
 *     footer says which it is waiting for (lib/addonState.saveGuard).
 *   - The per-plan settings are a table of every plan (the shared plan
 *     picker), grouped by product line, each plan with its badges, a three-way
 *     choice and - for "Add-on" - an optional own price; with a choice for a
 *     whole product line and for everything listed. A row nobody touched is
 *     sent back exactly as it was loaded (lib/addonPlanTable).
 *   - The figures the platform reads have a field each, "not set" is a choice
 *     of its own, and the raw JSON under Advanced says what is wrong with it
 *     (lib/addonGrants).
 *   - A plan's id is an opaque key: every per-plan setting is sent under the
 *     exact id the server gave, and when the server refuses the save its own
 *     sentence is shown and the form stays open.
 *
 * No price, allowance or limit is put into a box for anybody: a new add-on
 * starts empty. Everything the server sent is rendered as text.
 */
import { FormEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDispatch } from "react-redux";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { showSuccessToast } from "@/Widgets/Toaster";
import { fieldProblem, fieldsFor, fieldValue, grantsText, isSet, otherKeys, parseGrantsText, readGrants, setGrant, type Grants } from "@/lib/addonGrants";
import {
  buildTable,
  countRows,
  countsText,
  isChanged,
  isUntouched,
  OVERRIDE_STATES,
  problemOf,
  rowWarning,
  setMany,
  setRow,
  stateLabel,
  tableProblems,
  withPlans,
  type OverrideState,
  type OverrideTable,
} from "@/lib/addonPlanTable";
import { effectOf, formFromAddon, formProblems, isFaxAddon, payloadFromForm, PER_UNITS, saveGuard, upsertRefusal, type AddonFormValues, type AddonPayload, type UpsertRefusal } from "@/lib/addonState";
import { CANNOT_SEND_FAX, CANNOT_SEND_FAX_WHY, idOf, type PlanState } from "@/lib/planState";
import PlanPicker from "../PlanPicker";
import { useAllPlans } from "../PlanPicker/usePlans";
import { messageOf, upsertAddon, type DrawerConfig } from "../PlanPicker/typed";
import { failureKind, ListFailed, ListLoading, ListRefused } from "../ListState";
import { useAllAddons } from "./useAddons";

const inputClass = (wrong: boolean): string =>
  `w-full rounded-lg border bg-white px-3 py-1.5 text-sm text-grey-900 placeholder:text-grey-600 placeholder:normal-case! focus:border-primary focus:outline-none disabled:bg-grey-300 disabled:text-grey-700 ${wrong ? "border-red" : "border-grey-400"}`;

const Field = ({ label, htmlFor, hint, error, children }: { label: string; htmlFor: string; hint?: string; error?: string; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <label htmlFor={htmlFor} className="text-sm font-medium text-grey-900">
      {label}
    </label>
    {children}
    {error ? (
      <p role="alert" className="text-[12px] leading-snug text-red">
        {error}
      </p>
    ) : hint ? (
      <p className="text-[12px] leading-snug text-grey-700">{hint}</p>
    ) : null}
  </div>
);

const Section = ({ id, title, hint, children, aside }: { id: string; title: string; hint?: string; children: ReactNode; aside?: ReactNode }) => (
  <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-4 rounded-xl border border-grey-300 bg-white">
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-b border-grey-300 px-4 py-3">
      <div className="min-w-0">
        <h3 id={`${id}-title`} className="text-[15px]! font-semibold text-secondary">
          {title}
        </h3>
        {hint ? <p className="mt-0.5 text-[12px] text-grey-700">{hint}</p> : null}
      </div>
      {aside}
    </header>
    <div className="px-4 py-4">{children}</div>
  </section>
);

/* "Set every plan listed to..." - for one product line, or the whole table. */
const SetMany = ({ label, count, onChoose }: { label: string; count: number; onChoose: (state: OverrideState) => void }) => (
  <label className="flex items-center gap-1.5 text-[12px] text-grey-800">
    <span className="whitespace-nowrap">{label}</span>
    <select
      value=""
      aria-label={`${label} (${count} plan${count === 1 ? "" : "s"})`}
      onChange={(event) => {
        if (event.target.value) onChoose(event.target.value as OverrideState);
      }}
      className="rounded-md border border-grey-400 bg-white px-1.5 py-1 text-[12px] text-grey-900 focus:border-primary focus:outline-none"
    >
      <option value="">{`${count} plan${count === 1 ? "" : "s"}…`}</option>
      {OVERRIDE_STATES.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  </label>
);

const UpsertAddOn = ({ initialData = null }: { initialData?: Record<string, unknown> | null; drawerConfig?: DrawerConfig }) => {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  /* Ids are opaque keys: used exactly as the server gave them. */
  const uuid = idOf(initialData?.uuid);
  const isEdit = uuid !== "";

  /* The plan list, and this add-on as it is stored NOW: read again when the
     form opens, and only an answer that arrived after it opened counts. */
  const plans = useAllPlans();
  const addons = useAllAddons({ freshOnMount: true });
  const openedAt = useRef(Date.now());
  const answeredSinceOpen = addons.updatedAt >= openedAt.current && !addons.isFetching;
  const stored = useMemo(() => (isEdit ? (addons.rows.find((row) => idOf(row?.uuid) === uuid) ?? null) : null), [addons.rows, isEdit, uuid]);
  const addonStatus: "new" | "loading" | "ready" | "failed" | "missing" = !isEdit
    ? "new"
    : addons.lastReadFailed
      ? "failed"
      : !answeredSinceOpen
        ? "loading"
        : stored
          ? "ready"
          : "missing";

  const [values, setValues] = useState<AddonFormValues>(() => formFromAddon(null));
  const [table, setTable] = useState<OverrideTable | null>(null);
  const [grants, setGrants] = useState<Grants | null>(null);
  const [rawText, setRawText] = useState("");
  const [rawError, setRawError] = useState<string | null>(null);
  /* A named figure that is switched to "set" and has no usable number yet. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  /* What the server said when it refused the last save, and the body it
     refused - so the plan it names can be pointed at. */
  const [refusal, setRefusal] = useState<UpsertRefusal | null>(null);
  const lastSent = useRef<AddonPayload | null>(null);
  const started = useRef(false);

  const planUuids = useMemo(() => plans.plans.map((plan) => plan.uuid), [plans.plans]);

  /* Everything starts from what is stored - once, when it has arrived. */
  useEffect(() => {
    if (started.current) return;
    if (addonStatus !== "new" && addonStatus !== "ready") return;
    started.current = true;
    const row = isEdit ? stored : null;
    setValues(formFromAddon(row));
    setTable(buildTable(plans.status === "ready" ? planUuids : [], row?.plan_overrides));
    const read = readGrants(row?.grants);
    if (read.ok) {
      setGrants(read.grants);
      setRawText(grantsText(read.grants));
    } else {
      /* What is stored is not an object of numbers. It is shown as it is and
         has to be put right before anything is saved over it. */
      setRawText(typeof row?.grants === "string" ? row.grants : JSON.stringify(row?.grants ?? null, null, 2));
      setRawError(read.error);
    }
  }, [addonStatus, isEdit, stored, plans.status, planUuids]);

  /* The plan list arriving (or changing) gives every plan a row; what was
     loaded and what was typed are kept. */
  useEffect(() => {
    if (plans.status === "ready") setTable((current) => (current ? withPlans(current, planUuids) : current));
  }, [plans.status, planUuids]);

  const { mutate, isPending } = useMutation({
    mutationFn: upsertAddon,
    onSuccess: (answer) => {
      queryClient.invalidateQueries({ queryKey: ["addonList"] });
      queryClient.invalidateQueries({ queryKey: ["planList"] });
      showSuccessToast(messageOf(answer) || (isEdit ? "Add-on updated" : "Add-on created"));
      dispatch(setCloseDrawer());
    },
    /* Refused: the form stays open with everything as it was typed, and the
       server's own sentence is shown (it used to be a toast only). */
    onError: (error) => setRefusal(upsertRefusal(error, lastSent.current)),
  });

  const guard = saveGuard({ plans: plans.status, addon: addonStatus });
  const problems = formProblems(values);
  const namedFields = fieldsFor(values.addon_key, grants);
  const draftProblems = namedFields
    .filter((field) => field.key in drafts)
    .map((field) => ({ key: field.key, message: fieldProblem(field, drafts[field.key]) ?? "" }))
    .filter((entry) => entry.message);
  const rowProblems = table ? tableProblems(table) : [];
  const problemCount = Object.keys(problems).length + draftProblems.length + rowProblems.length + (rawError ? 1 : 0);
  const show = (field: keyof AddonFormValues): string | undefined => (tried ? problems[field] : undefined);
  const set = (patch: Partial<AddonFormValues>) => setValues((current) => ({ ...current, ...patch }));

  const forFax = isFaxAddon(values.addon_key);
  const effect = effectOf(isEdit ? { ...(stored ?? {}), purchasable: values.purchasable, status: values.is_active ? "A" : "D" } : {});
  const counts = table ? countRows(table, planUuids) : null;
  const changed = table ? isChanged(table) : false;

  /* ---- grants: one object is the truth. A named field writes its key into
     it; the raw text is that object written out. ---- */
  const applyGrants = (next: Grants | null) => {
    setGrants(next);
    setRawText(grantsText(next));
    setRawError(null);
  };
  const onRawChange = (text: string) => {
    setRawText(text);
    const read = parseGrantsText(text);
    if (read.ok) {
      setGrants(read.grants);
      setRawError(null);
      setDrafts({});
    } else {
      setRawError(read.error);
    }
  };
  const dropDraft = (key: string) =>
    setDrafts((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!guard.allowed || !table || problemCount > 0 || isPending) {
      const first = Object.keys(problems).length ? "addon-basics" : draftProblems.length ? "addon-grants" : rowProblems.length ? "addon-plans" : rawError ? "addon-advanced" : "";
      if (first) document.getElementById(first)?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const payload = payloadFromForm(values, table, grants, stored);
    lastSent.current = payload;
    setRefusal(null);
    mutate(payload);
  };
  const refusedPlan = refusal?.planUuid ? plans.plans.find((plan) => plan.uuid === refusal.planUuid) : undefined;

  /* ---- the form cannot start ---- */
  if (addonStatus === "loading") {
    return (
      <div className="flex h-[calc(100vh-8rem)] flex-col">
        <ListLoading what="this add-on's stored settings" />
      </div>
    );
  }
  if (addonStatus === "failed" || addonStatus === "missing") {
    return (
      <div className="flex h-[calc(100vh-8rem)] flex-col gap-3 p-4">
        {addonStatus === "failed" && failureKind(addons.error) === "refused" ? (
          <ListRefused what="add-ons" />
        ) : (
          <ListFailed what={addonStatus === "missing" ? "This add-on" : "This add-on's stored settings"} error={addonStatus === "missing" ? new Error(guard.reason ?? "") : addons.error} onRetry={addons.refetch} />
        )}
        <p className="text-center text-[13px] text-grey-700">{guard.reason}</p>
        <div className="flex justify-center">
          <button type="button" onClick={() => dispatch(setCloseDrawer())} className="rounded-lg border border-grey-400 bg-white px-3.5 py-2 text-sm font-semibold text-grey-900">
            Close
          </button>
        </div>
      </div>
    );
  }

  const rowControl = (plan: PlanState) => {
    const row = table?.rows[plan.uuid];
    if (!row) return null;
    const name = `addon-plan-${plan.uuid}`;
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <div role="radiogroup" aria-label={`How ${plan.name} sells this add-on`} className="inline-flex max-w-full flex-wrap overflow-hidden rounded-lg border border-grey-400">
          {OVERRIDE_STATES.map((option) => {
            const on = row.state === option.value;
            return (
              <label
                key={option.value}
                title={option.hint}
                className={`cursor-pointer border-r border-grey-400 px-2.5 py-1 text-[12px] font-semibold last:border-r-0 focus-within:ring-2 focus-within:ring-primary/40 ${on ? "bg-primary text-white" : "bg-white text-grey-900 hover:bg-primary/5"}`}
              >
                <input type="radio" name={name} className="sr-only" checked={on} onChange={() => setTable((current) => (current ? setRow(current, plan.uuid, { state: option.value }) : current))} />
                {option.label}
              </label>
            );
          })}
        </div>
        {row.state === "ADD_ON" ? (
          <label className="flex items-center gap-1.5 text-[12px] text-grey-800">
            <span className="whitespace-nowrap">Own price $</span>
            <input
              type="text"
              inputMode="decimal"
              value={row.ownPrice}
              onChange={(event) => setTable((current) => (current ? setRow(current, plan.uuid, { ownPrice: event.target.value }) : current))}
              placeholder="the add-on's own"
              aria-label={`Own price of this add-on on ${plan.name}. Empty: the add-on's own price.`}
              aria-invalid={!!(table && problemOf(table, plan.uuid))}
              className={`w-32 rounded-md border bg-white px-2 py-1 text-[12px] text-grey-900 placeholder:text-grey-600 placeholder:normal-case! focus:border-primary focus:outline-none ${table && problemOf(table, plan.uuid) ? "border-red" : "border-grey-400"}`}
            />
          </label>
        ) : null}
      </div>
    );
  };

  const rowNote = (plan: PlanState) => {
    if (!table) return null;
    const row = table.rows[plan.uuid];
    if (!row) return null;
    const problem = problemOf(table, plan.uuid);
    const warning = rowWarning(row);
    const cannotFax = forFax && !plan.hasFaxRates && row.state !== "NOT_AVAILABLE";
    const touched = !isUntouched(table, plan.uuid);
    const refused = refusal?.planUuid === plan.uuid;
    if (!problem && !warning && !cannotFax && !touched && !refused) return null;
    return (
      <div className="flex flex-col gap-0.5 px-2 pb-2 text-[12px]">
        {refused ? (
          <p role="alert" className="font-semibold text-red">
            The server refused this plan's setting: {refusal?.message}
          </p>
        ) : null}
        {touched ? <p className="font-semibold text-primary-900">Changed - not saved yet.</p> : null}
        {problem ? (
          <p role="alert" className="text-red">
            {problem}
          </p>
        ) : null}
        {warning ? <p className="text-[#8a4b00]">{warning}</p> : null}
        {cannotFax ? <p className="text-red">{`${CANNOT_SEND_FAX}: ${CANNOT_SEND_FAX_WHY}`}</p> : null}
      </div>
    );
  };

  return (
    <form className="flex h-[calc(100vh-8rem)] flex-col" onSubmit={onSubmit} noValidate>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-grey-100 px-3 py-4 sm:px-5">
        {effect.warning ? (
          <p role="alert" className="rounded-xl border border-red/30 bg-red/5 px-4 py-3 text-[13px] text-red">
            <span className="font-semibold">{effect.warning}.</span> {effect.note}
          </p>
        ) : effect.note ? (
          <p role="note" className="rounded-xl border border-grey-400 bg-white px-4 py-3 text-[13px] text-grey-800">
            {effect.note}
          </p>
        ) : null}

        <Section id="addon-basics" title="Basics" hint="What it is called and what it costs. Every company's Add-ons page prints these.">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Key" htmlFor="addon-key" error={show("addon_key")} hint={isEdit ? "Fixed once created: what a company holds stays linked to it." : "Lowercase letters, numbers and hyphens, e.g. international."}>
              <input id="addon-key" className={inputClass(!!show("addon_key"))} value={values.addon_key} disabled={isEdit} onChange={(event) => set({ addon_key: event.target.value })} autoComplete="off" />
            </Field>
            <Field label="Name" htmlFor="addon-name" error={show("name")}>
              <input id="addon-name" className={inputClass(!!show("name"))} value={values.name} maxLength={120} onChange={(event) => set({ name: event.target.value })} autoComplete="off" />
            </Field>
            <Field label="Price, per month ($)" htmlFor="addon-price" error={show("price")} hint="For one unit, a month. A plan can be given its own price below. 0 is not a free add-on: companies are shown &quot;Price not set&quot;.">
              <input id="addon-price" inputMode="decimal" className={inputClass(!!show("price"))} value={values.price} placeholder="not set" onChange={(event) => set({ price: event.target.value })} />
            </Field>
            <Field label="One-off fee ($)" htmlFor="addon-fee" error={show("setup_fee")} hint="Charged once when one is bought. Empty: none.">
              <input id="addon-fee" inputMode="decimal" className={inputClass(!!show("setup_fee"))} value={values.setup_fee} placeholder="none" onChange={(event) => set({ setup_fee: event.target.value })} />
            </Field>
            <Field label="Charged" htmlFor="addon-per" error={show("per")} hint="What one unit of it is.">
              <select id="addon-per" className={inputClass(!!show("per"))} value={values.per} onChange={(event) => set({ per: event.target.value })}>
                <option value="">Choose…</option>
                {PER_UNITS.map((unit) => (
                  <option key={unit.value} value={unit.value}>
                    {unit.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Most a company may hold" htmlFor="addon-max" error={show("max_qty")} hint="Empty: no limit.">
              <input id="addon-max" inputMode="numeric" className={inputClass(!!show("max_qty"))} value={values.max_qty} placeholder="no limit" onChange={(event) => set({ max_qty: event.target.value })} />
            </Field>
            <Field label="Position in the list" htmlFor="addon-order" error={show("sort_order")} hint="Lowest first, on every company's Add-ons page and in this list. 0 to 999.">
              <input id="addon-order" inputMode="numeric" className={inputClass(!!show("sort_order"))} value={values.sort_order} placeholder="not set" onChange={(event) => set({ sort_order: event.target.value })} />
            </Field>
          </div>
        </Section>

        <Section id="addon-sale" title="On sale" hint="Whether companies see it, and whether they can buy it from their Add-ons page.">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-2.5">
              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 rounded border-grey-400 accent-primary" checked={values.is_active} onChange={(event) => set({ is_active: event.target.checked })} />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-grey-900">Add-on is active</span>
                <span className="block text-[12px] text-grey-700">
                  {values.is_active ? "On: shown on every company's Add-ons page." : "Off: hidden from every company's Add-ons page and cannot be bought. Companies that hold it keep it."}
                </span>
              </span>
            </label>
            <fieldset className="flex min-w-0 flex-col gap-1.5">
              <legend className="text-sm font-medium text-grey-900">Bought from the Add-ons page</legend>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-grey-900">
                <input type="radio" name="addon-purchasable" className="h-4 w-4 accent-primary" checked={values.purchasable} onChange={() => set({ purchasable: true })} />
                Yes - it can be bought there
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-grey-900">
                <input type="radio" name="addon-purchasable" className="h-4 w-4 accent-primary" checked={!values.purchasable} onChange={() => set({ purchasable: false })} />
                No - shown there, sold somewhere else
              </label>
            </fieldset>
            {!values.purchasable ? (
              <div className="sm:col-span-2">
                <Field label="The sentence shown in place of a Buy button" htmlFor="addon-reason" error={show("reason")} hint="E.g. where it is bought instead.">
                  <input id="addon-reason" className={inputClass(!!show("reason"))} value={values.reason} maxLength={255} onChange={(event) => set({ reason: event.target.value })} />
                </Field>
              </div>
            ) : null}
          </div>
        </Section>

        <Section
          id="addon-grants"
          title="What it brings"
          hint="The figures the platform reads from this add-on. A figure that is not set is left out - it is never stored as 0."
        >
          <div className="flex flex-col gap-4">
            {namedFields.length === 0 ? (
              <p className="text-sm text-grey-800">This add-on has no figure with a field of its own. A figure can still be given under Advanced, below.</p>
            ) : null}
            {namedFields.map((field) => {
              const on = isSet(grants, field.key) || field.key in drafts;
              const typed = field.key in drafts ? drafts[field.key] : fieldValue(grants, field.key);
              const problem = on ? (field.key in drafts ? fieldProblem(field, typed) : null) : null;
              const note = on && !problem && field.noteFor ? field.noteFor(Number(typed)) : null;
              return (
                <fieldset key={field.key} disabled={!!rawError} className="min-w-0 rounded-lg border border-grey-300 p-3 disabled:opacity-60">
                  <legend className="px-1 text-sm font-medium text-grey-900">{field.label}</legend>
                  <div className="flex flex-col gap-2">
                    <label className="flex cursor-pointer items-start gap-2 text-sm text-grey-900">
                      <input
                        type="radio"
                        name={`grant-${field.key}`}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                        checked={!on}
                        onChange={() => {
                          dropDraft(field.key);
                          applyGrants(setGrant(grants, field.key, null));
                        }}
                      />
                      <span>
                        <span className="font-medium">Not set</span>
                        <span className="block text-[12px] text-grey-700">{field.whenNotSet}</span>
                      </span>
                    </label>
                    <label className="flex cursor-pointer flex-wrap items-center gap-2 text-sm text-grey-900">
                      <input
                        type="radio"
                        name={`grant-${field.key}`}
                        className="h-4 w-4 shrink-0 accent-primary"
                        checked={on}
                        onChange={() => {
                          if (!on) setDrafts((current) => ({ ...current, [field.key]: "" }));
                        }}
                      />
                      <span className="font-medium">Set to</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={on ? typed : ""}
                        aria-label={`${field.label}, in ${field.unit}`}
                        aria-invalid={!!problem}
                        onChange={(event) => {
                          const text = event.target.value;
                          if (fieldProblem(field, text) === null) {
                            dropDraft(field.key);
                            applyGrants(setGrant(grants, field.key, Number(text.trim())));
                          } else {
                            setDrafts((current) => ({ ...current, [field.key]: text }));
                          }
                        }}
                        className={`w-28 rounded-md border bg-white px-2 py-1 text-sm text-grey-900 focus:border-primary focus:outline-none ${problem ? "border-red" : "border-grey-400"}`}
                      />
                      <span className="text-[13px] text-grey-800">{field.unit}</span>
                    </label>
                    {problem ? (
                      <p role="alert" className="text-[12px] text-red">
                        {problem}
                      </p>
                    ) : null}
                    {note ? <p className="text-[12px] text-[#8a4b00]">{note}</p> : null}
                    <p className="text-[12px] text-grey-700">{field.readBy}</p>
                  </div>
                </fieldset>
              );
            })}
            {rawError ? <p className="text-[12px] text-red">The fields above are switched off until the JSON under Advanced is put right.</p> : null}
          </div>
        </Section>

        <Section
          id="addon-plans"
          title="On each plan"
          hint="Every plan sells this add-on at the add-on's own price unless it is given another choice here: Included, Not sold, or its own price."
          aside={counts ? <p className="text-[12px] text-grey-800">{countsText(counts) || "No plan"}</p> : null}
        >
          {plans.status === "ready" && table ? (
            <div className="flex flex-col gap-3">
              <p aria-live="polite" className={`text-[12px] font-semibold ${changed ? "text-primary-900" : "text-grey-700"}`}>
                {changed ? "The per-plan settings have been changed. They are saved with the add-on." : isEdit ? "The per-plan settings are as they are stored. Saving sends them back unchanged." : "No plan has a setting of its own yet."}
              </p>
              <PlanPicker
                plans={plans.plans}
                status="ready"
                label="How each plan sells this add-on"
                forFaxAddon={forFax}
                showDeactivatedAtFirst
                alwaysList={(plan) => !isUntouched(table, plan.uuid) || table.loaded.some((entry) => entry.plan_uuid === plan.uuid)}
                rowControl={rowControl}
                rowNote={rowNote}
                groupControl={(line, listed) => <SetMany label={`Set ${line.label} to`} count={listed.length} onChoose={(state) => setTable((current) => (current ? setMany(current, listed.map((plan) => plan.uuid), state) : current))} />}
                tableControl={(listed) => <SetMany label="Set every plan listed to" count={listed.length} onChoose={(state) => setTable((current) => (current ? setMany(current, listed.map((plan) => plan.uuid), state) : current))} />}
              />
              {table.orphans.length ? (
                <div className="rounded-lg border border-orange/40 bg-orange/10 p-3">
                  <p className="text-[13px] font-semibold text-grey-900">Settings for plans that are not in the plan list</p>
                  <p className="text-[12px] text-grey-800">These are stored for this add-on and their plan could not be found - it was probably deleted. They are sent back as they are unless removed; the server refuses a save that names a plan it cannot find.</p>
                  <ul className="mt-2 flex flex-col gap-1">
                    {table.orphans.map((orphan) => {
                      const row = table.rows[orphan];
                      const removed = row.state === "ADD_ON" && row.ownPrice.trim() === "";
                      return (
                        <li key={orphan} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white px-2 py-1.5 text-[12px]">
                          <span className="min-w-0 break-all text-grey-900">
                            <code>{orphan}</code> · {removed ? "will be removed" : stateLabel(row.state)}
                          </span>
                          {removed ? null : (
                            <button type="button" className="rounded-md px-2 py-0.5 font-semibold text-red hover:bg-red/10" onClick={() => setTable((current) => (current ? setRow(current, orphan, { state: "ADD_ON", ownPrice: "" }) : current))}>
                              Remove
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
              {table.unreadable ? (
                <p role="alert" className="text-[12px] text-red">{`${table.unreadable} stored setting${table.unreadable === 1 ? "" : "s"} of this add-on could not be read (no plan, or a choice that is not one of the three) and will not be sent back.`}</p>
              ) : null}
            </div>
          ) : plans.status === "failed" ? (
            failureKind(plans.error) === "refused" ? (
              <ListRefused what="plans" compact />
            ) : (
              <ListFailed what="The plans" error={plans.error} onRetry={plans.refetch} compact />
            )
          ) : (
            <ListLoading what="every plan" compact />
          )}
        </Section>

        <Section id="addon-advanced" title="Advanced" hint="The switch this add-on turns on, and the figures it carries.">
          <div className="grid grid-cols-1 gap-4">
          <Field label="The switch it turns on (optional)" htmlFor="addon-switch" error={show("entitlement_key")} hint="The dotted path in a company's feature tree that buying this add-on switches on, e.g. advance_call_management.access.TRANSCRIPTION. Empty: it switches nothing on.">
            <input id="addon-switch" className={inputClass(!!show("entitlement_key"))} value={values.entitlement_key} maxLength={160} onChange={(event) => set({ entitlement_key: event.target.value })} autoComplete="off" spellCheck={false} />
          </Field>
          <Field label="Grants (JSON)" htmlFor="addon-raw" error={rawError ?? undefined} hint={otherKeys(values.addon_key, grants).length ? `The same figures as raw JSON. Figures with no field of their own: ${otherKeys(values.addon_key, grants).join(", ")}.` : "The same figures as raw JSON: an object of names and numbers. A figure that is not set is left out - it is never written as 0. Empty: no figures."}>
            <textarea
              id="addon-raw"
              rows={5}
              spellCheck={false}
              value={rawText}
              aria-invalid={!!rawError}
              onChange={(event) => onRawChange(event.target.value)}
              placeholder='{"name_of_the_figure": 123}'
              className={`w-full resize-y rounded-lg border bg-white px-3 py-2 font-mono text-[13px] text-grey-900 placeholder:text-grey-600 placeholder:normal-case! focus:border-primary focus:outline-none ${rawError ? "border-red" : "border-grey-400"}`}
            />
          </Field>
          </div>
        </Section>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-grey-300 bg-white px-4 py-3 sm:px-5">
        <p aria-live="polite" className={`min-w-0 flex-1 text-[12px] ${!guard.allowed || refusal || (tried && problemCount) ? "font-medium text-red" : "text-grey-700"}`}>
          {!guard.allowed
            ? guard.reason
            : refusal
              ? `The server refused the save: ${refusal.message}${refusedPlan ? ` - that is the setting for ${refusedPlan.name}.` : ""} Nothing was saved.`
              : tried && problemCount
              ? `${problemCount} thing${problemCount === 1 ? "" : "s"} to put right before this can be saved.`
              : "Saved changes reach every company's Add-ons page within a minute."}
        </p>
        <div className="flex items-center gap-2">
          <button type="button" className="rounded-lg border border-grey-400 bg-white px-3.5 py-2 text-sm font-semibold text-grey-900 hover:bg-grey-100" onClick={() => dispatch(setCloseDrawer())}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={!guard.allowed || isPending}
            title={guard.reason ?? undefined}
            className="rounded-lg border border-primary bg-primary px-3.5 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPending ? "Saving…" : !guard.allowed ? "Waiting…" : isEdit ? "Update add-on" : "Save add-on"}
          </button>
        </div>
      </div>
    </form>
  );
};

export default UpsertAddOn;
