//@ts-nocheck
import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import FullPageLoader from "../FullPageLoader";
import CustomSelect from "../CustomSelect";
import { yupResolver } from "@hookform/resolvers/yup";
import { createCustomer } from "../Customers/action";
import { contactValidationSchema } from "../Customers/schema";
import { showSuccessToast } from "../../Widgets/Toaster";
import { editDIDRate, insertDIDRate } from "./action";
import { options, typeOptions } from "./constant";
import { addDIDSchema } from "./schema";

const initialValues = {
  billable: null,
  rate: "",
  type: null,
  call_rate: "",
  progressiveblock: "",
  billingblock: "",
  dialprefix: "",
};

const AddDIDRate = ({
  setIsDialogOpen = () => {},
  initialData = null,
  setInitialData = () => {},
  uuid = "",
}) => {
  const queryClient = useQueryClient();
  const [showLoader, setShowLoader] = useState(false);
  const initialDataValues = initialData;
  const {
    handleSubmit,
    watch,
    setValue,
    register,
    reset,
    formState: { errors },
  } = useForm({
    defaultValues: initialValues,
    resolver: yupResolver(addDIDSchema),
    mode: "all",
  });

  const { mutate: mutateRate, isPending: isDIDRatePending } = useMutation({
    mutationFn: insertDIDRate,
    onSuccess: () => {
      reset();
      setIsDialogOpen(false);
      queryClient.invalidateQueries({ queryKey: ["getDIDRateDetailsList"] });
      showSuccessToast("DID rate added successfully");
    },
  });
  const { mutate: mutateEditDIDRate, isPending: isEditDIDRatePending } =
    useMutation({
      mutationFn: editDIDRate,
      onSuccess: () => {
        setIsDialogOpen(false);
        reset();
        queryClient.invalidateQueries({ queryKey: ["getDIDRateDetailsList"] });
        showSuccessToast("DID rate updated successfully");
      },
    });

  useEffect(() => {
    if (initialData?.ratecard_uuid) {
      const billableObjectValue = options.find((item) =>
        item.label.includes(initialData?.is_billable)
      );
      const rateObjectValues = typeOptions.find((item) =>
        item.label.includes(initialData?.type)
      );
      setValue("billable", {
        label: billableObjectValue?.label,
        value: billableObjectValue?.value,
      });
      setValue("rate", initialData?.rate);
      setValue("type", {
        label: rateObjectValues?.label,
        value: rateObjectValues?.value,
      });
      setValue("call_rate", initialData?.call_rate);
      setValue("progressiveblock", initialData?.progressiveblock);
      setValue("billingblock", initialData?.billingblock);
      setValue("dialprefix", initialData?.dialprefix);
    }
  }, [initialData]);

  const onSubmit = async (data) => {
    const {
      billable,
      rate,
      type,
      call_rate,
      progressiveblock,
      billingblock,
      dialprefix,
    } = data;
    try {
      const payload = {
        is_billable: billable?.value === "yes" ? "Y" : "N",
        rate,
        type: type?.value.slice(0, 1).toUpperCase(),
        call_rate,
        progressiveblock,
        billingblock,
        dialprefix,
        ratecard_uuid: uuid || null,
        service: "did",
      };

      if (initialData?.ratecard_uuid) {
        const { ratecard_uuid, service, ...restData } = payload;
        await mutateEditDIDRate({
          ...restData,
          id: initialData?.id,
          request_type: "did",
        });
      } else if (!initialData.ratecard_uuid) {
        await mutateRate(payload);
      }
    } catch (error) {
      console.error(error);
    }
  };

  return (
    <div className="flex flex-col gap-3 pt-4">
      {(isDIDRatePending || isEditDIDRatePending) && <FullPageLoader />}
      <div className={`flex flex-col gap-4`}>
        <div
          className={`flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto`}
        >
          <form
            onSubmit={handleSubmit(onSubmit)}
            className="flex flex-col justify-center items-center px-4"
          >
            <div className="flex flex-col w-full gap-8">
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-6">
                  <div className="flex flex-col gap-5">
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                      <CustomSelect
                        options={options}
                        onChange={(value) => {
                          setValue("billable", value, { shouldValidate: true });
                        }}
                        value={watch("billable")}
                        isSearch={true}
                        label="Billable"
                        placeholder="Select Billable"
                        threshold={300}
                        error={errors?.billable?.message}
                      />
                      <TextInput
                        placeholder="Enter Rate"
                        label="DID Rate (Monthly)"
                        {...register("rate")}
                        mainClasses="w-full"
                        type="number"
                        error={errors?.rate?.message}
                      />
                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                      <CustomSelect
                        options={typeOptions.map(({ label, value }) => ({
                          label,
                          value,
                        }))}
                        onChange={(value) => {
                          setValue("type", value, { shouldValidate: true });
                        }}
                        value={watch("type")}
                        isSearch={true}
                        label="DID Type"
                        placeholder="Select Type"
                        threshold={300}
                        error={errors?.type?.message}
                      />
                      <TextInput
                        placeholder="Enter Call Rate"
                        label="Call Rate"
                        mainClasses="w-full"
                        {...register("call_rate")}
                        type="number"
                        error={errors?.call_rate?.message}
                      />
                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                      <TextInput
                        placeholder="Enter Progressive Block"
                        label="Progressive Block"
                        mainClasses="w-full"
                        {...register("progressiveblock")}
                        type="number"
                        error={errors?.progressiveblock?.message}
                      />
                      <TextInput
                        placeholder="Enter Billing Block"
                        label="Billing Block"
                        mainClasses="w-full"
                        type="number"
                        {...register("billingblock")}
                        error={errors?.billingblock?.message}
                      />
                    </div>
                    <div className="flex">
                      <TextInput
                        placeholder="Enter Dialprefix"
                        label="Dialprefix"
                        mainClasses="w-full"
                        type="number"
                        {...register("dialprefix")}
                        // mainClasses="w-1/2"
                        error={errors?.dialprefix?.message}
                      />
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
          onClick={() => {
            reset();
            setIsDialogOpen(false);
            // setInitialData({});
          }}
        />
        <CommonButton
          //   submitText={initialData?.uuid ? "Update" :"Save"}
          submitText={"Save"}
          btnType="submit"
          border="border-grey-500/30"
          textColor="text-white"
          bgColor="bg-[#009FC9]"
          extraClasses="cursor-pointer"
          hoverBgColor="hover:bg-[#009FC9]/80"
          onClick={() => {
            handleSubmit(onSubmit)();
            reset();
          }}
          disabled={false}
        />
      </div>
    </div>
  );
};

export default AddDIDRate;
