//@ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, RefreshCw, ShieldCheck } from "lucide-react";
import { TextInput } from "@/components";
import { ConfirmationAlert } from "@/Widgets";
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import {
  getAlertRules,
  resetAlertRule,
  resetAllAlertRules,
  saveAlertRules,
} from "./action";
import AlertTabs from "./AlertTabs";
import type { AlertRule, AlertRuleUpdate } from "./types";
import {
  asArray,
  displayText,
  formatAlertDateTime,
  formatLabel,
  getApiMessage,
  getApiResult,
  getErrorMessage,
  isRecord,
} from "./utils";

const ALERT_RULES_QUERY_KEY = ["alertRules"] as const;

const editableFields = [
  "alert_threshold_value",
  "alert_interval_minutes",
  "action_threshold_value",
  "action_interval_minutes",
  "block_duration_minutes",
] as const;

type EditableField = (typeof editableFields)[number];

const defaultFieldByEditableField: Record<EditableField, string> = {
  alert_threshold_value: "default_alert_threshold_value",
  alert_interval_minutes: "default_alert_interval_minutes",
  action_threshold_value: "default_action_threshold_value",
  action_interval_minutes: "default_action_interval_minutes",
  block_duration_minutes: "default_block_duration_minutes",
};

type ResetTarget = { scope: "all" } | { scope: "rule"; ruleKey: string };

type ResetRequest =
  | { scope: "all"; rules: AlertRule[] }
  | { scope: "rule"; ruleKey: string; rules: [AlertRule] };

const extractRules = (value: unknown): AlertRule[] => {
  if (Array.isArray(value)) return value.filter(isRecord) as AlertRule[];
  if (isRecord(value)) return asArray<AlertRule>(value.rules).filter(isRecord);
  return [];
};

const toInputValue = (value: unknown): string =>
  value === null || value === undefined ? "" : String(value);

const cloneRules = (rules: unknown): AlertRule[] =>
  extractRules(rules).map((rule) => ({
    ...rule,
    key: displayText(rule.key, ""),
    group: rule.group ?? rule.alert_group,
    scopeType: rule.scopeType ?? rule.scope_type,
    metricUnit: rule.metricUnit ?? rule.metric_unit,
    action_type: rule.action_type ?? rule.actionType,
    notifyUser: rule.notifyUser ?? rule.notify_user,
    updatedAt: rule.updatedAt ?? rule.updated_at,
    alert_threshold_value: toInputValue(rule.alert_threshold_value),
    alert_interval_minutes: toInputValue(rule.alert_interval_minutes),
    action_threshold_value: toInputValue(rule.action_threshold_value),
    action_interval_minutes: toInputValue(rule.action_interval_minutes),
    block_duration_minutes: toInputValue(rule.block_duration_minutes),
  }));

const toNullableNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const normalized = Number(value);
  return Number.isFinite(normalized) ? normalized : null;
};

const normalizeRulePayload = (rule: AlertRule): AlertRuleUpdate => ({
  key: rule.key,
  alert_threshold_value: Number(rule.alert_threshold_value),
  alert_interval_minutes: Number(rule.alert_interval_minutes),
  default_alert_threshold_value: Number(rule.default_alert_threshold_value),
  default_alert_interval_minutes: Number(rule.default_alert_interval_minutes),
  action_threshold_value: toNullableNumber(rule.action_threshold_value),
  action_interval_minutes: toNullableNumber(rule.action_interval_minutes),
  block_duration_minutes: toNullableNumber(rule.block_duration_minutes),
  default_action_threshold_value: toNullableNumber(rule.default_action_threshold_value),
  default_action_interval_minutes: toNullableNumber(rule.default_action_interval_minutes),
  default_block_duration_minutes: toNullableNumber(rule.default_block_duration_minutes),
});

const normalizeRulesPayload = (rules: AlertRule[]) => ({
  rules: rules.map(normalizeRulePayload),
});

const isValidRuleValue = (value: unknown): boolean => {
  if (value === null || value === undefined || String(value).trim() === "") return false;
  const normalized = Number(value);
  return Number.isFinite(normalized) && normalized >= 1;
};

const hasInvalidRuleValues = (rule: AlertRule): boolean => {
  if (
    !rule.key ||
    !isValidRuleValue(rule.alert_threshold_value) ||
    !isValidRuleValue(rule.alert_interval_minutes)
  ) {
    return true;
  }

  if (!rule.action_type) return false;

  return (
    !isValidRuleValue(rule.action_threshold_value) ||
    !isValidRuleValue(rule.action_interval_minutes) ||
    !isValidRuleValue(rule.block_duration_minutes)
  );
};

const resetRuleToDefaults = (rule: AlertRule): AlertRule => {
  const nextRule = { ...rule };

  editableFields.forEach((field) => {
    nextRule[field] = toInputValue(rule[defaultFieldByEditableField[field]]);
  });

  return nextRule;
};

const isRuleOverridden = (rule: AlertRule): boolean =>
  editableFields.some(
    (field) =>
      toInputValue(rule[field]) !== toInputValue(rule[defaultFieldByEditableField[field]]),
  );

const mergeRuleLists = (baseRules: AlertRule[], updates: AlertRule[]): AlertRule[] => {
  const updatesByKey = new Map(
    updates.filter((rule) => rule.key).map((rule) => [rule.key, rule]),
  );
  const merged = baseRules.map((rule) => updatesByKey.get(rule.key) ?? rule);
  const existingKeys = new Set(baseRules.map((rule) => rule.key));

  updates.forEach((rule) => {
    if (rule.key && !existingKeys.has(rule.key)) merged.push(rule);
  });

  return cloneRules(merged);
};

const AlertRules = () => {
  const queryClient = useQueryClient();
  const [savedRules, setSavedRules] = useState<AlertRule[]>([]);
  const [draftRules, setDraftRules] = useState<AlertRule[]>([]);
  const [resetTarget, setResetTarget] = useState<ResetTarget | null>(null);

  const rulesQuery = useQuery({
    queryKey: ALERT_RULES_QUERY_KEY,
    queryFn: getAlertRules,
    select: (response) => cloneRules(getApiResult(response)),
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!rulesQuery.data) return;
    const nextRules = cloneRules(rulesQuery.data);
    setSavedRules(nextRules);
    setDraftRules(nextRules);
  }, [rulesQuery.data, rulesQuery.dataUpdatedAt]);

  const saveMutation = useMutation({
    mutationKey: ["saveAlertRules"],
    mutationFn: (rules: AlertRule[]) => saveAlertRules(normalizeRulesPayload(rules)),
    onSuccess: (response, rules) => {
      const returnedRules = cloneRules(getApiResult(response));
      const committedRules = mergeRuleLists(rules, returnedRules);
      setSavedRules(committedRules);
      setDraftRules(committedRules);
      void queryClient.invalidateQueries({
        queryKey: ALERT_RULES_QUERY_KEY,
        refetchType: "none",
      });
      showSuccessToast(getApiMessage(response, "Security rules updated"));
    },
    onError: (error) => {
      showErrorToast(getErrorMessage(error, "Unable to save security rules."));
    },
  });

  const resetMutation = useMutation({
    mutationKey: ["resetAlertRules"],
    mutationFn: async (request: ResetRequest) => {
      const payloadRules = request.rules.map(normalizeRulePayload);
      return request.scope === "rule"
        ? resetAlertRule(payloadRules[0])
        : resetAllAlertRules(payloadRules);
    },
    onSuccess: (response, request) => {
      const returnedRules = cloneRules(getApiResult(response));

      if (request.scope === "rule") {
        const returnedRule = returnedRules.find((rule) => rule.key === request.ruleKey);
        const committedRule = returnedRule ?? request.rules[0];
        setSavedRules((previous) => mergeRuleLists(previous, [committedRule]));
        setDraftRules((previous) => mergeRuleLists(previous, [committedRule]));
      } else {
        const committedRules = mergeRuleLists(request.rules, returnedRules);
        setSavedRules(committedRules);
        setDraftRules(committedRules);
      }

      void queryClient.invalidateQueries({
        queryKey: ALERT_RULES_QUERY_KEY,
        refetchType: "none",
      });
      showSuccessToast(
        getApiMessage(
          response,
          request.scope === "rule"
            ? "Security rule reset to its defaults"
            : "All security rules reset to their defaults",
        ),
      );
      setResetTarget(null);
    },
    onError: (error, request) => {
      showErrorToast(
        getErrorMessage(
          error,
          request.scope === "rule"
            ? "Unable to reset this security rule."
            : "Unable to reset security rules.",
        ),
      );
      setResetTarget(null);
    },
  });

  const updateRuleField = (ruleKey: string, field: EditableField, value: string) => {
    setDraftRules((previous) =>
      previous.map((rule) => (rule.key === ruleKey ? { ...rule, [field]: value } : rule)),
    );
  };

  const hasInvalidValues = useMemo(
    () => draftRules.some(hasInvalidRuleValues),
    [draftRules],
  );

  const hasChanges = useMemo(
    () =>
      JSON.stringify(normalizeRulesPayload(draftRules)) !==
      JSON.stringify(normalizeRulesPayload(savedRules)),
    [draftRules, savedRules],
  );

  const saveAllRules = () => {
    if (hasInvalidValues) {
      showErrorToast("Every required threshold and interval must be at least 1.");
      return;
    }
    saveMutation.mutate(cloneRules(draftRules));
  };

  const confirmReset = () => {
    if (!resetTarget || resetMutation.isPending) return;

    const rulesToReset =
      resetTarget.scope === "all"
        ? draftRules.map(resetRuleToDefaults)
        : draftRules
            .filter((rule) => rule.key === resetTarget.ruleKey)
            .map(resetRuleToDefaults);

    if (!rulesToReset.length || rulesToReset.some(hasInvalidRuleValues)) {
      showErrorToast("One or more server defaults are missing or invalid. Refresh and try again.");
      setResetTarget(null);
      return;
    }

    if (resetTarget.scope === "all") {
      resetMutation.mutate({ scope: "all", rules: rulesToReset });
    } else {
      resetMutation.mutate({
        scope: "rule",
        ruleKey: resetTarget.ruleKey,
        rules: [rulesToReset[0]],
      });
    }
  };

  const isWriting = saveMutation.isPending || resetMutation.isPending;
  const resettingRuleKey =
    resetMutation.variables?.scope === "rule" ? resetMutation.variables.ruleKey : null;
  const resetMessage =
    resetTarget?.scope === "rule"
      ? `Reset this rule to its server defaults and save it immediately?${
          hasChanges ? " Unsaved changes to this rule will be discarded." : ""
        }`
      : `Reset every security rule to its server defaults and save immediately?${
          hasChanges ? " All unsaved rule changes will be discarded." : ""
        }`;

  return (
    <section className="h-full w-full overflow-y-auto bg-white">
      <div className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
        <AlertTabs />

        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              <h2 className="!text-xl font-semibold text-secondary">Security Rules</h2>
            </div>
            <p className="mt-1 text-grey-700">
              Tune alert thresholds, automated actions, and temporary block durations.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={rulesQuery.isFetching || isWriting}
              onClick={() => void rulesQuery.refetch()}
              className="inline-flex items-center gap-2 rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${rulesQuery.isFetching ? "animate-spin" : ""}`} />
              {rulesQuery.isFetching ? "Refreshing..." : "Refresh"}
            </button>
            <button
              type="button"
              disabled={!draftRules.length || isWriting}
              onClick={() => setResetTarget({ scope: "all" })}
              className="rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {resetMutation.isPending && resetMutation.variables?.scope === "all"
                ? "Resetting..."
                : "Reset all"}
            </button>
            <button
              type="button"
              disabled={!hasChanges || hasInvalidValues || isWriting}
              onClick={saveAllRules}
              className="rounded-lg border border-primary bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saveMutation.isPending ? "Saving..." : "Save all"}
            </button>
          </div>
        </div>

        {rulesQuery.isError ? (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{getErrorMessage(rulesQuery.error, "Unable to load security rules right now.")}</span>
            </div>
            <button
              type="button"
              disabled={rulesQuery.isFetching}
              onClick={() => void rulesQuery.refetch()}
              className="rounded-lg border border-red-200 bg-white px-3 py-2 font-semibold text-red hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Try again
            </button>
          </div>
        ) : null}

        {rulesQuery.isLoading && draftRules.length === 0 ? (
          <div className="rounded-xl border border-[#e5ecf5] p-6 text-sm text-grey-700">
            Loading rule defaults...
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {draftRules.map((rule, ruleIndex) => {
              const hasAutomatedAction = Boolean(rule.action_type);
              const overridden = isRuleOverridden(rule);
              const ruleIsResetting =
                resetMutation.isPending && resettingRuleKey === rule.key;

              return (
                <article
                  key={displayText(rule.key, `rule-${ruleIndex}`)}
                  className="rounded-xl border border-[#e5ecf5] bg-white p-4 shadow-sm sm:p-5"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="!text-base font-semibold text-secondary">
                          {displayText(rule.title, "Untitled rule")}
                        </h3>
                        <span className="rounded-full border border-grey-400 bg-grey-100 px-2 py-1 text-xs font-semibold text-grey-800">
                          {displayText(rule.key)}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-1 text-xs font-semibold ${
                            hasAutomatedAction
                              ? "border-green-600 bg-green-500 text-green-900"
                              : "border-blue-200 bg-blue-50 text-blue-700"
                          }`}
                        >
                          {hasAutomatedAction ? "Alert + Action" : "Alert only"}
                        </span>
                        {overridden ? (
                          <span className="rounded-full border border-orange/30 bg-orange/10 px-2 py-1 text-xs font-semibold text-[#9a5a00]">
                            Overridden
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-grey-700">
                        {formatLabel(rule.group)} · {formatLabel(rule.scopeType)} ·{" "}
                        {displayText(rule.metricUnit, "count")}
                      </p>
                      <p className="mt-3 text-grey-800">{displayText(rule.description)}</p>
                    </div>
                    <button
                      type="button"
                      disabled={isWriting}
                      onClick={() => setResetTarget({ scope: "rule", ruleKey: rule.key })}
                      className="self-start rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {ruleIsResetting ? "Resetting..." : "Reset rule"}
                    </button>
                  </div>

                  <div
                    className={`mt-5 grid grid-cols-1 gap-3 md:grid-cols-2 ${
                      hasAutomatedAction ? "xl:grid-cols-5" : "xl:grid-cols-2"
                    }`}
                  >
                    <RuleValueField
                      title="Alert value"
                      value={toInputValue(rule.alert_threshold_value)}
                      defaultValue={rule.default_alert_threshold_value}
                      disabled={isWriting}
                      onChange={(value) =>
                        updateRuleField(rule.key, "alert_threshold_value", value)
                      }
                    />
                    <RuleValueField
                      title="Alert interval"
                      value={toInputValue(rule.alert_interval_minutes)}
                      defaultValue={rule.default_alert_interval_minutes}
                      suffix="min"
                      disabled={isWriting}
                      onChange={(value) =>
                        updateRuleField(rule.key, "alert_interval_minutes", value)
                      }
                    />

                    {hasAutomatedAction ? (
                      <>
                        <RuleValueField
                          title="Action value"
                          value={toInputValue(rule.action_threshold_value)}
                          defaultValue={rule.default_action_threshold_value}
                          disabled={isWriting}
                          onChange={(value) =>
                            updateRuleField(rule.key, "action_threshold_value", value)
                          }
                        />
                        <RuleValueField
                          title="Action interval"
                          value={toInputValue(rule.action_interval_minutes)}
                          defaultValue={rule.default_action_interval_minutes}
                          suffix="min"
                          disabled={isWriting}
                          onChange={(value) =>
                            updateRuleField(rule.key, "action_interval_minutes", value)
                          }
                        />
                        <RuleValueField
                          title="Block duration"
                          value={toInputValue(rule.block_duration_minutes)}
                          defaultValue={rule.default_block_duration_minutes}
                          suffix="min"
                          disabled={isWriting}
                          onChange={(value) =>
                            updateRuleField(rule.key, "block_duration_minutes", value)
                          }
                        />
                      </>
                    ) : (
                      <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 md:col-span-2 xl:col-span-3">
                        <div className="text-sm font-semibold text-blue-900">Alert-only rule</div>
                        <p className="mt-2 text-sm text-blue-800">
                          This rule raises an alert for operator review and does not trigger an
                          automated block.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-grey-700">
                    <span>Mode: {displayText(rule.mode)}</span>
                    <span>Action type: {displayText(rule.action_type, "Alert only")}</span>
                    <span>Notify user: {rule.notifyUser ? "Yes" : "No"}</span>
                    {rule.updatedAt ? (
                      <span>Last updated: {formatAlertDateTime(rule.updatedAt)}</span>
                    ) : null}
                  </div>
                </article>
              );
            })}

            {!draftRules.length && !rulesQuery.isLoading && !rulesQuery.isError ? (
              <div className="rounded-xl border border-[#e5ecf5] p-6 text-sm text-grey-700">
                No security rules are available.
              </div>
            ) : null}
          </div>
        )}
      </div>

      <ConfirmationAlert
        show={resetTarget !== null}
        onClose={() => {
          if (!resetMutation.isPending) setResetTarget(null);
        }}
        onConfirm={confirmReset}
        message={resetMessage}
        isLoading={resetMutation.isPending}
        btnText="Reset"
      />
    </section>
  );
};

interface RuleValueFieldProps {
  title: string;
  value: string;
  defaultValue: unknown;
  suffix?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

const RuleValueField = ({
  title,
  value,
  defaultValue,
  suffix,
  disabled,
  onChange,
}: RuleValueFieldProps) => {
  const invalid = !isValidRuleValue(value);

  return (
    <div className="rounded-lg border border-[#e5ecf5] bg-grey-100/60 p-4">
      <div className="text-sm font-semibold text-secondary">{title}</div>
      <div className="mt-3">
        <TextInput
          type="number"
          min={1}
          step={1}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          error={invalid ? "Enter a number of at least 1" : undefined}
          maxLengthToValidate={10}
        />
      </div>
      <div className="mt-3 text-xs text-grey-700">
        Default: {displayText(defaultValue)}{suffix ? ` ${suffix}` : ""}
      </div>
    </div>
  );
};

export default AlertRules;
