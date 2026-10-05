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
import { Building2 } from "lucide-react";
import { dayWords, knownCount, moneyWords } from "@/components/BackOffice/words";
import { companyUpsert, updateProfile } from "../../action";
import { showSuccessToast } from "@/Widgets/Toaster";
import { Country, State, City } from "country-state-city";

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

  const countryOptions = Country.getAllCountries()?.map((c) => ({
    label: c.name,
    value: c.isoCode,
  }));

  const stateOptions = watchCountry?.value
    ? State.getStatesOfCountry(watchCountry?.value)?.map((s) => ({
        label: s.name,
        value: s.isoCode,
      }))
    : [];

  const cityOptions =
    watchCountry?.value && watchedState?.value
      ? City.getCitiesOfState(watchCountry?.value, watchedState?.value)?.map(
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

  /* A fact the record did not carry is said in words, never as 0 or "---". */
  const fact = (value) =>
    value === null || value === undefined || value === "" ? <span className="font-normal text-grey-600">Not available</span> : value;
  const count = (value) => (knownCount(value) === null ? fact(null) : knownCount(value).toLocaleString("en-US"));
  const FACTS = [
    { label: "Name", value: fact(companyInfo?.name) },
    /* When the company signed up - the record's own date, not the plan's. */
    { label: "Registered", value: fact(dayWords(companyInfo?.created_at)) },
    { label: "Country", value: fact(companyInfo?.country) },
    { label: "Plan", value: fact(companyInfo?.plan?.plan_name) },
    { label: "Plan started", value: fact(dayWords(companyInfo?.plan_start_date) ?? (companyInfo?.plan_start_date ? formatDate(companyInfo.plan_start_date) : null)) },
    { label: "Plan renews", value: fact(dayWords(companyInfo?.plan_expiration_date) ?? (companyInfo?.plan_expiration_date ? formatDate(companyInfo.plan_expiration_date) : null)) },
    { label: "Virtual numbers", value: count(companyInfo?.did_count) },
    { label: "Users", value: count(companyInfo?.members_count ?? companyInfo?.users) },
    { label: "Wallet balance", value: fact(moneyWords(companyInfo?.amount)) },
  ];

  return (
    <section className="bg-white border flex flex-col p-3 gap-4 overflow-y-auto sm:p-4" data-testid="company-profile">
      {isPending && <FullPageLoader />}
      <h2 className="flex items-center gap-2.5 text-[16px]! font-semibold leading-5 text-secondary">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary-600 text-primary ring-1 ring-inset ring-[#d7eef6]">
          <Building2 className="h-4 w-4" aria-hidden="true" />
        </span>
        Company details
      </h2>
      <dl className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-3 rounded-2xl border border-[#e4e9f1] p-4 xs:grid-cols-2 lg:grid-cols-3" data-testid="company-profile-facts">
        {FACTS.map((item) => (
          <div key={item.label} className="min-w-0">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">{item.label}</dt>
            <dd className="break-words text-[13.5px] font-medium leading-5 text-secondary">{item.value}</dd>
          </div>
        ))}
      </dl>
      <h2 className="text-[15px]! font-semibold leading-5 text-secondary">Company address</h2>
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
