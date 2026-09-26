//@ts-nocheck
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, ShieldAlert } from "lucide-react";
import { CommonTable, CustomSelect, Search, TextInput } from "@/components";
import { Dialog } from "@/Widgets";
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import {
  acknowledgeAlert,
  getAlertDetail,
  getAlerts,
  getAlertRules,
  releaseAlertBlock,
  resolveAlert,
} from "./action";
import AlertTabs from "./AlertTabs";
import type {
  AlertFilters,
  AlertRecord,
  AlertRule,
  AlertSummaryItem,
  NormalizedAlertsResponse,
} from "./types";
import {
  asArray,
  displayText,
  formatAlertDateTime,
  formatLabel,
  getApiMessage,
  getApiResult,
  getErrorMessage,
  isRecord,
  safeJsonStringify,
  toNonNegativeInteger,
} from "./utils";

const severityOptions = ["SEV-1", "SEV-3"].map(
  (value) => ({ label: value, value }),
);

const severitySummaryItems = [
  { severity: "SEV-1", label: "Block" },
  { severity: "SEV-3", label: "Alert" },
];

const statusOptions = [
  { label: "Open", value: "open" },
  { label: "Acknowledged", value: "acknowledged" },
  { label: "Resolved", value: "resolved" },
  { label: "Suppressed", value: "suppressed" },
];

const groupOptions = [
  { label: "Auth", value: "auth" },
  { label: "OTP", value: "otp" },
  { label: "Payment", value: "payment" },
  { label: "Messaging", value: "messaging" },
  { label: "Voice", value: "voice" },
  { label: "Admin Security", value: "admin_security" },
  { label: "Platform", value: "platform" },
];

const severityClasses: Record<string, string> = {
  "SEV-1": "border-red-200 bg-red-100 text-red",
  "SEV-2": "border-orange/30 bg-orange/10 text-orange",
  "SEV-3": "border-yellow/40 bg-yellow/10 text-[#8a6100]",
  "SEV-4": "border-blue-600 bg-blue-500 text-blue",
};

const statusClasses: Record<string, string> = {
  open: "border-red-200 bg-red-100 text-red",
  acknowledged: "border-yellow/40 bg-yellow/10 text-[#8a6100]",
  resolved: "border-green-600 bg-green-500 text-green-900",
  suppressed: "border-grey-400 bg-grey-100 text-grey-800",
};

const defaultFilters: AlertFilters = {
  severity: "",
  alert_group: "",
  status: "",
  company_uuid: "",
  user_uuid: "",
  date_from: "",
  date_to: "",
};

const badge = (value: unknown, type: "severity" | "status") => {
  const text = displayText(value, "Unknown");
  const className =
    type === "severity" ? severityClasses[text] : statusClasses[text.toLowerCase()];

  return (
    <span
      className={`inline-flex rounded-full border px-2 py-1 text-xs font-semibold ${
        className || "border-grey-400 bg-grey-100 text-grey-800"
      }`}
    >
      {type === "status" ? formatLabel(text) : text}
    </span>
  );
};

const selectedOption = (options: Array<{ label: string; value: string }>, value: string) =>
  options.find((option) => option.value === value) || null;

const Alerts = () => {
  const queryClient = useQueryClient();
  const tableRef = useRef(null);
  const [filters, setFilters] = useState<AlertFilters>(defaultFilters);
  const [search, setSearch] = useState("");
  const [listResult, setListResult] = useState<NormalizedAlertsResponse | null>(null);
  const [selectedAlertUuid, setSelectedAlertUuid] = useState("");

  const activeFilters = useMemo(
    () =>
      Object.entries(filters)
        .filter(([, value]) => value.trim())
        .map(([key, value]) => ({ key, value })),
    [filters],
  );

  const alertDetailQuery = useQuery({
    queryKey: ["alertDetail", selectedAlertUuid],
    queryFn: () => getAlertDetail(selectedAlertUuid),
    enabled: Boolean(selectedAlertUuid),
    select: (response) => getApiResult(response),
  });

  const alertRulesQuery = useQuery({
    queryKey: ["alertRules"],
    queryFn: getAlertRules,
    select: (response) => {
      const result = getApiResult(response);
      if (Array.isArray(result)) return result as AlertRule[];
      return isRecord(result) ? asArray<AlertRule>(result.rules) : [];
    },
    refetchOnWindowFocus: false,
  });

  const acknowledgeMutation = useMutation({
    mutationKey: ["acknowledgeAlert"],
    mutationFn: acknowledgeAlert,
    onSuccess: (response) => {
      showSuccessToast(getApiMessage(response, "Alert acknowledged"));
      queryClient.invalidateQueries({ queryKey: ["alertsList"] });
      queryClient.invalidateQueries({ queryKey: ["alertDetail", selectedAlertUuid] });
    },
    onError: (error) => {
      showErrorToast(getErrorMessage(error, "Unable to acknowledge this alert."));
    },
  });

  const resolveMutation = useMutation({
    mutationKey: ["resolveAlert"],
    mutationFn: resolveAlert,
    onSuccess: (response) => {
      showSuccessToast(getApiMessage(response, "Alert resolved"));
      queryClient.invalidateQueries({ queryKey: ["alertsList"] });
      queryClient.invalidateQueries({ queryKey: ["alertDetail", selectedAlertUuid] });
    },
    onError: (error) => {
      showErrorToast(getErrorMessage(error, "Unable to resolve this alert."));
    },
  });

  const releaseBlockMutation = useMutation({
    mutationKey: ["releaseAlertBlock"],
    mutationFn: releaseAlertBlock,
    onSuccess: (response) => {
      showSuccessToast(getApiMessage(response, "Alert block released"));
      queryClient.invalidateQueries({ queryKey: ["alertsList"] });
      queryClient.invalidateQueries({ queryKey: ["alertDetail", selectedAlertUuid] });
    },
    onError: (error) => {
      showErrorToast(getErrorMessage(error, "Unable to release this alert block."));
    },
  });

  const acknowledgeAndReleaseMutation = useMutation({
    mutationKey: ["acknowledgeAndReleaseAlertBlock"],
    mutationFn: async ({ uuid }: { uuid: string }) => {
      await releaseAlertBlock({ uuid });
      return acknowledgeAlert({ uuid });
    },
    onSuccess: (response) => {
      showSuccessToast(
        getApiMessage(response, "Alert acknowledged and active block released"),
      );
      queryClient.invalidateQueries({ queryKey: ["alertsList"] });
      queryClient.invalidateQueries({ queryKey: ["alertDetail", selectedAlertUuid] });
    },
    onError: (error) => {
      showErrorToast(
        getErrorMessage(error, "Unable to acknowledge and release this block."),
      );
    },
  });

  const detailResult = alertDetailQuery.data;
  const selectedAlert = isRecord(detailResult)
    ? ((isRecord(detailResult.alert) ? detailResult.alert : detailResult) as AlertRecord)
    : null;
  const selectedRule = asArray<AlertRule>(alertRulesQuery.data).find(
    (rule) => rule.key === selectedAlert?.alert_key,
  );
  const selectedRuleHasAction = Boolean(selectedRule?.action_type);
  const selectedAlertUuidValue = displayText(selectedAlert?.uuid, "");
  const hasActiveBlock = Boolean(selectedAlert?.active_block);
  const actionPending =
    acknowledgeMutation.isPending ||
    resolveMutation.isPending ||
    releaseBlockMutation.isPending ||
    acknowledgeAndReleaseMutation.isPending;

  const severitySummary = severitySummaryItems.map(({ severity, label }) => {
    const item = asArray<AlertSummaryItem>(listResult?.severitySummary).find(
      (entry) => entry?.severity === severity,
    );
    return { severity, label, count: toNonNegativeInteger(item?.count) };
  });
  const groupSummary = asArray<AlertSummaryItem>(listResult?.groupSummary);

  const updateFilter = (key: keyof AlertFilters, value: string) => {
    setFilters((previous) => ({ ...previous, [key]: value }));
  };

  const resetFilters = () => {
    setFilters(defaultFilters);
    setSearch("");
    tableRef.current?.resetPage?.();
  };

  const columns = [
    {
      accessor: "severity",
      header: "Severity",
      cell: (value: unknown) => badge(value, "severity"),
    },
    {
      accessor: "status",
      header: "Status",
      cell: (value: unknown) => badge(value, "status"),
    },
    {
      accessor: "alert_group",
      header: "Group",
      cell: (value: unknown) => formatLabel(value),
    },
    {
      accessor: "title",
      header: "Alert",
      cell: (_value: unknown, row: AlertRecord) => (
        <div className="min-w-64 max-w-96 whitespace-normal">
          <div className="font-medium text-secondary">{displayText(row?.title)}</div>
          <div className="mt-1 line-clamp-2 text-xs text-grey-700">
            {displayText(row?.summary)}
          </div>
        </div>
      ),
    },
    {
      accessor: "scope_type",
      header: "Scope",
      cell: (_value: unknown, row: AlertRecord) => (
        <div className="min-w-36">
          <div className="font-medium text-grey-900">{formatLabel(row?.scope_type)}</div>
          <div className="mt-1 max-w-52 whitespace-normal break-all text-xs text-grey-700">
            {displayText(row?.scope_value)}
          </div>
          {row?.scope_country ? (
            <div className="mt-1 max-w-52 whitespace-normal text-xs text-grey-700">
              {displayText(row.scope_country)}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      accessor: "company_uuid",
      header: "Company",
      cell: (_value: unknown, row: AlertRecord) => (
        <div className="min-w-36 max-w-56 whitespace-normal break-all">
          <div className="font-medium text-grey-900">
            {displayText(row?.company?.name || row?.company_uuid)}
          </div>
          {row?.company?.name && row?.company_uuid ? (
            <div className="mt-1 text-xs text-grey-700">{row.company_uuid}</div>
          ) : null}
        </div>
      ),
    },
    {
      accessor: "user_uuid",
      header: "User",
      cell: (_value: unknown, row: AlertRecord) => (
        <div className="min-w-36 max-w-56 whitespace-normal break-all">
          <div className="font-medium text-grey-900">
            {displayText(row?.user?.name || row?.user?.email || row?.user_uuid)}
          </div>
          {row?.user?.name && (row?.user?.email || row?.user_uuid) ? (
            <div className="mt-1 text-xs text-grey-700">
              {displayText(row?.user?.email || row?.user_uuid)}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      accessor: "last_seen_at",
      header: "Last Seen",
      cell: (value: unknown) => formatAlertDateTime(value),
    },
    {
      accessor: "action",
      header: "Action",
      cell: (row: AlertRecord) => (
        <button
          type="button"
          disabled={!displayText(row?.uuid, "")}
          onClick={() => setSelectedAlertUuid(displayText(row?.uuid, ""))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-grey-400 bg-white px-2.5 py-1.5 text-xs font-semibold text-grey-900 hover:border-primary hover:text-primary"
        >
          <Eye className="h-3.5 w-3.5" />
          Review
        </button>
      ),
    },
  ];

  return (
    <section className="h-full w-full overflow-y-auto bg-white">
      <div className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
        <AlertTabs />

        <div>
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-primary" />
            <h2 className="!text-xl font-semibold text-secondary">Security Alerts</h2>
          </div>
          <p className="mt-1 text-grey-700">
            Review alert events from authentication, payment, messaging, voice, and admin-sensitive flows.
          </p>
        </div>

        <div className="grid min-w-0 grid-cols-1 items-stretch gap-4 xl:grid-cols-[minmax(0,7fr)_minmax(240px,3fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {severitySummary.map((item) => (
                <div key={item.severity} className="rounded-xl border border-[#e5ecf5] bg-white p-4 shadow-sm">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-secondary">{item.label}</p>
                      <div className="mt-2">{badge(item.severity, "severity")}</div>
                    </div>
                    <strong className="text-2xl font-semibold text-secondary">{item.count}</strong>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-[#e5ecf5] bg-grey-100/60 p-4">
              <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <Search
                  label="Search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search alerts"
                  mainClasses="w-full sm:max-w-sm"
                />
                <button
                  type="button"
                  onClick={resetFilters}
                  className="self-start rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary sm:self-auto"
                >
                  Reset filters
                </button>
              </div>

              <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-2 xl:grid-cols-3">
                <CustomSelect
                  label="Severity"
                  value={selectedOption(severityOptions, filters.severity)}
                  onChange={(option) => updateFilter("severity", option?.value || "")}
                  options={severityOptions}
                  placeholder="All severities"
                  hideCloseIcon={false}
                />
                <CustomSelect
                  label="Group"
                  value={selectedOption(groupOptions, filters.alert_group)}
                  onChange={(option) => updateFilter("alert_group", option?.value || "")}
                  options={groupOptions}
                  placeholder="All groups"
                  isSearch
                  hideCloseIcon={false}
                />
                <CustomSelect
                  label="Status"
                  value={selectedOption(statusOptions, filters.status)}
                  onChange={(option) => updateFilter("status", option?.value || "")}
                  options={statusOptions}
                  placeholder="All statuses"
                  hideCloseIcon={false}
                />
                <TextInput
                  label="Company UUID"
                  value={filters.company_uuid}
                  onChange={(event) => updateFilter("company_uuid", event.target.value)}
                  placeholder="Company UUID"
                />
                <TextInput
                  label="User UUID"
                  value={filters.user_uuid}
                  onChange={(event) => updateFilter("user_uuid", event.target.value)}
                  placeholder="User UUID"
                />
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-grey-900">From date</span>
                  <input
                    type="date"
                    value={filters.date_from}
                    max={filters.date_to || undefined}
                    onChange={(event) => updateFilter("date_from", event.target.value)}
                    className="rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm text-grey-900 shadow-sm hover:border-primary focus:border-primary"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-grey-900">To date</span>
                  <input
                    type="date"
                    value={filters.date_to}
                    min={filters.date_from || undefined}
                    onChange={(event) => updateFilter("date_to", event.target.value)}
                    className="rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm text-grey-900 shadow-sm hover:border-primary focus:border-primary"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="min-h-0 xl:relative">
            <aside className="flex max-h-80 min-h-0 flex-col overflow-hidden rounded-xl border border-[#e5ecf5] bg-white p-4 shadow-sm xl:absolute xl:inset-0 xl:max-h-none">
              <h3 className="shrink-0 !text-base font-semibold text-secondary">Group Summary</h3>
              <div className="mt-3 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
                {groupSummary.length ? (
                  groupSummary.map((item, index) => (
                    <div
                      key={`${displayText(item?.alert_group, "group")}-${index}`}
                      className="flex items-center justify-between gap-3 border-b border-[#edf1f6] py-2 last:border-0"
                    >
                      <span className="text-sm font-medium text-grey-800">
                        {formatLabel(item?.alert_group)}
                      </span>
                      <strong className="text-sm font-semibold text-secondary">
                        {toNonNegativeInteger(item?.count)}
                      </strong>
                    </div>
                  ))
                ) : (
                  <p className="text-grey-700">No grouped alerts yet.</p>
                )}
              </div>
            </aside>
          </div>
        </div>

        <div className="min-w-0">
          <CommonTable
            ref={tableRef}
            queryKey="alertsList"
            queryFn={getAlerts}
            columns={columns}
            uniqueKey="uuid"
            search={search}
            filters={activeFilters}
            setTableDataResult={(response: unknown) => {
              if (isRecord(response)) {
                setListResult(response as unknown as NormalizedAlertsResponse);
              }
            }}
            emptyTablePlaceholder="No security alerts match the current filters."
            errorMessage="Unable to load security alerts right now."
            minTableHeight={380}
          />
        </div>
      </div>

      <Dialog
        show={Boolean(selectedAlertUuid)}
        title={displayText(selectedAlert?.title, "Alert detail")}
        onClose={() => setSelectedAlertUuid("")}
        hideCancel
        hideSubmit
        showCloseIcon
        mainClass="w-[92vw] max-h-[calc(100vh-2rem)] overflow-hidden"
      >
        <div className="min-w-0 pr-1">
          {alertDetailQuery.isLoading ? (
            <div className="p-6 text-center text-sm text-grey-700">Loading alert details...</div>
          ) : alertDetailQuery.isError ? (
            <div role="alert" className="rounded-lg border border-red-100 bg-red-50 p-4">
              <p className="text-sm text-red">
                {getErrorMessage(alertDetailQuery.error, "Unable to load this alert's details.")}
              </p>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedAlertUuid("")}
                  className="rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm font-semibold text-grey-900"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => alertDetailQuery.refetch()}
                  className="rounded-lg border border-primary bg-primary px-3 py-2 text-sm font-semibold text-white"
                >
                  Try again
                </button>
              </div>
            </div>
          ) : selectedAlert ? (
            <div className="flex max-h-[calc(100vh-13rem)] flex-col">
              {/* Own scroll area so the actions below stay visible. */}
              <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-2">
              {/* Headline: what happened, in one sentence, with its badges. */}
              <div className="rounded-xl border border-[#e5ecf5] bg-grey-200 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  {badge(selectedAlert.severity, "severity")}
                  {badge(selectedAlert.status, "status")}
                  <span
                    className={`inline-flex rounded-full border px-2 py-1 text-xs font-semibold ${
                      selectedRuleHasAction
                        ? "border-green-600 bg-green-500 text-green-900"
                        : "border-primary-700 bg-primary-600 text-primary-900"
                    }`}
                  >
                    {selectedRuleHasAction ? "Alert + automatic block" : "Alert only"}
                  </span>
                  <span className="ml-auto text-xs text-grey-700">
                    {formatLabel(selectedAlert.alert_group)}
                  </span>
                </div>
                <p className="mt-3 text-sm leading-6 text-secondary">
                  {displayText(selectedAlert.summary)}
                </p>
                <p className="mt-1 break-all font-mono text-[11px] text-grey-600">
                  {displayText(selectedAlert.alert_key)}
                </p>
              </div>

              {hasActiveBlock ? (
                <div className="flex flex-col gap-3 rounded-xl border border-red-100 bg-red-800 p-4 md:flex-row md:items-center md:justify-between">
                  <div>
                    <div className="text-sm font-semibold text-red">Blocked right now</div>
                    <p className="mt-1 text-xs text-red">
                      {formatLabel(selectedAlert.active_block?.scope_type || "scope")}{" "}
                      <span className="font-mono">{displayText(selectedAlert.active_block?.scope_value, "")}</span>{" "}
                      is blocked until {formatAlertDateTime(selectedAlert.active_block?.blocked_until)}.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={actionPending || !selectedAlertUuidValue}
                      onClick={() => releaseBlockMutation.mutate({ uuid: selectedAlertUuidValue })}
                      className="rounded-lg border border-red bg-white px-3 py-2 text-sm font-semibold text-red hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {releaseBlockMutation.isPending
                        ? "Releasing..."
                        : selectedAlert.active_block?.scope_type === "ip"
                          ? "Release IP block"
                          : "Release block"}
                    </button>
                    <button
                      type="button"
                      disabled={
                        actionPending ||
                        !selectedAlertUuidValue ||
                        displayText(selectedAlert.status, "").toLowerCase() === "resolved"
                      }
                      onClick={() => acknowledgeAndReleaseMutation.mutate({ uuid: selectedAlertUuidValue })}
                      className="rounded-lg border border-red bg-red px-3 py-2 text-sm font-semibold text-white hover:bg-red/90 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {acknowledgeAndReleaseMutation.isPending ? "Releasing..." : "Acknowledge & release"}
                    </button>
                  </div>
                </div>
              ) : null}

              {/* The numbers that tripped the rule. */}
              <MetricBar
                value={selectedAlert.metric_value}
                threshold={selectedAlert.threshold_value}
                unit={selectedAlert.metric_unit}
                windowLabel={selectedAlert.window_label}
              />

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <DetailSection title="Who and where">
                  <InfoRow label="User">
                    {displayText(selectedAlert.user?.name || selectedAlert.user?.email || selectedAlert.user_uuid)}
                    {selectedAlert.user?.email && selectedAlert.user?.name ? (
                      <span className="block text-xs text-grey-600">{selectedAlert.user.email}</span>
                    ) : null}
                  </InfoRow>
                  <InfoRow label="Company">{displayText(selectedAlert.company?.name || selectedAlert.company_uuid)}</InfoRow>
                  <InfoRow label={formatLabel(selectedAlert.scope_type) || "Scope"}>
                    <span className="font-mono">{displayText(selectedAlert.scope_value)}</span>
                    {selectedAlert.scope_country ? ` · ${displayText(selectedAlert.scope_country)}` : ""}
                  </InfoRow>
                  <IdRow label="User UUID" value={selectedAlert.user_uuid} />
                  <IdRow label="Company UUID" value={selectedAlert.company_uuid} />
                </DetailSection>

                <DetailSection title="What this rule does">
                  <InfoRow label="Alerts at">
                    {selectedRule
                      ? `${displayText(selectedRule.alert_threshold_value)} in ${displayText(selectedRule.alert_interval_minutes)} min`
                      : "---"}
                  </InfoRow>
                  <InfoRow label="Blocks at">
                    {selectedRuleHasAction
                      ? `${displayText(selectedRule?.action_threshold_value)} in ${displayText(selectedRule?.action_interval_minutes)} min`
                      : "Never"}
                  </InfoRow>
                  <InfoRow label="Block type">
                    {selectedRuleHasAction
                      ? `${formatLabel(selectedAlert.active_block?.action_type || selectedRule?.action_type)} · ${displayText(selectedRule?.block_duration_minutes)} min`
                      : "---"}
                  </InfoRow>
                  <InfoRow label="Notifies user">
                    {selectedRule ? (selectedRule.notifyUser ? "Yes" : "No") : "---"}
                  </InfoRow>
                  {!selectedRuleHasAction ? (
                    <p className="mt-1 rounded-lg bg-primary-600 p-2 text-xs text-primary-900">
                      Review only. This rule never blocks anyone automatically.
                    </p>
                  ) : null}
                </DetailSection>
              </div>

              <DetailSection title="Timeline">
                <ol className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <TimelineStep label="First seen" at={selectedAlert.first_seen_at} />
                  <TimelineStep label="Last seen" at={selectedAlert.last_seen_at} />
                  <TimelineStep label="Acknowledged" at={selectedAlert.acknowledged_at} />
                  <TimelineStep label="Resolved" at={selectedAlert.resolved_at} />
                </ol>
              </DetailSection>

              <details className="group rounded-xl border border-[#e5ecf5]">
                <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold text-secondary">
                  Evidence payload
                  <span className="ml-2 text-xs font-normal text-grey-600 group-open:hidden">show</span>
                </summary>
                <div className="px-4 pb-4">
                  <p className="mb-2 break-all text-xs text-grey-600">Dedupe key: {displayText(selectedAlert.dedupe_key)}</p>
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-grey-100 p-3 font-mono text-xs text-grey-900">
                    {safeJsonStringify(selectedAlert.payload)}
                  </pre>
                </div>
              </details>

              </div>

              <div className="mt-3 flex shrink-0 justify-end gap-2 border-t border-[#e5ecf5] bg-white pt-3">
                <button
                  type="button"
                  disabled={
                    actionPending ||
                    !selectedAlertUuidValue ||
                    ["acknowledged", "resolved"].includes(displayText(selectedAlert.status, "").toLowerCase())
                  }
                  onClick={() => acknowledgeMutation.mutate({ uuid: selectedAlertUuidValue })}
                  className="rounded-lg border border-grey-400 bg-white px-4 py-2 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {acknowledgeMutation.isPending ? "Acknowledging..." : "Acknowledge"}
                </button>
                <button
                  type="button"
                  disabled={
                    actionPending ||
                    !selectedAlertUuidValue ||
                    displayText(selectedAlert.status, "").toLowerCase() === "resolved"
                  }
                  onClick={() => resolveMutation.mutate({ uuid: selectedAlertUuidValue })}
                  className="rounded-lg border border-primary bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {resolveMutation.isPending ? "Resolving..." : "Resolve"}
                </button>
              </div>
            </div>
          ) : (
            <div className="p-6 text-center text-sm text-grey-700">Alert details are unavailable.</div>
          )}
        </div>
      </Dialog>
    </section>
  );
};

const DetailSection = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="rounded-xl border border-[#e5ecf5] p-4 text-grey-800">
    <h4 className="mb-3 !text-xs font-semibold uppercase tracking-wide text-grey-700">{title}</h4>
    <div className="flex flex-col gap-2 text-sm">{children}</div>
  </div>
);

const InfoRow = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-[110px_1fr] gap-2">
    <span className="text-grey-600">{label}</span>
    <span className="min-w-0 break-words font-medium text-secondary">{children}</span>
  </div>
);

// A long id, shortened, with a copy button.
const IdRow = ({ label, value }: { label: string; value: unknown }) => {
  const text = displayText(value, "");
  if (!text) return null;
  return (
    <div className="grid grid-cols-[110px_1fr] items-center gap-2">
      <span className="text-grey-600">{label}</span>
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate font-mono text-xs text-grey-800" title={text}>{text}</span>
        <button
          type="button"
          onClick={() => navigator.clipboard?.writeText(text).then(() => showSuccessToast(`${label} copied`))}
          className="shrink-0 rounded border border-grey-400 px-1.5 py-0.5 text-[11px] text-grey-800 hover:border-primary hover:text-primary"
        >
          Copy
        </button>
      </span>
    </div>
  );
};

const TimelineStep = ({ label, at }: { label: string; at: unknown }) => {
  const done = Boolean(at);
  return (
    <li className="flex gap-2">
      <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${done ? "bg-primary" : "border border-grey-400 bg-white"}`} />
      <span>
        <span className="block text-xs text-grey-600">{label}</span>
        <span className={`block text-sm ${done ? "font-medium text-secondary" : "text-grey-500"}`}>
          {done ? formatAlertDateTime(at) : "Not yet"}
        </span>
      </span>
    </li>
  );
};

// Value against threshold, with how far over it is.
const MetricBar = ({ value, threshold, unit, windowLabel }: { value: unknown; threshold: unknown; unit: unknown; windowLabel: unknown }) => {
  const v = Number(value);
  const t = Number(threshold);
  const measurable = Number.isFinite(v) && Number.isFinite(t) && t > 0;
  const ratio = measurable ? v / t : 0;
  const over = measurable ? Math.round((ratio - 1) * 100) : null;
  const unitText = displayText(unit, "");
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
      <div className="rounded-xl border border-[#e5ecf5] p-4">
        <div className="text-xs text-grey-600">Current value</div>
        <div className="mt-1 text-2xl font-semibold text-secondary tabular-nums">
          {displayText(value)} <span className="text-sm font-medium text-grey-700">{unitText}</span>
        </div>
      </div>
      <div className="rounded-xl border border-[#e5ecf5] p-4">
        <div className="text-xs text-grey-600">Threshold</div>
        <div className="mt-1 text-2xl font-semibold text-secondary tabular-nums">
          {displayText(threshold)} <span className="text-sm font-medium text-grey-700">{unitText}</span>
        </div>
        {measurable ? (
          <>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-grey-300">
              <div
                className={`h-full rounded-full ${ratio >= 1 ? "bg-red" : "bg-primary"}`}
                style={{ width: `${Math.min(100, Math.round(ratio * 100))}%` }}
              />
            </div>
            <div className={`mt-1 text-xs ${over > 0 ? "text-red" : "text-grey-700"}`}>
              {over > 0 ? `${over}% over` : `${Math.round(ratio * 100)}% of threshold`}
            </div>
          </>
        ) : null}
      </div>
      <div className="rounded-xl border border-[#e5ecf5] p-4">
        <div className="text-xs text-grey-600">Measured over</div>
        <div className="mt-1 text-2xl font-semibold text-secondary">{displayText(windowLabel)}</div>
      </div>
    </div>
  );
};

export default Alerts;
