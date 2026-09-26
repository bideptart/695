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
import { DNCAddValidationSchema, DNCValidationSchema } from "../Rates/schema";
import Country from '../../data/country.json';
import { add_dnc, insertDNC } from "./actions";
import Radio from "@/Widgets/Radio";
import PhoneNumberInput from "@/Widgets/PhoneInput";

const AddSingleDncDrawer: FC = ({ onClose = () => null, initialData = null }) => {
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
            name: '',
            email: '',
            phone: '',
        },
        resolver: yupResolver(
            DNCAddValidationSchema
        ),
    });


    const Upload = watch("dnc_file");

    console.log(Upload, 'Upload');

    const { mutateAsync: insertDNCMutate } = useMutation({
        mutationKey: ["insertDNC"],
        mutationFn: add_dnc,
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

            const payload = {
                phone: data?.phone,
                name: data?.name,
                ...(data?.email ? { email: data?.email } : {}),
            };



            await insertDNCMutate(payload);
        } catch (error) {
            console.error(error);
        } finally {
            setShowLoader(false);
        }
    };

    return (
        <div className="flex flex-col gap-3 px-3 ">
            {showLoader && <FullPageLoader />}
            <div className={`flex flex-col gap-4`}>
                <div
                    // className={`flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto`}
                    className={`flex flex-col gap-4 h-[calc(100vh-7.5rem)] overflow-y-auto`}
                >
                    <>
                        <div
                            className={`flex  flex-col gap-4 w-full `}
                        >
                            <div className="flex w-full gap-2 ">

                                <TextInput
                                    placeholder="Enter User name"
                                    label="User name"
                                    mainClasses="w-full"
                                    {...register("name")}
                                    type="text"

                                    error={errors?.name?.message}
                                />

                            </div>
                            <div className="flex w-full gap-2 ">

                                <TextInput
                                    placeholder="Enter email"
                                    label="Email"
                                    mainClasses="w-full"
                                    {...register("email")}
                                    type="text"

                                    error={errors?.email?.message}
                                />

                            </div>
                            <div className="flex w-full gap-2 ">

                                <PhoneNumberInput
                                    label="Phone"
                                    extraClasses="w-full"
                                    onChange={(value) => {
                                        setValue("phone", value, { shouldValidate: true });
                                    }}
                                    value={watch("phone")}
                                    error={errors?.phone?.message}
                                />

                            </div>

                        </div>
                    </>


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

export default AddSingleDncDrawer;
