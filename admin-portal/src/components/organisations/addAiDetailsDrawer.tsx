// @ts-nocheck
import { FC, useEffect, useMemo, useState } from "react";
import { useDispatch } from "react-redux";
import { useForm, Controller } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { yupResolver } from "@hookform/resolvers/yup";
import * as yup from "yup";

import { setCloseDrawer } from "../../services/redux/drawerSlice";
import { showSuccessToast } from "../../Widgets/Toaster";

import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import FullPageLoader from "../FullPageLoader";
import CustomSelect from "../CustomSelect";
import { AddAiDetails } from "./actions";

const llmProviderOptions = [
    { label: "Azure OpenAI", value: "azure" },
    { label: "Gemini", value: "google" },
];

const llmModelOptions = {
    azure: [
        { label: "gpt-4o", value: "gpt-4o" },
        { label: "gpt-4o-mini", value: "gpt-4o-mini" },
        { label: "gpt-5.4-mini", value: "gpt-5.4-mini" },
    ],
    google: [
        { label: "gemini-3.5-flash-lite", value: "gemini-3.5-flash-lite" },
        { label: "gemini-3.5-flash", value: "gemini-3.5-flash" },
        { label: "gemini-2.5-flash", value: "gemini-2.5-flash" },
        { label: "gemini-2.5-pro", value: "gemini-2.5-pro" },
    ],
};

const embeddingModelOptions = [
    { label: "text-embedding-3-small", value: "text-embedding-3-small" },
    { label: "text-embedding-3-large", value: "text-embedding-3-large" },
];

const sttProviderOptions = [
    { label: "Azure Speech", value: "azure" },
    { label: "Google Speech", value: "google" },
    { label: "Deepgram", value: "deepgram" },
];

const sttModelOptions = {
    azure: [{ label: "Azure Speech", value: "azure-speech" }],
    google: [{ label: "Google Speech-to-Text", value: "google-stt" }],
    deepgram: [{ label: "Nova 3", value: "nova-3" }],
};

const ttsProviderOptions = [
    { label: "Azure Speech", value: "azure" },
    { label: "Google Text-to-Speech", value: "google" },
];

const ttsModelOptions = {
    azure: [{ label: "Azure Neural Voice", value: "azure-neural" }],
    google: [{ label: "Google Neural Voice", value: "google-neural" }],
};

const aiDetailsSchema = yup.object().shape({
    llmProvider: yup.string().required("LLM provider is required"),
    llmModel: yup.string().required("LLM model is required"),
    embeddingModel: yup.string().required("Embedding model is required"),
    sttProvider: yup.string().required("Speech-to-text provider is required"),
    sttModel: yup.string().required("Speech-to-text model is required"),
    ttsProvider: yup.string().required("Text-to-speech provider is required"),
    ttsModel: yup.string().required("Text-to-speech model is required"),
    llmAzureEndpoint: yup.string().max(5000),
    llmAzureApiVersion: yup.string().max(255),
    llmAzureKey: yup.string().max(5000),
    llmGeminiKey: yup.string().max(5000),
    sttAzureRegion: yup.string().max(255),
    sttAzureKey: yup.string().max(5000),
    sttGoogleCredentials: yup.string().max(10000),
    sttDeepgramKey: yup.string().max(5000),
    ttsAzureRegion: yup.string().max(255),
    ttsAzureKey: yup.string().max(5000),
    ttsGoogleCredentials: yup.string().max(10000),
});

const selectedOption = (options, value) => options.find((option) => option.value === value) || null;
const lastFour = (value = "") => String(value || "").slice(-4);
const Section = ({ title, children }) => (
    <div className="w-full rounded-md border border-grey-300 bg-white p-3 flex flex-col gap-4">
        <p className="text-sm font-semibold text-grey-900">{title}</p>
        {children}
    </div>
);

const ProviderBlock = ({ title, children }) => (
    <div className="w-full rounded-md border border-grey-300 bg-grey-100 p-3 flex flex-col gap-3">
        <p className="text-xs font-semibold text-grey-700">{title}</p>
        {children}
    </div>
);

const ExistingSecret = ({ label, value }) => {
    if (!value) {
        return null;
    }

    return (
        <div className="mt-2 rounded-md border border-grey-300 bg-grey-100 px-3 py-2">
            <p className="text-[11px] font-medium text-grey-600">{label}</p>
            <p className="text-xs text-grey-800 mt-1 break-all font-mono">
                {`***${lastFour(value)}`}
            </p>
        </div>
    );
};

const AddAiDetailsDrawer: FC = ({ onClose = () => null, initialData = null }: any) => {
    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const [showLoader, setShowLoader] = useState(false);
    const existing = initialData?.ai_details || {};

    const {
        register,
        setValue,
        watch,
        control,
        formState: { errors },
        handleSubmit,
    } = useForm({
        defaultValues: {
            llmProvider: "azure",
            llmModel: "gpt-4o",
            embeddingModel: "text-embedding-3-small",
            sttProvider: "azure",
            sttModel: "azure-speech",
            ttsProvider: "azure",
            ttsModel: "azure-neural",
            llmAzureEndpoint: "",
            llmAzureApiVersion: "2025-04-01-preview",
            llmAzureKey: "",
            llmGeminiKey: "",
            sttAzureRegion: "",
            sttAzureKey: "",
            sttGoogleCredentials: "",
            sttDeepgramKey: "",
            ttsAzureRegion: "",
            ttsAzureKey: "",
            ttsGoogleCredentials: "",
        },
        resolver: yupResolver(aiDetailsSchema),
    });

    const llmProvider = watch("llmProvider");
    const sttProvider = watch("sttProvider");
    const ttsProvider = watch("ttsProvider");

    const activeLlmModels = useMemo(() => llmModelOptions[llmProvider] || [], [llmProvider]);
    const activeSttModels = useMemo(() => sttModelOptions[sttProvider] || [], [sttProvider]);
    const activeTtsModels = useMemo(() => ttsModelOptions[ttsProvider] || [], [ttsProvider]);

    useEffect(() => {
        const details = initialData?.ai_details;
        if (!details) {
            return;
        }

        const nextLlmProvider = details.llm_provider || "";
        setValue("llmProvider", nextLlmProvider || "azure");
        setValue("llmModel", details.chat_model || "gpt-4o");
        setValue("embeddingModel", details.embedding_model || "text-embedding-3-small");
        setValue("sttProvider", details.stt_provider || "azure");
        setValue("sttModel", details.stt_model || "azure-speech");
        setValue("ttsProvider", details.tts_provider || "azure");
        setValue("ttsModel", details.tts_model || "azure-neural");
        setValue("llmAzureEndpoint", details.llm_azure_endpoint || "");
        setValue("llmAzureApiVersion", details.llm_azure_api_version || "2025-04-01-preview");
        setValue("sttAzureRegion", details.stt_azure_region || "");
        setValue("ttsAzureRegion", details.tts_azure_region || "");
    }, [initialData, setValue]);

    useEffect(() => {
        if (!activeLlmModels.some((option) => option.value === watch("llmModel"))) {
            setValue("llmModel", activeLlmModels[0]?.value || "");
        }
    }, [activeLlmModels, setValue, watch]);

    useEffect(() => {
        if (!activeSttModels.some((option) => option.value === watch("sttModel"))) {
            setValue("sttModel", activeSttModels[0]?.value || "");
        }
    }, [activeSttModels, setValue, watch]);

    useEffect(() => {
        if (!activeTtsModels.some((option) => option.value === watch("ttsModel"))) {
            setValue("ttsModel", activeTtsModels[0]?.value || "");
        }
    }, [activeTtsModels, setValue, watch]);

    const { mutateAsync: addAiDetailsMutate } = useMutation({
        mutationKey: ["addAiDetails"],
        mutationFn: AddAiDetails,
        onSuccess: () => {
            setShowLoader(false);
            showSuccessToast("AI details saved successfully");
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
            ai_details: {
                llm_provider: data?.llmProvider || "",
                chat_model: data?.llmModel || "",
                embedding_model: data?.embeddingModel || "",
                stt_provider: data?.sttProvider || "",
                stt_model: data?.sttModel || "",
                tts_provider: data?.ttsProvider || "",
                tts_model: data?.ttsModel || "",
                llm_azure_endpoint: data?.llmAzureEndpoint || "",
                llm_azure_api_version: data?.llmAzureApiVersion || "",
                stt_azure_region: data?.sttAzureRegion || "",
                tts_azure_region: data?.ttsAzureRegion || "",
                ...(data?.llmAzureKey && { llm_azure_key: data.llmAzureKey }),
                ...(data?.llmGeminiKey && { llm_gemini_key: data.llmGeminiKey }),
                ...(data?.sttAzureKey && { stt_azure_key: data.sttAzureKey }),
                ...(data?.sttGoogleCredentials && {
                    stt_google_credentials: data.sttGoogleCredentials,
                }),
                ...(data?.sttDeepgramKey && {
                    stt_deepgram_key: data.sttDeepgramKey,
                }),
                ...(data?.ttsAzureKey && { tts_azure_key: data.ttsAzureKey }),
                ...(data?.ttsGoogleCredentials && {
                    tts_google_credentials: data.ttsGoogleCredentials,
                }),
            },
        };

        addAiDetailsMutate(payload);
    };

    return (
        <div className="flex flex-col gap-3 px-3 pt-2">
            {showLoader && <FullPageLoader />}
            <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto">
                    <div className="flex bg-grey-100 flex-col gap-4 w-full p-4">
                        <Section title="LLM">
                            <div className="w-full">
                                <Controller
                                    name="llmProvider"
                                    control={control}
                                    render={({ field }) => (
                                        <CustomSelect
                                            label="Provider"
                                            placeholder="Select LLM Provider"
                                            options={llmProviderOptions}
                                            value={selectedOption(llmProviderOptions, field.value)}
                                            onChange={(val) => field.onChange(val?.value)}
                                            error={errors?.llmProvider?.message}
                                        />
                                    )}
                                />
                            </div>

                            <div className="w-full">
                                <Controller
                                    name="llmModel"
                                    control={control}
                                    render={({ field }) => (
                                        <CustomSelect
                                            label="Model"
                                            placeholder="Select LLM Model"
                                            options={activeLlmModels}
                                            value={selectedOption(activeLlmModels, field.value)}
                                            onChange={(val) => field.onChange(val?.value)}
                                            error={errors?.llmModel?.message}
                                        />
                                    )}
                                />
                            </div>

                            <ProviderBlock title="Azure OpenAI">
                                <div className="w-full">
                                    <TextInput
                                        {...register("llmAzureEndpoint")}
                                        error={errors?.llmAzureEndpoint?.message}
                                        label="Endpoint"
                                        placeholder="https://resource-name.cognitiveservices.azure.com"
                                        mainClasses="w-full"
                                        autoComplete="off"
                                    />
                                </div>

                                <div className="w-full">
                                    <TextInput
                                        {...register("llmAzureApiVersion")}
                                        error={errors?.llmAzureApiVersion?.message}
                                        label="API Version"
                                        placeholder="2025-04-01-preview"
                                        mainClasses="w-full"
                                        autoComplete="off"
                                    />
                                </div>

                                <div className="w-full">
                                    <TextInput
                                        {...register("llmAzureKey")}
                                        error={errors?.llmAzureKey?.message}
                                        label="API Key"
                                        placeholder={existing?.llm_azure_key ? "Leave blank to keep existing key" : "Enter Azure OpenAI key"}
                                        mainClasses="w-full"
                                        autoComplete="off"
                                    />
                                    <ExistingSecret label="Existing Azure OpenAI Key" value={existing?.llm_azure_key} />
                                </div>
                            </ProviderBlock>

                            <ProviderBlock title="Gemini">
                                <div className="w-full">
                                    <TextInput
                                        {...register("llmGeminiKey")}
                                        error={errors?.llmGeminiKey?.message}
                                        label="API Key"
                                        placeholder={existing?.llm_gemini_key ? "Leave blank to keep existing key" : "Enter Gemini API key"}
                                        mainClasses="w-full"
                                        autoComplete="off"
                                    />
                                    <ExistingSecret label="Existing Gemini API Key" value={existing?.llm_gemini_key} />
                                </div>
                            </ProviderBlock>
                        </Section>

                        <Section title="Embedding">
                            <div className="w-full">
                                <Controller
                                    name="embeddingModel"
                                    control={control}
                                    render={({ field }) => (
                                        <CustomSelect
                                            label="Model"
                                            placeholder="Select Embedding Model"
                                            options={embeddingModelOptions}
                                            value={selectedOption(embeddingModelOptions, field.value)}
                                            onChange={(val) => field.onChange(val?.value)}
                                            error={errors?.embeddingModel?.message}
                                        />
                                    )}
                                />
                            </div>
                        </Section>

                        <Section title="Speech-to-Text">
                            <div className="w-full">
                                <Controller
                                    name="sttProvider"
                                    control={control}
                                    render={({ field }) => (
                                        <CustomSelect
                                            label="Provider"
                                            placeholder="Select STT Provider"
                                            options={sttProviderOptions}
                                            value={selectedOption(sttProviderOptions, field.value)}
                                            onChange={(val) => field.onChange(val?.value)}
                                            error={errors?.sttProvider?.message}
                                        />
                                    )}
                                />
                            </div>

                            <div className="w-full">
                                <Controller
                                    name="sttModel"
                                    control={control}
                                    render={({ field }) => (
                                        <CustomSelect
                                            label="Model"
                                            placeholder="Select STT Model"
                                            options={activeSttModels}
                                            value={selectedOption(activeSttModels, field.value)}
                                            onChange={(val) => field.onChange(val?.value)}
                                            error={errors?.sttModel?.message}
                                        />
                                    )}
                                />
                            </div>

                            <ProviderBlock title="Azure Speech">
                                <div className="w-full">
                                    <TextInput
                                        {...register("sttAzureRegion")}
                                        error={errors?.sttAzureRegion?.message}
                                        label="Region"
                                        placeholder="eastus"
                                        mainClasses="w-full"
                                        autoComplete="off"
                                    />
                                </div>

                                <div className="w-full">
                                    <TextInput
                                        {...register("sttAzureKey")}
                                        error={errors?.sttAzureKey?.message}
                                        label="API Key"
                                        placeholder={existing?.stt_azure_key ? "Leave blank to keep existing key" : "Enter Azure Speech key"}
                                        mainClasses="w-full"
                                        autoComplete="off"
                                    />
                                    <ExistingSecret label="Existing Azure Speech STT Key" value={existing?.stt_azure_key} />
                                </div>
                            </ProviderBlock>

                            <ProviderBlock title="Google Speech">
                                <div className="w-full">
                                    <TextInput
                                        {...register("sttGoogleCredentials")}
                                        error={errors?.sttGoogleCredentials?.message}
                                        label="Credentials"
                                        placeholder={existing?.stt_google_credentials ? "Leave blank to keep existing credentials" : "Service account JSON"}
                                        mainClasses="w-full"
                                        autoComplete="off"
                                    />
                                    <ExistingSecret label="Existing Google STT Credentials" value={existing?.stt_google_credentials} />
                                </div>
                            </ProviderBlock>

                            <ProviderBlock title="Deepgram">
                                <div className="w-full">
                                    <TextInput
                                        {...register("sttDeepgramKey")}
                                        error={errors?.sttDeepgramKey?.message}
                                        label="API Key"
                                        placeholder={existing?.stt_deepgram_key ? "Leave blank to keep existing key" : "Enter Deepgram API key"}
                                        mainClasses="w-full"
                                        autoComplete="off"
                                    />
                                    <ExistingSecret label="Existing Deepgram STT Key" value={existing?.stt_deepgram_key} />
                                </div>
                            </ProviderBlock>
                        </Section>

                        <Section title="Text-to-Speech">
                            <div className="w-full">
                                <Controller
                                    name="ttsProvider"
                                    control={control}
                                    render={({ field }) => (
                                        <CustomSelect
                                            label="Provider"
                                            placeholder="Select TTS Provider"
                                            options={ttsProviderOptions}
                                            value={selectedOption(ttsProviderOptions, field.value)}
                                            onChange={(val) => field.onChange(val?.value)}
                                            error={errors?.ttsProvider?.message}
                                        />
                                    )}
                                />
                            </div>

                            <div className="w-full">
                                <Controller
                                    name="ttsModel"
                                    control={control}
                                    render={({ field }) => (
                                        <CustomSelect
                                            label="Model"
                                            placeholder="Select TTS Model"
                                            options={activeTtsModels}
                                            value={selectedOption(activeTtsModels, field.value)}
                                            onChange={(val) => field.onChange(val?.value)}
                                            error={errors?.ttsModel?.message}
                                        />
                                    )}
                                />
                            </div>

                            <ProviderBlock title="Azure Speech">
                                <div className="w-full">
                                    <TextInput
                                        {...register("ttsAzureRegion")}
                                        error={errors?.ttsAzureRegion?.message}
                                        label="Region"
                                        placeholder="eastus"
                                        mainClasses="w-full"
                                        autoComplete="off"
                                    />
                                </div>

                                <div className="w-full">
                                    <TextInput
                                        {...register("ttsAzureKey")}
                                        error={errors?.ttsAzureKey?.message}
                                        label="API Key"
                                        placeholder={existing?.tts_azure_key ? "Leave blank to keep existing key" : "Enter Azure Speech key"}
                                        mainClasses="w-full"
                                        autoComplete="off"
                                    />
                                    <ExistingSecret label="Existing Azure Speech TTS Key" value={existing?.tts_azure_key} />
                                </div>
                            </ProviderBlock>

                            <ProviderBlock title="Google Text-to-Speech">
                                <div className="w-full">
                                    <TextInput
                                        {...register("ttsGoogleCredentials")}
                                        error={errors?.ttsGoogleCredentials?.message}
                                        label="Credentials"
                                        placeholder={existing?.tts_google_credentials ? "Leave blank to keep existing credentials" : "Service account JSON"}
                                        mainClasses="w-full"
                                        autoComplete="off"
                                    />
                                    <ExistingSecret label="Existing Google TTS Credentials" value={existing?.tts_google_credentials} />
                                </div>
                            </ProviderBlock>
                        </Section>
                    </div>
                </div>
            </div>

            <div className="flex justify-end gap-2">
                <CommonButton
                    submitText="Cancel"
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
                    submitText="Save"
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

export default AddAiDetailsDrawer;
