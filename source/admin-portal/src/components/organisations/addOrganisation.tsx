// @ts-nocheck
import { useState, FC } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDispatch, useSelector } from "react-redux";
import {
    DepartmentIcon,
    Grid,
    Home,
    Phone,
    Reports,
    RiChatVoiceLine,
    Settings,
    UsersGroup,
    VideoCamera,
} from "../../assets/Icons";
import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import FullPageLoader from "../FullPageLoader";
import { showSuccessToast } from "../../Widgets/Toaster";
import { yupResolver } from "@hookform/resolvers/yup";
import * as yup from "yup";
import { X } from "lucide-react";
import { useLocation, useNavigate } from "react-router";
import { UpdateWebsiteDetails } from "./actions";
import conf from "@/conf";

const AddOrganisationDrawer: FC<any> = ({
    onClose = () => null,
    initialData = null,
}) => {
    const { state } = useLocation();


    const [showLoader, setShowLoader] = useState(false);

    const navigate = useNavigate();
    const { mutateAsync: updateWebsiteDetails, isPending: isSaving } = useMutation({
        mutationFn: UpdateWebsiteDetails,
        onSuccess: () => {
            setShowLoader(false);
            showSuccessToast("Website details updated successfully");
            navigate("/upsert-organisation-setting");
        },
        onError: () => {
            setShowLoader(false);
        },
    });

    const {
        register,
        watch,
        setValue,
        formState: { errors },
        handleSubmit,
    } = useForm({
        defaultValues: {
            name: state?.initialData?.domain || "",
            source: state?.initialData?.source_name || "",
            title: state?.initialData?.fav_title || "",
            primaryColor: state?.initialData?.primary_color || "#0079ff",
            secondaryColor: state?.initialData?.secondary_color || "#dbe9fc",
            activeSidebarColor: state?.initialData?.active_sidebar_color || "#0079ff",
            activeSidebarBgColor: state?.initialData?.active_sidebar_bg_color || "#dbe9fc",
            loginPageBgColor: state?.initialData?.login_page_bg_color || "#dbe9fc",
            favIcon: state?.initialData?.fav_icon ? `${conf.VITE_API_BASE_URL}/${state?.initialData?.fav_icon}` : null,
            loginImage: state?.initialData?.login_image ? `${conf.VITE_API_BASE_URL}/${state?.initialData?.login_image}` : null,
            largeLogo: state?.initialData?.large_logo ? `${conf.VITE_API_BASE_URL}/${state?.initialData?.large_logo}` : null,
            smallLogo: state?.initialData?.small_logo ? `${conf.VITE_API_BASE_URL}/${state?.initialData?.small_logo}` : null,
        },
        resolver: yupResolver(
            yup.object().shape({
                name: yup.string().required("Name is required"),
                source: yup.string().required("Source name is required"),
                title: yup.string().required("Fav icon title is required"),
                primaryColor: yup.string().required("Primary color is required"),
                secondaryColor: yup.string().required("Secondary color is required"),
                activeSidebarColor: yup.string().required("Active sidebar color is required"),
                activeSidebarBgColor: yup.string().required("Active sidebar background color is required"),
                loginPageBgColor: yup.string().required("Login page background color is required"),
                loginImage: yup.mixed().required("Login image is required"),
                largeLogo: yup.mixed().required("Large logo is required"),
                smallLogo: yup.mixed().required("Small logo is required"),
                favIcon: yup.mixed().required("Fav-icon is required"),
            }),
        ),
    });



    const primaryColor = watch("primaryColor") || "#0079ff";
    const secondaryColor = watch("secondaryColor") || "#dbe9fc";
    const activeSidebarColor = watch("activeSidebarColor") || "#0079ff";
    const activeSidebarBgColor = watch("activeSidebarBgColor") || "#dbe9fc";
    const loginPageBgColor = watch("loginPageBgColor") || "#dbe9fc";

    const loginImageFile = watch("loginImage");
    const largeLogoFile = watch("largeLogo");
    const smallLogoFile = watch("smallLogo");
    const favIconFile = watch("favIcon");


    // Handles both prefilled URL strings (existing data) and newly picked File objects
    const getPreviewUrl = (file: File | string | null): string | null => {
        if (!file) return null;
        if (typeof file === "string") return file;   // already a URL — use directly
        try {
            return URL.createObjectURL(file);        // new File from file picker
        } catch (e) {
            return null;
        }
    };

    const previewSidebarItems = [
        { label: "Home", icon: Home, active: true },
        { label: "Phone", icon: Phone },
        { label: "Chat", icon: RiChatVoiceLine },
        { label: "Video", icon: VideoCamera },
        { label: "Inbox", icon: Grid },
        { label: "Contact", icon: UsersGroup },
        { label: "Department", icon: DepartmentIcon },
        { label: "Campaign", icon: RiChatVoiceLine },
        { label: "Reports", icon: Reports },
    ];

    const previewHeaderIcons = [
        Phone,
        RiChatVoiceLine,
        VideoCamera,
        Grid,
        Settings,
    ];



    const onSubmit = async (data: any) => {
        try {
            setShowLoader(true);

            const formData = new FormData();

            // ── Text fields ───────────────────────────────────────────────

            formData.append("fav_title", data?.title || "");
            formData.append("primary_color", data?.primaryColor || "#0079ff");
            formData.append("secondary_color", data?.secondaryColor || "#dbe9fc");
            formData.append("active_sidebar_color", data?.activeSidebarColor || "#0079ff");
            formData.append("active_sidebar_bg_color", data?.activeSidebarBgColor || "#dbe9fc");
            formData.append("login_page_bg_color", data?.loginPageBgColor || "#dbe9fc");

            // ── Binary image files (only if user selected a new File) ─────
            if (data?.loginImage instanceof File)
                formData.append("login_image", data?.loginImage, data?.loginImage?.name);
            if (data?.largeLogo instanceof File)
                formData.append("large_logo", data?.largeLogo, data?.largeLogo?.name);
            if (data?.smallLogo instanceof File)
                formData.append("small_logo", data?.smallLogo, data?.smallLogo?.name);
            if (data?.favIcon instanceof File)
                formData.append("fav_icon", data?.favIcon, data?.favIcon?.name);

            await updateWebsiteDetails({
                data: formData,
                id: state?.initialData?.uuid,
            });
        } catch (error) {
            console.error(error);
        } finally {
            setShowLoader(false);
        }
    };

    return (
        <>
            <section className="w-full bg-white flex overflow-y-auto">
                <div className="container mx-auto py-3 max-w-full gap-4 flex flex-col">
                    <div className="flex flex-col gap-3 px-3 pt-2">
                        {showLoader && <FullPageLoader />}
                        <div className={`w-full flex flex-col gap-4`}>
                            <div
                                className={`w-full flex gap-3 h-[calc(100vh-9rem)]  overflow-y-auto`}
                            >
                                <div className="w-full max-w-[calc(100%-420px)] p-3 border border-gray-200 rounded-md theme-section">
                                    <div className="h-full min-h-[580px] rounded-xl border border-gray-200 overflow-hidden bg-[#F3F4F6]">
                                        <div className="h-16 bg-white border-b border-gray-200 px-4 py-2 flex items-center justify-between gap-3">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <div className="relative w-fit group">
                                                    <img
                                                        /* The placeholder used to be an image hosted on the QA site, so a
                                                           production console reached out to a staging host to draw its
                                                           own preview - and showed a broken image whenever QA was down. */
                                                        src={smallLogoFile ? getPreviewUrl(smallLogoFile) : "/assets/images/LogoIcon.svg"}
                                                        className="w-10"
                                                    />
                                                    <span className="w-5 h-5 hidden cursor-pointer  bg-red-200 text-red-600 rounded-full group-hover:flex  items-center justify-center p-1 absolute -top-1.5 -right-4">
                                                        <X className="w-5" />
                                                    </span>
                                                </div>

                                            </div>
                                            <div className="flex items-center gap-2">
                                                {previewHeaderIcons.map((HeaderIcon, index) => (
                                                    <span
                                                        key={`header-icon-${index}`}
                                                        className="w-8 h-8 rounded-full bg-[#F3F4F6] border border-gray-200 text-grey-600 flex items-center justify-center"
                                                    >
                                                        <HeaderIcon className="w-4 h-4" />
                                                    </span>
                                                ))}
                                                {/* <span className="px-2.5 py-1 text-xs font-medium text-grey-900 bg-[#F3F4F6] rounded-full">
                          $177.27
                        </span> */}
                                                <span
                                                    className="w-8 h-8 rounded-full text-white text-xs font-semibold flex items-center justify-center"
                                                    style={{ backgroundColor: primaryColor }}
                                                >
                                                    RK
                                                </span>
                                            </div>
                                        </div>
                                        <div className="h-[calc(100%-4rem)] flex">
                                            <div className="w-20 bg-white border-r border-gray-200 flex flex-col justify-between py-2">
                                                <div className="flex flex-col items-center gap-1 px-1">
                                                    {previewSidebarItems.map((item) => {
                                                        const MenuIcon = item.icon;
                                                        return (
                                                            <div
                                                                key={item.label}
                                                                className={`w-full rounded-md px-1 py-2 flex flex-col items-center gap-0.5 text-[10px] leading-3 ${item.active
                                                                    ? ""
                                                                    : "text-grey-600 hover:text-grey-700"
                                                                    }`}
                                                                style={
                                                                    item.active
                                                                        ? {
                                                                            backgroundColor: secondaryColor,
                                                                            color: primaryColor,
                                                                        }
                                                                        : undefined
                                                                }
                                                            >
                                                                <MenuIcon className="w-4 h-4" />
                                                                <span className="text-center">
                                                                    {item.label}
                                                                </span>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                                <div className="px-1">
                                                    <div className="w-full rounded-xl px-1 py-2 flex flex-col items-center gap-0.5 text-[10px] leading-3 text-grey-600">
                                                        <Settings className="w-4 h-4" />
                                                        <span>Admin</span>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="flex-1 flex items-center justify-center bg-[#F3F4F6]">
                                                <p className="text-xl font-semibold text-grey-900" style={{ color: primaryColor }}>
                                                    Theme Preview
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                                <div
                                    className={`flex  flex-col gap-2 w-full max-w-[420px]  p-3 border border-gray-200 rounded-md h-full`}
                                >
                                    <h3 className="text-base! font-medium text-primary border-b border-gray-200 pb-3">
                                        Customize Theme
                                    </h3>
                                    <div
                                        className={`flex  flex-col gap-3 w-full h-[calc(100vh-9rem)] pr-1  overflow-y-auto`}
                                    >
                                        <TextInput
                                            {...register("name")}
                                            label={"Domain name"}
                                            placeholder={"Enter Domain name"}
                                            mainClasses={""}
                                            disabled={true}
                                            error={errors?.name?.message}
                                        />
                                        <TextInput
                                            {...register("source")}
                                            label={"Source name"}
                                            disabled={true}
                                            placeholder={"Enter Source name"}
                                            mainClasses={""}
                                            error={errors?.source?.message}
                                        />
                                        <div className="flex flex-col gap-2">
                                            <TextInput
                                                label="Login Image"
                                                extraClasses="text-sm"
                                                id="file-upload-login-image"
                                                type="file"
                                                mainClasses={`w-full ${loginImageFile ? "opacity-50 cursor-not-allowed" : ""}`}
                                                accept="image/*"
                                                disabled={!!loginImageFile}
                                                {...register("loginImage")}
                                                onChange={(e) => {
                                                    const file = e.target.files?.[0];
                                                    setValue("loginImage", file, { shouldValidate: true });
                                                }}
                                                error={errors?.loginImage?.message}
                                            />
                                            {loginImageFile && (
                                                <div className="relative w-fit group mt-2">
                                                    <img
                                                        src={getPreviewUrl(loginImageFile) || ""}
                                                        alt="Login Image Preview"
                                                        className="w-[140px] h-24 object-contain rounded-md border border-gray-200"
                                                    />
                                                    <span
                                                        className="w-5 h-5 cursor-pointer bg-red-200 text-red-600 rounded-full flex items-center justify-center p-1 absolute -top-1.5 -right-4"
                                                        onClick={() => setValue("loginImage", null, { shouldValidate: true })}
                                                    >
                                                        <X className="w-5" />
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex flex-col gap-2">
                                            <TextInput
                                                label="Large Logo"
                                                extraClasses="text-sm"
                                                id="file-upload-large-logo"
                                                type="file"
                                                mainClasses={`w-full ${largeLogoFile ? "opacity-50 cursor-not-allowed" : ""}`}
                                                accept="image/*"
                                                disabled={!!largeLogoFile}
                                                {...register("largeLogo")}
                                                onChange={(e) => {
                                                    const file = e.target.files?.[0];
                                                    setValue("largeLogo", file, { shouldValidate: true });
                                                }}
                                                error={errors?.largeLogo?.message}
                                            />
                                            {largeLogoFile && (
                                                <div className="relative w-fit group mt-2">
                                                    <img
                                                        src={getPreviewUrl(largeLogoFile) || ""}
                                                        alt="Large Logo Preview"
                                                        className="w-[140px] object-contain rounded-md border border-gray-200 p-1"
                                                    />
                                                    <span
                                                        className="w-5 h-5 cursor-pointer bg-red-200 text-red-600 rounded-full flex items-center justify-center p-1 absolute -top-1.5 -right-4"
                                                        onClick={() => setValue("largeLogo", null, { shouldValidate: true })}
                                                    >
                                                        <X className="w-5" />
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex flex-col gap-2">
                                            <TextInput
                                                label="Small Logo"
                                                extraClasses="text-sm"
                                                id="file-upload-small-logo"
                                                type="file"
                                                mainClasses={`w-full ${smallLogoFile ? "opacity-50 cursor-not-allowed" : ""}`}
                                                accept="image/*"
                                                disabled={!!smallLogoFile}
                                                {...register("smallLogo")}
                                                onChange={(e) => {
                                                    const file = e.target.files?.[0];
                                                    setValue("smallLogo", file, { shouldValidate: true });
                                                }}
                                                error={errors?.smallLogo?.message}
                                            />
                                            {smallLogoFile && (
                                                <div className="relative w-fit group mt-2">
                                                    <img
                                                        src={getPreviewUrl(smallLogoFile) || ""}
                                                        alt="Small Logo Preview"
                                                        className="w-10 object-contain rounded-md border border-gray-200 p-1"
                                                    />
                                                    <span
                                                        className="w-5 h-5 cursor-pointer bg-red-200 text-red-600 rounded-full flex items-center justify-center p-1 absolute -top-1.5 -right-4"
                                                        onClick={() => setValue("smallLogo", null, { shouldValidate: true })}
                                                    >
                                                        <X className="w-5" />
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex flex-col gap-2">
                                            <TextInput
                                                label="Fav-Icon"
                                                extraClasses="text-sm"
                                                id="file-upload-fav-icon"
                                                type="file"
                                                mainClasses={`w-full ${favIconFile ? "opacity-50 cursor-not-allowed" : ""}`}
                                                accept="image/*"
                                                disabled={!!favIconFile}
                                                {...register("favIcon")}
                                                onChange={(e) => {
                                                    const file = e.target.files?.[0];
                                                    setValue("favIcon", file, { shouldValidate: true });
                                                }}
                                                error={errors?.favIcon?.message}
                                            />
                                            {favIconFile && (
                                                <div className="relative w-fit group mt-2">
                                                    <img
                                                        src={getPreviewUrl(favIconFile) || ""}
                                                        alt="Fav-icon Preview"
                                                        className="w-8 object-contain rounded-md border border-gray-200 p-1"
                                                    />
                                                    <span
                                                        className="w-5 h-5 cursor-pointer bg-red-200 text-red-600 rounded-full flex items-center justify-center p-1 absolute -top-1.5 -right-4"
                                                        onClick={() => setValue("favIcon", null, { shouldValidate: true })}
                                                    >
                                                        <X className="w-5" />
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                        <TextInput
                                            {...register("title")}
                                            label={"Fav icon title"}
                                            placeholder={"Enter Fav icon title"}
                                            mainClasses={""}
                                            error={errors?.title?.message}
                                        />
                                        <div className="flex flex-col gap-1">
                                            <p
                                                className={`flex items-center gap-1.5 text-grey-900  font-medium`}
                                            >
                                                Primary Color
                                            </p>
                                            <div className="flex items-center gap-1 px-2 py-1 border border-gray-200 rounded-md">
                                                <input
                                                    className="w-8 outline-0 bord"
                                                    type="color"
                                                    value={primaryColor}
                                                    onChange={(e) =>
                                                        setValue("primaryColor", e.target.value, {
                                                            shouldValidate: true,
                                                        })
                                                    }
                                                />
                                                <span className="text-xs uppercase">
                                                    {primaryColor}
                                                </span>
                                            </div>
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <p
                                                className={`flex items-center gap-1.5 text-grey-900  font-medium`}
                                            >
                                                Secondary Color
                                            </p>
                                            <div className="flex items-center gap-1 px-2 py-1 border border-gray-200 rounded-md">
                                                <input
                                                    className="w-8 outline-0 bord"
                                                    type="color"
                                                    value={secondaryColor}
                                                    onChange={(e) =>
                                                        setValue("secondaryColor", e.target.value, {
                                                            shouldValidate: true,
                                                        })
                                                    }
                                                />
                                                <span className="text-xs uppercase">
                                                    {secondaryColor}
                                                </span>
                                            </div>
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <p
                                                className={`flex items-center gap-1.5 text-grey-900  font-medium`}
                                            >
                                                Active sidebar color
                                            </p>
                                            <div className="flex items-center gap-1 px-2 py-1 border border-gray-200 rounded-md">
                                                <input
                                                    className="w-8 outline-0 bord"
                                                    type="color"
                                                    value={activeSidebarColor}
                                                    onChange={(e) =>
                                                        setValue("activeSidebarColor", e.target.value, {
                                                            shouldValidate: true,
                                                        })
                                                    }
                                                />
                                                <span className="text-xs uppercase">
                                                    {activeSidebarColor}
                                                </span>
                                            </div>
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <p
                                                className={`flex items-center gap-1.5 text-grey-900  font-medium`}
                                            >
                                                Active sidebar Background color
                                            </p>
                                            <div className="flex items-center gap-1 px-2 py-1 border border-gray-200 rounded-md">
                                                <input
                                                    className="w-8 outline-0 bord"
                                                    type="color"
                                                    value={activeSidebarBgColor}
                                                    onChange={(e) =>
                                                        setValue("activeSidebarBgColor", e.target.value, {
                                                            shouldValidate: true,
                                                        })
                                                    }
                                                />
                                                <span className="text-xs uppercase">
                                                    {activeSidebarBgColor}
                                                </span>
                                            </div>
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <p
                                                className={`flex items-center gap-1.5 text-grey-900  font-medium`}
                                            >
                                                Login page Background color
                                            </p>
                                            <div className="flex items-center gap-1 px-2 py-1 border border-gray-200 rounded-md">
                                                <input
                                                    className="w-8 outline-0 bord"
                                                    type="color"
                                                    value={loginPageBgColor}
                                                    onChange={(e) =>
                                                        setValue("loginPageBgColor", e.target.value, {
                                                            shouldValidate: true,
                                                        })
                                                    }
                                                />
                                                <span className="text-xs uppercase">
                                                    {loginPageBgColor}
                                                </span>
                                            </div>
                                        </div>


                                        {/* <h3 className="text-base! font-medium text-primary border-b border-gray-200 pb-3">
                                            Customize Email Template
                                        </h3>
                                        <TextInput
                                            {...register("regardsFrom")}
                                            label={"Regards From"}
                                            placeholder={"Enter Regards From"}
                                            mainClasses={""}
                                            error={errors?.regardsFrom?.message}
                                        />
                                        <TextInput
                                            {...register("address")}
                                            label={"Address"}
                                            placeholder={"Enter Address"}
                                            mainClasses={""}
                                            error={errors?.address?.message}
                                        />
                                        <TextInput
                                            {...register("country")}
                                            label={"Country"}
                                            placeholder={"Enter Country"}
                                            mainClasses={""}
                                            error={errors?.country?.message}
                                        /> */}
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
                                    navigate("/upsert-organisation-setting");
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
                </div>
            </section>
        </>
    );
};

export default AddOrganisationDrawer;
