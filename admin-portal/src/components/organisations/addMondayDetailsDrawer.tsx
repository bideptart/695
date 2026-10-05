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
import { AddMondayDetails } from "./actions";

const getMondayDetailsSchema = (existingClientSecret, existingSigningSecret) => yup.object().shape({
    clientId: yup.string().trim().required("Monday client ID is required"),
    clientSecret: yup
        .string()
        .trim()
        .test(
            "required-or-existing",
            "Monday client secret is required",
            (value) => Boolean(value || existingClientSecret)
        ),
    signingSecret: yup
        .string()
        .trim()
        .test(
            "required-or-existing",
            "Monday signing secret is required",
            (value) => Boolean(value || existingSigningSecret)
        ),
    appId: yup.string().trim().required("Monday app ID is required"),
    appSlug: yup.string().trim().required("Monday app slug is required"),
});

const AddMondayDetailsDrawer: FC = ({ onClose = () => null, initialData = null }: any) => {
    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const [showLoader, setShowLoader] = useState(false);
    const mondayDetails = initialData?.monday_details || {};
    const existingClientSecret = mondayDetails?.client_secret || "";
    const existingSigningSecret = mondayDetails?.signing_secret || "";

    const {
        register,
        setValue,
        formState: { errors },
        handleSubmit,
    } = useForm({
        defaultValues: {
            clientId: "",
            clientSecret: "",
            signingSecret: "",
            appId: "",
            appSlug: "",
        },
        resolver: yupResolver(
            getMondayDetailsSchema(existingClientSecret, existingSigningSecret)
        ),
    });

    useEffect(() => {
        setValue("clientId", mondayDetails?.client_id || "");
        setValue("appId", mondayDetails?.app_id || "");
        setValue("appSlug", mondayDetails?.app_slug || "");
    }, [mondayDetails?.app_id, mondayDetails?.app_slug, mondayDetails?.client_id, setValue]);

    const { mutate: addMondayDetailsMutate } = useMutation({
        mutationKey: ["addMondayDetails"],
        mutationFn: AddMondayDetails,
        onSuccess: () => {
            setShowLoader(false);
            showSuccessToast("Monday details saved successfully");
            queryClient.invalidateQueries({ queryKey: ["getOrganisationList"] });
            dispatch(setCloseDrawer());
        },
        onError: () => {
            setShowLoader(false);
        },
    });

    const onSubmit = (data) => {
        setShowLoader(true);
        addMondayDetailsMutate({
            uuid: initialData?.uuid || "",
            monday_details: {
                client_id: data.clientId,
                app_id: data.appId,
                app_slug: data.appSlug,
                ...(data.clientSecret && { client_secret: data.clientSecret }),
                ...(data.signingSecret && { signing_secret: data.signingSecret }),
            },
        });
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
                                    label={"Monday Client ID"}
                                    placeholder={"Enter Monday Client ID"}
                                    mainClasses={"w-full"}
                                    autoComplete="off"
                                />
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("clientSecret")}
                                    error={errors?.clientSecret?.message}
                                    label={"Monday Client Secret"}
                                    placeholder={"Enter Monday Client Secret"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                    type="password"
                                />
                                {existingClientSecret && (
                                    <div className="mt-2 rounded-md border border-grey-300 bg-grey-100 px-3 py-2">
                                        <p className="text-[11px] font-medium text-grey-600">
                                            Existing Client Secret
                                        </p>
                                        <p className="text-xs text-grey-800 mt-1 break-all font-mono">
                                            {`****${String(existingClientSecret).slice(-4)}`}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("signingSecret")}
                                    error={errors?.signingSecret?.message}
                                    label={"Monday Signing Secret"}
                                    placeholder={"Enter Monday Signing Secret"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                    type="password"
                                />
                                {existingSigningSecret && (
                                    <div className="mt-2 rounded-md border border-grey-300 bg-grey-100 px-3 py-2">
                                        <p className="text-[11px] font-medium text-grey-600">
                                            Existing Signing Secret
                                        </p>
                                        <p className="text-xs text-grey-800 mt-1 break-all font-mono">
                                            {`****${String(existingSigningSecret).slice(-4)}`}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("appId")}
                                    error={errors?.appId?.message}
                                    label={"Monday App ID"}
                                    placeholder={"Enter Monday App ID"}
                                    mainClasses={"w-full"}
                                    autoComplete="off"
                                />
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("appSlug")}
                                    error={errors?.appSlug?.message}
                                    label={"Monday App Slug"}
                                    placeholder={"Enter Monday App Slug"}
                                    mainClasses={"w-full"}
                                    autoComplete="off"
                                />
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
                        onClose();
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
                    disabled={showLoader}
                />
            </div>
        </div>
    );
};

export default AddMondayDetailsDrawer;
