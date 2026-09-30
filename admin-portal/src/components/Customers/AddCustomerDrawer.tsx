//@ts-nocheck
import { useState, FC, useEffect } from "react";
import { useForm } from "react-hook-form";
import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDispatch } from "react-redux";
import { setCloseDrawer } from "../../services/redux/drawerSlice";
import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import FullPageLoader from "../FullPageLoader";
import CustomSelect from "../CustomSelect";
import { countryList, PlanList } from "../Plans/action";
import PhoneNumberInput from "../../Widgets/PhoneInput";
import { contactValidationSchema } from "./schema";
import { createCustomer, customerUpdate, upsertCustomer } from "./action";
import { showSuccessToast } from "../../Widgets/Toaster";

const initialValues = {
  first_name: "",
  last_name: "",
  phone: "",
  email: "",
  company_name: "",
  company_address: "",
  company_country: null,
  company_state: "",
  company_city: "",
  company_postal_code: "",
  plan_name: null,
  plan_duration: null,
};
const options = [
  {
    id: "1",
    label: "Monthly",
    value: "monthly",
  },
  {
    id: "2",
    label: "Yearly",
    value: "yearly",
  },
];

const AddCustomer = ({ initialData = null }) => {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const [showLoader, setShowLoader] = useState(false);
  const {
    handleSubmit,
    watch,
    setValue,
    register,
    formState: { errors },
  } = useForm({
    defaultValues: initialValues,
    resolver: yupResolver(contactValidationSchema),
    mode: "all",
  });

  const watchedCountry = watch("company_country");
  const watchedPhone = watch("phone");

  const { data: dataPlanList } = useQuery({
    queryKey: ["planList"],
    queryFn: PlanList,
    select: (data) => data?.data || [],
  });

  const { data: dataCountryList } = useQuery({
    queryKey: ["countryList"],
    queryFn: countryList,
    select: (data) => data || [],
    // enabled: !!watchedCountry,
  });

  const { mutate: mutateUpsertCustomer, isPending: isCustomerPending } =
    useMutation({
      mutationFn: upsertCustomer,
      onSuccess: (data) => {
        dispatch(setCloseDrawer());
        setShowLoader(false);
        if (initialData?.uuid) {
          showSuccessToast("Customer Updated Successfully");
        }
        showSuccessToast("Customer created successfully");
        queryClient.invalidateQueries({
          queryKey: ["CustomersList"],
          exact: false,
        });
      },
      onError: () => {
        setShowLoader(false);
      },
    });

  useEffect(() => {
    if (initialData) {
      setValue("first_name", initialData?.first_name);
      setValue("last_name", initialData?.last_name);
      setValue("email", initialData?.email);
      setValue("phone", initialData?.phone);
      setValue("company_name", initialData?.company?.name);
      setValue("company_address", initialData?.company?.address);
      setValue("company_country", {
        label: initialData?.company?.country,
        value: initialData?.company?.country,
      });
      setValue("company_state", initialData?.company?.state);
      setValue("company_city", initialData?.company?.city);
      setValue("company_postal_code", initialData?.company?.postal_code);
      const userPlan = dataPlanList?.find(
        (item) => item?.uuid === initialData?.company?.plan?.uuid
      );
      setValue("plan_name", {
        label: userPlan?.plan_name,
        value: userPlan?.uuid,
      });
    }
  }, [initialData]);

  const onSubmit = async (data) => {
    const {
      first_name,
      last_name,
      email,
      phone,
      company_name,
      company_address,
      company_country,
      company_state,
      company_city,
      company_postal_code,
      plan_name,
    } = data;
    try {
      const payload = {
        first_name,
        last_name,
        email,
        phone,
        company_name,
        company_address,
        country: company_country?.label,
        state: company_state,
        city: company_city,
        postal_code: company_postal_code,
        plan_uuid: plan_name?.value,
        ...(initialData?.uuid && { uuid: initialData?.uuid }),
      };
      await mutateUpsertCustomer(payload);
    } catch (error) {
      console.error(error);
    } finally {
      setShowLoader(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 pt-4">
      {isCustomerPending && <FullPageLoader />}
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
                <div className="flex flex-col gap-3">
                  <h5 className="text-secondary font-semibold">
                    Customer Information
                  </h5>
                </div>
                <div className="flex flex-col gap-6">
                  <div className="flex flex-col gap-5">
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                      <TextInput
                        placeholder="Enter First Name"
                        label="First Name"
                        {...register("first_name")}
                        error={errors?.first_name?.message}
                        mainClasses="w-full"
                      />
                      <TextInput
                        placeholder="Enter Last Name"
                        label="Last Name"
                        {...register("last_name")}
                        mainClasses="w-full"
                        error={errors?.last_name?.message}
                      />
                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                      <PhoneNumberInput
                        label="Mobile Number for verification purpose"
                        error={errors?.phone?.message}
                        value={watchedPhone}
                        onChange={(value) => {
                          setValue("phone", value, { shouldValidate: true });
                        }}
                        onCountryChange={(selectedCountry) => {
                          const matchingCountry = dataCountryList?.find(
                            (item) =>
                              item?.attributes?.iso?.toLowerCase() ===
                              selectedCountry?.countryCode?.toLowerCase()
                          );
                          if (matchingCountry) {
                            setValue("company_country", {
                              label: matchingCountry.attributes.name,
                              value: matchingCountry.id,
                            });
                          }
                        }}
                        extraClasses="w-full"
                      />
                      <TextInput
                        placeholder="Enter Email"
                        label="Email Address"
                        mainClasses="w-full"
                        {...register("email")}
                        disabled={initialData?.uuid ? true : false}
                        error={errors?.email?.message}
                      />
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-3">
                  <h5 className="text-secondary font-semibold">
                    Company Information
                  </h5>
                </div>
                <div className="flex flex-col gap-6">
                  <div className="flex flex-col gap-5">
                    <TextInput
                      placeholder="Enter Company Name"
                      label="Company Name"
                      {...register("company_name")}
                      error={errors?.company_name?.message}
                      value={watch("company_name")}
                    />
                    <TextInput
                      placeholder="Enter Company Address"
                      label="Company Address"
                      {...register("company_address")}
                      error={errors?.company_address?.message}
                      value={watch("company_address")}
                    />
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                      <CustomSelect
                        options={dataCountryList?.map((item) => ({
                          label: item?.attributes.name,
                          value: item?.id,
                        }))}
                        onChange={(value) => {
                          const selectedCountry = dataCountryList?.find(
                            (item) => item?.id === value?.value
                          );
                          if (selectedCountry) {
                            setValue(
                              "company_country",
                              {
                                label: selectedCountry.attributes.name,
                                value: selectedCountry.id,
                              },
                              {
                                shouldValidate: true,
                              }
                            );
                            const phoneCode = `+${selectedCountry.attributes.prefix}`;
                            if (!watchedPhone.startsWith(phoneCode)) {
                              setValue("phone", `${phoneCode} `, {
                                shouldValidate: true,
                              });
                            }
                          }
                        }}
                        value={watchedCountry}
                        isSearch={true}
                        label="Country"
                        placeholder="Select Country"
                        threshold={300}
                        error={errors?.company_country?.message}
                      />
                      <TextInput
                        placeholder="Enter State"
                        label="State"
                        {...register("company_state")}
                        error={errors?.company_state?.message}
                        mainClasses="w-full"
                        value={watch("company_state")}
                      />
                    </div>
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                      <TextInput
                        placeholder="Enter City"
                        label="City"
                        {...register("company_city")}
                        error={errors?.company_city?.message}
                        mainClasses="w-full"
                        value={watch("company_city")}
                      />
                      <TextInput
                        placeholder="Enter Postal Code"
                        label="Postal Code"
                        {...register("company_postal_code")}
                        error={errors?.company_postal_code?.message}
                        mainClasses="w-full"
                        value={watch("company_postal_code")}
                      />
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-3">
                  <h5 className="text-secondary font-semibold">
                    Plan Information
                  </h5>
                </div>
                <div className="flex flex-col gap-6">
                  <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                    <CustomSelect
                      options={dataPlanList?.map((item) => ({
                        label: item?.plan_name,
                        value: item?.uuid,
                      }))}
                      onChange={(value) => {
                        setValue("plan_name", value, { shouldValidate: true });
                      }}
                      value={watch("plan_name")}
                      isSearch={true}
                      label="Plan"
                      placeholder="Select Plan"
                      threshold={300}
                      error={errors?.plan_name?.message}
                    />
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
            dispatch(setCloseDrawer());
            if (onClose) {
              onClose();
            } else {
            }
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
          onClick={() => handleSubmit(onSubmit)()}
          disabled={false}
          isPending={isCustomerPending}
        />
      </div>
    </div>
  );
};

export default AddCustomer;
