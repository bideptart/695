//@ts-nocheck
import { useId, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import { showSuccessToast } from "@/Widgets/Toaster";
import { formatDate } from "@/utils";
import PlanPicker from "../PlanPicker";
import ChangeEffects from "../PlanPicker/ChangeEffects";
import { useAllPlans } from "../PlanPicker/usePlans";
import { heldSwitchesKept, NOTHING_TO_CHANGE, planChangeBody, planChangeEffects, refusalOf } from "@/lib/planChange";
import { cycleOf } from "@/lib/planState";
import { manageTabs, unsavedTabsQuestion } from "@/lib/unsavedTabs";
import { useLeaveGuard } from "@/lib/useLeaveGuard";
import { knownFlag } from "../BackOffice/words";
import CompanyIdentity, { CompanyHeading, IdentityDetailsProvider } from "./CompanyIdentity";
import { companyStatus, STATUS_WORDS } from "./companyStatus";
import {
  companyOpsFunds,
  companyOpsHistory,
  companyOpsPlan,
  companyOpsStatus,
  companyOpsValidity,
} from "./action";

/* One company, five actions: status, plan, validity, funds, history.
   Every change needs a reason and a second click to confirm; the backend
   (admin/company-ops) re-checks each rule and records who did what.

   THE LAYOUT is for a short laptop screen first (1366x768 with the browser's
   own bars is about 615px of window). Three bands, top to bottom:

     the company       its name, its status in words and "More details" -
                       always in view, with the drawer's title and Close above;
     one scroll area   who holds the account and the plan line, the details
                       when they are shown, the tabs (which stick to the top of
                       the scroll area once it is scrolled), and the tab's own
                       inputs - laid out so that a tab's inputs are in sight
                       without scrolling on a short screen;
     the action        docked at the bottom: the reason, the tab's button, and
                       - while the button is off - why, next to it.

   So the button a tab is for is never below the fold, and there is no tall
   fixed block over a small box that scrolls. History has no action.

   THE PLAN TAB chooses the plan in the shared plan picker - every plan,
   grouped by product line, with the badges and prices the Plans list shows; a
   deactivated plan only after "Show deactivated plans" - and says, before
   anything is saved, what the change does: that it is immediate, what is and
   is not charged, the price from the next renewal, and what happens to the
   add-ons the company holds (lib/planChange, which is held to what
   POST admin/company-ops/plan does). The reason stays required.

   A plan's id is an opaque key: it is sent exactly as the plan list gave it
   and is never checked or tidied as a GUID. When the server refuses the
   change, its own sentence is shown beside the plan and the form stays as it
   was - it used to be a toast that was gone in two seconds. */

export const DAY = 24 * 60 * 60 * 1000;
const TABS = ["Status", "Plan", "Validity", "Funds", "History"];
export const VALIDITY_STEPS = [7, 30, 90, 365, -7, -30];

/* Dates are whole days in UTC, as the backend stores them. */
export const parseDay = (v) => {
  if (!v) return null;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const d = new Date(v);
  return isNaN(d) ? null : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};
export const ymd = (d) => (d ? d.toISOString().slice(0, 10) : "");
export const todayUtc = () => parseDay(new Date());

/* Mirrors the backend's rules.nextExpiry / statusAfterExpiry so the preview
   matches what will be saved. */
export const previewExpiry = ({ current, days, date }) => {
  const t = todayUtc();
  if (date) return parseDay(date);
  if (!days) return null;
  const cur = parseDay(current);
  const base = days > 0 ? (cur && cur > t ? cur : t) : cur || t;
  return new Date(base.getTime() + days * DAY);
};
export const previewStatus = ({ status, expiry }) => {
  const s = String(status || "").toUpperCase();
  if (!expiry) return s;
  if (s === "EXPIRED" && expiry >= todayUtc()) return "ACTIVE";
  if (s === "ACTIVE" && expiry < todayUtc()) return "EXPIRED";
  return s;
};

/* The pill's colour, by the status's tone (companyStatus). */
const TONE_STYLE = {
  good: "bg-green/10 text-green",
  bad: "bg-red/10 text-red",
  warn: "bg-orange/10 text-orange",
  off: "bg-grey-300 text-grey-700",
  pending: "bg-primary-600 text-primary-900 ring-1 ring-inset ring-[#cdeaf4]",
  unknown: "bg-[#eef1f5] text-[#475467] ring-1 ring-inset ring-[#d7dde6]",
};
export const STATUS_WORD = STATUS_WORDS;

const ACTION_WORD = {
  "status:ACTIVE": "Activated",
  "status:SUSPENDED": "Suspended",
  "status:INACTIVE": "Deactivated",
  plan: "Plan changed",
  validity: "Validity changed",
  "funds:add": "Funds added",
  "funds:deduct": "Funds deducted",
};

export const money = (v) => `$${(Number(v) || 0).toFixed(2)}`;

const historyDetail = (row, planName) => {
  const b = row?.before_state || {};
  const a = row?.after_state || {};
  if (row?.action === "validity") return `${ymd(parseDay(b.plan_expiration_date)) || "—"} → ${ymd(parseDay(a.plan_expiration_date)) || "—"}`;
  if (String(row?.action).startsWith("funds")) return `${money(b.amount)} → ${money(a.amount)}`;
  if (row?.action === "plan") return `${a.plan_name || planName(a.plan_uuid) || "New plan"} · ${a.licenses ?? "—"} seats`;
  /* The action names the target (SUSPENDED and INACTIVE are both stored as INACTIVE). */
  if (String(row?.action).startsWith("status")) {
    const target = String(row.action).split(":")[1];
    return `${STATUS_WORD[b.plan_status] || b.plan_status || "—"} → ${STATUS_WORD[target] || STATUS_WORD[a.plan_status] || "—"}`;
  }
  return "";
};

/* Inputs and buttons at their own size at every width: the shared input and
   button size themselves by breakpoints this build does not have below 640px,
   where they came out about 20px high. */
export const INPUT_PAD = "py-2";
export const BUTTON_PAD = "px-4 py-2";

/* The shared input gives a number box the pattern "[0-9.-]*". Chrome compiles
   a pattern with the v flag, where a bare "-" in a class is not allowed, so it
   reports that pattern as an invalid regular expression - a console error -
   whenever it checks the box (scrolling the drawer to a plan can be enough).
   The same characters, escaped as the v flag wants, given to the box itself
   as it is put on the page; what the box accepts is the shared input's own
   filtering, unchanged. */
export const validNumberPattern = (input) => {
  if (input && input.getAttribute("pattern") === "[0-9.-]*") input.setAttribute("pattern", "[0-9.\\-]*");
};

export const Field = ({ label, children, hint = "" }) => (
  <div className="flex min-w-0 flex-col gap-1">
    {label ? <span className="text-sm font-medium text-grey-900">{label}</span> : null}
    {children}
    {hint ? <span className="text-[12px] text-grey-600">{hint}</span> : null}
  </div>
);

export const Chip = ({ active = false, onClick, children, disabled = false }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className={`rounded-full border px-3 py-1 text-[13px] font-medium transition ${
      active ? "border-primary bg-primary text-white" : "border-grey-300 bg-white text-grey-900 hover:border-primary"
    } ${disabled ? "cursor-not-allowed opacity-40" : ""}`}
  >
    {children}
  </button>
);

/* The tabs, as one strip. They stick to the top of the scroll area they are in. */
export const TabStrip = ({ tabs, tab, onPick, disabled = false }) => (
  <div className="sticky top-0 z-10 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-grey-300 bg-white px-4 sm:px-5" data-testid="drawer-tabs">
    {tabs.map((t) => (
      <button
        key={t}
        type="button"
        disabled={disabled}
        aria-current={tab === t ? "true" : undefined}
        onClick={() => onPick(t)}
        className={`whitespace-nowrap border-b-2 px-2.5 py-2.5 text-sm font-medium sm:px-3 ${tab === t ? "border-primary text-primary" : "border-transparent text-grey-700 hover:text-grey-900"}`}
      >
        {t}
      </button>
    ))}
  </div>
);

/* Reason + two-step confirm, shared by every action - docked under the
   drawer's scroll area, so it is always in sight. While the button is off it
   says why, next to it. */
export const ActionFooter = ({ reason, setReason, reasonRequired = true, reasonHint = "Saved to the company's history.", canSubmit, whyNot = "", note = null, confirmText, summary, onConfirm, isPending, danger = false }) => {
  const [confirming, setConfirming] = useState(false);
  const id = useId();
  const reasonOk = !reasonRequired || String(reason || "").trim().length >= 3;
  const ready = canSubmit && reasonOk && !isPending;
  const why = isPending || ready ? "" : !canSubmit ? whyNot || "There is nothing to apply yet." : "Write a reason - at least 3 characters.";
  const tone = {
    bgColor: danger ? "bg-red" : "bg-primary",
    border: danger ? "border-red" : "border-primary",
    hoverBgColor: danger ? "hover:bg-red/90" : "hover:bg-primary/90",
  };
  return (
    <div className="shrink-0 border-t border-grey-300 bg-white px-4 pb-3 pt-2 shadow-[0_-10px_18px_-16px_rgba(16,24,40,0.45)] sm:px-5" data-testid="action-bar">
      <label htmlFor={`${id}-reason`} className="flex flex-wrap items-baseline gap-x-2 pb-1">
        <span className="text-sm font-medium text-grey-900">{reasonRequired ? "Reason" : "Reason (optional)"}</span>
        <span className="text-[12px] text-grey-600">{reasonHint}</span>
      </label>
      <div className="flex min-w-0 flex-wrap items-start gap-2">
        <TextInput
          id={`${id}-reason`}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setConfirming(false);
          }}
          placeholder="Reason for this change"
          inputClasses="mcm-sentence placeholder:normal-case!"
          mainClasses="min-w-[11rem] flex-1"
          padding={INPUT_PAD}
          maxLength={500}
        />
        {confirming ? null : (
          <CommonButton
            submitText={confirmText}
            disabled={!ready}
            aria-describedby={why ? `${id}-why` : undefined}
            title={why || undefined}
            padding={BUTTON_PAD}
            extraClasses={`max-w-full shrink-0 ${ready ? "" : "opacity-50 cursor-not-allowed"}`}
            {...tone}
            onClick={() => ready && setConfirming(true)}
          />
        )}
      </div>
      {confirming ? (
        <div className={`mt-2 flex flex-col gap-2 rounded-lg border p-2.5 sm:flex-row sm:items-center ${danger ? "border-red/40 bg-red/5" : "border-primary/40 bg-primary/5"}`}>
          <p className="min-w-0 flex-1 text-sm text-grey-900">{summary}</p>
          <div className="flex shrink-0 flex-wrap gap-2">
            <CommonButton
              submitText={confirmText}
              isPending={isPending}
              padding={BUTTON_PAD}
              {...tone}
              onClick={async () => {
                const ok = await onConfirm();
                if (ok) setConfirming(false);
              }}
            />
            <CommonButton
              submitText="Cancel"
              bgColor="bg-white"
              textColor="text-grey-900"
              border="border-grey-300"
              hoverBgColor="hover:bg-grey-50"
              padding={BUTTON_PAD}
              onClick={() => setConfirming(false)}
            />
          </div>
        </div>
      ) : why ? (
        <p id={`${id}-why`} className="mt-1.5 text-[12px] leading-4 text-grey-700" data-testid="action-why">
          {why}
        </p>
      ) : note ? (
        <div className="mt-1.5 text-[12px] leading-4 text-grey-700">{note}</div>
      ) : null}
    </div>
  );
};

const ManageCompanyDrawer = ({ initialData }) => {
  const queryClient = useQueryClient();
  const [company, setCompany] = useState(initialData || {});
  const [tab, setTab] = useState(TABS[0]);
  const uuid = company?.uuid;
  /* Every plan, described the way the Plans list describes it. */
  const allPlans = useAllPlans();
  const planRows = allPlans.rows;
  const scrollRef = useRef(null);
  const identityRef = useRef(null);
  const effectsRef = useRef(null);

  const { data: history = [], isPending: historyPending } = useQuery({
    queryKey: ["companyOpsHistory", uuid],
    queryFn: () => companyOpsHistory(uuid),
    select: (res) => (Array.isArray(res?.data) ? res.data : []),
    enabled: !!uuid,
  });

  const planName = (planUuid) => planRows?.find((p) => p?.uuid === planUuid)?.plan_name;
  const currentPlanUuid = company?.plan_uuid || company?.plan?.uuid;
  const currentPlanName = planName(currentPlanUuid) || company?.plan?.plan_name || "—";

  /* INACTIVE covers both suspended and deactivated; the latest status
     action in the history says which. */
  const lastStatusAction = history.find((r) => String(r?.action).startsWith("status:"));
  const storedStatus = String(company?.plan_status || "").toUpperCase();
  /* In words, never a bare dash: a status that is none of the four is
     "Registration pending" by the server's own rule, or "No status". */
  const status = companyStatus(company, { lastStatusAction: lastStatusAction?.action ?? null });
  const displayStatus = status.key;

  const expiry = parseDay(company?.plan_expiration_date);
  const daysLeft = expiry ? Math.round((expiry.getTime() - todayUtc().getTime()) / DAY) : null;
  const lapsed = expiry ? expiry < todayUtc() : false;

  const applied = (res) => {
    showSuccessToast(res?.message || "Saved");
    const next = res?.data?.company;
    if (next) setCompany((prev) => ({ ...prev, ...next }));
    if (res?.data?.balance !== undefined) setCompany((prev) => ({ ...prev, amount: res.data.balance }));
    queryClient.invalidateQueries({ queryKey: ["getCompanyList"] });
    queryClient.invalidateQueries({ queryKey: ["companyOpsHistory", uuid] });
  };
  const run = (mutateAsync, reset) => async (payload) => {
    try {
      const res = await mutateAsync(payload);
      applied(res);
      reset();
      return true;
    } catch {
      return false; // the api client has already shown the error
    }
  };

  /* A tab picked with the tabs stuck to the top: the new tab starts right under them. */
  const pickTab = (next) => {
    setTab(next);
    const scroller = scrollRef.current;
    const top = identityRef.current?.offsetHeight ?? 0;
    if (scroller && scroller.scrollTop > top) scroller.scrollTop = top;
  };

  /* ---------- status ---------- */
  const [statusTarget, setStatusTarget] = useState(null);
  const [statusReason, setStatusReason] = useState("");
  const statusMutation = useMutation({ mutationFn: (payload) => companyOpsStatus(payload) });
  const statusOptions = [
    {
      key: "ACTIVE",
      label: "Activate",
      disabled: storedStatus === "ACTIVE" || lapsed,
      hint: storedStatus === "ACTIVE" ? "Already active." : lapsed ? `Plan ended ${formatDate(ymd(expiry))}. Extend validity first.` : "",
    },
    { key: "SUSPENDED", label: "Suspend", disabled: storedStatus === "INACTIVE", hint: storedStatus === "INACTIVE" ? "Already switched off." : "" },
    { key: "INACTIVE", label: "Deactivate", disabled: storedStatus === "INACTIVE", hint: storedStatus === "INACTIVE" ? "Already switched off." : "" },
  ];
  const statusSummary = {
    ACTIVE: `Activate ${company?.name}? Users can sign in again.`,
    SUSPENDED: `Suspend ${company?.name}? All users are signed out now.`,
    INACTIVE: `Deactivate ${company?.name}? All users are signed out now.`,
  }[statusTarget];
  const statusChosen = statusOptions.find((o) => o.key === statusTarget);
  const statusWhy = !statusTarget ? "Choose Activate, Suspend or Deactivate above." : statusChosen?.disabled ? statusChosen.hint : "";

  /* ---------- plan ---------- */
  /* The uuid chosen in the picker; until one is, the company's own plan. */
  const [planChoice, setPlanChoice] = useState(null);
  const [seats, setSeats] = useState(String(company?.licenses || 1));
  /* What the seats box held when the drawer opened, or when the plan was last
     changed from it: seats that differ from this are a change not yet saved. */
  const [seatsOpened, setSeatsOpened] = useState(String(company?.licenses || 1));
  const [planReason, setPlanReason] = useState("");
  /* The server's own sentence, when it refused the last plan change. */
  const [planRefusal, setPlanRefusal] = useState("");
  const planMutation = useMutation({ mutationFn: (payload) => companyOpsPlan(payload) });
  const currentPlan = useMemo(() => allPlans.plans.find((p) => p.uuid === currentPlanUuid) || null, [allPlans.plans, currentPlanUuid]);
  const chosenPlan = useMemo(() => allPlans.plans.find((p) => p.uuid === (planChoice || currentPlanUuid)) || null, [allPlans.plans, planChoice, currentPlanUuid]);
  const seatsNum = Number(seats);
  const cycle = cycleOf(company?.plan_duration);
  /* Beside the plan: on a trial or not, as the list row says - and said so when it does not. */
  const trial = knownFlag(company?.is_trial);
  const trialWords = trial === true ? "Trial" : trial === false ? "Not a trial" : "Trial not known";
  /* What the change does, and what stops it: the server's own rules, said
     before the request (a deactivated plan, seats outside the plan's ceiling,
     nothing to change). */
  const planEffects = planChangeEffects({
    companyName: company?.name || "this company",
    current: currentPlan,
    chosen: chosenPlan,
    currentSeats: Number.isFinite(Number(company?.licenses)) ? Number(company?.licenses) : null,
    seats: seatsNum,
    cycleMonths: cycle ? cycle.months : null,
    renewsOn: ymd(parseDay(company?.plan_expiration_date)) || null,
    heldSwitchesKept: heldSwitchesKept(planRows),
  });
  const planWhy =
    allPlans.status === "loading"
      ? "The plans are still loading."
      : allPlans.status === "failed"
        ? "The plans could not be loaded: try again above."
        : !chosenPlan
          ? "Choose a plan above."
          : planEffects.blockers.includes(NOTHING_TO_CHANGE)
            ? "The company is on this plan with these seats: choose another plan, or change the seats."
            : planEffects.blockers[0] || "";

  /* ---------- validity ---------- */
  const [days, setDays] = useState(null);
  const [date, setDate] = useState("");
  const [validityReason, setValidityReason] = useState("");
  const validityMutation = useMutation({ mutationFn: (payload) => companyOpsValidity(payload) });
  const newExpiry = previewExpiry({ current: company?.plan_expiration_date, days, date });
  const start = parseDay(company?.plan_start_date);
  const validityError = newExpiry && start && newExpiry < start ? `Cannot end before the plan start (${formatDate(ymd(start))}).` : "";
  const newStatus = previewStatus({ status: storedStatus, expiry: newExpiry });
  const validityWhy = !newExpiry ? "Choose days, or set an end date." : validityError ? validityError : ymd(newExpiry) === ymd(expiry) ? "That is the end date it has now." : "";

  /* ---------- funds ---------- */
  const [direction, setDirection] = useState("add");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [fundsReason, setFundsReason] = useState("");
  const fundsMutation = useMutation({ mutationFn: (payload) => companyOpsFunds(payload) });
  const balance = Number(company?.amount) || 0;
  const amountNum = Math.round((Number(amount) || 0) * 100) / 100;
  const newBalance = direction === "add" ? balance + amountNum : balance - amountNum;
  const fundsError =
    amount === ""
      ? ""
      : !(amountNum > 0) || amountNum > 100000
        ? "Between $0.01 and $100,000."
        : newBalance < 0
          ? `The wallet holds ${money(balance)}.`
          : "";
  const fundsWhy = amount === "" ? "Enter an amount." : fundsError;

  /* LEAVING WITH SOMETHING ENTERED AND NOT SAVED ASKS FIRST - the drawer's
     close button, a link in the navigation, the browser's Back, sign-out
     (lib/leaveGuard says who asks). A tab holds what was entered into it until
     its own button saves it, and a save empties it: nothing entered asks
     nothing, and neither does a tab that has just been saved. */
  useLeaveGuard(
    unsavedTabsQuestion(
      manageTabs({ statusTarget, statusReason, planChoice, currentPlan: currentPlanUuid, seats, seatsOpened, planReason, days, date, validityReason, amount, reference, fundsReason }),
      company?.name,
    ),
    "drawer",
  );

  const statusPill = (
    <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${TONE_STYLE[status.tone]}`} title={status.title} data-testid="company-status" data-status={displayStatus}>
      {status.text}
    </span>
  );

  /* Switched off: who did it, when and why - one line, whole in its tooltip. */
  const statusNoteText =
    storedStatus === "INACTIVE" && lastStatusAction
      ? `${ACTION_WORD[lastStatusAction?.action] || "Changed"} ${formatDate(lastStatusAction?.created_at)}${lastStatusAction?.admin_email ? ` by ${lastStatusAction.admin_email}` : ""}${lastStatusAction?.reason ? `: ${lastStatusAction.reason}` : ""}`
      : "";

  /* ---------- each tab: what goes in the scroll area, and its docked action ---------- */
  let body = null;
  let action = null;

  if (tab === "Status") {
    body = (
      <div className="flex flex-col gap-3">
        <Field label="Set status">
          <div className="flex flex-wrap gap-2">
            {statusOptions.map((o) => (
              <Chip key={o.key} active={statusTarget === o.key} disabled={o.disabled} onClick={() => setStatusTarget(o.key)}>
                {o.label}
              </Chip>
            ))}
          </div>
        </Field>
        {statusOptions.filter((o) => o.disabled && o.hint).length ? (
          <p className="text-[12px] text-grey-600">{[...new Set(statusOptions.filter((o) => o.disabled).map((o) => o.hint))].join(" ")}</p>
        ) : null}
      </div>
    );
    action = (
      <ActionFooter
        key={`status-${statusTarget}`}
        reason={statusReason}
        setReason={setStatusReason}
        reasonRequired={statusTarget !== "ACTIVE"}
        canSubmit={!!statusTarget && !statusOptions.find((o) => o.key === statusTarget)?.disabled}
        whyNot={statusWhy}
        confirmText={statusOptions.find((o) => o.key === statusTarget)?.label || "Apply"}
        danger={statusTarget && statusTarget !== "ACTIVE"}
        summary={statusSummary}
        isPending={statusMutation.isPending}
        onConfirm={() =>
          run(statusMutation.mutateAsync, () => {
            setStatusTarget(null);
            setStatusReason("");
          })({ uuid, status: statusTarget, reason: statusReason.trim() || undefined })
        }
      />
    );
  }

  if (tab === "Plan") {
    body = (
      <div className="flex flex-col gap-4">
        {/* The seats first, on one line with the billing cycle: in sight without scrolling past the plans. */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <label className="flex items-center gap-2">
            <span className="text-sm font-medium text-grey-900">Seats</span>
            <TextInput
              ref={validNumberPattern}
              type="number"
              min={1}
              step={1}
              value={seats}
              mainClasses="w-24"
              padding={INPUT_PAD}
              onChange={(e) => {
                setSeats(e.target.value);
                setPlanRefusal("");
              }}
            />
          </label>
          <p className="text-[12.5px] text-grey-700" title="The company's own. A plan change does not change it.">
            <span>Billing cycle</span> <span className="font-medium text-grey-900">{cycle ? cycle.label : "not known"}</span>
            <span className="sr-only sm:not-sr-only"> - the company's own, kept by a plan change</span>
          </p>
          {chosenPlan?.seats?.cap ? <p className="basis-full text-[12px] text-grey-600">{`This plan holds up to ${chosenPlan.seats.cap}.`}</p> : null}
        </div>
        {/* The plan list: the tab's name says what it is for, the picker names it for a screen reader. */}
        <Field hint="Every plan, by product line. A deactivated plan is listed only when asked for, and the server does not move a company onto one.">
          {/* The list runs on in the drawer's own scroll area: no box that scrolls inside it. */}
          <PlanPicker
            plans={allPlans.plans}
            status={allPlans.status}
            error={allPlans.error}
            onRetry={allPlans.refetch}
            label="The plan to move this company to"
            value={chosenPlan?.uuid || null}
            currentUuid={currentPlanUuid}
            onChange={(plan) => {
              setPlanChoice(plan.uuid);
              setPlanRefusal("");
            }}
          />
          {planRefusal ? (
            <p id="plan-change-refusal" role="alert" className="scroll-mt-4 rounded-lg border border-red/30 bg-red/5 px-3 py-2 text-[13px] text-red">
              <span className="font-semibold">The server refused this change:</span> {planRefusal} <span className="text-grey-900">Nothing was changed.</span>
            </p>
          ) : null}
        </Field>
        <div ref={effectsRef} className="scroll-mt-14">
          {planEffects.blockers.includes(NOTHING_TO_CHANGE) ? (
            <p className="text-[13px] text-grey-700">The company is on this plan with these seats. Choose another plan, or change the seats, to see what the change does.</p>
          ) : (
            <ChangeEffects lines={planEffects.lines} blockers={allPlans.status === "ready" ? planEffects.blockers : []} />
          )}
        </div>
      </div>
    );
    action = (
      <ActionFooter
        key={`plan-${chosenPlan?.uuid}-${seats}`}
        reason={planReason}
        setReason={setPlanReason}
        canSubmit={allPlans.status === "ready" && !!chosenPlan && planEffects.blockers.length === 0}
        whyNot={planWhy}
        note={
          planEffects.lines.length && !planEffects.blockers.length ? (
            <button type="button" className="font-medium text-primary-500 underline-offset-2 hover:underline" onClick={() => effectsRef.current?.scrollIntoView({ block: "start", behavior: "smooth" })}>
              Read what this change does before you confirm it
            </button>
          ) : null
        }
        confirmText="Change plan"
        summary={planEffects.summary}
        isPending={planMutation.isPending}
        onConfirm={async () => {
          setPlanRefusal("");
          try {
            const res = await planMutation.mutateAsync(planChangeBody({ companyUuid: uuid, plan: chosenPlan, seats: seatsNum, reason: planReason }));
            applied(res);
            setPlanChoice(null);
            setPlanReason("");
            setSeatsOpened(seats);
            return true;
          } catch (e) {
            /* Refused: the server's sentence goes beside the plan, and
               the choice, the seats and the reason stay as they were. */
            setPlanRefusal(refusalOf(e).message);
            /* It is shown beside the plan, which is above the button
               that was pressed: bring it into view. */
            setTimeout(() => document.getElementById("plan-change-refusal")?.scrollIntoView({ behavior: "smooth", block: "center" }), 0);
            return false;
          }
        }}
      />
    );
  }

  if (tab === "Validity") {
    body = (
      <div className="flex flex-col gap-3">
        <Field label="Extend or shorten">
          <div className="flex flex-wrap gap-2">
            {VALIDITY_STEPS.map((d) => (
              <Chip
                key={d}
                active={!date && days === d}
                onClick={() => {
                  setDate("");
                  setDays(d);
                }}
              >
                {d > 0 ? `+${d} days` : `${d} days`}
              </Chip>
            ))}
          </div>
        </Field>
        <Field label="Or set end date">
          <TextInput
            type="date"
            value={date}
            min={ymd(start) || undefined}
            mainClasses="w-full max-w-[16rem]"
            padding={INPUT_PAD}
            onChange={(e) => {
              setDate(e.target.value);
              setDays(null);
            }}
          />
        </Field>
        {newExpiry ? (
          <p className={`text-sm ${validityError ? "text-red" : "text-grey-900"}`}>
            {validityError ||
              `New end date ${formatDate(ymd(newExpiry))}${newStatus !== storedStatus ? ` · becomes ${STATUS_WORD[newStatus].toLowerCase()}` : ""}`}
          </p>
        ) : null}
      </div>
    );
    action = (
      <ActionFooter
        key={`validity-${days}-${date}`}
        reason={validityReason}
        setReason={setValidityReason}
        canSubmit={!!newExpiry && !validityError && ymd(newExpiry) !== ymd(expiry)}
        whyNot={validityWhy}
        confirmText="Save validity"
        summary={`Set ${company?.name}'s plan to end on ${newExpiry ? formatDate(ymd(newExpiry)) : ""}?`}
        isPending={validityMutation.isPending}
        onConfirm={() =>
          run(validityMutation.mutateAsync, () => {
            setDays(null);
            setDate("");
            setValidityReason("");
          })({ uuid, ...(date ? { expiration_date: date } : { days }), reason: validityReason.trim() })
        }
      />
    );
  }

  if (tab === "Funds") {
    body = (
      <div className="flex flex-col gap-3">
        {/* Side by side where there is room; one under the other on a phone. */}
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <Field label="Type">
            <div className="flex gap-2">
              <Chip active={direction === "add"} onClick={() => setDirection("add")}>
                Add funds
              </Chip>
              <Chip active={direction === "deduct"} onClick={() => setDirection("deduct")}>
                Deduct funds
              </Chip>
            </div>
          </Field>
          <div className="min-w-[10rem] flex-1">
            <Field label="Amount ($)" hint={fundsError || (amountNum > 0 ? `New balance ${money(newBalance)}` : `Balance ${money(balance)}`)}>
              <TextInput ref={validNumberPattern} type="number" min={0.01} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" padding={INPUT_PAD} />
            </Field>
          </div>
        </div>
        <Field label="Reference (optional)">
          <TextInput value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Invoice or transfer ID" inputClasses="mcm-sentence placeholder:normal-case!" maxLength={120} padding={INPUT_PAD} />
        </Field>
      </div>
    );
    action = (
      <ActionFooter
        key={`funds-${direction}-${amount}`}
        reason={fundsReason}
        setReason={setFundsReason}
        canSubmit={amount !== "" && !fundsError}
        whyNot={fundsWhy}
        confirmText={direction === "add" ? "Add funds" : "Deduct funds"}
        danger={direction === "deduct"}
        summary={`${direction === "add" ? "Add" : "Deduct"} ${money(amountNum)} ${direction === "add" ? "to" : "from"} ${company?.name}? New balance ${money(newBalance)}.`}
        isPending={fundsMutation.isPending}
        onConfirm={() =>
          run(fundsMutation.mutateAsync, () => {
            setAmount("");
            setReference("");
            setFundsReason("");
          })({ uuid, direction, amount: amountNum, reason: fundsReason.trim(), reference: reference.trim() || undefined })
        }
      />
    );
  }

  if (tab === "History") {
    body = (
      <div className="flex flex-col gap-2">
        {historyPending ? (
          <p className="text-sm text-grey-600">Loading…</p>
        ) : history.length === 0 ? (
          <p className="text-sm text-grey-600">No changes yet.</p>
        ) : (
          history.map((row) => (
            <div key={row.id} className="rounded-lg border border-grey-300 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-grey-900">{ACTION_WORD[row.action] || row.action}</span>
                <span className="text-[12px] text-grey-600">{formatDate(row.created_at)}</span>
              </div>
              <p className="mt-1 text-sm text-grey-900">{historyDetail(row, planName)}</p>
              <p className="mt-1 text-[12px] text-grey-600">
                {row.admin_email || "Super-admin"}
                {row.reason ? ` · ${row.reason}` : ""}
              </p>
            </div>
          ))
        )}
      </div>
    );
  }

  return (
    <IdentityDetailsProvider>
      <div className="flex h-full min-h-0 flex-col" data-testid="manage-company">
        {/* The company, in view whatever is scrolled. */}
        <CompanyHeading
          company={company}
          status={statusPill}
          statusNote={
            statusNoteText ? (
              <p className="mt-0.5 truncate text-[12px] text-grey-700" title={statusNoteText}>
                {statusNoteText}
              </p>
            ) : null
          }
        />

        {/* The drawer's one scroll area. */}
        <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain" data-testid="drawer-scroll">
          <div ref={identityRef}>
            {/* Who holds the account, then the plan line - the first things seen. */}
            <CompanyIdentity company={company}>
              <dl className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,0.55fr)_minmax(0,1.25fr)_minmax(0,0.95fr)] gap-x-3 gap-y-1 rounded-xl border border-[#edf1f6] px-3 py-1.5 text-sm">
                {/* The cycle and trial sit beside the word "Plan": two lines, not three. */}
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                  <dt className="shrink-0 text-[12px] text-grey-600">Plan</dt>
                  <dd className="order-1 min-w-0 basis-full truncate font-medium text-grey-900" title={currentPlanName}>
                    {currentPlanName}
                  </dd>
                  <dd className="min-w-0 flex-1 truncate text-[12px] text-grey-600" title={[cycle ? cycle.label : "Cycle not known", trialWords].join(" · ")} data-testid="identity-cycle">
                    {[cycle ? cycle.label : "Cycle not known", trialWords].join(" · ")}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[12px] text-grey-600">Seats</dt>
                  <dd className="font-medium text-grey-900">{company?.licenses ?? "—"}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[12px] text-grey-600">Ends</dt>
                  <dd className={`font-medium ${lapsed ? "text-red" : "text-grey-900"}`}>
                    {expiry ? formatDate(ymd(expiry)) : "—"}
                    {daysLeft !== null ? <span className="ml-1 inline-block text-[12px] font-normal text-grey-600">{lapsed ? `(${-daysLeft}d ago)` : `(${daysLeft}d left)`}</span> : null}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[12px] text-grey-600">Wallet</dt>
                  <dd className="truncate font-medium text-grey-900" title={money(company?.amount)}>
                    {money(company?.amount)}
                  </dd>
                </div>
              </dl>
            </CompanyIdentity>
          </div>

          <TabStrip tabs={TABS} tab={tab} onPick={pickTab} />

          <div className="px-4 pb-4 pt-3 sm:px-5" data-testid="drawer-tab-body">
            {body}
          </div>
        </div>

        {action}
      </div>
    </IdentityDetailsProvider>
  );
};

export default ManageCompanyDrawer;
