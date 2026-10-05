//@ts-nocheck
import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { yupResolver } from "@hookform/resolvers/yup";
import { CommonButton, FullPageLoader } from "../../components";
import { TextInput } from "../../components";
import { CustomSelect } from "../../components";
import { createCustomer } from "../Customers/action";
import { ratesList } from "../Rates/action";
import { insertCarrier, updateCarrier } from "./action";
import { showSuccessToast } from "../../Widgets/Toaster";
import { setCloseDrawer } from "../../services/redux/drawerSlice";
import { useDispatch } from "react-redux";
import { carrierSchema } from "./schema";

const initialValues = {
  provider_name: "",
  add_prefix: "",
  remove_prefix: "",
  inbound_ip_host: "",
  outbound_ip_host: "",
  allow_codecs: "",
  rate_card: null,
};

const options = [
  {
    id: "1",
    label: "Active",
    value: "active",
  },
  {
    id: "2",
    label: "In active",
    value: "in active",
  },
];
const UpsertCarrier = ({ initialData = null }) => {
  const queryClient = useQueryClient();
  const [showLoader, setShowLoader] = useState(false);
  const [search, setSearch] = useState("");
  const dispatch = useDispatch();
  const {
    handleSubmit,
    watch,
    setValue,
    register,
    formState: { errors },
  } = useForm({
    defaultValues: initialValues,
    resolver: yupResolver(carrierSchema),
    mode: "all",
  });
  const { data: carrierList, isPending: isCarrierListPending } = useQuery({
    queryKey: ["carrier-call-list"],
    queryFn: () => ratesList({ rate_type: "Buy" }),
    select: (data) => data?.data,
    // enabled: !!watch("rate_card"),
  });

  const selectedRateCard = carrierList?.length ? carrierList
    ?.filter((item) => item?.uuid === initialData?.ratecard_uuid)
    ?.map((item) => ({
      label: item?.name,
      value: item?.uuid,
    })) : null;

  const { mutate: mutateCarrier, isPending: isInsertPending } = useMutation({
    mutationFn: insertCarrier,
    onSuccess: (data) => {
      setShowLoader(false);
      showSuccessToast("Carrier created successfully");
      queryClient.invalidateQueries({ queryKey: ["getCarrier"] });
      dispatch(setCloseDrawer());
    },
    onError: () => {
      setShowLoader(false);
    },
  });
  const { mutate: mutateUpdateCarrier, isPending: isUpdatePending } =
    useMutation({
      mutationFn: updateCarrier,
      onSuccess: (data) => {
        setShowLoader(false);
        showSuccessToast("Carrier updated successfully");
        queryClient.invalidateQueries({ queryKey: ["getCarrier"] });
        dispatch(setCloseDrawer());
      },
      onError: () => {
        setShowLoader(false);
      },
    });

  useEffect(() => {
    if (initialData) {
      setValue("provider_name", initialData?.name);
      setValue("inbound_ip_host", initialData?.host_ip_inbound);
      setValue("add_prefix", initialData?.add_prefix);
      setValue("remove_prefix", initialData?.remove_prefix);
      setValue("allow_codecs", initialData?.allow_codecs);
      setValue("outbound_ip_host", initialData?.host_ip_outbound);
      setValue("rate_card", selectedRateCard?.[0]);
    }
  }, [initialData]);
  useEffect(() => {
    if (initialData) {
      setValue("rate_card", selectedRateCard?.[0]);
    }
  }, [carrierList, initialData])

  const onSubmit = async (data) => {
    const {
      provider_name,
      inbound_ip_host,
      add_prefix,
      remove_prefix,
      outbound_ip_host,
      allow_codecs,
      rate_card,
    } = data;
    try {
      const payload = {
        name: provider_name,
        host_ip_inbound: inbound_ip_host,
        add_prefix,
        remove_prefix,
        host_ip_outbound: outbound_ip_host,
        allow_codecs,
        type: "CALL",
        ratecard_uuid: rate_card?.value,
        ...(initialData?.uuid && { uuid: initialData?.uuid }),
      };
      if (initialData?.uuid) {
        await mutateUpdateCarrier(payload);
      } else if (!initialData?.uuid) {
        await mutateCarrier(payload);
      }
    } catch (error) {
      console.error(error);
    } finally {
      setShowLoader(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 ">
      {(isCarrierListPending || isInsertPending || isUpdatePending) && <FullPageLoader />}
      <div className={`flex flex-col gap-4`}>
        <div
          // className={`flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto`}
          className={`flex flex-col gap-4 h-[calc(100vh-7.5rem)] overflow-y-auto`}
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
                      <TextInput
                        label="Provider Name"
                        {...register("provider_name")}
                        mainClasses="w-full"
                        placeholder="American Samoa Mobile"
                        value={watch("provider_name")}
                        error={errors?.provider_name?.message}
                      />
                      <TextInput
                        placeholder="Enter Add Prefix"
                        label="Add Prefix"
                        mainClasses="w-full"
                        {...register("add_prefix")}
                        value={watch("add_prefix")}
                        error={errors?.add_prefix?.message}
                      />
                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                      <TextInput
                        placeholder="Enter Remove Prefix"
                        label="Remove Prefix"
                        mainClasses="w-full"
                        {...register("remove_prefix")}
                        value={watch("remove_prefix")}
                        error={errors?.remove_prefix?.message}
                      />

                      <TextInput
                        placeholder="Enter Inbound IP Host"
                        label="Inbound IP Host"
                        mainClasses="w-full"
                        {...register("inbound_ip_host")}
                        value={watch("inbound_ip_host")}
                        error={errors?.inbound_ip_host?.message}
                      />
                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                      <TextInput
                        placeholder="Enter Outbound IP Host"
                        label="Outbound IP Host"
                        mainClasses="w-full"
                        {...register("outbound_ip_host")}
                        value={watch("outbound_ip_host")}
                        error={errors?.outbound_ip_host?.message}
                      />
                      <TextInput
                        placeholder="Enter allow codecs"
                        label="Allow Codecs"
                        mainClasses="w-full"
                        {...register("allow_codecs")}
                        value={watch("allow_codecs")}
                        error={errors?.allow_codecs?.message}
                      />
                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                      <CustomSelect
                        options={carrierList?.result?.rows?.length ? carrierList?.result?.rows?.map((item) => ({
                          label: item?.name,
                          value: item?.uuid,
                        })) : []}
                        onChange={(value) => {
                          setValue("rate_card", value, {
                            shouldValidate: true,
                          });
                        }}
                        value={watch("rate_card")}
                        isSearch={true}
                        label="Rate Card"
                        placeholder="Select Rate Card"
                        threshold={300}
                        error={errors?.rate_card?.message}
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
          onClick={() => dispatch(setCloseDrawer())}
        // onClick={() =>
        //     setIsDialogOpen(false)
        // }
        />
        <CommonButton
          submitText={initialData?.uuid ? "Update" : "Save"}
          // submitText={"Save"}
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

export default UpsertCarrier;
