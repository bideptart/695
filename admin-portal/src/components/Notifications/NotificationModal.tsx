//@ts-nocheck
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import ReactDatePicker from "react-datepicker";
import { BellRing, CalendarClock } from "lucide-react";
import { CustomSelect, TextInput } from "@/components";
import FormTextarea from "@/components/FormTextArea";
import { Dialog } from "@/Widgets";
import type {
  NotificationInput,
  NotificationRecord,
  NotificationRole,
  NotificationStatus,
} from "./types";

interface NotificationModalProps {
  show: boolean;
  initialData: NotificationRecord | null;
  isSaving: boolean;
  onClose: () => void;
  onSubmit: (payload: NotificationInput) => void;
}

interface NotificationFormValues {
  title: string;
  description: string;
  role: NotificationRole | "";
  version: string;
  status: NotificationStatus | "";
  publish_at: string;
}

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

const toDateTimeLocal = (value?: string) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
};

const findOption = (options, value) =>
  options.find((option) => option.value === value) || null;

const NotificationModal = ({
  show,
  initialData,
  isSaving,
  onClose,
  onSubmit,
}: NotificationModalProps) => {
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<NotificationFormValues>({
    mode: "onTouched",
    defaultValues: {
      title: "",
      description: "",
      role: "GLOBAL",
      version: "",
      status: "DRAFT",
      publish_at: "",
    },
  });

  useEffect(() => {
    if (!show) return;
    reset({
      title: initialData?.title || "",
      description: initialData?.description || "",
      role: initialData?.role || "GLOBAL",
      version: initialData?.version || "",
      status: initialData?.status || "DRAFT",
      publish_at: toDateTimeLocal(
        initialData?.publish_at || initialData?.published_at,
      ),
    });
  }, [initialData, reset, show]);

  const role = watch("role");
  const status = watch("status");
  const description = watch("description") || "";
  const publishAt = watch("publish_at");
  const selectedPublishDate = publishAt ? new Date(publishAt) : null;

  const submitForm = (values: NotificationFormValues) => {
    onSubmit({
      title: values.title.trim(),
      description: values.description.trim(),
      role: values.role as NotificationRole,
      version: values.version.trim(),
      status: values.status as NotificationStatus,
      ...(values.status === "PUBLISHED" && {
        publish_at: new Date(values.publish_at).toISOString(),
      }),
    });
  };

  return (
    <Dialog
      show={show}
      title={initialData ? "Edit Notification" : "Add Notification"}
      onClose={onClose}
      onSubmit={handleSubmit(submitForm)}
      onSubmitText={
        isSaving ? "Saving..." : initialData ? "Update Notification" : "Create Notification"
      }
      isSubmitDisabled={isSaving}
      showCloseIcon
      mainClass="w-[94vw] max-w-3xl"
    >
      <form
        noValidate
        onSubmit={handleSubmit(submitForm)}
        className="flex flex-col gap-5 py-1"
      >
        <div className="flex items-start gap-3 rounded-xl border border-blue-400 bg-grey-200 p-4">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-blue-500 text-primary">
            <BellRing className="h-4 w-4" />
          </span>
          <div>
            <p className="font-semibold text-secondary">
              {initialData ? "Update notification details" : "Create an admin notification"}
            </p>
            <small className="mt-1 block text-grey-700">
              Choose the audience and publication state. Published notifications also require a publish date.
            </small>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <TextInput
              label="Title *"
              placeholder="Enter notification title"
              error={errors.title?.message}
              maxLength={150}
              {...register("title", {
                required: "Title is required",
                validate: (value) =>
                  value.trim().length >= 3 || "Title must be at least 3 characters",
              })}
            />
          </div>

          <div className="md:col-span-2">
            <FormTextarea
              label="Description *"
              placeholder="Enter notification description"
              rows={5}
              fieldValue={description}
              error={errors.description?.message}
              extraClasses="px-3 py-2 text-sm leading-5 placeholder:text-grey-700"
              {...register("description", {
                required: "Description is required",
                validate: (value) =>
                  value.trim().length >= 3 ||
                  "Description must be at least 3 characters",
                maxLength: {
                  value: 1000,
                  message: "Description cannot exceed 1000 characters",
                },
              })}
            />
            <small className="mt-1 block text-right text-grey-600">
              {description.length}/1000
            </small>
          </div>

          <CustomSelect
            label="Audience *"
            placeholder="Select audience"
            options={roleOptions}
            value={findOption(roleOptions, role)}
            hideCloseIcon
            error={errors.role?.message}
            onChange={(option) =>
              setValue("role", option?.value || "", {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          />

          <CustomSelect
            label="Status *"
            placeholder="Select status"
            options={statusOptions}
            value={findOption(statusOptions, status)}
            hideCloseIcon
            error={errors.status?.message}
            onChange={(option) =>
              setValue("status", option?.value || "", {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          />

          <div className={status === "PUBLISHED" ? "" : "md:col-span-2"}>
            <TextInput
              label="Version *"
              placeholder="For example, 1.0.0"
              error={errors.version?.message}
              maxLength={30}
              {...register("version", {
                required: "Version is required",
                validate: (value) =>
                  Boolean(value.trim()) || "Version is required",
              })}
            />
          </div>

          <label
            className={`${
              status === "PUBLISHED" ? "flex" : "hidden"
            } flex-col gap-1.5`}
          >
            <span className="text-sm font-medium text-grey-900">Publish at *</span>
            <input
              type="hidden"
              {...register("publish_at", {
                validate: (value) => {
                  if (status !== "PUBLISHED") return true;
                  if (!value) return "Publish date and time are required";
                  return (
                    new Date(value).getTime() > Date.now() ||
                    "Publish date and time must be in the future"
                  );
                },
              })}
            />
            <div className="relative">
              <ReactDatePicker
                selected={
                  selectedPublishDate && !Number.isNaN(selectedPublishDate.getTime())
                    ? selectedPublishDate
                    : null
                }
                onChange={(date) =>
                  setValue(
                    "publish_at",
                    date ? toDateTimeLocal(date.toISOString()) : "",
                    { shouldDirty: true, shouldValidate: true },
                  )
                }
                placeholderText="Select publish date and time"
                dateFormat="dd-MM-yyyy HH:mm"
                minDate={new Date()}
                showTimeSelect
                timeFormat="HH:mm"
                timeIntervals={5}
                timeCaption="Time"
                showMonthDropdown
                showYearDropdown
                dropdownMode="select"
                wrapperClassName="w-full"
                className={`w-full rounded-lg border bg-white py-2 pl-3 pr-10 text-sm text-secondary shadow-sm placeholder:text-grey-700 hover:border-primary focus:border-primary focus:ring-0 ${
                  errors.publish_at ? "border-red-900" : "border-grey-400"
                }`}
                filterTime={(time) => {
                  if (!selectedPublishDate) return true;
                  const candidate = new Date(selectedPublishDate);
                  candidate.setHours(time.getHours(), time.getMinutes(), 0, 0);
                  return candidate.getTime() > Date.now();
                }}
              />
              <CalendarClock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-grey-700" />
            </div>
            {errors.publish_at?.message ? (
              <small className="text-red-900">{errors.publish_at.message}</small>
            ) : null}
          </label>
        </div>
      </form>
    </Dialog>
  );
};

export default NotificationModal;
