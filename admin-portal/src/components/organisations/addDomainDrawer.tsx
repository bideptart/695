// @ts-nocheck
import { useState, FC, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDispatch } from "react-redux";
import { setCloseDrawer } from "../../services/redux/drawerSlice";
import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import FullPageLoader from "../FullPageLoader";
import { showSuccessToast } from "../../Widgets/Toaster";
import { yupResolver } from "@hookform/resolvers/yup";
import * as yup from "yup";
import { AddOrganisation, UpdateOrganisation } from "./actions";

const domainSchema = yup.object().shape({
    domainName: yup
        .string()
        .required("Domain name is required"),
    source: yup.string().required("Source name is required"),
    apiUrl: yup
        .string()
        .required("API URL is required")
        .url("API URL must be a valid URL (e.g. https://api.example.com)"),
});


const AddDomainDrawer: FC = ({ onClose = () => null, initialData = null }: any) => {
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
            domainName: "",
            source: "",
            apiUrl: "",
        },
        resolver: yupResolver(domainSchema),
    });
    console.log(initialData);
    useEffect(() => {
        if (initialData) {
            setValue("domainName", (initialData?.sub_domain || "").replace(/^https?:\/\//i, ""));
            setValue("source", initialData?.source_name);
            setValue("apiUrl", initialData?.api_url || "");

        }
    }, [initialData]);

    const { mutateAsync: insertOrganisation } = useMutation({
        mutationFn: AddOrganisation,
        onSuccess: () => {
            setShowLoader(false);
            queryClient.invalidateQueries({ queryKey: ["getOrganisationList"] });
            showSuccessToast("Organisation Added Successfully");
            dispatch(setCloseDrawer());
        },
        onError: () => {
            setShowLoader(false);
        },
    });

    const { mutateAsync: updateOrganisation } = useMutation({
        mutationFn: UpdateOrganisation,
        onSuccess: () => {
            setShowLoader(false);
            showSuccessToast("Organisation Updated Successfully");
            queryClient.invalidateQueries({ queryKey: ["getOrganisationList"] });
            dispatch(setCloseDrawer());
        },
        onError: () => {
            setShowLoader(false);
        },
    });
    const onSubmit = async (data) => {
        console.log(data);
        const cleanedDomain = (data?.domainName || "").trim();
        const formattedDomain = /^https?:\/\//i.test(cleanedDomain)
            ? cleanedDomain
            : `https://${cleanedDomain}`;
        const payload = {
            source_name: data?.source,
            domain: formattedDomain,
            api_url: data?.apiUrl,
        }
        if (initialData?.uuid) {
            updateOrganisation({ data: payload, id: initialData?.uuid })
        } else {
            insertOrganisation(payload)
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
                                <TextInput
                                    {...register("domainName")}
                                    error={errors?.domainName?.message}
                                    label={"Domain name"}
                                    placeholder={"example.com"}
                                    mainClasses={"w-full"}
                                    Icon={
                                        <span className="h-full flex items-center pl-3 pr-1 border text-grey-700 text-sm bg-[#eef2f5] border-r-2 border-gray-200 rounded-l-lg">
                                            https://
                                        </span>
                                    }
                                    IconPosition={"left-0 inset-y-0"}
                                    inputClass={"pl-18 text-grey-700 placeholder:text-grey-500"}
                                />


                            </div>
                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("source")}
                                    error={errors?.source?.message}
                                    label={"Source name"}
                                    placeholder={"Enter Source name"}
                                    mainClasses={"w-full"}
                                />

                            </div>
                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("apiUrl")}
                                    error={errors?.apiUrl?.message}
                                    label={"API URL"}
                                    placeholder={"Enter API URL"}
                                    mainClasses={"w-full"}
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

export default AddDomainDrawer;
