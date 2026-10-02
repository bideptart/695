//@ts-nocheck
import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  Search as SearchIcon,
} from "lucide-react";
import {
  CommonButton,
  CommonTable,
  CustomSelect,
  Search,
} from "@/components";
import { FormSelect } from "@/Widgets";
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import {
  createNotification,
  getNotificationMessage,
  getNotifications,
  updateNotification,
} from "./action";
import NotificationModal from "./NotificationModal";
import type {
  NotificationInput,
  NotificationRecord,
  NotificationRole,
  NotificationStatus,
} from "./types";

const roleOptions = [
  { label: "Global", value: "GLOBAL" },
  { label: "Admin", value: "ADMIN" },
  { label: "Sub-admin", value: "SUB-ADMIN" },
  { label: "Manager", value: "MANAGER" },
  { label: "Agent", value: "AGENT" },
];

const statusOptions = [
  { label: "Draft", value: "DRAFT" },
  { label: "Published", value: "PUBLISHED" },
];

const formatDateTime = (value?: string) => {
  if (!value) return "---";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "---";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

const getSelectedOption = (options, value) =>
  options.find((option) => option.value === value) || null;

const isNotificationEditLocked = (record?: NotificationRecord | null) => {
  if (record?.status !== "PUBLISHED") return false;

  const publishAt = record.publish_at || record.published_at;
  if (!publishAt) return false;

  const publishTime = new Date(publishAt).getTime();
  return Number.isFinite(publishTime) && publishTime <= Date.now();
};

const Notifications = () => {
  const queryClient = useQueryClient();
  const tableRef = useRef(null);
  const [search, setSearch] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [role, setRole] = useState<NotificationRole | "">("");
  const [status, setStatus] = useState<NotificationStatus | "">("");
  const [modal, setModal] = useState<{
    show: boolean;
    record: NotificationRecord | null;
  }>({ show: false, record: null });

  const filters = useMemo(
    () => [
      ...(status ? [{ key: "status", value: status }] : []),
      ...(role ? [{ key: "role", value: role }] : []),
    ],
    [role, status],
  );

  const saveMutation = useMutation({
    mutationKey: ["upsertNotification"],
    mutationFn: ({
      uuid,
      payload,
    }: {
      uuid?: string;
      payload: NotificationInput;
    }) =>
      uuid
        ? updateNotification({ uuid, ...payload })
        : createNotification(payload),
    onSuccess: (response, variables) => {
      showSuccessToast(
        getNotificationMessage(
          response,
          variables.uuid
            ? "Notification updated successfully"
            : "Notification created successfully",
        ),
      );
      queryClient.invalidateQueries({ queryKey: ["notificationsList"] });
      setModal({ show: false, record: null });
    },
    onError: (error) => {
      // HTTP failures are already surfaced by the shared API client. This covers
      // successful HTTP responses that carry an application-level failure.
      if (!error?.response) {
        showErrorToast(error?.message || "Unable to save this notification.");
      }
    },
  });

  const resetFilters = () => {
    setSearch("");
    setRole("");
    setStatus("");
  };

  const openCreateModal = () => setModal({ show: true, record: null });
  const openEditModal = (record: NotificationRecord) => {
    if (isNotificationEditLocked(record)) {
      showErrorToast("Published notifications can no longer be edited.");
      return;
    }
    setModal({ show: true, record });
  };

  const submitNotification = (payload: NotificationInput) => {
    if (modal.record && isNotificationEditLocked(modal.record)) {
      showErrorToast("This notification has already been published and can no longer be edited.");
      setModal({ show: false, record: null });
      queryClient.invalidateQueries({ queryKey: ["notificationsList"] });
      return;
    }

    saveMutation.mutate({ uuid: modal.record?.uuid, payload });
  };

  const columns = [
    {
      header: "Created On",
      accessor: "created_at",
      cell: (value) => formatDateTime(value),
    },
    {
      header: "Title",
      accessor: "title",
      cell: (value) => (
        <div className="max-w-64 truncate font-medium text-secondary" title={value || ""}>
          {value || "---"}
        </div>
      ),
    },
    {
      header: "Description",
      accessor: "description",
      cell: (value) => (
        <div className="max-w-96 truncate text-grey-700" title={value || ""}>
          {value || "---"}
        </div>
      ),
    },
    {
      header: "Audience",
      accessor: "role",
      cell: (value) => (
        <span className="inline-flex rounded-full border border-blue-600 bg-blue-500 px-2.5 py-1 text-xs font-semibold text-primary-900">
          {roleOptions.find((option) => option.value === value)?.label || value || "---"}
        </span>
      ),
    },
    {
      header: "Version",
      accessor: "version",
    },
    {
      header: "Publish At",
      accessor: "publish_at",
      cell: (value, record) => formatDateTime(value || record?.published_at),
    },
    {
      header: "Status",
      accessor: "status",
      cell: (value) => (
        <span
          className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${
            value === "PUBLISHED"
              ? "border-green-600 bg-green-500 text-green-900"
              : "border-orange/30 bg-orange/10 text-orange"
          }`}
        >
          {value === "PUBLISHED" ? "Published" : "Draft"}
        </span>
      ),
    },
    {
      header: "Action",
      accessor: "action",
      cell: (_, record) => {
        const editLocked = isNotificationEditLocked(record);

        return (
          <span className="flex justify-center">
            {editLocked ? (
              <span
                title="This notification has already been published and cannot be edited"
                aria-label="Editing locked because this notification has already been published"
                className="inline-flex rounded-md p-1.5 text-grey-600"
              >
                <LockKeyhole className="h-4 w-4" />
              </span>
            ) : (
              <FormSelect
                bgClasses="bg-transparent"
                extraClasses="border-0 shadow-none"
                btnMinWidth="min-w-1"
                padding="p-1"
                icon={<span className="text-xl leading-none text-grey-800">⋮</span>}
                options={[
                  {
                    id: 1,
                    name: "Edit",
                    value: "edit",
                    icon: <Pencil className="h-4 w-4" />,
                    cb: () => openEditModal(record),
                  },
                ]}
                isActionDropdown
                rowData={record}
              />
            )}
          </span>
        );
      },
    },
  ];

  return (
    <section className="flex w-full min-w-0 bg-white">
      <div className="container mx-auto flex max-w-full min-w-0 flex-col gap-3 py-3">
        <div className="flex min-w-0 flex-col px-3">
          <div className="flex flex-col gap-3 pb-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-500 text-primary">
                  <BellRing className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="!text-base font-semibold text-secondary">Notifications</h2>
                  <p className="text-xs text-grey-700">
                    Create and manage role-based platform announcements.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 sm:justify-end">
                <CommonButton
                  btnType="button"
                  bgColor="bg-white"
                  border="border-primary"
                  hoverBgColor="hover:bg-primary/90"
                  textColor="text-primary"
                  extraClasses="hover:text-white"
                  submitText="Search"
                  isIcon
                  Icon={<SearchIcon className="h-4 w-4" />}
                  onClick={() => setShowFilters((current) => !current)}
                />
                <CommonButton
                  btnType="button"
                  bgColor="bg-white"
                  border="border-primary"
                  hoverBgColor="hover:bg-primary/90"
                  textColor="text-primary"
                  extraClasses="hover:text-white"
                  submitText="Add Notification"
                  isIcon
                  Icon={<Plus className="h-4 w-4" />}
                  onClick={openCreateModal}
                />
                <CommonButton
                  aria-label="Refresh notifications"
                  title="Refresh notifications"
                  btnType="button"
                  bgColor="bg-white"
                  border="border-primary"
                  hoverBgColor="hover:bg-primary/90"
                  textColor="text-primary"
                  extraClasses="hover:text-white"
                  isIcon
                  Icon={<RefreshCw className="h-4 w-4" />}
                  onClick={() => tableRef.current?.refetchTable()}
                />
              </div>
            </div>

            {showFilters ? (
              <div className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-gray-50 p-2 md:flex-row md:items-end md:justify-end">
                <div className="w-full md:max-w-52">
                  <CustomSelect
                    label="Audience"
                    placeholder="All audiences"
                    options={roleOptions}
                    value={getSelectedOption(roleOptions, role)}
                    onChange={(option) => setRole(option?.value || "")}
                  />
                </div>
                <div className="w-full md:max-w-52">
                  <CustomSelect
                    label="Status"
                    placeholder="All statuses"
                    options={statusOptions}
                    value={getSelectedOption(statusOptions, status)}
                    onChange={(option) => setStatus(option?.value || "")}
                  />
                </div>
                <Search
                  label="Search"
                  placeholder="Search notifications"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  mainClasses="w-full md:max-w-72"
                />
                <CommonButton
                  submitText="Reset"
                  btnType="button"
                  bgColor="bg-white"
                  border="border-primary"
                  hoverBgColor="hover:bg-primary/90"
                  textColor="text-primary"
                  extraClasses="hover:text-white"
                  onClick={resetFilters}
                />
              </div>
            ) : null}
          </div>

          <CommonTable
            ref={tableRef}
            queryKey="notificationsList"
            queryFn={getNotifications}
            columns={columns}
            uniqueKey="uuid"
            search={search}
            filters={filters}
            emptyTablePlaceholder="No notifications match the current filters."
            errorMessage="Unable to load notifications right now."
            minTableHeight={380}
          />
        </div>
      </div>

      <NotificationModal
        show={modal.show}
        initialData={modal.record}
        isSaving={saveMutation.isPending}
        onClose={() => {
          if (!saveMutation.isPending) setModal({ show: false, record: null });
        }}
        onSubmit={submitNotification}
      />
    </section>
  );
};

export default Notifications;
