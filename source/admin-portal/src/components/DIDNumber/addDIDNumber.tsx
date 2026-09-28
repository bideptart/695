// @ts-nocheck
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDispatch } from "react-redux";
import { useGeo } from "@/lib/useGeo";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { showSuccessToast } from "@/Widgets/Toaster";
import CustomSelect from "../CustomSelect";
import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import FullPageLoader from "../FullPageLoader";
import PhoneNumberInput from "@/Widgets/PhoneInput";
import {
    buyDIDNumber,
    getCompanyList,
} from "./action";
import { addDIDNumberSchema } from "./schema";


const DID_TYPE_OPTIONS = [
    { label: "Local", value: "L" },
    { label: "Mobile", value: "M" },
    { label: "Toll Free", value: "T" },
];


const defaultValues = {
    company: null,
    phone_number: "",
    monthly_cost: "",
    did_type: null,
    did_country: null,
    state: null,
    city: null,
};


const AddDIDNumberDrawer = () => {
  /* The 7.7 MB country/state/city data, fetched on first use rather than
     linked into the main bundle. Empty lists until it lands. */
  const { geo } = useGeo();
    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const {
        handleSubmit,
        watch,
        setValue,
        register,
        formState: { errors },
    } = useForm({
        defaultValues,
        resolver: yupResolver(addDIDNumberSchema),
        mode: "all",
    });

    const watchedCountry = watch("did_country");
    const watchedState = watch("state");

    const { data: companyData } = useQuery({
        queryKey: ["getCompanyList", { page: 1, limit: 200 }],
        queryFn: () => getCompanyList({ page: 1, limit: 200 }),
    });

    const companyOptions =
        companyData?.data?.result?.rows?.map((item: any) => ({
            label: item?.name,
            value: item?.uuid,
        })) ?? [];

    // All countries from country-state-city (same as Profile page)
    const didCountryOptions = geo?.Country.getAllCountries()?.map((c) => ({
        label: c.name,
        value: c.isoCode,
    }));

    // State options driven by selected country ISO (same as Profile page)
    const stateOptions = watchedCountry?.value
        ? geo?.State.getStatesOfCountry(watchedCountry.value)?.map((s) => ({
            label: s.name,
            value: s.isoCode,
        }))
        : [];

    // City options driven by selected country + state ISO (same as Profile page)
    const cityOptions =
        watchedCountry?.value && watchedState?.value
            ? geo?.City.getCitiesOfState(watchedCountry.value, watchedState.value)?.map((c) => ({
                label: c.name,
                value: c.name,
            }))
            : [];




    useEffect(() => {
        setValue("state", null, { shouldValidate: false });
        setValue("city", null, { shouldValidate: false });

    }, [watchedCountry?.value]);


    useEffect(() => {
        setValue("city", null, { shouldValidate: false });
    }, [watchedState?.value]);


    const { mutate: mutateBuyDID, isPending } = useMutation({
        mutationFn: buyDIDNumber,
        onSuccess: (data: any) => {
            showSuccessToast(data?.message || "DID Number added successfully");
            queryClient.invalidateQueries({ queryKey: ["getDIDList"] });
            dispatch(setCloseDrawer());
        },
    });


    const onSubmit = (data: any) => {
        const payload = {
            company_uuid: data?.company?.value,
            did_number: "+" + data?.phone_number,
            monthly_cost: data?.monthly_cost,
            did_type: data?.did_type?.value,
            did_country: data?.did_country?.label,
            did_state: data?.state?.label,
            did_city: data?.city?.label,
            did_name: "admin-DID"
        };
        mutateBuyDID(payload);
    };


    return (
        <>
            {isPending && <FullPageLoader />}
            <form
                onSubmit={handleSubmit(onSubmit)}
                className="flex flex-col px-4"
            >
                {/* Scrollable form body */}
                <div className="flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto w-full">

                    {/* Company */}
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                        <CustomSelect
                            label="Company"
                            placeholder="Select Company"
                            options={companyOptions}
                            value={watch("company")}
                            onChange={(value: any) =>
                                setValue("company", value, { shouldValidate: true })
                            }
                            isSearch
                            threshold={0}
                            error={errors?.company?.message ?? errors?.company?.value?.message}
                        />
                    </div>

                    {/* Phone Number */}
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                        <PhoneNumberInput
                            label="DID Number"
                            error={errors?.phone_number?.message}
                            value={watch("phone_number")}
                            onChange={(value) =>
                                setValue("phone_number", value, { shouldValidate: true })
                            }
                            inputHeight="34px"
                            extraClasses="w-full"
                        />
                        <TextInput
                            label="Monthly Cost"
                            placeholder="Enter monthly cost"
                            type="number"
                            maxLength={5}
                            error={errors?.monthly_cost?.message}
                            {...register("monthly_cost")}
                        />
                    </div>



                    {/* DID Country + DID Type */}
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                        <CustomSelect
                            label="DID Type"
                            placeholder="Select DID Type"
                            options={DID_TYPE_OPTIONS}
                            value={watch("did_type")}

                            onChange={(value: any) =>
                                setValue("did_type", value, { shouldValidate: true })
                            }
                            isSearch={false}
                            threshold={200}
                            error={errors?.did_type?.message ?? errors?.did_type?.value?.message}
                        />
                        <CustomSelect
                            label="DID Country"
                            placeholder="Select DID Country"
                            options={didCountryOptions}
                            value={watch("did_country")}
                            onChange={(value: any) => {
                                setValue("did_country", value, { shouldValidate: true });
                            }}
                            isSearch
                            threshold={0}
                            error={errors?.did_country?.message ?? errors?.did_country?.value?.message}
                        />


                    </div>

                    {/* State + City (driven by DID country, same as Profile page) */}
                    <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                        <CustomSelect
                            label="State"
                            placeholder="Select State"
                            options={stateOptions}
                            value={watch("state")}
                            disabled={!watchedCountry?.value}
                            onChange={(value: any) =>
                                setValue("state", value, { shouldValidate: true })
                            }
                            isSearch
                            threshold={0}
                            error={errors?.state?.message ?? errors?.state?.value?.message}
                        />

                        <CustomSelect
                            label="City"
                            placeholder="Select City"
                            options={cityOptions}
                            value={watch("city")}
                            disabled={!watchedState?.value}
                            onChange={(value: any) =>
                                setValue("city", value, { shouldValidate: true })
                            }
                            isSearch
                            threshold={0}
                            error={errors?.city?.message ?? errors?.city?.value?.message}
                        />
                    </div>
                </div>

                {/* Footer actions */}
                <div className="flex justify-end gap-2 px-4 pt-3">
                    <CommonButton
                        submitText="Cancel"
                        btnType="button"
                        bgColor="bg-white"
                        border="border-primary"
                        hoverBgColor="hover:bg-primary/90"
                        textColor="text-primary"
                        extraClasses="hover:text-white"
                        contentClasses="flex-row-reverse"
                        onClick={() => dispatch(setCloseDrawer())}
                    />

                    <CommonButton
                        submitText={isPending ? "Please wait..." : "Save"}
                        btnType="submit"
                        bgColor="bg-primary"
                        hoverBgColor="hover:bg-primary/90"
                        textColor="text-white"
                        extraClasses="hover:text-white"
                        contentClasses="flex-row-reverse"
                        disabled={isPending}
                    />
                </div>
            </form>
        </>
    );
};

export default AddDIDNumberDrawer;
