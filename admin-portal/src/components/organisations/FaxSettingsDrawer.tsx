/* Fax settings (Telnyx) for one organisation, from the Organisations list.
 *
 * Heading (the shared drawer's), one scrolling body, and a footer docked under
 * it with Save and why Save is off. The body says, top to bottom:
 *   - whether fax is ready and what is missing;
 *   - the API key, the Fax Application ID and the webhook public key, each with
 *     where to find it in Telnyx;
 *   - the two addresses to paste into the Telnyx Fax Application, with Copy;
 *   - Check with Telnyx: does the key work, does the app exist, where does it
 *     send its events;
 *   - the whole setup, step by step.
 *
 * Requests go through the quiet client: a server without the update (the status
 * route is missing) is said in words and the form falls back to what that server
 * can save. No secret is ever shown: the key as "saved, ending 1234".
 */
import { useId, useState, type ReactNode } from "react";
import { useDispatch } from "react-redux";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ClipboardCopy, ExternalLink, Eye, EyeOff, Loader2, ShieldCheck, TriangleAlert } from "lucide-react";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { showSuccessToast } from "@/Widgets/Toaster";
import { ask } from "../BackOffice/quietClient";
import { readFailure } from "../BackOffice/failure";
import { Pill } from "../BackOffice/Pill";
import { StateNotice } from "../BackOffice/Notice";
import {
  FAX_SETUP_STEPS,
  MISSING_WORDS,
  TELNYX_LINKS,
  planSave,
  problemsFromServer,
  readCheck,
  readStatus,
  type FaxCheck,
  type FaxForm,
} from "./faxSetup";

type Row = { uuid?: string; api_url?: string; domain?: string; sub_domain?: string; telnyx_details?: { telnyx_api_key?: string; telnyx_fax_connection_id?: string } | null };

const ROUTES = {
  save: "admin/organisation/add-telnyx-details",
  status: "admin/organisation/telnyx-status",
  check: "admin/organisation/telnyx-check",
};

const GuideLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-primary-500 hover:underline">
    {children}
    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
  </a>
);

const Field = ({
  label,
  help,
  link,
  error,
  children,
  id,
}: {
  label: string;
  help: ReactNode;
  link?: { href: string; label: string };
  error?: string;
  children: ReactNode;
  id: string;
}) => (
  <div className="flex min-w-0 flex-col gap-1.5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <label htmlFor={id} className="text-[13px] font-semibold text-secondary">
        {label}
      </label>
      {link ? <GuideLink href={link.href}>{link.label}</GuideLink> : null}
    </div>
    {children}
    {error ? (
      <p id={`${id}-error`} role="alert" className="text-[12px]! leading-4 text-[#b42318]">
        {error}
      </p>
    ) : null}
    <p className="text-[12px]! leading-[17px] text-grey-700">{help}</p>
  </div>
);

const INPUT =
  "h-10 w-full min-w-0 rounded-lg border bg-white px-3 text-[13px] text-secondary outline-none placeholder:text-grey-600 placeholder:normal-case! focus:border-primary focus:ring-2 focus:ring-primary/20";

const CopyRow = ({ label, value }: { label: string; value: string }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">{label}</span>
      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-[#e4e9f1] bg-[#f8fbfd] px-3 py-2">
        <code className="min-w-0 flex-1 break-all text-[12.5px] text-secondary">{value}</code>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1800);
            } catch {
              setCopied(false);
            }
          }}
          aria-label={`Copy the ${label.toLowerCase()}`}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#d5e3ec] bg-white px-2.5 text-[12.5px] font-medium text-secondary hover:border-primary hover:text-primary-500"
        >
          <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
};

const CheckResult = ({ check }: { check: FaxCheck }) => {
  const good = check.reached && check.keyOk && check.appFound && !check.problem;
  return (
    <div
      role="status"
      data-testid="fax-check-result"
      className={`flex min-w-0 flex-col gap-2 rounded-xl border p-3 ${good ? "border-[#b7e4c7] bg-[#f0fbf4]" : "border-[#f5d0a9] bg-[#fff8ef]"}`}
    >
      <div className="flex items-center gap-2 text-[13px] font-semibold text-secondary">
        {good ? <CheckCircle2 className="h-4 w-4 text-[#1a7f4b]" aria-hidden="true" /> : <TriangleAlert className="h-4 w-4 text-[#b25e09]" aria-hidden="true" />}
        {good ? "Telnyx answered: everything matches." : "Telnyx answered: something needs fixing."}
      </div>
      <dl className="grid min-w-0 grid-cols-1 gap-x-4 gap-y-1.5 text-[12.5px] sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-grey-700">API key</dt>
          <dd className="font-medium text-secondary">{check.keyOk === true ? "Works" : check.keyOk === false ? "Refused by Telnyx" : "Not checked"}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-grey-700">Fax Application</dt>
          <dd className="break-words font-medium text-secondary">
            {check.appFound === true ? `${check.appName || "Found"}${check.active === false ? " (switched off)" : ""}` : check.appFound === false ? "Not found on this account" : "Not checked"}
          </dd>
        </div>
        {check.appFound ? (
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-grey-700">It sends its events to</dt>
            <dd className="break-all font-medium text-secondary">{check.inboundUrl || "No address set"}</dd>
          </div>
        ) : null}
      </dl>
      {check.problem ? <p className="text-[12.5px]! leading-[18px] text-[#8a4b08]">{check.problem}</p> : null}
    </div>
  );
};

const FaxSettingsDrawer = ({ initialData }: { initialData: Row; drawerConfig?: unknown }) => {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const uuid = String(initialData?.uuid ?? "");
  const id = useId();
  const listed = initialData?.telnyx_details ?? null;

  const statusQuery = useQuery({
    queryKey: ["orgTelnyxStatus", uuid],
    queryFn: () => ask({ method: "POST", url: ROUTES.status, data: { uuid } }),
    select: readStatus,
    enabled: Boolean(uuid),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const failure = statusQuery.isError ? readFailure(statusQuery.error) : null;
  const serverUpdated = !(failure && failure.kind === "needs-update");
  const status = statusQuery.data ?? null;

  const stored = {
    apiKeySet: status ? status.apiKey.set : Boolean(listed?.telnyx_api_key),
    connectionId: status ? status.connectionId : String(listed?.telnyx_fax_connection_id ?? ""),
    publicKeySet: status ? status.publicKey.organisation.set : false,
  };

  const [form, setForm] = useState<FaxForm>({ apiKey: "", connectionId: "", publicKey: "", clearPublicKey: false });
  const [touchedId, setTouchedId] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [serverProblems, setServerProblems] = useState<Partial<Record<keyof FaxForm, string>>>({});
  const [saveError, setSaveError] = useState("");
  const [check, setCheck] = useState<FaxCheck | null>(null);
  const [checkError, setCheckError] = useState("");

  /* The stored ID is the starting value until it is edited. */
  const shown: FaxForm = { ...form, connectionId: touchedId ? form.connectionId : stored.connectionId };
  const plan = planSave(shown, stored, serverUpdated);
  const problems = { ...plan.problems, ...serverProblems };
  const typed = (key: keyof FaxForm) => key !== "connectionId" ? Boolean(String(shown[key] ?? "").trim()) : touchedId;
  const visible = (key: keyof FaxForm) => (typed(key) || serverProblems[key] ? problems[key] : undefined);

  const update = (key: keyof FaxForm, value: string | boolean) => {
    if (key === "connectionId") setTouchedId(true);
    setForm((was) => ({ ...was, [key]: value }));
    setServerProblems((was) => ({ ...was, [key]: undefined }));
    setSaveError("");
  };

  const saving = useMutation({
    mutationFn: (body: Record<string, unknown>) => ask({ method: "POST", url: ROUTES.save, data: { uuid, ...body } }),
    onSuccess: (answer) => {
      const changed = ((answer as { data?: { result?: { changed?: string[] } } })?.data?.result?.changed ?? null) as string[] | null;
      showSuccessToast(changed && changed.length === 0 ? "Nothing changed." : "Fax settings saved.");
      setForm({ apiKey: "", connectionId: "", publicKey: "", clearPublicKey: false });
      setTouchedId(false);
      setCheck(null);
      queryClient.invalidateQueries({ queryKey: ["orgTelnyxStatus", uuid] });
      queryClient.invalidateQueries({ queryKey: ["getOrganisationList"] });
    },
    onError: (error) => {
      const body = (error as { response?: { data?: unknown } })?.response?.data;
      setServerProblems(problemsFromServer(body));
      const said = readFailure(error);
      setSaveError(said.message || "The fax settings could not be saved. Nothing was changed.");
    },
  });

  const checking = useMutation({
    mutationFn: () => ask({ method: "POST", url: ROUTES.check, data: { uuid } }),
    onSuccess: (answer) => {
      setCheck(readCheck(answer));
      setCheckError("");
    },
    onError: (error) => {
      setCheck(null);
      const said = readFailure(error);
      setCheckError(said.kind === "needs-update" ? "Check with Telnyx comes with the server update (apply-org-telnyx.sh)." : said.message || "The check could not be run.");
    },
  });

  const why = saving.isPending ? "" : plan.why;
  const canSave = !plan.why && !saving.isPending && Boolean(uuid);
  const site = initialData?.sub_domain || initialData?.domain || "this organisation";
  const urls = status?.webhookUrls ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="fax-settings">
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-5 pt-1 sm:px-5">
        <p className="text-[12.5px]! leading-[18px] text-grey-700">
          Fax and fax numbers for <span className="font-medium text-secondary">{site}</span> use this organisation's Telnyx account.
        </p>

        {/* Ready, or what is missing. */}
        {statusQuery.isPending ? (
          <div className="flex items-center gap-2 text-[13px] text-grey-700">
            <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Reading the saved settings…
          </div>
        ) : failure ? (
          failure.kind === "needs-update" ? (
            <StateNotice tone="update" title="The server update for fax settings is not installed yet" compact testId="fax-needs-update">
              Until it is, every save must include the API key again, the public key cannot be saved here, and the check with Telnyx is not
              available. Install it with <code>apply-org-telnyx.sh --apply</code>.
            </StateNotice>
          ) : (
            <StateNotice tone="failed" title="The saved fax settings could not be read" compact>
              {failure.message || "Try again in a moment."}
            </StateNotice>
          )
        ) : status ? (
          <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-[#e4e9f1] p-3" data-testid="fax-readiness">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={status.ready ? "green" : "amber"}>{status.ready ? "Fax is set up" : "Fax is not set up"}</Pill>
              <Pill tone={status.webhookMode === "enforce" ? "blue" : "slate"} title="enforce: unsigned fax events are refused. observe: they are logged and let through.">
                Webhook check: {status.webhookMode === "enforce" ? "on" : "observing only"}
              </Pill>
            </div>
            {status.missing.length ? (
              <p className="text-[12.5px]! leading-[18px] text-grey-800">Missing: {status.missing.map((key) => MISSING_WORDS[key] ?? key).join(", ")}.</p>
            ) : null}
          </div>
        ) : null}

        <Field
          id={`${id}-key`}
          label="Telnyx API key (v2)"
          link={{ href: TELNYX_LINKS.apiKeys, label: "Where to find it" }}
          error={visible("apiKey")}
          help={
            stored.apiKeySet ? (
              <>
                A key is saved{status?.apiKey.last4 ? <>, ending <span className="font-mono">{status.apiKey.last4}</span></> : null}
                {status?.apiKey.readable === false ? " - but it cannot be read; save it again" : ""}. Leave this empty to keep it.
              </>
            ) : (
              "Starts with KEY. Account settings › Keys & Credentials › API Keys. Kept encrypted; never shown again."
            )
          }
        >
          <div className="relative min-w-0">
            <input
              id={`${id}-key`}
              type={showKey ? "text" : "password"}
              autoComplete="off"
              spellCheck={false}
              value={form.apiKey}
              onChange={(event) => update("apiKey", event.target.value)}
              placeholder={stored.apiKeySet ? "Saved - type a new key to replace it" : "KEY0…"}
              aria-invalid={Boolean(visible("apiKey"))}
              className={`${INPUT} pr-11 font-mono ${visible("apiKey") ? "border-[#e5484d]" : "border-grey-400"}`}
            />
            <button
              type="button"
              onClick={() => setShowKey((was) => !was)}
              aria-label={showKey ? "Hide the key" : "Show the key"}
              className="absolute inset-y-0 right-1 my-auto grid h-8 w-8 place-items-center rounded-md text-grey-700 hover:text-primary-500"
            >
              {showKey ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
        </Field>

        <Field
          id={`${id}-app`}
          label="Fax Application ID"
          link={{ href: TELNYX_LINKS.faxApps, label: "Where to find it" }}
          error={visible("connectionId")}
          help="Voice › Programmable Fax: the ID of the app your fax numbers are assigned to. Digits only."
        >
          <input
            id={`${id}-app`}
            inputMode="numeric"
            autoComplete="off"
            value={shown.connectionId}
            onChange={(event) => update("connectionId", event.target.value)}
            placeholder="1293384261075731499"
            aria-invalid={Boolean(visible("connectionId"))}
            className={`${INPUT} font-mono ${visible("connectionId") ? "border-[#e5484d]" : "border-grey-400"}`}
          />
        </Field>

        <section className="flex min-w-0 flex-col gap-2.5" aria-labelledby={`${id}-urls`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 id={`${id}-urls`} className="text-[13px]! font-semibold text-secondary">
              Webhook addresses for the Fax Application
            </h3>
            <GuideLink href={TELNYX_LINKS.faxWebhooks}>About fax webhooks</GuideLink>
          </div>
          {urls ? (
            <>
              <CopyRow label="Webhook URL" value={urls.inbound} />
              <CopyRow label="Failover URL" value={urls.failover} />
              <p className="text-[12px]! leading-[17px] text-grey-700">
                Paste these into the Telnyx Fax Application. If they point anywhere else, no fax reaches this platform.
              </p>
            </>
          ) : (
            <p className="text-[12.5px]! leading-[18px] text-grey-700">
              {serverUpdated && status ? "This organisation has no API address (api_url) set, so the webhook addresses cannot be worked out. Set it with Edit." : "Shown once the server update is installed."}
            </p>
          )}
        </section>

        <Field
          id={`${id}-pub`}
          label="Webhook public key"
          link={{ href: TELNYX_LINKS.publicKey, label: "Where to find it" }}
          error={visible("publicKey")}
          help={
            <>
              Proves fax events come from Telnyx. Account settings › Keys & Credentials › Public Key (44 characters).{" "}
              {status ? (
                <>
                  {status.publicKey.server.set ? (
                    <>
                      The server already has one, ending <span className="font-mono">{status.publicKey.server.last6}</span>; events signed by either key are accepted.{" "}
                    </>
                  ) : (
                    "The server has none, so this one is needed. "
                  )}
                  {status.publicKey.organisation.set ? (
                    <>
                      This organisation's key ends <span className="font-mono">{status.publicKey.organisation.last6}</span>.
                    </>
                  ) : null}
                </>
              ) : null}
            </>
          }
        >
          <input
            id={`${id}-pub`}
            autoComplete="off"
            spellCheck={false}
            value={form.publicKey}
            disabled={!serverUpdated || form.clearPublicKey}
            onChange={(event) => update("publicKey", event.target.value)}
            placeholder={stored.publicKeySet ? "Saved - paste a new key to replace it" : "44 characters, ending in ="}
            aria-invalid={Boolean(visible("publicKey"))}
            className={`${INPUT} font-mono disabled:cursor-not-allowed disabled:bg-[#f2f4f7] ${visible("publicKey") ? "border-[#e5484d]" : "border-grey-400"}`}
          />
          {stored.publicKeySet && serverUpdated ? (
            <label className="mt-1 inline-flex items-center gap-2 text-[12.5px] text-grey-800">
              <input type="checkbox" checked={form.clearPublicKey} onChange={(event) => update("clearPublicKey", event.target.checked)} className="h-4 w-4 accent-[#009fc9]" />
              Remove this organisation's public key
            </label>
          ) : null}
        </Field>

        <section className="flex min-w-0 flex-col gap-2" aria-label="Check with Telnyx">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => checking.mutate()}
              disabled={checking.isPending || !serverUpdated || !stored.apiKeySet}
              title={!serverUpdated ? "Comes with the server update" : !stored.apiKeySet ? "Save the API key first" : "Asks Telnyx, read only"}
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-primary bg-white px-3 text-[13px] font-semibold text-primary-500 hover:bg-primary-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {checking.isPending ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />}
              Check with Telnyx
            </button>
            <span className="text-[12px] text-grey-700">Uses the saved key; changes nothing at Telnyx.</span>
          </div>
          {check ? <CheckResult check={check} /> : null}
          {checkError ? <p role="alert" className="text-[12.5px]! text-[#b42318]">{checkError}</p> : null}
        </section>

        <details className="group min-w-0 rounded-xl border border-[#e4e9f1] p-3" data-testid="fax-guide">
          <summary className="cursor-pointer text-[13px] font-semibold text-secondary">Setup guide: Telnyx fax, step by step</summary>
          <ol className="mt-3 flex list-decimal flex-col gap-3 pl-5">
            {FAX_SETUP_STEPS.map((step) => (
              <li key={step.title} className="text-[12.5px] leading-[18px] text-grey-800">
                <span className="font-semibold text-secondary">{step.title}.</span> {step.body}
                {step.link ? (
                  <>
                    {" "}
                    <GuideLink href={step.link.href}>{step.link.label}</GuideLink>
                  </>
                ) : null}
              </li>
            ))}
          </ol>
          <p className="mt-3 text-[12px]! leading-[17px] text-grey-700">
            More: <GuideLink href={TELNYX_LINKS.faxQuickstart}>Telnyx fax quick start</GuideLink>
          </p>
        </details>
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-grey-300 bg-white px-4 pb-3 pt-2.5 shadow-[0_-10px_18px_-16px_rgba(16,24,40,0.45)] sm:px-5" data-testid="action-bar">
        {saveError || why ? (
          <p className={`mr-auto min-w-0 text-[12px]! leading-4 ${saveError ? "text-[#b42318]" : "text-grey-700"}`} data-testid="action-why" role={saveError ? "alert" : undefined}>
            {saveError || why}
          </p>
        ) : null}
        <button
          type="button"
          onClick={() => dispatch(setCloseDrawer())}
          className="inline-flex h-9 items-center rounded-xl border border-[#d5e3ec] bg-white px-3.5 text-[13px] font-medium text-secondary hover:border-primary"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => plan.body && saving.mutate(plan.body)}
          disabled={!canSave}
          className="inline-flex h-9 items-center gap-2 rounded-xl border border-primary bg-primary px-3.5 text-[13px] font-semibold text-white hover:bg-primary-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving.isPending ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
          {saving.isPending ? "Saving…" : "Save fax settings"}
        </button>
      </div>
    </div>
  );
};

export default FaxSettingsDrawer;
