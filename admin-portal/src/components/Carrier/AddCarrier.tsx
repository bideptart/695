//@ts-nocheck
import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { yupResolver } from "@hookform/resolvers/yup";
import {CommonButton} from "../../components";
import {TextInput} from "../../components"
import {CustomSelect} from "../../components/CustomSelect"

const initialValues = {
    destination: null,
    progressive_block: "",
    billing_block: "",
    rate: "",
    status: null,
    dialprefix: ""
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
const AddCallRate = ({ initialData = null }) => {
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
        // resolver: yupResolver(contactValidationSchema),
        mode: "all",
    });

    
    const { mutate: mutateRate, isPending } = useMutation({
        mutationFn: createCustomer,
        onSuccess: (data) => {
            setShowLoader(false);
            queryClient.invalidateQueries({ queryKey: ["InvitedList"] })
            showSuccessToast("Customer created successfully");
        },
        onError: () => {
            setShowLoader(false);
        },
    });

    useEffect(() => {
        if (initialData) {
            setValue("destination", { label: initialData?.destination, value: initialData?.destination });
            setValue("rate", initialData?.rate);
            setValue("progressive_block", initialData?.progressive_block);
            setValue("billing_block", initialData?.billing_block);
            setValue("dialprefix", initialData?.dialprefix);
            setValue("status", initialData?.status);
        }
    }, [initialData]);

    const onSubmit = async (data) => {
        const { destination, rate, progressive_block, billing_block, status, dialprefix } = data;
        try {
            const payload = {
                destination: destination?.value,
                rate,
                progressive_block,
                billing_block,
                status,
                dialprefix,
            };
            await mutateRate(payload);
        } catch (error) {
            console.error(error);
        } finally {
            setShowLoader(false);
        }
    };

    return (
        <div className="flex flex-col gap-3 pt-4">
            {showLoader && <FullPageLoader />}
            <div className={`flex flex-col gap-4`}>
                <div className={`flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto`}>
                    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col justify-center items-center px-4">
                        <div className="flex flex-col w-full gap-8">
                            <div className="flex flex-col gap-3">
                                <div className="flex flex-col gap-6">
                                    <div className="flex flex-col gap-5">
                                        <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                                            <TextInput
                                                label="Destination"
                                                {...register("destination")}
                                                mainClasses="w-full"
                                                placeholder="American Samoa Mobile"
                                                disabled
                                            // error={errors?.last_name?.message}
                                            />
                                            <TextInput
                                                placeholder="Enter Billing Block"
                                                label="Billing Block"
                                                mainClasses="w-full"
                                                {...register("billing_block")}
                                            // error={errors?.email?.message}
                                            />
                                        </div>
                                        <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                                            <TextInput
                                                placeholder="Enter Progressive Block"
                                                label="Progressive Block"
                                                mainClasses="w-full"
                                                {...register("progressive_block")}
                                            // error={errors?.email?.message}
                                            />

                                            <TextInput
                                                placeholder="Enter Rate"
                                                label="Rate"
                                                mainClasses="w-full"
                                                {...register("rate")}
                                            // error={errors?.email?.message}
                                            />
                                        </div>
                                        <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                                            <CustomSelect
                                                options={options}
                                                onChange={(value) => {
                                                    setValue("status", value, { shouldValidate: true });
                                                }}
                                                value={watch("status")}
                                                isSearch={true}
                                                label="Status"
                                                placeholder="Select Status"
                                                threshold={300}
                                            // error={errors?.plan_name?.message}
                                            />
                                            <TextInput
                                                placeholder="Enter Dialprefix"
                                                label="Dialprefix"
                                                mainClasses="w-full"
                                                {...register("dialprefix")}
                                            // error={errors?.email?.message}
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
                // onClick={() =>
                //     setIsDialogOpen(false)
                // }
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
                />
            </div>
        </div>
    );
};

export default AddCallRate;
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


const initialValues = {
    destination: null,
    progressive_block: "",
    billing_block: "",
    rate: "",
    status: null,
    dialprefix: ""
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
const AddCallRate = ({ initialData = null }) => {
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
        // resolver: yupResolver(contactValidationSchema),
        mode: "all",
    });

    const { mutate: mutateRate, isPending } = useMutation({
        mutationFn: createCustomer,
        onSuccess: (data) => {
            setShowLoader(false);
            queryClient.invalidateQueries({ queryKey: ["InvitedList"] })
            showSuccessToast("Customer created successfully");
        },
        onError: () => {
            setShowLoader(false);
        },
    });

    useEffect(() => {
        if (initialData) {
            setValue("destination", { label: initialData?.destination, value: initialData?.destination });
            setValue("rate", initialData?.rate);
            setValue("progressive_block", initialData?.progressive_block);
            setValue("billing_block", initialData?.billing_block);
            setValue("dialprefix", initialData?.dialprefix);
            setValue("status", initialData?.status);
        }
    }, [initialData]);

    const onSubmit = async (data) => {
        const { destination, rate, progressive_block, billing_block, status, dialprefix } = data;
        try {
            const payload = {
                destination: destination?.value,
                rate,
                progressive_block,
                billing_block,
                status,
                dialprefix,
            };
            await mutateRate(payload);
        } catch (error) {
            console.error(error);
        } finally {
            setShowLoader(false);
        }
    };

    return (
        <div className="flex flex-col gap-3 pt-4">
            {showLoader && <FullPageLoader />}
            <div className={`flex flex-col gap-4`}>
                <div className={`flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto`}>
                    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col justify-center items-center px-4">
                        <div className="flex flex-col w-full gap-8">
                            <div className="flex flex-col gap-3">
                                <div className="flex flex-col gap-6">
                                    <div className="flex flex-col gap-5">
                                        <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                                            <TextInput
                                                label="Destination"
                                                {...register("destination")}
                                                mainClasses="w-full"
                                                placeholder="American Samoa Mobile"
                                                disabled
                                            // error={errors?.last_name?.message}
                                            />
                                            <TextInput
                                                placeholder="Enter Billing Block"
                                                label="Billing Block"
                                                mainClasses="w-full"
                                                {...register("billing_block")}
                                            // error={errors?.email?.message}
                                            />
                                        </div>
                                        <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                                            <TextInput
                                                placeholder="Enter Progressive Block"
                                                label="Progressive Block"
                                                mainClasses="w-full"
                                                {...register("progressive_block")}
                                            // error={errors?.email?.message}
                                            />

                                            <TextInput
                                                placeholder="Enter Rate"
                                                label="Rate"
                                                mainClasses="w-full"
                                                {...register("rate")}
                                            // error={errors?.email?.message}
                                            />
                                        </div>
                                        <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col items-center">
                                            <CustomSelect
                                                options={options}
                                                onChange={(value) => {
                                                    setValue("status", value, { shouldValidate: true });
                                                }}
                                                value={watch("status")}
                                                isSearch={true}
                                                label="Status"
                                                placeholder="Select Status"
                                                threshold={300}
                                            // error={errors?.plan_name?.message}
                                            />
                                            <TextInput
                                                placeholder="Enter Dialprefix"
                                                label="Dialprefix"
                                                mainClasses="w-full"
                                                {...register("dialprefix")}
                                            // error={errors?.email?.message}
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
                // onClick={() =>
                //     setIsDialogOpen(false)
                // }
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
                />
            </div>
        </div>
    );
};

export default AddCallRate;
