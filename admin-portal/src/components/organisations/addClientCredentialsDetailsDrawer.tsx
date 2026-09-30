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

const AddClientCredentialsDetailsDrawer: FC = ({
    onClose = () => null,
    initialData = null,
    providerName,
    detailsKey,
    mutationFn,
    mutationKey,
}: any) => {
    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const [showLoader, setShowLoader] = useState(false);
    const details = initialData?.[detailsKey] || {};
    const existingClientSecret = details?.client_secret || "";

    const schema = yup.object().shape({
        clientId: yup.string().trim().required(`${providerName} client ID is required`),
        clientSecret: yup
            .string()
            .trim()
            .test(
                "required-or-existing",
                `${providerName} client secret is required`,
                (value) => Boolean(value || existingClientSecret)
            ),
    });

    const {
        register,
        setValue,
        formState: { errors },
        handleSubmit,
    } = useForm({
        defaultValues: {
            clientId: "",
            clientSecret: "",
        },
        resolver: yupResolver(schema),
    });

    useEffect(() => {
        setValue("clientId", details?.client_id || "");
    }, [details?.client_id, setValue]);

    const { mutate: addDetailsMutate } = useMutation({
        mutationKey: [mutationKey],
        mutationFn,
        onSuccess: () => {
            setShowLoader(false);
            showSuccessToast(`${providerName} details saved successfully`);
            queryClient.invalidateQueries({ queryKey: ["getOrganisationList"] });
            dispatch(setCloseDrawer());
        },
        onError: () => {
            setShowLoader(false);
        },
    });

    const onSubmit = (data) => {
        setShowLoader(true);
        addDetailsMutate({
            uuid: initialData?.uuid || "",
            [detailsKey]: {
                client_id: data.clientId,
                ...(data.clientSecret && { client_secret: data.clientSecret }),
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
                                    label={`${providerName} Client ID`}
                                    placeholder={`Enter ${providerName} Client ID`}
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
                                    label={`${providerName} Client Secret`}
                                    placeholder={`Enter ${providerName} Client Secret`}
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

export default AddClientCredentialsDetailsDrawer;
