import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BellRing,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Search, TextInput } from "@/components";
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import { getAlertRecipients, saveAlertRecipients } from "./action";
import AlertTabs from "./AlertTabs";
import type { AlertRecipient } from "./types";
import {
  getApiMessage,
  getApiResult,
  getErrorMessage,
  isRecord,
} from "./utils";

const ALERT_RECIPIENTS_QUERY_KEY = ["alertRecipients"] as const;

const createEmptyRecipient = (): AlertRecipient => ({
  uuid: `temp-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  name: "",
  email: "",
  phone: "",
});

const extractRecipients = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (isRecord(value) && Array.isArray(value.recipients)) return value.recipients;
  return [];
};

const hasRecipientCollection = (value: unknown): boolean =>
  Array.isArray(value) || (isRecord(value) && Array.isArray(value.recipients));

const cloneRecipients = (value: unknown): AlertRecipient[] =>
  extractRecipients(value)
    .filter(isRecord)
    .map((recipient) => ({
      uuid:
        typeof recipient.uuid === "string" && recipient.uuid.trim()
          ? recipient.uuid
          : createEmptyRecipient().uuid,
      name: typeof recipient.name === "string" ? recipient.name : "",
      email: typeof recipient.email === "string" ? recipient.email : "",
      phone: typeof recipient.phone === "string" ? recipient.phone : "",
    }));

const normalizeRecipientsPayload = (recipients: AlertRecipient[]) => ({
  recipients: recipients.map((recipient) => ({
    uuid: recipient.uuid.startsWith("temp-") ? null : recipient.uuid || null,
    name: recipient.name.trim(),
    email: recipient.email.trim(),
    phone: recipient.phone.trim(),
  })),
});

const isValidEmail = (value: string): boolean =>
  !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

const isInvalidRecipient = (recipient: AlertRecipient): boolean => {
  const name = recipient.name.trim();
  const email = recipient.email.trim();
  const phone = recipient.phone.trim();
  return !name || (!email && !phone) || !isValidEmail(email);
};

const AlertRecipients = () => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [savedRecipients, setSavedRecipients] = useState<AlertRecipient[]>([]);
  const [draftRecipients, setDraftRecipients] = useState<AlertRecipient[]>([]);

  const recipientsQuery = useQuery({
    queryKey: ALERT_RECIPIENTS_QUERY_KEY,
    queryFn: getAlertRecipients,
    select: (response) => cloneRecipients(getApiResult(response)),
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!recipientsQuery.data) return;
    const recipients = cloneRecipients(recipientsQuery.data);
    setSavedRecipients(recipients);
    setDraftRecipients(recipients);
  }, [recipientsQuery.data, recipientsQuery.dataUpdatedAt]);

  const saveMutation = useMutation({
    mutationKey: ["saveAlertRecipients"],
    mutationFn: (recipients: AlertRecipient[]) =>
      saveAlertRecipients(normalizeRecipientsPayload(recipients)),
    onSuccess: (response, submittedRecipients) => {
      const result = getApiResult(response);
      const committedRecipients = hasRecipientCollection(result)
        ? cloneRecipients(result)
        : cloneRecipients(submittedRecipients);

      setSavedRecipients(committedRecipients);
      setDraftRecipients(committedRecipients);
      void queryClient.invalidateQueries({
        queryKey: ALERT_RECIPIENTS_QUERY_KEY,
        refetchType: "none",
      });
      showSuccessToast(getApiMessage(response, "Alert recipients updated"));
    },
    onError: (error) => {
      showErrorToast(
        getErrorMessage(error, "Please review the recipient details and try again."),
      );
    },
  });

  const filteredRecipients = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return draftRecipients;

    return draftRecipients.filter((recipient) =>
      [recipient.name, recipient.email, recipient.phone].some((value) =>
        value.toLowerCase().includes(term),
      ),
    );
  }, [draftRecipients, search]);

  const summary = useMemo(
    () => ({
      total: draftRecipients.length,
      emailEnabled: draftRecipients.filter((recipient) => recipient.email.trim()).length,
      smsEnabled: draftRecipients.filter((recipient) => recipient.phone.trim()).length,
    }),
    [draftRecipients],
  );

  const hasChanges = useMemo(
    () =>
      JSON.stringify(normalizeRecipientsPayload(draftRecipients)) !==
      JSON.stringify(normalizeRecipientsPayload(savedRecipients)),
    [draftRecipients, savedRecipients],
  );
  const hasInvalidRecipients = useMemo(
    () => draftRecipients.some(isInvalidRecipient),
    [draftRecipients],
  );

  const updateRecipient = (
    uuid: string,
    field: "name" | "email" | "phone",
    value: string,
  ) => {
    setDraftRecipients((previous) =>
      previous.map((recipient) =>
        recipient.uuid === uuid ? { ...recipient, [field]: value } : recipient,
      ),
    );
  };

  const saveAll = () => {
    if (hasInvalidRecipients) {
      showErrorToast("Each recipient needs a name and at least one valid email or phone.");
      return;
    }
    saveMutation.mutate(cloneRecipients(draftRecipients));
  };

  return (
    <section className="h-full w-full overflow-y-auto bg-white">
      <div className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
        <AlertTabs />

        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              <h2 className="!text-xl font-semibold text-secondary">Alert Recipients</h2>
            </div>
            <p className="mt-1 text-grey-700">
              Manage security alert email recipients and SMS notifications for blocks.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={recipientsQuery.isFetching || saveMutation.isPending}
              onClick={() => void recipientsQuery.refetch()}
              className="inline-flex items-center gap-2 rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${recipientsQuery.isFetching ? "animate-spin" : ""}`}
              />
              {recipientsQuery.isFetching ? "Refreshing..." : "Refresh"}
            </button>
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => setDraftRecipients((previous) => [...previous, createEmptyRecipient()])}
              className="inline-flex items-center gap-2 rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Add recipient
            </button>
            <button
              type="button"
              disabled={!hasChanges || saveMutation.isPending}
              onClick={() => setDraftRecipients(cloneRecipients(savedRecipients))}
              className="rounded-lg border border-grey-400 bg-white px-3 py-2 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              Reset changes
            </button>
            <button
              type="button"
              disabled={!hasChanges || hasInvalidRecipients || saveMutation.isPending}
              onClick={saveAll}
              className="rounded-lg border border-primary bg-primary px-3 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saveMutation.isPending ? "Saving..." : "Save all"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <SummaryCard label="Total recipients" count={summary.total} />
          <SummaryCard label="Email enabled" count={summary.emailEnabled} icon={<Mail />} />
          <SummaryCard label="SMS enabled" count={summary.smsEnabled} icon={<Phone />} />
        </div>

        <div className="rounded-xl border border-[#e5ecf5] bg-grey-100/60 p-4">
          <Search
            label="Search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by name, email, or phone"
            mainClasses="w-full sm:max-w-md"
          />
        </div>

        {recipientsQuery.isError ? (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {getErrorMessage(
                  recipientsQuery.error,
                  "Unable to load alert recipients right now.",
                )}
              </span>
            </div>
            <button
              type="button"
              disabled={recipientsQuery.isFetching}
              onClick={() => void recipientsQuery.refetch()}
              className="rounded-lg border border-red-200 bg-white px-3 py-2 font-semibold text-red hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Try again
            </button>
          </div>
        ) : null}

        {recipientsQuery.isLoading && draftRecipients.length === 0 ? (
          <div className="rounded-xl border border-[#e5ecf5] p-6 text-sm text-grey-700">
            Loading alert recipients...
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {filteredRecipients.map((recipient) => {
              const name = recipient.name.trim();
              const email = recipient.email.trim();
              const phone = recipient.phone.trim();
              const invalid = isInvalidRecipient(recipient);

              return (
                <article
                  key={recipient.uuid}
                  className="rounded-xl border border-[#e5ecf5] bg-white p-4 shadow-sm sm:p-5"
                >
                  <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-base font-semibold text-secondary">
                        <BellRing className="h-4 w-4 text-primary" />
                        {name || "New recipient"}
                      </div>
                      <p className="mt-1 text-xs text-grey-700">
                        Email sends on alerts; SMS sends when an automated block is triggered.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={saveMutation.isPending}
                      onClick={() =>
                        setDraftRecipients((previous) =>
                          previous.filter((item) => item.uuid !== recipient.uuid),
                        )
                      }
                      className="inline-flex self-start items-center gap-2 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-semibold text-red hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                      Remove
                    </button>
                  </div>

                  <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-3">
                    <TextInput
                      label="Name"
                      value={recipient.name}
                      disabled={saveMutation.isPending}
                      onChange={(event) => updateRecipient(recipient.uuid, "name", event.target.value)}
                      error={!name && invalid ? "Recipient name is required" : undefined}
                      placeholder="Full name"
                    />
                    <TextInput
                      label="Email"
                      type="email"
                      value={recipient.email}
                      disabled={saveMutation.isPending}
                      onChange={(event) => updateRecipient(recipient.uuid, "email", event.target.value)}
                      error={email && !isValidEmail(email) ? "Enter a valid email address" : undefined}
                      placeholder="name@example.com"
                    />
                    <TextInput
                      label="Phone"
                      value={recipient.phone}
                      disabled={saveMutation.isPending}
                      onChange={(event) => updateRecipient(recipient.uuid, "phone", event.target.value)}
                      error={!email && !phone && invalid ? "Email or phone is required" : undefined}
                      placeholder="+15551234567"
                    />
                  </div>
                </article>
              );
            })}

            {!filteredRecipients.length && !recipientsQuery.isLoading ? (
              <div className="rounded-xl border border-[#e5ecf5] p-6 text-sm text-grey-700">
                {search.trim()
                  ? "No alert recipients match the current search."
                  : "No alert recipients are configured. Add one to get started."}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
};

const SummaryCard = ({
  label,
  count,
  icon,
}: {
  label: string;
  count: number;
  icon?: React.ReactNode;
}) => (
  <div className="rounded-xl border border-[#e5ecf5] bg-white p-4 shadow-sm">
    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-grey-700">
      {icon ? <span className="[&_svg]:h-4 [&_svg]:w-4 [&_svg]:text-primary">{icon}</span> : null}
      {label}
    </div>
    <div className="mt-2 text-2xl font-semibold text-secondary">{count}</div>
  </div>
);

export default AlertRecipients;
