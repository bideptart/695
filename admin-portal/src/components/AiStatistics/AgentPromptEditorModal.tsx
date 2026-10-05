//@ts-nocheck
import { FC, useState, useRef, useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import CommonButton from "../CommonButton";
import TextInput from "../TextInput";
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import { QUERY_KEYS } from "./constants";
import { updateAgent } from "./action";

interface AgentPromptEditorModalProps {
    uuid: string;
    fieldName: string;
    displayName: string;
    value: string;
    onClose: () => void;
    onSuccess: () => void;
}

const AgentPromptEditorModal: FC<AgentPromptEditorModalProps> = ({
    uuid,
    fieldName,
    displayName,
    value: initialValue,
    onClose,
    onSuccess
}) => {
    const queryClient = useQueryClient();
    const [value, setValue] = useState<string>(initialValue);
    const [showLoader, setShowLoader] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        if (textareaRef.current) {
            const textarea = textareaRef.current;
            textarea.style.height = "auto";
            textarea.style.height = `${textarea.scrollHeight}px`;
        }
    }, [value]);

    const { mutateAsync: updateAgentFunc } = useMutation({
        mutationKey: [QUERY_KEYS.AI_STATISTICS_LIST],
        mutationFn: updateAgent,
        onSuccess: () => {
            setShowLoader(false);
            queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.AI_STATISTICS_LIST] });
            showSuccessToast(`${displayName} updated successfully`);
            onSuccess();
            onClose();
        },
        onError: (err: any) => {
            setShowLoader(false);
            showErrorToast(err?.response?.data?.message || `Failed to update ${displayName}`);
        },
    });

    const onSubmit = async () => {
        if (value.trim() === '') {
            showErrorToast(`Please enter a valid ${displayName}`);
            return;
        }
        setShowLoader(true);
        updateAgentFunc({
            uuid,
            [fieldName]: value
        });
    };

    const isWelcomeGreeting = fieldName === "welcome_greeting";
    const minHeightClass = isWelcomeGreeting ? "min-h-[180px]" : "min-h-[480px]";
    const maxHeightClass = isWelcomeGreeting ? "max-h-[300px]" : "max-h-[480px]";

    return (
        <div className="flex flex-col gap-4 px-3 pt-2 max-h-[650px]">
            <div className="flex flex-col gap-4 flex-1 overflow-hidden">
                <div className="flex flex-col gap-4 h-full overflow-auto">
                    <div className="flex items-center justify-center flex-col gap-4 w-full p-2">
                        <div className="flex w-full gap-2">
                            <TextInput
                                ref={textareaRef}
                                value={value}
                                onChange={(e: any) => setValue(e.target.value)}
                                label={displayName}
                                multiline={true}
                                placeholder={`Enter ${displayName}`}
                                mainClasses="w-full"
                                inputClasses={`${minHeightClass} ${maxHeightClass} resize-none`}
                            />
                        </div>
                    </div>
                </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-gray-100 pt-3">
                <CommonButton
                    submitText="Cancel"
                    btnType="button"
                    bgColor="bg-white"
                    textColor="text-primary"
                    extraClasses="cursor-pointer"
                    hoverBgColor="hover:text-[#009FC9]/80"
                    onClick={onClose}
                />
                <CommonButton
                    submitText={showLoader ? "Updating..." : "Update"}
                    btnType="submit"
                    border="border-grey-500/30"
                    textColor="text-white"
                    bgColor="bg-[#009FC9]"
                    extraClasses="cursor-pointer"
                    hoverBgColor="hover:bg-[#009FC9]/80"
                    onClick={onSubmit}
                    disabled={showLoader}
                />
            </div>
        </div>
    );
};

export default AgentPromptEditorModal;
