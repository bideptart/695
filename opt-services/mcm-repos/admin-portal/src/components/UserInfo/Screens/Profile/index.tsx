//@ts-nocheck
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { yupResolver } from "@hookform/resolvers/yup";
import * as Yup from "yup";
import { useOutletContext } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Countries from "@/data/countries.json";
import Timezones from "@/data/timezones.json";
import { User } from "@/assets/Icons";
import {
  CommonButton,
  CustomSelect,
  TextInput,
  FullPageLoader,
} from "@/components";
import { formatDate } from "@/utils";
import { companyUpsert, updateProfile } from "../../action";
import { showSuccessToast } from "@/Widgets/Toaster";
import { useGeo } from "@/lib/useGeo";

const languageOptions = [
  { label: "Select option", value: "" },
  { label: "English", value: "en" },
  { label: "Spanish", value: "es" },
  { label: "French", value: "fr" },
];

const defaultValues = {
  name: "",
  address: "",
  city: {},
  state: {},
  country: {},
  postal_code: "",
};

const validationSchema = Yup.object().shape({
  name: Yup.string().required("Name is required"),
  country: Yup.object({ value: Yup.string().required("Country is required") }),
  address: Yup.string().required("Address is required"),
  postal_code: Yup.string().required("Postal Code is required"),
  state: Yup.object({ value: Yup.string().required("State is required") }),
  city: Yup.object({ value: Yup.string().required("City is required") }),

  // language: Yup.object({ value: Yup.string().required("Language is required") }),
  // timezone: Yup.object({ value: Yup.string().required("Timezone is required") }),
});

const Profile = () => {
  /* The 7.7 MB country/state/city data, fetched on first use rather than
     linked into the main bundle. Empty lists until it lands. */
  const { geo } = useGeo();
  const queryClient = useQueryClient();
  const { companyInfo, companyUUID } = useOutletContext();
  const [timezones, setTimezones] = useState([]);

  const {
    setValue,
    watch,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    defaultValues,
    mode: "all",
    resolver: yupResolver(validationSchema),
  });

  const {
    country: watchCountry,
    timezone: watchTimezone,
    language: watchLanguage,
    state: watchedState,
    city: watchedCity,
  } = watch();

  const { mutate: mutateCompanyUpsert, isPending } = useMutation({
    mutationFn: companyUpsert,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["getCompanyInfo"] });
      showSuccessToast(data?.data?.message || "Profile updated successfully");
    },
  });

  const countryOptions = geo?.Country.getAllCountries()?.map((c) => ({
    label: c.name,
    value: c.isoCode,
  }));

  const stateOptions = watchCountry?.value
    ? geo?.State.getStatesOfCountry(watchCountry?.value)?.map((s) => ({
        label: s.name,
        value: s.isoCode,
      }))
    : [];

  const cityOptions =
    watchCountry?.value && watchedState?.value
      ? geo?.City.getCitiesOfState(watchCountry?.value, watchedState?.value)?.map(
          (c) => ({
            label: c.name,
            value: c.name,
          }),
        )
      : [];

  const onSubmit = (data) => {
    const { country, state, city, ...rest } = data;
    mutateCompanyUpsert({
      uuid: companyUUID,
      ...rest,
      country: country?.value,
      state: state?.value,
      city: city?.value,
    });
  };

  useEffect(() => {
    setTimezones(
      Countries?.find((country) => country?.isoCode === watchCountry?.value)
        ?.timezones || [],
    );
    // setValue("timezone", {}, { shouldValidate: true });
  }, [watchCountry]);

  useEffect(() => {
    if (!watchCountry?.value) return;

    const noStates = stateOptions?.length === 0;
    const noCities = cityOptions?.length === 0;

    if (noStates) {
      setValue("state", {}, { shouldDirty: false, shouldValidate: false });
    }
    if (noCities) {
      setValue("city", {}, { shouldDirty: false, shouldValidate: false });
    }
  }, [watchCountry?.value, stateOptions?.length, cityOptions?.length]);

  useEffect(() => {
    if (!companyInfo || !companyInfo?.uuid) return;
    const selectedCountry = Countries?.find(
      (c) => c?.isoCode === companyInfo?.country,
    );
    // const selectedState = stateOptions?.find(
    //   (c) => c?.value === companyInfo?.state,
    // );

    // const selectedCity = cityOptions?.find(
    //   (c) => c?.value === companyInfo?.city,
    // );

    setValue("name", companyInfo?.name || "");
    setValue(
      "country",
      { label: selectedCountry?.name, value: selectedCountry?.isoCode },
      { shouldValidate: true },
    );

    setValue("address", companyInfo?.address || "");
    setValue("postal_code", companyInfo?.postal_code || "");
    // setValue("state", selectedState || {});
    // setValue("city", selectedCity || {});
  }, [companyInfo]);

  useEffect(() => {
    if (!companyInfo?.uuid) return;
    if (!stateOptions?.length) return;

    const currState = watch("state"); // from react-hook-form

    // if already set (user picked or we already initialized), don't overwrite
    if (currState?.value) return;

    const selectedState = stateOptions.find(
      (s) => s?.value === companyInfo.state,
    );
    if (selectedState)
      setValue("state", selectedState, { shouldValidate: true });
  }, [companyInfo?.uuid, companyInfo?.state, stateOptions?.length]);

  useEffect(() => {
    if (!companyInfo?.uuid) return;
    if (!cityOptions?.length) return;

    const currCity = watch("city");
    if (currCity?.value) return;

    const selectedCity = cityOptions.find((c) => c?.value === companyInfo.city);
    if (selectedCity) setValue("city", selectedCity, { shouldValidate: true });
  }, [companyInfo?.uuid, companyInfo?.city, cityOptions?.length]);

  //console.log({ companyInfo });

  return (
    <section className="bg-white border rounded-lg border-grey-300 h-full w-[calc(100%_-_13rem)] flex flex-col p-3 gap-4 overflow-y-auto">
      {isPending && <FullPageLoader />}
      <div className="border border-grey-300 px-3 py-2 bg-grey-100 gap-6 flex">
        <p className="font-semibold text-primary hover:text-primary/80">
          Company Info
        </p>
      </div>
      <div className="flex gap-5">
        {/* <div className="flex rounded-lg bg-grey-100 border border-grey-300 p-3 w-60 h-60 items-center justify-center">
          <div className="flex items-center justify-center rounded-full overflow-hidden bg-grey-800 w-28 h-28 p-5">
            <User className="w-full h-full text-white" />
          </div>
        </div> */}
        <div className="flex gap-3 w-[calc(100%_-_15rem)]">
          <div className="flex flex-col gap-4 w-2/6">
            <div className="flex gap-1.5 w-full flex-col">
              <p className="text-grey-900 font-medium">Registration Date</p>
              <p>
                {companyInfo?.plan_start_date
                  ? formatDate(companyInfo?.plan_start_date)
                  : "---"}
              </p>
            </div>
            {/* <div className="flex gap-1.5 w-full flex-col">
                            <p className="text-grey-900 font-medium">Phone</p>
                            <p>{companyInfo?.phone || "---"}</p>
                        </div> */}
            <div className="flex gap-1.5 w-full flex-col">
              <p className="text-grey-900 font-medium">Plan name</p>
              <p>{companyInfo?.plan?.plan_name || "---"}</p>
            </div>
            <div className="flex gap-1.5 w-full flex-col">
              <p className="text-grey-900 font-medium">No. of DID</p>
              <p>{companyInfo?.did_count ?? 0}</p>
            </div>
          </div>
          <div className="flex flex-col gap-4 w-2/6">
            <div className="flex gap-1.5 w-full flex-col">
              <p className="text-grey-900 font-medium">Name</p>
              <p>{companyInfo?.name || "---"}</p>
            </div>
            {/* <div className="flex gap-1.5 w-full flex-col">
                            <p className="text-grey-900 font-medium">Account Number</p>
                            <p>{companyInfo?.account_number || "---"}</p>
                        </div> */}
            <div className="flex gap-1.5 w-full flex-col">
              <p className="text-grey-900 font-medium">Plan Start date</p>
              <p>
                {companyInfo?.plan_start_date
                  ? formatDate(companyInfo?.plan_start_date)
                  : "---"}
              </p>
            </div>
            <div className="flex gap-1.5 w-full flex-col">
              <p className="text-grey-900 font-medium">No. of Members</p>
              <p>{(companyInfo?.members_count || companyInfo?.users) ?? 0}</p>
            </div>
          </div>
          <div className="flex flex-col gap-4 w-2/6">
            {/* <div className="flex gap-1.5 w-full flex-col">
                            <p className="text-grey-900 font-medium">Email</p>
                            <p>{companyInfo?.email || "---"}</p>
                        </div> */}
            <div className="flex gap-1.5 w-full flex-col">
              <p className="text-grey-900 font-medium">Country</p>
              <p>{companyInfo?.country || "---"}</p>
            </div>
            <div className="flex gap-1.5 w-full flex-col">
              <p className="text-grey-900 font-medium">Plan Renewal date</p>
              <p>
                {companyInfo?.plan_expiration_date
                  ? formatDate(companyInfo?.plan_expiration_date)
                  : "---"}
              </p>
            </div>
            <div className="flex gap-1.5 w-full flex-col">
              <p className="text-grey-900 font-medium">Balance</p>
              <p>{`$${companyInfo?.amount ?? 0}`}</p>
            </div>
          </div>
        </div>
      </div>
      <div className="border border-grey-300 px-3 py-2 bg-grey-100 gap-6 flex">
        <p className="font-semibold text-primary hover:text-primary/80">
          Company Address
        </p>
      </div>
      <form onSubmit={handleSubmit(onSubmit)}>
        <div className="flex flex-col gap-5">
          <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
            <TextInput
              label={"Name"}
              placeholder="Enter name"
              {...register("name")}
              error={errors?.name?.message}
            />
            <TextInput
              label={"Address"}
              placeholder="Enter address"
              {...register("address")}
              error={errors?.address?.message}
            />
          </div>
          <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
            <CustomSelect
              label="Country"
              isSearch
              options={
                countryOptions?.map((item: any) => ({
                  label: item?.label,
                  value: item?.value,
                })) as any
              }
              value={watchCountry}
              onChange={(val) => {
                setValue("country", val || {}, { shouldValidate: true });
                setValue("state", {});
                setValue("city", {});
              }}
              error={errors?.country?.value?.message}
            />
            {/* <TextInput
              label={"State"}
              placeholder="Enter state"
              {...register("state")}
              error={errors?.state?.message}
            /> */}

            <CustomSelect
              options={
                stateOptions?.map((item: any) => ({
                  label: item?.label,
                  value: item?.value,
                })) as any
              }
              onChange={(value: any) => {
                setValue("state", value, {
                  shouldValidate: true,
                });
              }}
              value={watch("state") as any}
              isSearch={true}
              error={errors?.state?.message}
              label="State"
              threshold={0}
            />

            {/* <CustomSelect
                            label="Set Timezone"
                            isSearch
                            placeholder="Select timezone"
                            value={watchTimezone}
                            options={timezones?.map((timezone) => ({
                                label: timezone.zoneName,
                                value: timezone.abbreviation,
                            }))}
                            onChange={(val) =>
                                setValue("timezone", val || {}, { shouldValidate: true })
                            }
                            error={errors?.timezone?.value?.message}
                        /> */}
            {/* <CustomSelect
                            label="Language"
                            isSearch
                            options={languageOptions}
                            value={watchLanguage}
                            onChange={(val) =>
                                setValue("language", val || {}, { shouldValidate: true })
                            }
                            error={errors?.language?.value?.message}
                        /> */}
          </div>
          <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
            {/* <TextInput
              label={"City"}
              placeholder="Enter city"
              {...register("city")}
              error={errors?.city?.message}
            /> */}
            <CustomSelect
              options={
                cityOptions?.map((item: any) => ({
                  label: item?.label,
                  value: item?.value,
                })) as any
              }
              onChange={(value: any) => {
                setValue("city", value, {
                  shouldValidate: true,
                });
              }}
              value={watch("city") as any}
              isSearch={true}
              error={errors?.city?.message}
              label="City"
              threshold={0}
            />
            <TextInput
              label={"Postal Code"}
              placeholder="Enter postal code"
              {...register("postal_code")}
              error={errors?.postal_code?.message}
              type="number"
            />

            {/* <CustomSelect
                            label="Set Timezone"
                            isSearch
                            placeholder="Select timezone"
                            value={watchTimezone}
                            options={timezones?.map((timezone) => ({
                                label: timezone.zoneName,
                                value: timezone.abbreviation,
                            }))}
                            onChange={(val) =>
                                setValue("timezone", val || {}, { shouldValidate: true })
                            }
                            error={errors?.timezone?.value?.message}
                        /> */}
            {/* <CustomSelect
                            label="Language"
                            isSearch
                            options={languageOptions}
                            value={watchLanguage}
                            onChange={(val) =>
                                setValue("language", val || {}, { shouldValidate: true })
                            }
                            error={errors?.language?.value?.message}
                        /> */}
          </div>
        </div>
        <CommonButton
          submitText={"Update Profile"}
          btnType="submit"
          extraClasses="w-fit mt-5"
        />
      </form>
    </section>
  );
};

export default Profile;
