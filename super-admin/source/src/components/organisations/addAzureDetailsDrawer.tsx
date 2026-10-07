// @ts-nocheck
import { FC, useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { yupResolver } from "@hookform/resolvers/yup";
import * as yup from "yup";

import { setCloseDrawer } from "../../services/redux/drawerSlice";
import { showSuccessToast } from "../../Widgets/Toaster";

import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import FullPageLoader from "../FullPageLoader";
import { AddAzureDetails } from "./actions";

const getAzureDetailsSchema = (existingClientSecret) => yup.object().shape({
    clientId: yup
        .string()
        .trim()
        .required("Client ID is required")
        .max(255, "Client ID cannot exceed 255 characters"),
    authority: yup
        .string()
        .trim()
        .required("Authority is required")
        .max(255, "Authority cannot exceed 255 characters"),
    clientSecret: yup
        .string()
        .trim()
        .test(
            "required-or-existing",
            "Client secret is required",
            (value) => Boolean(value || existingClientSecret)
        )
        .max(255, "Client secret cannot exceed 255 characters"),
});

const getAzureDetails = (initialData) => {
    if (initialData?.azure_details && typeof initialData.azure_details === "object") {
        return initialData.azure_details;
    }
    return {};
};

const AddAzureDetailsDrawer: FC = ({ onClose = () => null, initialData = null }: any) => {
    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const [showLoader, setShowLoader] = useState(false);
    const azureDetails = getAzureDetails(initialData);
    const existingClientSecret = azureDetails?.clientSecret || azureDetails?.client_secret || "";
    const hasAzureDetails = Boolean(
        azureDetails?.clientId ||
        azureDetails?.client_id ||
        azureDetails?.authority ||
        existingClientSecret
    );

    const {
        register,
        setValue,
        formState: { errors },
        handleSubmit,
    } = useForm({
        defaultValues: {
            clientId: "",
            authority: "",
            clientSecret: "",
        },
        resolver: yupResolver(getAzureDetailsSchema(existingClientSecret)),
    });

    useEffect(() => {
        if (hasAzureDetails) {
            setValue("clientId", azureDetails?.clientId || azureDetails?.client_id || "");
            setValue("authority", azureDetails?.authority || "");
        }
    }, [azureDetails, hasAzureDetails, setValue]);

    const { mutateAsync: addAzureDetailsMutate } = useMutation({
        mutationKey: ["addAzureDetails"],
        mutationFn: AddAzureDetails,
        onSuccess: () => {
            setShowLoader(false);
            showSuccessToast("Azure details saved successfully");
            queryClient.invalidateQueries({ queryKey: ["getOrganisationList"] });
            dispatch(setCloseDrawer());
        },
        onError: () => {
            setShowLoader(false);
        },
    });

    const onSubmit = async (data) => {
        setShowLoader(true);
        const payload = {
            uuid: initialData?.uuid || "",
            azure_details: {
                clientId: data?.clientId || "",
                authority: data?.authority || "",
                ...(data?.clientSecret && { clientSecret: data.clientSecret }),
            },
        };

        addAzureDetailsMutate(payload);
    };

    return (
        <div className="flex flex-col gap-3 px-3 pt-2">
            {showLoader && <FullPageLoader />}
            <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto">
                    <div className="flex items-center justify-center bg-grey-100 flex-col gap-4 w-full p-4">
                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("clientId")}
                                    error={errors?.clientId?.message}
                                    label={"Client ID"}
                                    placeholder={"Enter Azure Client ID"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                />
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("authority")}
                                    error={errors?.authority?.message}
                                    label={"Authority"}
                                    placeholder={"Enter Azure Authority"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                    type="text"
                                />
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("clientSecret")}
                                    error={errors?.clientSecret?.message}
                                    label={"Client Secret"}
                                    placeholder={"Enter Azure Client Secret"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                    type="password"
                                />
                                {hasAzureDetails && existingClientSecret && (
                                    <div className="mt-2 rounded-md border border-grey-300 bg-grey-100 px-3 py-2">
                                        <p className="text-[11px] font-medium text-grey-600">Existing Secret</p>
                                        <p className="text-xs text-grey-800 mt-1 break-all font-mono">
                                            {`***${existingClientSecret.slice(-4)}`}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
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

export default AddAzureDetailsDrawer;
