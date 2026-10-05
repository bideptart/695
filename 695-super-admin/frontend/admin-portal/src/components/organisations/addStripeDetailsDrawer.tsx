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
import { AddStripeDetails } from "./actions";

const getStripeDetailsSchema = (
    existingPublishKey,
    existingSecretKey,
    existingWebhookSecret
) => yup.object().shape({
    stripeAccountName: yup.string().nullable(),
    stripePublishKey: yup.string().test(
        "required-or-existing",
        "Stripe publish key is required",
        (value) => Boolean(value || existingPublishKey)
    ),
    stripeSecretKey: yup.string().test(
        "required-or-existing",
        "Stripe secret key is required",
        (value) => Boolean(value || existingSecretKey)
    ),
    stripeWebhookSecret: yup.string().test(
        "required-or-existing",
        "Stripe webhook secret is required",
        (value) => Boolean(value || existingWebhookSecret)
    ),
});

const AddStripeDetailsDrawer: FC = ({ onClose = () => null, initialData = null }: any) => {
    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const [showLoader, setShowLoader] = useState(false);
    const hasStripeDetails = Boolean(
        initialData?.stripe_account_name?.toString()?.trim() ||
        initialData?.stripe_publish_key?.toString()?.trim() ||
        initialData?.stripe_secret_key?.toString()?.trim() ||
        initialData?.stripe_webhook_secret?.toString()?.trim()
    );

    const {
        register,
        setValue,
        formState: { errors },
        handleSubmit,
    } = useForm({
        defaultValues: {
            stripeAccountName: "",
            stripePublishKey: "",
            stripeSecretKey: "",
            stripeWebhookSecret: "",
        },
        resolver: yupResolver(
            getStripeDetailsSchema(
                initialData?.stripe_publish_key,
                initialData?.stripe_secret_key,
                initialData?.stripe_webhook_secret
            )
        ),
    });

    useEffect(() => {
        if (hasStripeDetails) {
            setValue("stripeAccountName", initialData?.stripe_account_name || "");
        }
    }, [hasStripeDetails, initialData, setValue]);

    const { mutateAsync: addStripeDetailsMutate } = useMutation({
        mutationKey: ["addStripeDetails"],
        mutationFn: AddStripeDetails,
        onSuccess: () => {
            setShowLoader(false);
            showSuccessToast("Stripe details saved successfully");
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
            stripe_account_name: data?.stripeAccountName || "",
            ...(data?.stripePublishKey && {
                stripe_publish_key: data.stripePublishKey,
            }),
            ...(data?.stripeSecretKey && {
                stripe_secret_key: data.stripeSecretKey,
            }),
            ...(data?.stripeWebhookSecret && {
                stripe_webhook_secret: data.stripeWebhookSecret,
            }),
        };

        addStripeDetailsMutate(payload);
    };

    return (
        <div className="flex flex-col gap-3 px-3 pt-2">
            {showLoader && <FullPageLoader />}
            <div className="flex flex-col gap-4">
                <div
                    className="flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto"
                >
                    <div className="flex items-center justify-center bg-grey-100 flex-col gap-4 w-full p-4">
                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("stripeAccountName")}
                                    error={errors?.stripeAccountName?.message}
                                    label={"Stripe Account Name"}
                                    placeholder={"Enter Stripe Account Name"}
                                    mainClasses={"w-full"}
                                    autoComplete="off"
                                />
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("stripePublishKey")}
                                    error={errors?.stripePublishKey?.message}
                                    label={"Stripe Publish Key"}
                                    placeholder={"Enter Stripe Publish Key"}
                                    mainClasses={"w-full"}
                                    autoComplete="off"
                                />
                                {hasStripeDetails && (
                                    <div className="mt-2 rounded-md border border-grey-300 bg-grey-100 px-3 py-2">
                                        <p className="text-[11px] font-medium text-grey-600">Existing Value</p>
                                        <p className="text-xs text-grey-800 mt-1 break-all font-mono">
                                            {initialData?.stripe_publish_key ? `***${initialData?.stripe_publish_key}` : "--"}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("stripeSecretKey")}
                                    error={errors?.stripeSecretKey?.message}
                                    label={"Stripe Secret Key"}
                                    placeholder={"Enter Stripe Secret Key"}
                                    mainClasses={"w-full"}
                                    autoComplete="off"
                                />
                                {hasStripeDetails && (
                                    <div className="mt-2 rounded-md border border-grey-300 bg-grey-100 px-3 py-2">
                                        <p className="text-[11px] font-medium text-grey-600">Existing Value</p>
                                        <p className="text-xs text-grey-800 mt-1 break-all font-mono">
                                            {initialData?.stripe_secret_key ? `***${initialData?.stripe_secret_key}` : "--"}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("stripeWebhookSecret")}
                                    error={errors?.stripeWebhookSecret?.message}
                                    label={"Stripe Webhook Secret"}
                                    placeholder={"Enter Stripe Webhook Secret"}
                                    mainClasses={"w-full"}
                                    autoComplete="off"
                                />
                                {hasStripeDetails && (
                                    <div className="mt-2 rounded-md border border-grey-300 bg-grey-100 px-3 py-2">
                                        <p className="text-[11px] font-medium text-grey-600">Existing Value</p>
                                        <p className="text-xs text-grey-800 mt-1 break-all font-mono">
                                            {initialData?.stripe_webhook_secret ? `***${initialData?.stripe_webhook_secret}` : "--"}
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

export default AddStripeDetailsDrawer;
