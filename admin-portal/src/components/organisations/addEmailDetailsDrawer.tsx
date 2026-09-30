// @ts-nocheck
import { FC, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDispatch, useSelector } from "react-redux";
import { setCloseDrawer } from "../../services/redux/drawerSlice";
import TextInput from "../TextInput";
import CustomSelect from "../CustomSelect";
import CommonButton from "../CommonButton";
import { showSuccessToast } from "../../Widgets/Toaster";
import { yupResolver } from "@hookform/resolvers/yup";
import * as yup from "yup";
import { insertRates, updateRates } from "../Rates/action";
import { UpdateEmailDetails } from "./actions";
import { X } from "lucide-react";
import conf from "@/conf";

const getEmailDetailsSchema = (existingSendgridApiKey = "") => yup.object().shape({
    emailProvider: yup.string().oneOf(["SMTP", "SENDGRID"]).required("Email provider is required"),
    sendgridApiKey: yup.string().when("emailProvider", {
        is: "SENDGRID",
        then: (schema) => schema
            .trim()
            .test(
                "required-or-existing",
                "SendGrid API key is required",
                (value) => Boolean(value || existingSendgridApiKey)
            ),
        otherwise: (schema) => schema.notRequired(),
    }),
    // SMTP Details
    userName: yup.string().when("emailProvider", {
        is: "SMTP",
        then: (schema) => schema.required("User name is required"),
        otherwise: (schema) => schema.notRequired(),
    }),
    senderEmail: yup.string().required("Sender email is required").email("Sender email must be a valid email"),
    password: yup.string().when("emailProvider", {
        is: "SMTP",
        then: (schema) => schema.required("Password is required"),
        otherwise: (schema) => schema.notRequired(),
    }),
    // Email Details
    // from: yup.string().required("From name is required"),
    regardsFrom: yup.string().required("Regards name is required"),
    address: yup.string().required("Address is required"),
    copyRightName: yup.string().required("Copy right name is required"),
    invoiceEmail: yup.string().required("Invoice/Support email is required").email("Invoice/Support email must be a valid email"),
    facebookLink: yup.string().nullable().transform((curr, orig) => (orig === "" ? null : curr)).url("Facebook link must be a valid URL"),
    linkedinLink: yup.string().nullable().transform((curr, orig) => (orig === "" ? null : curr)).url("LinkedIn link must be a valid URL"),
    twitterLink: yup.string().nullable().transform((curr, orig) => (orig === "" ? null : curr)).url("Twitter link must be a valid URL"),
    youtubeLink: yup.string().nullable().transform((curr, orig) => (orig === "" ? null : curr)).url("YouTube link must be a valid URL"),
    appStoreLink: yup.string().nullable().transform((curr, orig) => (orig === "" ? null : curr)).url("App Store link must be a valid URL"),
    googlePlayLink: yup.string().nullable().transform((curr, orig) => (orig === "" ? null : curr)).url("Google Play link must be a valid URL"),
    facebookFile: yup.mixed().nullable(),
    linkedinFile: yup.mixed().nullable(),
    twitterFile: yup.mixed().nullable(),
    youtubeFile: yup.mixed().nullable(),
    appStoreFile: yup.mixed().nullable(),
    googlePlayFile: yup.mixed().nullable(),
});
const AddEmailDetailsDrawer: FC = ({ onClose = () => null, initialData = null }: any) => {
    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const existingSendgridApiKey = initialData?.sendgrid_api_key || "";
    const hasEmailPreferences = Boolean(
        initialData?.email_provider ||
        initialData?.sender_email ||
        initialData?.username ||
        initialData?.invoice_email
    );
    console.log(initialData, 'initialData');

    const {
        register,
        setValue,
        watch,
        formState: { errors },
        handleSubmit,
    } = useForm({
        defaultValues: {
            emailProvider: "SMTP",
            sendgridApiKey: "",
            userName: "",
            senderEmail: "",
            password: "",
            // from: "",
            regardsFrom: "",
            address: "",
            copyRightName: "",
            invoiceEmail: "",
            facebookLink: "",
            linkedinLink: "",
            twitterLink: "",
            youtubeLink: "",
            appStoreLink: "",
            googlePlayLink: "",
            facebookFile: null,
            linkedinFile: null,
            twitterFile: null,
            youtubeFile: null,
            appStoreFile: null,
            googlePlayFile: null,
        },
        resolver: yupResolver(getEmailDetailsSchema(existingSendgridApiKey)),
    });

    const facebookFile = watch("facebookFile");
    const linkedinFile = watch("linkedinFile");
    const twitterFile = watch("twitterFile");
    const youtubeFile = watch("youtubeFile");
    const appStoreFile = watch("appStoreFile");
    const googlePlayFile = watch("googlePlayFile");
    const emailProvider = watch("emailProvider");

    const getPreviewUrl = (file: File | string | null): string | null => {
        if (!file) return null;
        if (typeof file === "string") return file;
        try {
            return URL.createObjectURL(file);
        } catch (e) {
            return null;
        }
    };

    useEffect(() => {
        if (initialData) {
            setValue("emailProvider", initialData?.email_provider || "SMTP");
            setValue("userName", initialData?.username);
            setValue("senderEmail", initialData?.sender_email);
            setValue("password", initialData?.password);
            // setValue("from", initialData?.from);
            setValue("regardsFrom", initialData?.regards);
            setValue("address", initialData?.address);
            setValue("copyRightName", initialData?.copyrights);
            setValue("invoiceEmail", initialData?.invoice_email);
            setValue("facebookLink", initialData?.facebook_link || "");
            setValue("linkedinLink", initialData?.linkedin_link || "");
            setValue("twitterLink", initialData?.twitter_link || "");
            setValue("youtubeLink", initialData?.youtube_link || "");
            setValue("appStoreLink", initialData?.app_store_link || "");
            setValue("googlePlayLink", initialData?.google_play_link || "");
            setValue("facebookFile", initialData?.facebook_logo ? `${conf.VITE_API_BASE_URL}/${initialData?.facebook_logo}` : null);
            setValue("linkedinFile", initialData?.linkedin_logo ? `${conf.VITE_API_BASE_URL}/${initialData?.linkedin_logo}` : null);
            setValue("twitterFile", initialData?.twitter_logo ? `${conf.VITE_API_BASE_URL}/${initialData?.twitter_logo}` : null);
            setValue("youtubeFile", initialData?.youtube_logo ? `${conf.VITE_API_BASE_URL}/${initialData?.youtube_logo}` : null);
            setValue("appStoreFile", initialData?.app_store_logo ? `${conf.VITE_API_BASE_URL}/${initialData?.app_store_logo}` : null);
            setValue("googlePlayFile", initialData?.google_play_logo ? `${conf.VITE_API_BASE_URL}/${initialData?.google_play_logo}` : null);
        }
    }, [initialData]);



    const { mutate: updateEmailDetailsMutate, isPending: isEmailDetailsPending } = useMutation({
        mutationKey: ["updateEmailDetails"],
        mutationFn: UpdateEmailDetails,
        onSuccess: () => {
            showSuccessToast("Email Details Updated Successfully");
            queryClient.invalidateQueries({ queryKey: ["getOrganisationList"] });
            dispatch(setCloseDrawer());
        },
    });
    const onSubmit = async (data) => {
        const formData = new FormData();
        formData.append("email_provider", data?.emailProvider || "SMTP");
        if (data?.sendgridApiKey) {
            formData.append("sendgrid_api_key", data.sendgridApiKey);
        }
        formData.append("username", data?.userName || "");
        formData.append("sender_email", data?.senderEmail || "");
        formData.append("password", data?.password || "");
        formData.append("regards", data?.regardsFrom || "");
        formData.append("address", data?.address || "");
        formData.append("copyrights", data?.copyRightName || "");
        formData.append("invoice_email", data?.invoiceEmail || "");
        formData.append("facebook_link", data?.facebookLink || "");
        formData.append("linkedin_link", data?.linkedinLink || "");
        formData.append("twitter_link", data?.twitterLink || "");
        formData.append("youtube_link", data?.youtubeLink || "");
        formData.append("app_store_link", data?.appStoreLink || "");
        formData.append("google_play_link", data?.googlePlayLink || "");

        if (data?.facebookFile instanceof File)
            formData.append("facebook_logo", data?.facebookFile, data?.facebookFile?.name);
        if (data?.linkedinFile instanceof File)
            formData.append("linkedin_logo", data?.linkedinFile, data?.linkedinFile?.name);
        if (data?.twitterFile instanceof File)
            formData.append("twitter_logo", data?.twitterFile, data?.twitterFile?.name);
        if (data?.youtubeFile instanceof File)
            formData.append("youtube_logo", data?.youtubeFile, data?.youtubeFile?.name);
        if (data?.appStoreFile instanceof File)
            formData.append("app_store_logo", data?.appStoreFile, data?.appStoreFile?.name);
        if (data?.googlePlayFile instanceof File)
            formData.append("google_play_logo", data?.googlePlayFile, data?.googlePlayFile?.name);

        updateEmailDetailsMutate({
            data: formData,
            id: initialData?.uuid,
        });
    };

    return (
        <div className="flex flex-col gap-3 px-3 pt-2">
            <div className={`flex flex-col gap-4`}>
                <div
                    className={`flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto`}
                >
                    <>
                        <div
                            className={`flex items-center justify-center bg-grey-100 flex-col gap-4 w-full p-4`}
                        >
                            <h3 className="text-base! font-medium text-primary  border-gray-200 pb-3">
                                Email Provider Details
                            </h3>

                            <div className="flex w-full gap-2">
                                <CustomSelect
                                    label="Email Provider"
                                    value={{ label: emailProvider, value: emailProvider }}
                                    options={[
                                        { label: "SMTP", value: "SMTP" },
                                        { label: "SendGrid", value: "SENDGRID" },
                                    ]}
                                    onChange={(option) => {
                                        setValue("emailProvider", option?.value || "SMTP", { shouldValidate: true });
                                    }}
                                    error={errors?.emailProvider?.message}
                                    hideCloseIcon
                                />
                            </div>

                            {emailProvider === "SENDGRID" ? (
                                <div className="flex w-full gap-2">
                                    <div className="w-full">
                                        <TextInput
                                            {...register("sendgridApiKey")}
                                            type="password"
                                            autoComplete="new-password"
                                            error={errors?.sendgridApiKey?.message}
                                            label="SendGrid API Key"
                                            placeholder={existingSendgridApiKey
                                                ? "Leave blank to keep existing API key"
                                                : "Enter SendGrid API Key"}
                                            mainClasses="w-full"
                                        />
                                        {existingSendgridApiKey ? (
                                            <div className="mt-2 rounded-md border border-grey-300 bg-grey-100 px-3 py-2">
                                                <p className="text-[11px] font-medium text-grey-600">
                                                    Existing SendGrid API Key
                                                </p>
                                                <p className="mt-1 break-all font-mono text-xs text-grey-800">
                                                    {`****${String(existingSendgridApiKey).slice(-4)}`}
                                                </p>
                                            </div>
                                        ) : null}
                                    </div>
                                </div>
                            ) : (
                                <>
                                    <div className="flex w-full gap-2 ">
                                        <TextInput
                                            {...register("userName")}
                                            error={errors?.userName?.message}
                                            label={"User Name"}
                                            placeholder={"Enter User Name"}
                                            mainClasses={"w-full"}
                                        />
                                    </div>
                                    <div className="flex w-full gap-2 ">
                                        <TextInput
                                            {...register("password")}
                                            error={errors?.password?.message}
                                            label={"Password"}
                                            placeholder={"Enter Password"}
                                            mainClasses={"w-full"}
                                        />
                                    </div>
                                </>
                            )}

                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("senderEmail")}
                                    error={errors?.senderEmail?.message}
                                    label={"Sender Email"}
                                    placeholder={"Enter Sender Email"}
                                    mainClasses={"w-full"}
                                />
                            </div>

                            <h3 className="text-base! font-medium text-primary  border-gray-200 pb-3">
                                Email Details
                            </h3>
                            {/* <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("from")}
                                    error={errors?.from?.message}
                                    label={" From name"}
                                    placeholder={"Enter From name"}
                                    mainClasses={"w-full"}
                                />
                            </div> */}
                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("regardsFrom")}
                                    error={errors?.regardsFrom?.message}
                                    label={"Regards name"}
                                    placeholder={"Enter Regards name"}
                                    mainClasses={"w-full"}
                                />
                            </div>
                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("address")}
                                    error={errors?.address?.message}
                                    label={"Address"}
                                    placeholder={"Enter Address"}
                                    mainClasses={"w-full"}
                                />

                            </div>

                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("copyRightName")}
                                    error={errors?.copyRightName?.message}
                                    label={"Copy Right Name"}
                                    placeholder={"Enter Copy Right Name"}
                                    mainClasses={"w-full"}
                                />

                            </div>

                            <h3 className="text-base! font-medium text-primary  border-gray-200 pb-3">
                                Invoice Details
                            </h3>

                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("invoiceEmail")}
                                    error={errors?.invoiceEmail?.message}
                                    label={"Invoice/Support Email"}
                                    placeholder={"Enter Invoice/Support Email"}
                                    mainClasses={"w-full"}
                                />

                            </div>

                            <h3 className="text-base! font-medium text-primary  border-gray-200 pb-3">
                                Social Media Details
                            </h3>

                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("facebookLink")}
                                    error={errors?.facebookLink?.message}
                                    label={"Facebook Link"}
                                    placeholder={"Enter Facebook Link"}
                                    mainClasses={"w-full"}
                                />
                            </div>
                            <div className="flex flex-col gap-2 w-full">
                                <TextInput
                                    label="Facebook Logo"
                                    extraClasses="text-sm"
                                    id="file-upload-facebook-file"
                                    type="file"
                                    mainClasses={`w-full ${facebookFile ? "opacity-50 cursor-not-allowed" : ""}`}
                                    accept="image/*"
                                    disabled={!!facebookFile}
                                    {...register("facebookFile")}
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        setValue("facebookFile", file, { shouldValidate: true });
                                    }}
                                    error={errors?.facebookFile?.message}
                                />
                                {facebookFile && (
                                    <div className="relative w-fit group mt-2">
                                        <img
                                            src={getPreviewUrl(facebookFile) || ""}
                                            alt="Facebook Logo Preview"
                                            className="w-10 object-contain rounded-md border border-gray-200 p-1 bg-white"
                                        />
                                        <span
                                            className="w-5 h-5 cursor-pointer bg-red-200 text-red-600 rounded-full flex items-center justify-center p-1 absolute -top-1.5 -right-4"
                                            onClick={() => setValue("facebookFile", null, { shouldValidate: true })}
                                        >
                                            <X className="w-5" />
                                        </span>
                                    </div>
                                )}
                            </div>

                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("linkedinLink")}
                                    error={errors?.linkedinLink?.message}
                                    label={"LinkedIn Link"}
                                    placeholder={"Enter LinkedIn Link"}
                                    mainClasses={"w-full"}
                                />
                            </div>
                            <div className="flex flex-col gap-2 w-full">
                                <TextInput
                                    label="LinkedIn Logo"
                                    extraClasses="text-sm"
                                    id="file-upload-linkedin-file"
                                    type="file"
                                    mainClasses={`w-full ${linkedinFile ? "opacity-50 cursor-not-allowed" : ""}`}
                                    accept="image/*"
                                    disabled={!!linkedinFile}
                                    {...register("linkedinFile")}
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        setValue("linkedinFile", file, { shouldValidate: true });
                                    }}
                                    error={errors?.linkedinFile?.message}
                                />
                                {linkedinFile && (
                                    <div className="relative w-fit group mt-2">
                                        <img
                                            src={getPreviewUrl(linkedinFile) || ""}
                                            alt="LinkedIn Logo Preview"
                                            className="w-10 object-contain rounded-md border border-gray-200 p-1 bg-white"
                                        />
                                        <span
                                            className="w-5 h-5 cursor-pointer bg-red-200 text-red-600 rounded-full flex items-center justify-center p-1 absolute -top-1.5 -right-4"
                                            onClick={() => setValue("linkedinFile", null, { shouldValidate: true })}
                                        >
                                            <X className="w-5" />
                                        </span>
                                    </div>
                                )}
                            </div>

                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("twitterLink")}
                                    error={errors?.twitterLink?.message}
                                    label={"Twitter Link"}
                                    placeholder={"Enter Twitter Link"}
                                    mainClasses={"w-full"}
                                />
                            </div>
                            <div className="flex flex-col gap-2 w-full">
                                <TextInput
                                    label="Twitter Logo"
                                    extraClasses="text-sm"
                                    id="file-upload-twitter-file"
                                    type="file"
                                    mainClasses={`w-full ${twitterFile ? "opacity-50 cursor-not-allowed" : ""}`}
                                    accept="image/*"
                                    disabled={!!twitterFile}
                                    {...register("twitterFile")}
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        setValue("twitterFile", file, { shouldValidate: true });
                                    }}
                                    error={errors?.twitterFile?.message}
                                />
                                {twitterFile && (
                                    <div className="relative w-fit group mt-2">
                                        <img
                                            src={getPreviewUrl(twitterFile) || ""}
                                            alt="Twitter Logo Preview"
                                            className="w-10 object-contain rounded-md border border-gray-200 p-1 bg-white"
                                        />
                                        <span
                                            className="w-5 h-5 cursor-pointer bg-red-200 text-red-600 rounded-full flex items-center justify-center p-1 absolute -top-1.5 -right-4"
                                            onClick={() => setValue("twitterFile", null, { shouldValidate: true })}
                                        >
                                            <X className="w-5" />
                                        </span>
                                    </div>
                                )}
                            </div>

                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("youtubeLink")}
                                    error={errors?.youtubeLink?.message}
                                    label={"YouTube Link"}
                                    placeholder={"Enter YouTube Link"}
                                    mainClasses={"w-full"}
                                />
                            </div>
                            <div className="flex flex-col gap-2 w-full">
                                <TextInput
                                    label="YouTube Logo"
                                    extraClasses="text-sm"
                                    id="file-upload-youtube-file"
                                    type="file"
                                    mainClasses={`w-full ${youtubeFile ? "opacity-50 cursor-not-allowed" : ""}`}
                                    accept="image/*"
                                    disabled={!!youtubeFile}
                                    {...register("youtubeFile")}
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        setValue("youtubeFile", file, { shouldValidate: true });
                                    }}
                                    error={errors?.youtubeFile?.message}
                                />
                                {youtubeFile && (
                                    <div className="relative w-fit group mt-2">
                                        <img
                                            src={getPreviewUrl(youtubeFile) || ""}
                                            alt="YouTube Logo Preview"
                                            className="w-10 object-contain rounded-md border border-gray-200 p-1 bg-white"
                                        />
                                        <span
                                            className="w-5 h-5 cursor-pointer bg-red-200 text-red-600 rounded-full flex items-center justify-center p-1 absolute -top-1.5 -right-4"
                                            onClick={() => setValue("youtubeFile", null, { shouldValidate: true })}
                                        >
                                            <X className="w-5" />
                                        </span>
                                    </div>
                                )}
                            </div>

                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("appStoreLink")}
                                    error={errors?.appStoreLink?.message}
                                    label={"App Store Link"}
                                    placeholder={"Enter App Store Link"}
                                    mainClasses={"w-full"}
                                />
                            </div>
                            <div className="flex flex-col gap-2 w-full">
                                <TextInput
                                    label="App Store Logo"
                                    extraClasses="text-sm"
                                    id="file-upload-app-store-file"
                                    type="file"
                                    mainClasses={`w-full ${appStoreFile ? "opacity-50 cursor-not-allowed" : ""}`}
                                    accept="image/*"
                                    disabled={!!appStoreFile}
                                    {...register("appStoreFile")}
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        setValue("appStoreFile", file, { shouldValidate: true });
                                    }}
                                    error={errors?.appStoreFile?.message}
                                />
                                {appStoreFile && (
                                    <div className="relative w-fit group mt-2">
                                        <img
                                            src={getPreviewUrl(appStoreFile) || ""}
                                            alt="App Store Logo Preview"
                                            className="w-10 object-contain rounded-md border border-gray-200 p-1 bg-white"
                                        />
                                        <span
                                            className="w-5 h-5 cursor-pointer bg-red-200 text-red-600 rounded-full flex items-center justify-center p-1 absolute -top-1.5 -right-4"
                                            onClick={() => setValue("appStoreFile", null, { shouldValidate: true })}
                                        >
                                            <X className="w-5" />
                                        </span>
                                    </div>
                                )}
                            </div>

                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    {...register("googlePlayLink")}
                                    error={errors?.googlePlayLink?.message}
                                    label={"Google Play Link"}
                                    placeholder={"Enter Google Play Link"}
                                    mainClasses={"w-full"}
                                />
                            </div>
                            <div className="flex flex-col gap-2 w-full">
                                <TextInput
                                    label="Google Play Logo"
                                    extraClasses="text-sm"
                                    id="file-upload-google-play-file"
                                    type="file"
                                    mainClasses={`w-full ${googlePlayFile ? "opacity-50 cursor-not-allowed" : ""}`}
                                    accept="image/*"
                                    disabled={!!googlePlayFile}
                                    {...register("googlePlayFile")}
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        setValue("googlePlayFile", file, { shouldValidate: true });
                                    }}
                                    error={errors?.googlePlayFile?.message}
                                />
                                {googlePlayFile && (
                                    <div className="relative w-fit group mt-2">
                                        <img
                                            src={getPreviewUrl(googlePlayFile) || ""}
                                            alt="Google Play Logo Preview"
                                            className="w-10 object-contain rounded-md border border-gray-200 p-1 bg-white"
                                        />
                                        <span
                                            className="w-5 h-5 cursor-pointer bg-red-200 text-red-600 rounded-full flex items-center justify-center p-1 absolute -top-1.5 -right-4"
                                            onClick={() => setValue("googlePlayFile", null, { shouldValidate: true })}
                                        >
                                            <X className="w-5" />
                                        </span>
                                    </div>
                                )}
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
                    disabled={isEmailDetailsPending}
                    onClick={() => {
                        dispatch(setCloseDrawer());
                        if (onClose) {
                            onClose();
                        }
                    }}
                />
                <CommonButton
                    submitText={hasEmailPreferences ? "Update" : "Save"}
                    btnType="submit"
                    border="border-grey-500/30"
                    textColor="text-white"
                    bgColor="bg-[#009FC9]"
                    extraClasses={`${isEmailDetailsPending ? "cursor-not-allowed" : "cursor-pointer"} bg-[#009FC9] text-white`}
                    hoverBgColor="hover:bg-[#009FC9]/80"
                    onClick={() => handleSubmit(onSubmit)()}
                    disabled={isEmailDetailsPending}
                    isPending={isEmailDetailsPending}
                />
            </div>
        </div>
    );
};

export default AddEmailDetailsDrawer;
