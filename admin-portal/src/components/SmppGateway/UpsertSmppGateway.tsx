//@ts-nocheck
import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { yupResolver } from "@hookform/resolvers/yup";
import { CommonButton, FullPageLoader, TextInput, CustomSelect } from "../../components";
import SwitchButton from "../../Widgets/SwitchButton";
import { insertSmppGateway, updateSmppGateway, testSmppGatewayConnection } from "./action";
import { showErrorToast, showSuccessToast } from "../../Widgets/Toaster";
import { setCloseDrawer } from "../../services/redux/drawerSlice";
import { useDispatch } from "react-redux";
import { smppGatewaySchema } from "./schema";
import { BIND_TYPE_OPTIONS } from "./constant";

const initialValues = {
  name: "",
  host: "",
  port: "2775",
  system_id: "",
  password: "",
  system_type: "",
  bind_type: BIND_TYPE_OPTIONS[0],
  enabled: true,
  weight: "1",
  traffic_percentage: "",
  window_size: "",
};

// `initialData` is the row's own `as_admin_json` shape (inbox-api) as
// relayed through default-api unchanged -- `password` is never present
// on it (only `password_set`, see that method's own header comment), so
// editing always starts from a blank password field.
const UpsertSmppGateway = ({ initialData = null }) => {
  const queryClient = useQueryClient();
  const dispatch = useDispatch();
  const [showLoader, setShowLoader] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const isEdit = !!initialData?.id;

  const {
    handleSubmit,
    watch,
    setValue,
    register,
    formState: { errors },
  } = useForm({
    defaultValues: initialValues,
    resolver: yupResolver(smppGatewaySchema(isEdit)),
    mode: "all",
  });

  const { mutate: mutateInsert, isPending: isInsertPending } = useMutation({
    mutationFn: insertSmppGateway,
    onSuccess: () => {
      showSuccessToast("SMPP gateway created successfully");
      queryClient.invalidateQueries({ queryKey: ["getSmppGateways"] });
      dispatch(setCloseDrawer());
    },
  });

  const { mutate: mutateUpdate, isPending: isUpdatePending } = useMutation({
    mutationFn: updateSmppGateway,
    onSuccess: () => {
      showSuccessToast("SMPP gateway updated successfully");
      queryClient.invalidateQueries({ queryKey: ["getSmppGateways"] });
      dispatch(setCloseDrawer());
    },
  });

  const { mutate: mutateTest, isPending: isTestPending } = useMutation({
    mutationFn: testSmppGatewayConnection,
    onSuccess: (data) => {
      const result = data?.data?.result ?? data?.result ?? data;
      setTestResult(result);
      if (result?.ok) {
        showSuccessToast(`Bind succeeded (${result?.latencyMs ?? "?"}ms)`);
      } else {
        showErrorToast(result?.error || "Bind failed");
      }
    },
    onError: () => setTestResult(null),
  });

  useEffect(() => {
    if (initialData) {
      setValue("name", initialData?.name || "");
      setValue("host", initialData?.host || "");
      setValue("port", String(initialData?.port ?? "2775"));
      setValue("system_id", initialData?.system_id || "");
      setValue("system_type", initialData?.system_type || "");
      setValue(
        "bind_type",
        BIND_TYPE_OPTIONS.find((opt) => opt.value === initialData?.bind_type) || BIND_TYPE_OPTIONS[0]
      );
      setValue("enabled", initialData?.enabled ?? true);
      setValue("weight", initialData?.weight != null ? String(initialData.weight) : "");
      setValue(
        "traffic_percentage",
        initialData?.traffic_percentage != null ? String(initialData.traffic_percentage) : ""
      );
      setValue("window_size", initialData?.window_size != null ? String(initialData.window_size) : "");
    }
  }, [initialData]);

  const buildCredentials = (data) => ({
    host: data.host,
    port: Number(data.port),
    system_id: data.system_id,
    ...(data.password ? { password: data.password } : {}),
    system_type: data.system_type,
    bind_type: data.bind_type?.value,
  });

  const handleTest = () => {
    setTestResult(null);
    mutateTest(buildCredentials(watch()));
  };

  const onSubmit = async (data) => {
    const payload = {
      name: data.name,
      ...buildCredentials(data),
      enabled: !!data.enabled,
      weight: data.weight === "" ? null : Number(data.weight),
      traffic_percentage: data.traffic_percentage === "" ? null : Number(data.traffic_percentage),
      window_size: data.window_size === "" ? null : Number(data.window_size),
    };

    if (isEdit) {
      mutateUpdate({ id: initialData.id, ...payload });
    } else {
      mutateInsert(payload);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {(isInsertPending || isUpdatePending) && <FullPageLoader />}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-4 h-[calc(100vh-7.5rem)] overflow-y-auto">
          <form
            onSubmit={handleSubmit(onSubmit)}
            className="flex flex-col justify-center items-center px-4"
          >
            <div className="flex flex-col w-full gap-8">
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-6">
                  <div className="flex flex-col gap-5">
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                      <TextInput
                        label="Name"
                        {...register("name")}
                        mainClasses="w-full"
                        placeholder="Enter gateway name"
                        value={watch("name")}
                        error={errors?.name?.message}
                      />
                      <TextInput
                        label="Host"
                        {...register("host")}
                        mainClasses="w-full"
                        placeholder="smpp.provider.com"
                        value={watch("host")}
                        error={errors?.host?.message}
                      />
                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                      <TextInput
                        label="Port"
                        {...register("port")}
                        mainClasses="w-full"
                        placeholder="2775"
                        value={watch("port")}
                        error={errors?.port?.message}
                      />
                      <TextInput
                        label="System ID"
                        {...register("system_id")}
                        mainClasses="w-full"
                        placeholder="Enter system_id"
                        value={watch("system_id")}
                        error={errors?.system_id?.message}
                      />
                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                      <TextInput
                        label={isEdit ? "Password (leave blank to keep current)" : "Password"}
                        type="password"
                        {...register("password")}
                        mainClasses="w-full"
                        placeholder={isEdit ? "••••••••" : "Enter password"}
                        value={watch("password")}
                        error={errors?.password?.message}
                      />
                      <TextInput
                        label="System Type"
                        {...register("system_type")}
                        mainClasses="w-full"
                        placeholder="Optional"
                        value={watch("system_type")}
                        error={errors?.system_type?.message}
                      />
                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                      <CustomSelect
                        options={BIND_TYPE_OPTIONS}
                        onChange={(value) => setValue("bind_type", value, { shouldValidate: true })}
                        value={watch("bind_type")}
                        isSearch={false}
                        label="Bind Type"
                        placeholder="Select bind type"
                        threshold={300}
                        error={errors?.bind_type?.message}
                      />
                      <div className="w-full flex flex-col gap-1">
                        <p className="text-sm font-medium text-grey-900">Enabled</p>
                        <SwitchButton
                          checked={watch("enabled")}
                          onChange={(e) => setValue("enabled", e.target.checked)}
                        />
                      </div>
                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                      <TextInput
                        label="Weight"
                        {...register("weight")}
                        mainClasses="w-full"
                        placeholder="1"
                        value={watch("weight")}
                        error={errors?.weight?.message}
                      />
                      <TextInput
                        label="Traffic %"
                        {...register("traffic_percentage")}
                        mainClasses="w-full"
                        placeholder="Optional"
                        value={watch("traffic_percentage")}
                        error={errors?.traffic_percentage?.message}
                      />
                      <TextInput
                        label="Window Size"
                        {...register("window_size")}
                        mainClasses="w-full"
                        placeholder="Optional"
                        value={watch("window_size")}
                        error={errors?.window_size?.message}
                      />
                    </div>
                    <div className="flex flex-col gap-2">
                      <CommonButton
                        submitText={isTestPending ? "Testing..." : "Test Connection"}
                        btnType="button"
                        bgColor="bg-white"
                        border="border-[#009FC9]"
                        textColor="text-[#009FC9]"
                        extraClasses="hover:text-white w-fit"
                        hoverBgColor="hover:bg-[#009FC9]/90"
                        onClick={handleTest}
                        disabled={isTestPending}
                      />
                      {testResult && (
                        <p className={`text-sm ${testResult.ok ? "text-green-600" : "text-red-600"}`}>
                          {testResult.ok
                            ? `Bind succeeded (${testResult.latencyMs ?? "?"}ms)`
                            : `Bind failed: ${testResult.error}`}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </form>
        </div>
      </div>
      <div className="flex justify-end gap-2 px-4">
        <CommonButton
          submitText={"Cancel"}
          btnType="button"
          bgColor="bg-white"
          textColor="text-primary"
          extraClasses="cursor-pointer"
          hoverBgColor="hover:text-[#009FC9]/80"
          onClick={() => dispatch(setCloseDrawer())}
        />
        <CommonButton
          submitText={isEdit ? "Update" : "Save"}
          btnType="submit"
          border="border-grey-500/30"
          textColor="text-white"
          bgColor="bg-[#009FC9]"
          extraClasses="cursor-pointer"
          hoverBgColor="hover:bg-[#009FC9]/80"
          onClick={() => handleSubmit(onSubmit)()}
          disabled={false}
        />
      </div>
    </div>
  );
};

export default UpsertSmppGateway;
