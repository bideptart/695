//@ts-nocheck
import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import FullPageLoader from "../FullPageLoader";
import CustomSelect from "../CustomSelect";
import { yupResolver } from "@hookform/resolvers/yup";
import { createCustomer, insertRate } from "../Customers/action";
import { contactValidationSchema } from "../Customers/schema";
import { showSuccessToast } from "../../Widgets/Toaster";
import { useLocation } from "react-router";
import { useDispatch } from "react-redux";
import { setCloseDrawer } from "../../services/redux/drawerSlice";
import { updateCallRateDetails } from "./action";
import ConfirmationAlert from "../../Widgets/ConfirmationDelete";
import { addCallRateSchema } from "./schema";
import { GetAllCountryJson } from "../DIDNumber/action";

const initialValues = {
  destination: null,
  serviceType: "",
  callType: "",
  rate: "",
  dialprefix: "",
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

const callTypeOptions = [
  {
    id: "1",
    label: "Mobile",
    value: "Mobile",
  },
  {
    id: "2",
    label: "Landline",
    value: "Landline",
  },
];

const serviceTypeOptions = [
  {
    label: "Call",
    value: "call",
  },
  {

    label: "SMS",
    value: "SMS",
  },
  {

    label: "DID",
    value: "DID",
  },
];
const AddCallRate = ({
  initialData = null,
  countryData = {},
  isEdit = false,
  service = null
}) => {
  const queryClient = useQueryClient();
  const [showLoader, setShowLoader] = useState(false);
  const dispatch = useDispatch();
  const {
    handleSubmit,
    watch,
    setValue,
    register,
    formState: { errors },
  } = useForm({
    defaultValues: initialValues,
    resolver: yupResolver(addCallRateSchema),
    mode: "all",
  });


  const location = useLocation();
  const locationData = location.state || {};
  const { data: countriesJson } = useQuery({
    queryKey: ['countries'],
    queryFn: () => GetAllCountryJson(),
  });



  const { mutate: mutateRate, isPending } = useMutation({
    mutationFn: insertRate,
    onSuccess: (data) => {
      setShowLoader(false);
      queryClient.invalidateQueries({ queryKey: ["destinationLists"] });
      showSuccessToast(data?.data?.message || "Call rate added successfully");
      dispatch(setCloseDrawer());
    },
    onError: () => {
      setShowLoader(false);
    },
  });



  useEffect(() => {
    if (!service) return; // Early return if service is falsy

    if (service === 'call') {
      setValue("serviceType", {
        label: "Call",
        value: "call"
      });
    } else {
      setValue("serviceType", {
        label: service,
        value: service
      });
    }
  }, [service]);
  useEffect(() => {
    setValue("destination", { label: initialData?.destination, value: initialData?.destination });
    if (initialData && isEdit) {
      setValue("rate", initialData?.rate);
      setValue("callType", { label: initialData?.type, value: initialData?.type });

      setValue("dialprefix", initialData?.dialprefix);

    }
  }, [initialData]);

  const onSubmit = async (data) => {
    const {
      destination,
      rate,
      serviceType,
      callType,
      dialprefix,
    } = data;
    try {
      const payload = {
        destination: destination?.label,
        rate,
        service: service,
        type: callType?.value || "",
        ratecard_uuid: locationData?.intialata?.uuid,
        dialprefix,
        ...(initialData?.uuid ? { uuid: initialData?.uuid } : {})
      };

      await mutateRate(payload);

    } catch (error) {
      console.error(error);
    } finally {
      setShowLoader(false);
    }
  };


  return (
    <div className="flex flex-col gap-3">
      {isPending && <FullPageLoader />}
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
                      <CustomSelect
                        options={serviceTypeOptions}
                        onChange={(value) => {
                          setValue("serviceType", value, { shouldValidate: true });
                        }}
                        value={watch("serviceType")}
                        isSearch={false}
                        label="Service Type"
                        placeholder="Select Service Type"
                        threshold={300}
                        error={errors?.serviceType?.message}
                        disabled={service ? true : false}
                      />
                      <CustomSelect
                        options={callTypeOptions}
                        onChange={(value) => {
                          setValue("callType", value, { shouldValidate: true });
                        }}
                        value={watch("callType")}
                        isSearch={false}
                        label="Call Type"
                        placeholder="Select Call Type"
                        threshold={300}
                        error={errors?.callType?.message}
                      />
                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                      <CustomSelect
                        options={(countriesJson?.result?.rows || []).map((country) => ({
                          label: country?.name,
                          value: country?.name,
                        }))}
                        onChange={(value) => {
                          setValue("destination", value, { shouldValidate: true });
                        }}
                        value={watch("destination")}
                        isSearch={true}
                        label="Destination"
                        placeholder="Select Destination"
                        threshold={300}
                        error={errors?.destination?.message}
                      />
                      <TextInput
                        placeholder="Enter Dialprefix"
                        label="Dialprefix"
                        mainClasses="w-full"
                        {...register("dialprefix")}
                        type="number"
                        maxLengthToValidate={5}
                        error={errors?.dialprefix?.message}
                      />

                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                      <TextInput
                        placeholder="Enter Rate"
                        label="Rate"
                        mainClasses="w-full"
                        {...register("rate")}
                        type="number"
                        error={errors?.rate?.message}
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
        />
        <CommonButton
          submitText={initialData?.uuid ? "Update" : "Save"}
          btnType="submit"
          border="border-grey-500/30"
          textColor="text-white"
          bgColor="bg-[#009FC9]"
          extraClasses="cursor-pointer"
          hoverBgColor="hover:bg-[#009FC9]/80"
          onClick={() => handleSubmit(onSubmit)()}
          disabled={isPending}
        />
      </div>
    </div>
  );
};

export default AddCallRate;
