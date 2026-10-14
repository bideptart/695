/* Stripe settings for one organisation, from the Organisations list.
 *
 *   - which mode NEW companies start in, and how many companies are in each;
 *   - the test keys and the live keys, each checked with Stripe before they
 *     are saved, with where to find every value and the webhook to add;
 *   - changing the default, for new companies only or for existing ones too
 *     (those are then moved one by one, with the same checks as the Payment
 *     mode page).
 *
 * On a server without the update (apply-stripe-modes.sh) the old single-set
 * form is shown, said as that.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import { useDispatch } from "react-redux";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ClipboardCopy, ExternalLink, Eye, EyeOff, Loader2, TriangleAlert } from "lucide-react";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { showSuccessToast } from "@/Widgets/Toaster";
import { ask } from "../BackOffice/quietClient";
import { readFailure } from "../BackOffice/failure";
import { Pill } from "../BackOffice/Pill";
import { StateNotice } from "../BackOffice/Notice";
import AddStripeDetailsDrawerUntyped from "../organisations/addStripeDetailsDrawer";

/* The old single-set form (ts-nocheck), for a server without the update. */
const AddStripeDetailsDrawer = AddStripeDetailsDrawerUntyped as unknown as React.ComponentType<{ initialData: unknown }>;
import { GuardFields } from "./SwitchRunner";
import { useSwitchRunner } from "./useSwitchRunner";
import {
  MODES,
  MODE_WORD,
  SETUP_STEPS,
  STRIPE_LINKS,
  STRIPE_MODE_KEYS,
  WEBHOOK_EVENTS,
  guardWhy,
  planKeys,
  readCompanies,
  readKeyWarnings,
  readOrganisation,
  type Guard,
  type KeyField,
  type KeyForm,
  type MaskedSet,
  type Mode,
  type OrgStripe,
  type Warning,
} from "./paymentModes";

type Row = { uuid?: string; sub_domain?: string; domain?: string };
const EMPTY: KeyForm = { account_name: "", publish_key: "", secret_key: "", webhook_secret: "" };
const INPUT =
  "h-10 w-full min-w-0 rounded-lg border bg-white px-3 text-[13px] text-secondary outline-none placeholder:text-grey-600 placeholder:normal-case! focus:border-primary focus:ring-2 focus:ring-primary/20";

const GuideLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-primary-500 hover:underline">
    {children}
    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
  </a>
);

const CopyButton = ({ value, label }: { value: string; label: string }) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        } catch {
          setCopied(false);
        }
      }}
      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#d5e3ec] bg-white px-2.5 text-[12.5px] font-medium text-secondary hover:border-primary hover:text-primary-500"
    >
      <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
      {copied ? "Copied" : "Copy"}
    </button>
  );
};

const ModeTag = ({ mode }: { mode: Mode | null }) => (mode ? <Pill tone={mode === "live" ? "green" : "amber"}>{MODE_WORD[mode]}</Pill> : <Pill tone="slate">Not set</Pill>);

const SecretInput = ({ id, value, onChange, placeholder, invalid }: { id: string; value: string; onChange: (v: string) => void; placeholder: string; invalid: boolean }) => {
  const [show, setShow] = useState(false);
  return (
    <div className="relative min-w-0">
      <input id={id} type={show ? "text" : "password"} autoComplete="off" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-invalid={invalid} className={`${INPUT} pr-11 font-mono ${invalid ? "border-[#e5484d]" : "border-grey-400"}`} />
      <button type="button" onClick={() => setShow((was) => !was)} aria-label={show ? "Hide" : "Show"} className="absolute inset-y-0 right-1 my-auto grid h-8 w-8 place-items-center rounded-md text-grey-700 hover:text-primary-500">
        {show ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
      </button>
    </div>
  );
};

const savedWords = (set: MaskedSet, which: "publishKey" | "secretKey" | "webhookSecret") => {
  const value = set[which];
  return value.set ? `Saved: ••••${value.last4}. Leave empty to keep it.` : "Not saved yet.";
};

/* --- moving the existing companies after the default changes ---------------------------------- */
const MoveExisting = ({ orgUuid, uuids, to, guard }: { orgUuid: string; uuids: string[]; to: Mode; guard: Guard }) => {
  const { body, bar } = useSwitchRunner({ orgUuid, companyUuids: uuids, to, guard, needPassword: true });
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-[#e4e9f1] p-3" data-testid="move-existing">
      <h4 className="text-[13px]! font-semibold text-secondary">Now the existing companies</h4>
      {body}
      {!bar.done ? (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={bar.run} disabled={Boolean(bar.why) || bar.busy} className="inline-flex h-9 items-center gap-2 rounded-xl border border-primary bg-primary px-3.5 text-[13px] font-semibold text-white hover:bg-primary-500 disabled:cursor-not-allowed disabled:opacity-50">
            {bar.busy ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
            {bar.label}
          </button>
          {bar.why ? <span className="text-[12px] text-grey-700">{bar.why}</span> : null}
        </div>
      ) : null}
    </div>
  );
};

const DefaultSection = ({ org }: { org: OrgStripe }) => {
  const id = useId();
  const queryClient = useQueryClient();
  const other: Mode = org.defaultMode === "live" ? "test" : "live";
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"new" | "all">("new");
  const [guard, setGuard] = useState<Guard>({ confirm: "", reason: "", password: "" });
  const [error, setError] = useState("");
  const [moving, setMoving] = useState<{ from: Mode; uuids: string[] } | null>(null);
  const ready = org.sets[other].complete;

  const change = useMutation({
    mutationFn: () => ask({ method: "POST", url: "admin/stripe-modes/default", data: { uuid: org.uuid, mode: other, scope, confirm: guard.confirm.trim(), reason: guard.reason.trim(), password: guard.password } }),
    onSuccess: async () => {
      showSuccessToast(`New companies now start in ${other} mode.`);
      setError("");
      const from = org.defaultMode;
      if (scope === "all" && from) {
        /* Every company still in the old mode, page by page, then moved one by one. */
        const uuids: string[] = [];
        for (let page = 1; page < 100; page += 1) {
          const list = readCompanies(await ask({ method: "POST", url: "admin/stripe-modes/companies", data: { uuid: org.uuid, mode: from, page, limit: 200 } }));
          if (!list) break;
          uuids.push(...list.rows.map((row) => row.uuid));
          if (page >= list.totalPages) break;
        }
        setMoving({ from, uuids });
      }
      queryClient.invalidateQueries({ queryKey: STRIPE_MODE_KEYS.org(org.uuid) });
      queryClient.invalidateQueries({ queryKey: STRIPE_MODE_KEYS.companies(org.uuid) });
      queryClient.invalidateQueries({ queryKey: STRIPE_MODE_KEYS.history(org.uuid) });
    },
    onError: (failure) => setError(readFailure(failure).message || "The default could not be changed."),
  });

  const why = !ready ? `Save the ${other} keys first.` : guardWhy(other, { ...guard, needPassword: true });

  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby={`${id}-default`} data-testid="default-mode">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-default`} className="text-[14px]! font-semibold text-secondary">
          New companies start in
        </h3>
        <ModeTag mode={org.defaultMode} />
      </div>
      <p className="text-[12.5px]! leading-[18px] text-grey-700">
        Companies now: {org.companies.test} in test, {org.companies.live} in live. Each company's own mode is changed in Settings › Payment mode (Stripe), after View.
      </p>
      {moving ? (
        moving.uuids.length ? (
          <MoveExisting orgUuid={org.uuid} uuids={moving.uuids} to={other} guard={guard} />
        ) : (
          <p className="text-[12.5px]! text-grey-700">No existing company was left in {moving.from}.</p>
        )
      ) : !open ? (
        <button type="button" onClick={() => setOpen(true)} className="inline-flex h-9 w-fit items-center rounded-xl border border-primary bg-white px-3.5 text-[13px] font-semibold text-primary-500 hover:bg-primary-600">
          Make {other} the default…
        </button>
      ) : (
        <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-[#e4e9f1] p-3">
          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="mb-1 text-[12.5px] font-semibold text-secondary">Which companies?</legend>
            <label className="flex items-start gap-2 text-[12.5px] leading-[18px] text-grey-900">
              <input type="radio" name={`${id}-scope`} checked={scope === "new"} onChange={() => setScope("new")} className="mt-0.5 h-4 w-4 accent-[#009fc9]" />
              <span>
                <span className="font-semibold">New companies only.</span> Every existing company stays in {org.defaultMode || "its mode"}.
              </span>
            </label>
            <label className="flex items-start gap-2 text-[12.5px] leading-[18px] text-grey-900">
              <input type="radio" name={`${id}-scope`} checked={scope === "all"} onChange={() => setScope("all")} className="mt-0.5 h-4 w-4 accent-[#009fc9]" />
              <span>
                <span className="font-semibold">New and existing companies.</span> The existing ones are then moved one by one; any with a payment still in progress at Stripe is left as it is and listed.
              </span>
            </label>
          </fieldset>
          <GuardFields mode={other} guard={guard} onChange={setGuard} needPassword idPrefix={id} />
          {error ? <p role="alert" className="text-[12.5px]! text-[#b42318]">{error}</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => change.mutate()} disabled={Boolean(why) || change.isPending} className="inline-flex h-9 items-center gap-2 rounded-xl border border-primary bg-primary px-3.5 text-[13px] font-semibold text-white hover:bg-primary-500 disabled:cursor-not-allowed disabled:opacity-50">
              {change.isPending ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
              Make {other} the default
            </button>
            <button type="button" onClick={() => setOpen(false)} className="text-[12.5px] font-medium text-grey-800 hover:text-primary-500">
              Not now
            </button>
            {why ? <span className="text-[12px] text-grey-700" data-testid="default-why">{why}</span> : null}
          </div>
        </div>
      )}
    </section>
  );
};

/* --- the drawer ---------------------------------------------------------------------------- */
const StripeSettingsDrawer = ({ initialData }: { initialData: Row; drawerConfig?: unknown }) => {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const id = useId();
  const uuid = String(initialData?.uuid ?? "");
  const orgQuery = useQuery({
    queryKey: STRIPE_MODE_KEYS.org(uuid),
    queryFn: () => ask({ method: "POST", url: "admin/stripe-modes/organisation", data: { uuid } }),
    select: readOrganisation,
    enabled: Boolean(uuid),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const failure = orgQuery.isError ? readFailure(orgQuery.error) : null;
  const org = orgQuery.data ?? null;
  const [mode, setMode] = useState<Mode>("test");
  const [forms, setForms] = useState<Record<Mode, KeyForm>>({ test: { ...EMPTY }, live: { ...EMPTY } });
  const [serverProblems, setServerProblems] = useState<Partial<Record<KeyField, string>>>({});
  const [saveError, setSaveError] = useState("");
  const [warnings, setWarnings] = useState<Record<Mode, Warning[]>>({ test: [], live: [] });

  useEffect(() => {
    if (org?.defaultMode) setMode(org.defaultMode);
  }, [org?.defaultMode]);

  const saving = useMutation({
    mutationFn: (body: Record<string, string>) => ask({ method: "POST", url: "admin/stripe-modes/keys", data: { uuid, mode, ...body } }),
    onSuccess: (answer) => {
      showSuccessToast(`The ${mode} keys are saved.`);
      setForms((was) => ({ ...was, [mode]: { ...EMPTY } }));
      setWarnings((was) => ({ ...was, [mode]: readKeyWarnings(answer) }));
      setServerProblems({});
      setSaveError("");
      queryClient.invalidateQueries({ queryKey: STRIPE_MODE_KEYS.org(uuid) });
      queryClient.invalidateQueries({ queryKey: STRIPE_MODE_KEYS.history(uuid) });
      queryClient.invalidateQueries({ queryKey: ["getOrganisationList"] });
    },
    onError: (error) => {
      const body = (error as { response?: { data?: { data?: { problems?: Record<string, string> } } } })?.response?.data;
      setServerProblems((body?.data?.problems as Partial<Record<KeyField, string>>) || {});
      setSaveError(readFailure(error).message || "The keys could not be saved. Nothing was changed.");
    },
  });

  if (failure && failure.kind === "needs-update") {
    return (
      <div className="flex h-full min-h-0 flex-col" data-testid="stripe-settings-old">
        <div className="px-4 pt-1 sm:px-5">
          <StateNotice tone="update" title="Test and live keys come with a server update" compact testId="stripe-needs-update">
            Until apply-stripe-modes.sh is installed there is one key set: whatever is saved here is what every company pays with. Keep the publishable and
            secret keys from the same mode and account.
          </StateNotice>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <AddStripeDetailsDrawer initialData={initialData} />
        </div>
      </div>
    );
  }

  const set = org?.sets[mode] ?? null;
  const form = forms[mode];
  const plan = set ? planKeys(mode, form, set) : { body: null, problems: {}, why: "Reading the saved keys…" };
  const problems = { ...plan.problems, ...serverProblems };
  const shown = (name: KeyField) => (form[name].trim() || serverProblems[name] ? problems[name] : undefined);
  const update = (name: KeyField, value: string) => {
    setForms((was) => ({ ...was, [mode]: { ...was[mode], [name]: value } }));
    setServerProblems((was) => ({ ...was, [name]: undefined }));
    setSaveError("");
  };
  const why = saving.isPending ? "" : plan.why;

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="stripe-settings">
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-5 pt-1 sm:px-5">
        {orgQuery.isPending ? (
          <div className="flex items-center gap-2 text-[13px] text-grey-700">
            <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Reading the saved keys…
          </div>
        ) : failure ? (
          <StateNotice tone="failed" title="The Stripe settings could not be read" compact>
            {failure.message || "Try again in a moment."}
          </StateNotice>
        ) : org ? (
          <>
            <DefaultSection org={org} />

            <section className="flex min-w-0 flex-col gap-4" aria-labelledby={`${id}-keys`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id={`${id}-keys`} className="text-[14px]! font-semibold text-secondary">
                  Keys
                </h3>
                <div role="tablist" aria-label="Which keys" className="inline-flex rounded-xl border border-[#e4e9f1] bg-[#f8fbfd] p-0.5">
                  {MODES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="tab"
                      aria-selected={mode === m}
                      onClick={() => {
                        setMode(m);
                        setServerProblems({});
                        setSaveError("");
                      }}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-semibold ${mode === m ? "bg-white text-secondary shadow-[0_1px_2px_rgba(16,24,40,0.08)]" : "text-grey-700"}`}
                    >
                      {MODE_WORD[m]} keys
                      {org.sets[m].complete ? <CheckCircle2 className="h-3.5 w-3.5 text-[#1a7f4b]" aria-label="complete" /> : <TriangleAlert className="h-3.5 w-3.5 text-[#b25e09]" aria-label="not complete" />}
                    </button>
                  ))}
                </div>
              </div>

              {set ? (
                <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-[#e4e9f1] p-3 text-[12.5px] leading-[18px]" data-testid={`keys-status-${mode}`}>
                  <span className="font-semibold text-secondary">
                    {set.complete ? `The ${mode} keys are complete${set.accountId ? ` (Stripe account ${set.accountId})` : ""}.` : `The ${mode} keys are not complete.`}
                  </span>
                  {set.savedAt ? (
                    <span className="text-grey-700">
                      Saved {new Date(set.savedAt).toLocaleString()}
                      {set.savedBy ? ` by ${set.savedBy}` : ""}.
                    </span>
                  ) : set.fromActive ? (
                    <span className="text-grey-700">These are the keys in use today, saved before test and live were kept apart.</span>
                  ) : null}
                </div>
              ) : null}

              {set ? (
                <>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <label htmlFor={`${id}-pk`} className="text-[13px] font-semibold text-secondary">
                        Publishable key
                      </label>
                      <GuideLink href={STRIPE_LINKS.keys[mode]}>Open {mode} API keys</GuideLink>
                    </div>
                    <input id={`${id}-pk`} autoComplete="off" spellCheck={false} value={form.publish_key} onChange={(e) => update("publish_key", e.target.value)} placeholder={`pk_${mode}_…`} aria-invalid={Boolean(shown("publish_key"))} className={`${INPUT} font-mono ${shown("publish_key") ? "border-[#e5484d]" : "border-grey-400"}`} />
                    {shown("publish_key") ? <p role="alert" className="text-[12px]! text-[#b42318]">{shown("publish_key")}</p> : null}
                    <p className="text-[12px]! text-grey-700">{savedWords(set, "publishKey")}</p>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <label htmlFor={`${id}-sk`} className="text-[13px] font-semibold text-secondary">
                      Secret key
                    </label>
                    <SecretInput id={`${id}-sk`} value={form.secret_key} onChange={(v) => update("secret_key", v)} placeholder={`sk_${mode}_… or rk_${mode}_…`} invalid={Boolean(shown("secret_key"))} />
                    {shown("secret_key") ? <p role="alert" className="text-[12px]! text-[#b42318]">{shown("secret_key")}</p> : null}
                    <p className="text-[12px]! text-grey-700">
                      {savedWords(set, "secretKey")} Kept encrypted; never shown again. <GuideLink href={STRIPE_LINKS.restrictedKeysDoc}>About restricted keys</GuideLink>
                    </p>
                  </div>

                  <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-[#e4e9f1] p-3" data-testid={`webhook-${mode}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="text-[13px] font-semibold text-secondary">Webhook in Stripe ({mode})</span>
                      <GuideLink href={STRIPE_LINKS.webhooks[mode]}>Open {mode} webhooks</GuideLink>
                    </div>
                    {org.webhookUrl ? (
                      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-[#e4e9f1] bg-[#f8fbfd] px-3 py-2">
                        <code className="min-w-0 flex-1 break-all text-[12.5px] text-secondary">{org.webhookUrl}</code>
                        <CopyButton value={org.webhookUrl} label="Copy the webhook URL" />
                      </div>
                    ) : (
                      <p className="text-[12px]! text-grey-700">This organisation has no API address (api_url), so the webhook URL cannot be shown. Set it with Edit.</p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] text-grey-700">The {WEBHOOK_EVENTS.length} events to choose:</span>
                      <CopyButton value={WEBHOOK_EVENTS.join("\n")} label="Copy the event names" />
                    </div>
                    <p className="break-words font-mono text-[11.5px]! leading-[17px] text-grey-800">{WEBHOOK_EVENTS.join(", ")}</p>
                    <label htmlFor={`${id}-wh`} className="mt-1 text-[13px] font-semibold text-secondary">
                      Its signing secret
                    </label>
                    <SecretInput id={`${id}-wh`} value={form.webhook_secret} onChange={(v) => update("webhook_secret", v)} placeholder="whsec_…" invalid={Boolean(shown("webhook_secret"))} />
                    {shown("webhook_secret") ? <p role="alert" className="text-[12px]! text-[#b42318]">{shown("webhook_secret")}</p> : null}
                    <p className="text-[12px]! text-grey-700">{savedWords(set, "webhookSecret")} On the webhook's page in Stripe, under Signing secret › Reveal.</p>
                  </div>

                  <div className="flex min-w-0 flex-col gap-1.5">
                    <label htmlFor={`${id}-name`} className="text-[13px] font-semibold text-secondary">
                      Account name <span className="font-normal text-grey-700">(optional; Stripe's own name is used if empty)</span>
                    </label>
                    <input id={`${id}-name`} autoComplete="off" value={form.account_name} onChange={(e) => update("account_name", e.target.value)} placeholder={set.accountName || "Shown in this screen only"} className={`${INPUT} border-grey-400`} />
                  </div>

                  {warnings[mode].length ? (
                    <div role="status" className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-[#f5d0a9] bg-[#fff8ef] p-3" data-testid="key-warnings">
                      {warnings[mode].map((w) => (
                        <span key={w.code} className="flex items-start gap-1.5 text-[12.5px] leading-[18px] text-[#8a4b08]">
                          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {w.text}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  <details className="min-w-0 rounded-xl border border-[#e4e9f1] p-3" data-testid="stripe-guide">
                    <summary className="cursor-pointer text-[13px] font-semibold text-secondary">Setup guide: Stripe {mode} keys, step by step</summary>
                    <ol className="mt-3 flex list-decimal flex-col gap-3 pl-5">
                      {SETUP_STEPS(mode).map((step) => (
                        <li key={step.title} className="text-[12.5px] leading-[18px] text-grey-800">
                          <span className="font-semibold text-secondary">{step.title}.</span> {step.body}{" "}
                          {step.link ? <GuideLink href={step.link.href}>{step.link.label}</GuideLink> : null}
                        </li>
                      ))}
                    </ol>
                    <p className="mt-3 text-[12px]! text-grey-700">
                      More: <GuideLink href={STRIPE_LINKS.keysDoc}>Stripe API keys</GuideLink> · <GuideLink href={STRIPE_LINKS.webhooksDoc}>Stripe webhooks</GuideLink>
                    </p>
                  </details>
                </>
              ) : null}
            </section>
          </>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-grey-300 bg-white px-4 pb-3 pt-2.5 shadow-[0_-10px_18px_-16px_rgba(16,24,40,0.45)] sm:px-5" data-testid="action-bar">
        {saveError || why ? (
          <p className={`mr-auto min-w-0 text-[12px]! leading-4 ${saveError ? "text-[#b42318]" : "text-grey-700"}`} data-testid="action-why" role={saveError ? "alert" : undefined}>
            {saveError || why}
          </p>
        ) : null}
        <button type="button" onClick={() => dispatch(setCloseDrawer())} className="inline-flex h-9 items-center rounded-xl border border-[#d5e3ec] bg-white px-3.5 text-[13px] font-medium text-secondary hover:border-primary">
          Close
        </button>
        <button type="button" onClick={() => plan.body && saving.mutate(plan.body)} disabled={!plan.body || saving.isPending} className="inline-flex h-9 items-center gap-2 rounded-xl border border-primary bg-primary px-3.5 text-[13px] font-semibold text-white hover:bg-primary-500 disabled:cursor-not-allowed disabled:opacity-50">
          {saving.isPending ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
          {saving.isPending ? "Checking with Stripe…" : `Check and save ${mode} keys`}
        </button>
      </div>
    </div>
  );
};

export default StripeSettingsDrawer;
