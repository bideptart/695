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
import { AddTelnyxDetails } from "./actions";

const getTelnyxDetailsSchema = (existingApiKey) => yup.object().shape({
    telnyxApiKey: yup
        .string()
        .trim()
        .test(
            "required-or-existing",
            "Telnyx API key is required",
            (value) => Boolean(value || existingApiKey)
        ),
    telnyxFaxConnectionId: yup
        .string()
        .trim()
        .required("Telnyx fax connection ID is required"),
});

const AddTelnyxDetailsDrawer: FC = ({ onClose = () => null, initialData = null }: any) => {
    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const [showLoader, setShowLoader] = useState(false);
    const telnyxDetails = initialData?.telnyx_details || {};
    const existingApiKey =
        telnyxDetails?.telnyx_api_key || telnyxDetails?.clientSecret || "";

    const {
        register,
        setValue,
        formState: { errors },
        handleSubmit,
    } = useForm({
        defaultValues: {
            telnyxApiKey: "",
            telnyxFaxConnectionId: "",
        },
        resolver: yupResolver(getTelnyxDetailsSchema(existingApiKey)),
    });

    useEffect(() => {
        setValue(
            "telnyxFaxConnectionId",
            telnyxDetails?.telnyx_fax_connection_id || ""
        );
    }, [setValue, telnyxDetails?.telnyx_fax_connection_id]);

    const { mutate: addTelnyxDetailsMutate } = useMutation({
        mutationKey: ["addTelnyxDetails"],
        mutationFn: AddTelnyxDetails,
        onSuccess: () => {
            setShowLoader(false);
            showSuccessToast("Telnyx details saved successfully");
            queryClient.invalidateQueries({ queryKey: ["getOrganisationList"] });
            dispatch(setCloseDrawer());
        },
        onError: () => {
            setShowLoader(false);
        },
    });

    const onSubmit = (data) => {
        setShowLoader(true);
        addTelnyxDetailsMutate({
            uuid: initialData?.uuid || "",
            telnyx_details: {
                telnyx_fax_connection_id: data.telnyxFaxConnectionId,
                ...(data.telnyxApiKey && { telnyx_api_key: data.telnyxApiKey }),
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
                                    {...register("telnyxApiKey")}
                                    error={errors?.telnyxApiKey?.message}
                                    label={"Telnyx API Key"}
                                    placeholder={"Enter Telnyx API Key"}
                                    mainClasses={"w-full"}
                                    autoComplete="new-password"
                                    type="password"
                                />
                                {existingApiKey && (
                                    <div className="mt-2 rounded-md border border-grey-300 bg-grey-100 px-3 py-2">
                                        <p className="text-[11px] font-medium text-grey-600">
                                            Existing API Key
                                        </p>
                                        <p className="text-xs text-grey-800 mt-1 break-all font-mono">
                                            {`****${String(existingApiKey).slice(-4)}`}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="flex w-full gap-2">
                            <div className="w-full">
                                <TextInput
                                    {...register("telnyxFaxConnectionId")}
                                    error={errors?.telnyxFaxConnectionId?.message}
                                    label={"Telnyx Fax Connection ID"}
                                    placeholder={"Enter Telnyx Fax Connection ID"}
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

export default AddTelnyxDetailsDrawer;
