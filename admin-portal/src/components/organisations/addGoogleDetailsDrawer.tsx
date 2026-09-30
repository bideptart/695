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
import { AddGoogleDetails } from "./actions";

const normalizeGoogleDetails = (input) => {
    if (input?.google_details && typeof input.google_details === "object") {
        return input.google_details;
    }
    return input;
};

const googleDetailsSchema = yup.object().shape({
    googleDetails: yup
        .string()
        .required("Google details JSON is required")
        .test("valid-google-details", "JSON must include a valid `web` object", (value) => {
            if (!value) {
                return false;
            }
            try {
                const parsed = normalizeGoogleDetails(JSON.parse(value));
                return Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed?.web);
            } catch (error) {
                return false;
            }
        }),
});

const AddGoogleDetailsDrawer: FC = ({ onClose = () => null, initialData = null }: any) => {
    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const [showLoader, setShowLoader] = useState(false);

    const {
        register,
        setValue,
        formState: { errors },
        handleSubmit,
    } = useForm({
        defaultValues: {
            googleDetails: "",
        },
        resolver: yupResolver(googleDetailsSchema),
    });

    useEffect(() => {
        if (initialData?.google_details) {
            setValue("googleDetails", JSON.stringify(initialData.google_details, null, 2));
        }
    }, [initialData, setValue]);

    const { mutateAsync: addGoogleDetailsMutate } = useMutation({
        mutationKey: ["addGoogleDetails"],
        mutationFn: AddGoogleDetails,
        onSuccess: () => {
            setShowLoader(false);
            showSuccessToast("Google details saved successfully");
            queryClient.invalidateQueries({ queryKey: ["getOrganisationList"] });
            dispatch(setCloseDrawer());
        },
        onError: () => {
            setShowLoader(false);
        },
    });

    const onSubmit = async (data) => {
        setShowLoader(true);
        const parsedDetails = normalizeGoogleDetails(JSON.parse(data?.googleDetails || "{}"));
        const payload = {
            uuid: initialData?.uuid || "",
            google_details: parsedDetails,
        };

        addGoogleDetailsMutate(payload);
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
                                    {...register("googleDetails")}
                                    error={errors?.googleDetails?.message}
                                    label={"Google Details JSON"}
                                    placeholder={'Paste JSON here. Example: { "web": { "client_id": "...", "project_id": "...", "auth_uri": "...", "token_uri": "...", "auth_provider_x509_cert_url": "...", "client_secret": "...", "redirect_uris": ["..."], "javascript_origins": ["..."] } }'}
                                    multiline={true}
                                    rows={18}
                                    style={{ height: "420px", overflowY: "auto", resize: "none" }}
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

export default AddGoogleDetailsDrawer;
