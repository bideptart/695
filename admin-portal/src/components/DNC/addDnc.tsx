//@ts-nocheck
import { useState, FC, useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDispatch, useSelector } from "react-redux";
import { CloseIcon, ExcelIcon, NoticeLine } from "../../assets/Icons";
import { setCloseDrawer } from "../../services/redux/drawerSlice";
import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import Tooltip from "../Tooltip";
import FullPageLoader from "../FullPageLoader";
import CustomSelect from "../CustomSelect";
import { showSuccessToast } from "../../Widgets/Toaster";
import { yupResolver } from "@hookform/resolvers/yup";
import * as yup from "yup";
import { Icon } from "../../assets";
import { downloadCSV } from "./constant";
import { insertRates, updateRates } from "../Rates/action";
import { DNCValidationSchema } from "../Rates/schema";
import Country from '../../data/country.json';
import { insertDNC } from "./actions";
import Radio from "@/Widgets/Radio";

const AddDncDrawer: FC = ({ onClose = () => null, initialData = null }) => {
    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const { user: userInfo = null } = useSelector(({ user }) => user || {});

    const [showLoader, setShowLoader] = useState(false);
    const countryOptions = Country?.map((c) => ({
        label: c?.countryname,
        value: c?.countryprefix,
    }));


    const {
        register,
        watch,
        setValue,
        reset,
        formState: { errors },
        handleSubmit,
        control,
    } = useForm({
        defaultValues: {
            strictCountryCode: true,
            dnc_country: null,
            dnc_file: null,
        },
        resolver: yupResolver(
            DNCValidationSchema
        ),
    });


    const Upload = watch("dnc_file");



    const { mutateAsync: insertDNCMutate } = useMutation({
        mutationKey: ["insertDNC"],
        mutationFn: insertDNC,
        onSuccess: () => {
            setShowLoader(false);
            queryClient.invalidateQueries({ queryKey: ["getDncList"] });
            showSuccessToast("DNC added successfully");
            dispatch(setCloseDrawer());
        },
        onError: () => {
            setShowLoader(false);
        },
    });


    const onSubmit = async (data) => {
        try {
            setShowLoader(true);
            const formData = new FormData();
            // let user = {
            //     companyUuid: "123",
            //     userUuid: userInfo?.auth?.uuid || ""
            // }
            formData.append("countryPrefix", "+" + data?.dnc_country?.value);
            formData.append("strictCountryCode", data?.strictCountryCode);
            if (Upload) {
                formData.append("file", Upload);
            }
            // formData.append("user", JSON.stringify(user));


            await insertDNCMutate(formData);
        } catch (error) {
            console.error(error);
        } finally {
            setShowLoader(false);
        }
    };

    return (
        <div className="flex flex-col gap-3 px-3 pt-2">
            {showLoader && <FullPageLoader />}
            <div className={`flex flex-col gap-4`}>
                <div
                    className={`flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto`}
                >
                    <>
                        <div
                            className={`flex items-center justify-center bg-grey-100 flex-col gap-4 w-full p-4`}
                        >
                            <div className="flex w-full gap-2 ">

                                <CustomSelect
                                    options={
                                        countryOptions?.map((item: any) => ({
                                            label: item?.label,
                                            value: item?.value,
                                        })) as any
                                    }
                                    onChange={(value: any) => {
                                        setValue("dnc_country", value, {
                                            shouldValidate: true,
                                        });
                                    }}
                                    value={watch("dnc_country") as any}
                                    isSearch={true}
                                    error={errors?.dnc_country?.message}
                                    label="Country"
                                    threshold={0}
                                />
                            </div>
                            {watch("dnc_country")?.value && (
                                <>
                                    <div className="w-full p-2.5 rounded-md bg-yellow-50 border border-amber-400/20">
                                        <p className="text-sm text-gray-500">
                                            <span className="font-medium">Note:</span> add phone numbers with the
                                            appropriate country prefix (e.g., {watch("dnc_country")?.value} XXXXXXXXXX).
                                        </p>
                                    </div>
                                    <Controller
                                        name="strictCountryCode"
                                        control={control}
                                        render={({ field }) => (
                                            <div className="flex flex-col gap-2 w-full mt-2">
                                                <Radio
                                                    label="Validate country code only"
                                                    checked={field.value === true}
                                                    onChange={() => field.onChange(true)}
                                                />
                                                <Radio
                                                    label="Auto-convert all numbers to selected country"
                                                    checked={field.value === false}
                                                    onChange={() => field.onChange(false)}
                                                />
                                            </div>
                                        )}
                                    />
                                </>
                            )}
                            {!initialData?.uuid && (
                                <div className="flex flex-col gap-2 w-full">
                                    <div className={`flex justify-end w-full`}>
                                        {errors?.dnc_file?.message && (
                                            <Tooltip text={errors?.dnc_file?.message}>
                                                <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
                                            </Tooltip>
                                        )}
                                    </div>
                                    <label
                                        htmlFor="file-upload"
                                        className="flex flex-col items-center justify-center w-full  h-40 border-2 border-dashed border-grey-300 rounded-lg cursor-pointer bg-white hover:border-grey-400"
                                    >
                                        <div className="flex flex-col items-center">
                                            <svg width="24" height="24" viewBox="0 0 24 24">
                                                <path d="M11 15h2V9h3l-4-5-4 5h3z"></path>
                                                <path d="M20 18H4v-7H2v7c0 1.103.897 2 2 2h16c1.103 0 2-.897 2-2v-7h-2v7z"></path>
                                            </svg>
                                            <p className="mt-2 font-medium text-grey-500">
                                                {"Upload File"}
                                            </p>
                                            <small>Supported Format .csv, .xlsx</small>
                                        </div>
                                        <TextInput
                                            label="Greeting File"
                                            extraClasses="text-sm"
                                            id="file-upload"
                                            type="file"
                                            mainClasses="hidden w-72 mb-6"
                                            accept=".csv,.xlsx"
                                            {...register("dnc_file")}
                                            onChange={(e) => {
                                                const file = e.target.files?.[0];
                                                setValue("dnc_file", file);
                                            }}
                                        />
                                    </label>
                                </div>
                            )}

                            {Upload ? (
                                <div className="flex items-start w-full">
                                    <div className="relative w-20 h-20">
                                        <button
                                            onClick={() => {
                                                setValue("dnc_file", null);
                                            }}
                                            className={`text-white rounded-full flex absolute right-[-.5rem] hover:bg-red/80 bg-red  border  top-[-.5rem] cursor-pointer h-5 w-5`}
                                        >
                                            <CloseIcon className="h-full w-full p-1" />
                                        </button>
                                        <div className="flex flex-col">
                                            <div className="border border-grey-400 flex items-center justify-center rounded-md">
                                                <div className="h-20 w-20 flex items-center justify-center flex-col gap-1">
                                                    <ExcelIcon />
                                                    <span className="uppercase text-xs text-green-400 font-semibold">
                                                        csv
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            ) : null}
                        </div>
                    </>
                    {initialData?.uuid ? null : (
                        <a
                            href="/sampleDNC.csv"
                            download
                            className="flex self-end justify-center"
                        >
                            <button className="flex text-sm items-center justify-center gap-1">
                                {" "}
                                <Icon name="DownloadIcon" className="w-5 h-5" />
                                Download CSV
                            </button>
                        </a>
                    )}

                </div>
            </div>
            <div className="flex justify-end gap-2">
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
                        }
                    }}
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
                    disabled={false}
                />
            </div>
        </div>
    );
};

export default AddDncDrawer;
