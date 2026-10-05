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
import { AddOmniDetails } from "./actions";

const getMetaAiSchema = (
    existingMetaAppSecret,
    existingWebhookVerifyToken,
    existingSystemToken
) => yup.object().shape({
    metaAppId: yup.string().trim().required("Meta app ID is required").max(255),
    metaAppSecret: yup
        .string()
        .trim()
        .test(
            "required-or-existing",
            "Meta app secret is required",
            (value) => Boolean(value || existingMetaAppSecret)
        )
        .max(255),
    metaGraphUrl: yup.string().trim().required("Meta graph URL is required").max(255),
    webhookVerifyToken: yup
        .string()
        .trim()
        .test(
            "required-or-existing",
            "Webhook verify token is required",
            (value) => Boolean(value || existingWebhookVerifyToken)
        )
        .max(255),
    systemToken: yup
        .string()
        .trim()
        .test(
            "required-or-existing",
            "System token is required",
            (value) => Boolean(value || existingSystemToken)
        )
        .max(255),
    metaOauthVersion: yup.string().trim().required("Meta OAuth version is required").max(255),
    metaBusinessId: yup.string().trim().required("Meta business ID is required").max(255),
    metaConfigIdWhatsapp: yup.string().trim().required("Meta config ID (WhatsApp) is required").max(255),
    metaConfigIdInstagram: yup.string().trim().required("Meta config ID (Instagram) is required").max(255),
    metaConfigIdMessenger: yup.string().trim().required("Meta config ID (Messenger) is required").max(255),
});

const getOmniDetails = (initialData) => {
    if (initialData?.omni_details && typeof initialData.omni_details === "object") {
        return initialData.omni_details;
    }
    return {};
};

const AddMetaAiDetailsDrawer: FC = ({ onClose = () => null, initialData = null }: any) => {
    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const [showLoader, setShowLoader] = useState(false);

    const omniDetails = getOmniDetails(initialData);
    const existingMetaAppSecret = omniDetails?.meta_app_secret || "";
    const existingWebhookVerifyToken = omniDetails?.webhook_verify_token || "";
    const existingSystemToken = omniDetails?.system_token || "";
    const hasMetaAiDetails = Boolean(
        omniDetails?.meta_app_id ||
        existingMetaAppSecret ||
        omniDetails?.meta_graph_url ||
        existingWebhookVerifyToken ||
        existingSystemToken ||
        omniDetails?.meta_oauth_version ||
        omniDetails?.meta_business_id ||
        omniDetails?.meta_config_id_whatsapp ||
        omniDetails?.meta_config_id_instagram ||
        omniDetails?.meta_config_id_messenger
    );

    const {
        register,
        setValue,
        formState: { errors },
        handleSubmit,
    } = useForm({
        defaultValues: {
            metaAppId: "",
            metaAppSecret: "",
            metaGraphUrl: "",
            webhookVerifyToken: "",
            systemToken: "",
            metaOauthVersion: "",
            metaBusinessId: "",
            metaConfigIdWhatsapp: "",
            metaConfigIdInstagram: "",
            metaConfigIdMessenger: "",
        },
        resolver: yupResolver(
            getMetaAiSchema(
                existingMetaAppSecret,
                existingWebhookVerifyToken,
                existingSystemToken
            )
        ),
    });

    useEffect(() => {
        if (hasMetaAiDetails) {
            setValue("metaAppId", omniDetails?.meta_app_id || "");
            setValue("metaGraphUrl", omniDetails?.meta_graph_url || "");
            setValue("metaOauthVersion", omniDetails?.meta_oauth_version || "");
            setValue("metaBusinessId", omniDetails?.meta_business_id || "");
            setValue("metaConfigIdWhatsapp", omniDetails?.meta_config_id_whatsapp || "");
            setValue("metaConfigIdInstagram", omniDetails?.meta_config_id_instagram || "");
            setValue("metaConfigIdMessenger", omniDetails?.meta_config_id_messenger || "");
            // Do not prefill secrets for edit.
        }
    }, [hasMetaAiDetails, omniDetails, setValue]);

    const { mutateAsync: addMetaAiDetailsMutate } = useMutation({
        mutationKey: ["addMetaAiDetails"],
        mutationFn: AddOmniDetails,
        onSuccess: () => {
            setShowLoader(false);
            showSuccessToast("Omni Channel details saved successfully");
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
            omni_details: {
                meta_app_id: data?.metaAppId || "",
                meta_graph_url: data?.metaGraphUrl || "",
                meta_oauth_version: data?.metaOauthVersion || "",
                meta_business_id: data?.metaBusinessId || "",
                meta_config_id_whatsapp: data?.metaConfigIdWhatsapp || "",
                meta_config_id_instagram: data?.metaConfigIdInstagram || "",
                meta_config_id_messenger: data?.metaConfigIdMessenger || "",
                ...(data?.metaAppSecret && {
                    meta_app_secret: data.metaAppSecret,
                }),
                ...(data?.webhookVerifyToken && {
                    webhook_verify_token: data.webhookVerifyToken,
                }),
                ...(data?.systemToken && { system_token: data.systemToken }),
            },
        };

        addMetaAiDetailsMutate(payload);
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
                                    {...register("metaAppId")}
                                    error={errors?.metaAppId?.message}
                                    label={"Meta App ID"}
                                    placeholder={"Enter Meta App ID"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                />
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("systemToken")}
                                    error={errors?.systemToken?.message}
                                    label={"System Token"}
                                    placeholder={"Enter System Token"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                    type="password"
                                />
                                {hasMetaAiDetails && existingSystemToken && (
                                    <div className="mt-2 rounded-md border border-grey-300 bg-grey-100 px-3 py-2">
                                        <p className="text-[11px] font-medium text-grey-600">
                                            Existing System Token
                                        </p>
                                        <p className="text-xs text-grey-800 mt-1 break-all font-mono">
                                            {`***${String(existingSystemToken).slice(-4)}`}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("metaAppSecret")}
                                    error={errors?.metaAppSecret?.message}
                                    label={"Meta App Secret"}
                                    placeholder={"Enter Meta App Secret"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                    type="password"
                                />
                                {hasMetaAiDetails && existingMetaAppSecret && (
                                    <div className="mt-2 rounded-md border border-grey-300 bg-grey-100 px-3 py-2">
                                        <p className="text-[11px] font-medium text-grey-600">Existing Secret</p>
                                        <p className="text-xs text-grey-800 mt-1 break-all font-mono">
                                            {`***${existingMetaAppSecret.slice(-4)}`}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("metaGraphUrl")}
                                    error={errors?.metaGraphUrl?.message}
                                    label={"Meta Graph URL"}
                                    placeholder={"Enter Meta Graph URL"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                />
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("webhookVerifyToken")}
                                    error={errors?.webhookVerifyToken?.message}
                                    label={"Webhook Verify Token"}
                                    placeholder={"Enter Webhook Verify Token"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                    type="password"
                                />
                                {hasMetaAiDetails && existingWebhookVerifyToken && (
                                    <div className="mt-2 rounded-md border border-grey-300 bg-grey-100 px-3 py-2">
                                        <p className="text-[11px] font-medium text-grey-600">Existing Token</p>
                                        <p className="text-xs text-grey-800 mt-1 break-all font-mono">
                                            {`***${existingWebhookVerifyToken.slice(-4)}`}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("metaOauthVersion")}
                                    error={errors?.metaOauthVersion?.message}
                                    label={"Meta OAuth Version"}
                                    placeholder={"Enter Meta OAuth Version"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                />
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("metaBusinessId")}
                                    error={errors?.metaBusinessId?.message}
                                    label={"Meta Business ID"}
                                    placeholder={"Enter Meta Business ID"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                />
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("metaConfigIdWhatsapp")}
                                    error={errors?.metaConfigIdWhatsapp?.message}
                                    label={"Meta Config ID WhatsApp"}
                                    placeholder={"Enter Meta Config ID WhatsApp"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                />
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("metaConfigIdInstagram")}
                                    error={errors?.metaConfigIdInstagram?.message}
                                    label={"Meta Config ID Instagram"}
                                    placeholder={"Enter Meta Config ID Instagram"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                />
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("metaConfigIdMessenger")}
                                    error={errors?.metaConfigIdMessenger?.message}
                                    label={"Meta Config ID Messenger"}
                                    placeholder={"Enter Meta Config ID Messenger"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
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

export default AddMetaAiDetailsDrawer;
