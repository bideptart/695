//@ts-nocheck
import { useMemo, useState } from "react";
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
import CompanyIdentity from "./CompanyIdentity";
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

/* The shared input and button size themselves with `xs:` and `xxl:`
   screens that this build does not have (tailwind.config.ts is not read by
   the stylesheet), so below 640 px they lost their padding: a reason box 20 px
   high and a small Apply. In this drawer - and Manage selected, which shares
   its footer - they are given their size outright, the same at every width. */
export const FIELD_PAD = "py-2";
export const BUTTON_PAD = "px-4 py-2";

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

const STATUS_STYLE = {
  ACTIVE: "bg-green/10 text-green",
  EXPIRED: "bg-red/10 text-red",
  SUSPENDED: "bg-orange/10 text-orange",
  INACTIVE: "bg-grey-300 text-grey-700",
};
export const STATUS_WORD = { ACTIVE: "Active", EXPIRED: "Expired", SUSPENDED: "Suspended", INACTIVE: "Deactivated" };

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

export const Field = ({ label, children, hint = "" }) => (
  <div className="flex flex-col gap-1">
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

/* Reason + two-step confirm, shared by every action. */
export const ActionFooter = ({ reason, setReason, reasonRequired = true, canSubmit, confirmText, summary, onConfirm, isPending, danger = false }) => {
  const [confirming, setConfirming] = useState(false);
  const reasonOk = !reasonRequired || String(reason || "").trim().length >= 3;
  const ready = canSubmit && reasonOk && !isPending;
  return (
    <div className="flex flex-col gap-3 border-t border-grey-300 pt-4">
      <Field label={reasonRequired ? "Reason" : "Reason (optional)"} hint="Saved to the company's history.">
        <TextInput
          padding={FIELD_PAD}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setConfirming(false);
          }}
          placeholder="Reason for this change"
          inputClasses="mcm-sentence"
          maxLength={500}
        />
      </Field>
      {confirming ? (
        <div className={`flex flex-col gap-3 rounded-lg border p-3 ${danger ? "border-red/40 bg-red/5" : "border-primary/40 bg-primary/5"}`}>
          <p className="text-sm text-grey-900">{summary}</p>
          <div className="flex gap-2">
            <CommonButton
              padding={BUTTON_PAD}
              submitText={confirmText}
              isPending={isPending}
              bgColor={danger ? "bg-red" : "bg-primary"}
              border={danger ? "border-red" : "border-primary"}
              hoverBgColor={danger ? "hover:bg-red/90" : "hover:bg-primary/90"}
              onClick={async () => {
                const ok = await onConfirm();
                if (ok) setConfirming(false);
              }}
            />
            <CommonButton
              padding={BUTTON_PAD}
              submitText="Cancel"
              bgColor="bg-white"
              textColor="text-grey-900"
              border="border-grey-300"
              hoverBgColor="hover:bg-grey-50"
              onClick={() => setConfirming(false)}
            />
          </div>
        </div>
      ) : (
        <div>
          <CommonButton
            padding={BUTTON_PAD}
            submitText={confirmText}
            disabled={!ready}
            extraClasses={ready ? "" : "opacity-50 cursor-not-allowed"}
            bgColor={danger ? "bg-red" : "bg-primary"}
            border={danger ? "border-red" : "border-primary"}
            hoverBgColor={danger ? "hover:bg-red/90" : "hover:bg-primary/90"}
            onClick={() => ready && setConfirming(true)}
          />
        </div>
      )}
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
  const displayStatus =
    storedStatus === "INACTIVE" && lastStatusAction?.action === "status:SUSPENDED" ? "SUSPENDED" : storedStatus;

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
    } catch (e) {
      return false; // the api client has already shown the error
    }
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

  /* ---------- validity ---------- */
  const [days, setDays] = useState(null);
  const [date, setDate] = useState("");
  const [validityReason, setValidityReason] = useState("");
  const validityMutation = useMutation({ mutationFn: (payload) => companyOpsValidity(payload) });
  const newExpiry = previewExpiry({ current: company?.plan_expiration_date, days, date });
  const start = parseDay(company?.plan_start_date);
  const validityError = newExpiry && start && newExpiry < start ? `Cannot end before the plan start (${formatDate(ymd(start))}).` : "";
  const newStatus = previewStatus({ status: storedStatus, expiry: newExpiry });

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

  const statusPill = (s) => (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${STATUS_STYLE[s] || "bg-grey-300 text-grey-700"}`}>
      {STATUS_WORD[s] || s || "—"}
    </span>
  );

  return (
    <div className="flex h-full flex-col">
      {/* Who the company is - its owner, how to reach them, what tells it
          apart (CompanyIdentity) - with the plan, seats, end date and wallet
          as they always were. */}
      <CompanyIdentity
        company={company}
        status={statusPill(displayStatus)}
        statusNote={
          displayStatus !== storedStatus || (storedStatus === "INACTIVE" && lastStatusAction) ? (
            <p className="mt-1 text-[12px] text-grey-600">
              {`${ACTION_WORD[lastStatusAction?.action] || "Changed"} ${formatDate(lastStatusAction?.created_at)}${lastStatusAction?.admin_email ? ` by ${lastStatusAction.admin_email}` : ""}${lastStatusAction?.reason ? `: ${lastStatusAction.reason}` : ""}`}
            </p>
          ) : null
        }
      >
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-[#edf1f6] px-3 py-2.5 text-sm @min-[34rem]/identity:grid-cols-[minmax(0,1.7fr)_minmax(0,0.6fr)_minmax(0,1.3fr)_minmax(0,0.9fr)]">
          <div className="min-w-0">
            <dt className="text-[12px] text-grey-600">Plan</dt>
            <dd className="truncate font-medium text-grey-900" title={currentPlanName}>
              {currentPlanName}
            </dd>
            <dd className="truncate text-[12px] text-grey-600" data-testid="identity-cycle">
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
              {daysLeft !== null ? <span className="ml-1 text-[12px] font-normal text-grey-600">{lapsed ? `(${-daysLeft}d ago)` : `(${daysLeft}d left)`}</span> : null}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[12px] text-grey-600">Wallet</dt>
            <dd className="font-medium text-grey-900">{money(company?.amount)}</dd>
          </div>
        </dl>
      </CompanyIdentity>

      {/* Tabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-grey-300 px-5">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${tab === t ? "border-primary text-primary" : "border-transparent text-grey-700 hover:text-grey-900"}`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {tab === "Status" && (
          <div className="flex flex-col gap-4">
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
            <ActionFooter
              key={`status-${statusTarget}`}
              reason={statusReason}
              setReason={setStatusReason}
              reasonRequired={statusTarget !== "ACTIVE"}
              canSubmit={!!statusTarget && !statusOptions.find((o) => o.key === statusTarget)?.disabled}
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
          </div>
        )}

        {tab === "Plan" && (
          <div className="flex flex-col gap-4">
            <Field label="Plan" hint="Every plan, by product line. A deactivated plan is listed only when asked for, and the server does not move a company onto one.">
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
                listClass="max-h-[22rem] overflow-y-auto"
              />
              {planRefusal ? (
                <p id="plan-change-refusal" role="alert" className="scroll-mt-4 rounded-lg border border-red/30 bg-red/5 px-3 py-2 text-[13px] text-red">
                  <span className="font-semibold">The server refused this change:</span> {planRefusal} <span className="text-grey-900">Nothing was changed.</span>
                </p>
              ) : null}
            </Field>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Seats" hint={chosenPlan?.seats?.cap ? `This plan holds up to ${chosenPlan.seats.cap}.` : ""}>
                <TextInput
                  padding={FIELD_PAD}
                  type="number"
                  min={1}
                  step={1}
                  value={seats}
                  onChange={(e) => {
                    setSeats(e.target.value);
                    setPlanRefusal("");
                  }}
                />
              </Field>
              <Field label="Billing cycle" hint="The company's own. A plan change does not change it.">
                <p className="py-1.5 text-sm font-medium text-grey-900">{cycle ? cycle.label : "not known"}</p>
              </Field>
            </div>
            {planEffects.blockers.includes(NOTHING_TO_CHANGE) ? (
              <p className="text-[13px] text-grey-700">The company is on this plan with these seats. Choose another plan, or change the seats, to see what the change does.</p>
            ) : (
              <ChangeEffects lines={planEffects.lines} blockers={allPlans.status === "ready" ? planEffects.blockers : []} />
            )}
            <ActionFooter
              key={`plan-${chosenPlan?.uuid}-${seats}`}
              reason={planReason}
              setReason={setPlanReason}
              canSubmit={allPlans.status === "ready" && !!chosenPlan && planEffects.blockers.length === 0}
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
          </div>
        )}

        {tab === "Validity" && (
          <div className="flex flex-col gap-4">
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
                padding={FIELD_PAD}
                type="date"
                value={date}
                min={ymd(start) || undefined}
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
            <ActionFooter
              key={`validity-${days}-${date}`}
              reason={validityReason}
              setReason={setValidityReason}
              canSubmit={!!newExpiry && !validityError && ymd(newExpiry) !== ymd(expiry)}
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
          </div>
        )}

        {tab === "Funds" && (
          <div className="flex flex-col gap-4">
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
            <Field label="Amount ($)" hint={fundsError || (amountNum > 0 ? `New balance ${money(newBalance)}` : `Balance ${money(balance)}`)}>
              <TextInput padding={FIELD_PAD} type="number" min={0.01} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
            </Field>
            <Field label="Reference (optional)">
              <TextInput padding={FIELD_PAD} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Invoice or transfer ID" inputClasses="mcm-sentence" maxLength={120} />
            </Field>
            <ActionFooter
              key={`funds-${direction}-${amount}`}
              reason={fundsReason}
              setReason={setFundsReason}
              canSubmit={amount !== "" && !fundsError}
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
          </div>
        )}

        {tab === "History" && (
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
        )}
      </div>
    </div>
  );
};

export default ManageCompanyDrawer;
