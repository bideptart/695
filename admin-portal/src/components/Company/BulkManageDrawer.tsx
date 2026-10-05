//@ts-nocheck
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import TextInput from "../TextInput";
import { formatDate } from "@/utils";
import PlanPicker from "../PlanPicker";
import ChangeEffects from "../PlanPicker/ChangeEffects";
import { useAllPlans } from "../PlanPicker/usePlans";
import { bulkPlanChangeLines, DEACTIVATED_REFUSED, heldSwitchesKept, planChangeBody, refusalOf } from "@/lib/planChange";
import { bulkTabs, runningQuestion, signature, unsavedTabsQuestion } from "@/lib/unsavedTabs";
import { useLeaveGuard } from "@/lib/useLeaveGuard";
import { companyOpsFunds, companyOpsPlan, companyOpsStatus, companyOpsValidity } from "./action";
import {
  ActionFooter,
  Chip,
  Field,
  STATUS_WORD,
  VALIDITY_STEPS,
  money,
  parseDay,
  previewExpiry,
  todayUtc,
  ymd,
  FIELD_PAD,
} from "./ManageCompanyDrawer";

/* The same four actions as ManageCompanyDrawer, for every selected company.
   Each company is checked first (the same rules the backend applies), so the
   admin sees what will change and what is skipped, and why, before confirming.
   Companies are then changed one at a time; each one is audited on its own.

   The plan is chosen in the shared plan picker, and what the change does to
   each company is said before it is confirmed (lib/planChange). */

const TABS = ["Status", "Plan", "Validity", "Funds"];
const STATUS_ACTIONS = [
  { key: "ACTIVE", label: "Activate" },
  { key: "SUSPENDED", label: "Suspend" },
  { key: "INACTIVE", label: "Deactivate" },
];

/* The list only knows the stored status; suspended and deactivated are both INACTIVE. */
const ROW_STATUS = { ...STATUS_WORD, INACTIVE: "Inactive" };
const plural = (n, word) => `${n} ${n === 1 ? word : word === "company" ? "companies" : `${word}s`}`;

const BulkManageDrawer = ({ companies: initialCompanies = [] }) => {
  const queryClient = useQueryClient();
  const [companies, setCompanies] = useState(initialCompanies);
  const [tab, setTab] = useState(TABS[0]);
  const [running, setRunning] = useState(null); // { done, total }
  const [results, setResults] = useState(null); // { title, rows: [{ name, ok, message }] }
  const allPlans = useAllPlans();
  const today = todayUtc();

  /* ---------- status ---------- */
  const [statusTarget, setStatusTarget] = useState(null);
  const [statusReason, setStatusReason] = useState("");
  const statusCheck = (c) => {
    if (!statusTarget) return "Choose an action.";
    const stored = statusTarget === "ACTIVE" ? "ACTIVE" : "INACTIVE";
    const from = String(c?.plan_status || "").toUpperCase();
    if (from === stored) return stored === "ACTIVE" ? "Already active." : "Already switched off.";
    const end = parseDay(c?.plan_expiration_date);
    if (statusTarget === "ACTIVE" && end && end < today) return `Plan ended ${formatDate(ymd(end))}. Extend validity first.`;
    return null;
  };

  /* ---------- plan ---------- */
  /* The uuid chosen in the picker. */
  const [planChoiceUuid, setPlanChoiceUuid] = useState(null);
  const [seatsMode, setSeatsMode] = useState("keep");
  const [seats, setSeats] = useState("1");
  const [planReason, setPlanReason] = useState("");
  /* The chosen plan, in the shape the checks below read: its uuid, its name,
     its seat ceiling (0 for none) and whether it is active. */
  const planChoice = useMemo(() => {
    const chosenPlan = allPlans.plans.find((p) => p.uuid === planChoiceUuid);
    return chosenPlan ? { value: chosenPlan.uuid, name: chosenPlan.name, cap: chosenPlan.seats.cap || 0, active: chosenPlan.active, state: chosenPlan } : null;
  }, [allPlans.plans, planChoiceUuid]);
  const seatsNum = Number(seats);
  const seatsError = seatsMode === "set" && (!Number.isInteger(seatsNum) || seatsNum < 1) ? "Whole number, at least 1." : "";
  const planCheck = (c) => {
    if (!planChoice) return "Choose a plan.";
    /* The server refuses a plan that is not active; no company is sent. */
    if (!planChoice.active) return "The plan is deactivated.";
    if (seatsError) return seatsError;
    const target = seatsMode === "set" ? seatsNum : Number(c?.licenses) || 1;
    if (planChoice.cap > 0 && target > planChoice.cap) return `Has ${target} seats; plan holds up to ${planChoice.cap}.`;
    if ((c?.plan_uuid || c?.plan?.uuid) === planChoice.value && Number(c?.licenses) === target) return "Already on this plan.";
    return null;
  };

  /* ---------- validity ---------- */
  const [days, setDays] = useState(null);
  const [date, setDate] = useState("");
  const [validityReason, setValidityReason] = useState("");
  const validityCheck = (c) => {
    if (!days && !date) return "Choose days or a date.";
    const next = previewExpiry({ current: c?.plan_expiration_date, days, date });
    const start = parseDay(c?.plan_start_date);
    if (!next) return "Invalid date.";
    if (start && next < start) return `Would end before its start (${formatDate(ymd(start))}).`;
    if (ymd(next) === ymd(parseDay(c?.plan_expiration_date))) return "Already ends then.";
    return null;
  };

  /* ---------- funds ---------- */
  const [direction, setDirection] = useState("add");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [fundsReason, setFundsReason] = useState("");
  const amountNum = Math.round((Number(amount) || 0) * 100) / 100;
  const amountError = amount === "" ? "" : !(amountNum > 0) || amountNum > 100000 ? "Between $0.01 and $100,000." : "";
  const fundsCheck = (c) => {
    if (amount === "" || amountError) return amountError || "Enter an amount.";
    if (direction === "deduct" && (Number(c?.amount) || 0) < amountNum) return `Wallet holds ${money(c?.amount)}.`;
    return null;
  };

  const check = { Status: statusCheck, Plan: planCheck, Validity: validityCheck, Funds: fundsCheck }[tab];
  /* until an action is chosen nothing is "skipped" - the list just waits */
  const chosen = { Status: !!statusTarget, Plan: !!planChoice, Validity: !!(days || date), Funds: amount !== "" }[tab];
  const plan = companies.map((c) => ({ company: c, skip: chosen ? check(c) : null }));
  const eligible = plan.filter((p) => !p.skip).map((p) => p.company);
  const skipped = plan.filter((p) => p.skip);

  /* LEAVING WITH SOMETHING ENTERED AND NOT RUN ASKS FIRST, as does leaving
     while a run is part-way through the companies (lib/leaveGuard says who
     asks). A run keeps its tab's choice on screen beside the results and
     clears only the reason, so what a completed run applied is remembered
     and is not "unsaved". */
  const held = {
    Status: [statusTarget],
    Plan: [planChoiceUuid, seatsMode, seatsMode === "set" ? seats : null],
    Validity: [days, date],
    Funds: [amount, reference],
  };
  const [appliedByTab, setAppliedByTab] = useState({});
  const markApplied = (name) => setAppliedByTab((prev) => ({ ...prev, [name]: signature(held[name]) }));
  useLeaveGuard(
    runningQuestion(running) ??
      unsavedTabsQuestion(
        bulkTabs([
          { name: "Status", now: held.Status, empty: [null], applied: appliedByTab.Status, reason: statusReason },
          { name: "Plan", now: held.Plan, empty: [null, "keep", null], applied: appliedByTab.Plan, reason: planReason },
          { name: "Validity", now: held.Validity, empty: [null, ""], applied: appliedByTab.Validity, reason: validityReason },
          { name: "Funds", now: held.Funds, empty: ["", ""], applied: appliedByTab.Funds, reason: fundsReason },
        ]),
        `the ${companies.length} selected ${companies.length === 1 ? "company" : "companies"}`,
      ),
    "drawer",
  );

  /* One company at a time; a failure is recorded and the run continues. */
  const runAll = async (title, call, reset) => {
    const targets = eligible;
    const rows = [];
    setResults(null);
    setRunning({ done: 0, total: targets.length });
    for (let i = 0; i < targets.length; i++) {
      const c = targets[i];
      try {
        const res = await call(c);
        rows.push({ name: c?.name, ok: true, message: res?.message || "Done." });
        const next = res?.data?.company;
        const balance = res?.data?.balance;
        setCompanies((prev) =>
          prev.map((p) => (p.uuid === c.uuid ? { ...p, ...(next || {}), ...(balance !== undefined ? { amount: balance } : {}) } : p)),
        );
      } catch (e) {
        /* The server's own sentence, per company. */
        rows.push({ name: c?.name, ok: false, message: refusalOf(e).message });
      }
      setRunning({ done: i + 1, total: targets.length });
    }
    skipped.forEach((s) => rows.push({ name: s.company?.name, ok: null, message: s.skip }));
    setRunning(null);
    setResults({ title, rows });
    queryClient.invalidateQueries({ queryKey: ["getCompanyList"] });
    targets.forEach((c) => queryClient.invalidateQueries({ queryKey: ["companyOpsHistory", c.uuid] }));
    reset();
    return true;
  };

  /* What the server said when it refused the last plan change, once each -
     shown beside the plan as well as in the list of results. */
  const planRefusals = results?.title === "Plan change" ? [...new Set(results.rows.filter((r) => r.ok === false).map((r) => r.message))] : [];

  const n = chosen ? eligible.length : 0;
  const skipLine = skipped.length ? ` ${plural(skipped.length, "company")} skipped.` : "";

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-grey-300 px-5 pb-4">
        <h3 className="text-[17px] font-semibold text-secondary">{plural(companies.length, "company")} selected</h3>
        <p className="mt-1 text-[12px] text-grey-600">Each company is checked and changed on its own.</p>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-grey-300 px-5">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            disabled={!!running}
            onClick={() => {
              setTab(t);
              setResults(null);
            }}
            className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${tab === t ? "border-primary text-primary" : "border-transparent text-grey-700 hover:text-grey-900"}`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="flex flex-col gap-4">
          {tab === "Status" && (
            <Field label="Set status">
              <div className="flex flex-wrap gap-2">
                {STATUS_ACTIONS.map((o) => (
                  <Chip key={o.key} active={statusTarget === o.key} onClick={() => setStatusTarget(o.key)}>
                    {o.label}
                  </Chip>
                ))}
              </div>
            </Field>
          )}

          {tab === "Plan" && (
            <>
              <Field label="Plan" hint="Every plan, by product line. A deactivated plan is listed only when asked for, and the server does not move a company onto one.">
                <PlanPicker
                  plans={allPlans.plans}
                  status={allPlans.status}
                  error={allPlans.error}
                  onRetry={allPlans.refetch}
                  label="The plan to move these companies to"
                  value={planChoice?.value || null}
                  onChange={(chosenPlan) => {
                    setPlanChoiceUuid(chosenPlan.uuid);
                    setResults(null);
                  }}
                  listClass="max-h-[20rem] overflow-y-auto"
                />
                {planRefusals.length ? (
                  <div role="alert" className="rounded-lg border border-red/30 bg-red/5 px-3 py-2 text-[13px] text-red">
                    <p className="font-semibold">The server refused this plan change:</p>
                    <ul className="mt-1 flex flex-col gap-0.5">
                      {planRefusals.map((sentence) => (
                        <li key={sentence}>{sentence}</li>
                      ))}
                    </ul>
                    <p className="mt-1 text-grey-900">The companies it refused are listed below, unchanged.</p>
                  </div>
                ) : null}
              </Field>
              <Field label="Seats" hint={seatsError || (planChoice?.cap > 0 ? `Plan holds up to ${planChoice.cap}.` : "")}>
                <div className="flex flex-wrap items-center gap-2">
                  <Chip active={seatsMode === "keep"} onClick={() => setSeatsMode("keep")}>
                    Keep each company's seats
                  </Chip>
                  <Chip active={seatsMode === "set"} onClick={() => setSeatsMode("set")}>
                    Set for all
                  </Chip>
                  {seatsMode === "set" ? (
                    <div className="w-24">
                      <TextInput padding={FIELD_PAD} type="number" value={seats} onChange={(e) => setSeats(e.target.value)} />
                    </div>
                  ) : null}
                </div>
              </Field>
              {planChoice ? <ChangeEffects lines={bulkPlanChangeLines(planChoice.state, heldSwitchesKept(allPlans.rows))} blockers={planChoice.active ? [] : [DEACTIVATED_REFUSED]} /> : null}
            </>
          )}

          {tab === "Validity" && (
            <>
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
                  onChange={(e) => {
                    setDate(e.target.value);
                    setDays(null);
                  }}
                />
              </Field>
            </>
          )}

          {tab === "Funds" && (
            <>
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
              <Field label="Amount per company ($)" hint={amountError}>
                <TextInput padding={FIELD_PAD} type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
              </Field>
              <Field label="Reference (optional)">
                <TextInput padding={FIELD_PAD} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Invoice or transfer ID" inputClasses="mcm-sentence" maxLength={120} />
              </Field>
            </>
          )}

          {/* What will happen, per company */}
          <div className="rounded-lg border border-grey-300">
            <div className="flex items-center justify-between border-b border-grey-300 px-3 py-2 text-[12px] font-semibold uppercase tracking-wide text-grey-800">
              <span>Companies</span>
              <span className="normal-case tracking-normal font-medium text-grey-600">
                {chosen ? `${n} to change${skipped.length ? ` · ${skipped.length} skipped` : ""}` : "Choose an action"}
              </span>
            </div>
            <ul className="max-h-64 overflow-y-auto">
              {plan.map(({ company: c, skip }) => {
                const end = parseDay(c?.plan_expiration_date);
                return (
                  <li key={c.uuid} className="flex items-start justify-between gap-3 border-b border-grey-300 px-3 py-2 last:border-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-grey-900">{c?.name}</p>
                      <p className="text-[12px] text-grey-600">
                        {`${ROW_STATUS[String(c?.plan_status || "").toUpperCase()] || c?.plan_status || "—"} · ${c?.licenses ?? "—"} seats · ends ${end ? formatDate(ymd(end)) : "—"} · ${money(c?.amount)}`}
                      </p>
                    </div>
                    <span className={`shrink-0 text-right text-[12px] ${skip ? "text-grey-600" : "font-medium text-green"}`}>{!chosen ? "" : skip ? `Skip: ${skip}` : "Will change"}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          {running ? <p className="text-sm text-grey-900">{`Working… ${running.done} of ${running.total}`}</p> : null}

          {results ? (
            <div className="rounded-lg border border-grey-300">
              <div className="border-b border-grey-300 px-3 py-2 text-sm font-semibold text-grey-900">
                {`${results.title}: ${results.rows.filter((r) => r.ok).length} changed · ${results.rows.filter((r) => r.ok === false).length} failed · ${results.rows.filter((r) => r.ok === null).length} skipped`}
              </div>
              <ul className="max-h-64 overflow-y-auto">
                {results.rows.map((r, i) => (
                  <li key={i} className="flex justify-between gap-3 border-b border-grey-300 px-3 py-2 text-[13px] last:border-0">
                    <span className="truncate text-grey-900">{r.name}</span>
                    <span className={`shrink-0 text-right ${r.ok ? "text-green" : r.ok === false ? "text-red" : "text-grey-600"}`}>{r.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {tab === "Status" && (
            <ActionFooter
              key={`bstatus-${statusTarget}`}
              reason={statusReason}
              setReason={setStatusReason}
              reasonRequired={statusTarget !== "ACTIVE"}
              canSubmit={n > 0 && !running}
              confirmText={`${STATUS_ACTIONS.find((o) => o.key === statusTarget)?.label || "Apply"}${n ? ` ${plural(n, "company")}` : ""}`}
              danger={statusTarget && statusTarget !== "ACTIVE"}
              summary={`${STATUS_ACTIONS.find((o) => o.key === statusTarget)?.label} ${plural(n, "company")}?${statusTarget !== "ACTIVE" ? " Their users are signed out now." : ""}${skipLine}`}
              isPending={!!running}
              onConfirm={() =>
                runAll(
                  STATUS_ACTIONS.find((o) => o.key === statusTarget)?.label,
                  (c) => companyOpsStatus({ uuid: c.uuid, status: statusTarget, reason: statusReason.trim() || undefined }, true),
                  () => {
                    setStatusReason("");
                    markApplied("Status");
                  },
                )
              }
            />
          )}
          {tab === "Plan" && (
            <ActionFooter
              key={`bplan-${planChoice?.value}-${seatsMode}-${seats}`}
              reason={planReason}
              setReason={setPlanReason}
              canSubmit={n > 0 && !running}
              confirmText={`Change plan${n ? ` for ${plural(n, "company")}` : ""}`}
              summary={`Move ${plural(n, "company")} to ${planChoice?.name}${seatsMode === "set" ? ` with ${plural(seatsNum, "seat")} each` : ", keeping their seats"}?${skipLine}`}
              isPending={!!running}
              onConfirm={() =>
                runAll(
                  "Plan change",
                  (c) =>
                    /* The plan's id goes exactly as the plan list gave it. */
                    companyOpsPlan(
                      planChangeBody({ companyUuid: c.uuid, plan: planChoice.state, seats: seatsMode === "set" ? seatsNum : null, reason: planReason }),
                      true,
                    ),
                  () => {
                    setPlanReason("");
                    markApplied("Plan");
                  },
                )
              }
            />
          )}
          {tab === "Validity" && (
            <ActionFooter
              key={`bvalidity-${days}-${date}`}
              reason={validityReason}
              setReason={setValidityReason}
              canSubmit={n > 0 && !running}
              confirmText={`Save validity${n ? ` for ${plural(n, "company")}` : ""}`}
              summary={`${date ? `Set the end date to ${formatDate(date)}` : `${days > 0 ? "Extend" : "Shorten"} by ${Math.abs(days || 0)} days`} for ${plural(n, "company")}?${skipLine}`}
              isPending={!!running}
              onConfirm={() =>
                runAll(
                  "Validity",
                  (c) => companyOpsValidity({ uuid: c.uuid, ...(date ? { expiration_date: date } : { days }), reason: validityReason.trim() }, true),
                  () => {
                    setValidityReason("");
                    markApplied("Validity");
                  },
                )
              }
            />
          )}
          {tab === "Funds" && (
            <ActionFooter
              key={`bfunds-${direction}-${amount}`}
              reason={fundsReason}
              setReason={setFundsReason}
              canSubmit={n > 0 && !running}
              confirmText={`${direction === "add" ? "Add" : "Deduct"} ${money(amountNum)}${n ? ` × ${n}` : ""}`}
              danger={direction === "deduct"}
              summary={`${direction === "add" ? "Add" : "Deduct"} ${money(amountNum)} ${direction === "add" ? "to" : "from"} each of ${plural(n, "company")} (${money(amountNum * n)} in total)?${skipLine}`}
              isPending={!!running}
              onConfirm={() =>
                runAll(
                  direction === "add" ? "Funds added" : "Funds deducted",
                  (c) =>
                    companyOpsFunds(
                      { uuid: c.uuid, direction, amount: amountNum, reason: fundsReason.trim(), reference: reference.trim() || undefined },
                      true,
                    ),
                  () => {
                    setAmount("");
                    setReference("");
                    setFundsReason("");
                  },
                )
              }
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default BulkManageDrawer;
