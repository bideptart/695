import { useDispatch } from "react-redux";
import CommonButton from "../CommonButton";
import TextInput from "../TextInput";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Dispatch, SetStateAction, useState } from "react";
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import { QUERY_KEYS } from "./constants";
import { addPrompt } from "./action";

//@ts-nocheck
const AddPromptModal = ({ setOpen }: { setOpen: Dispatch<SetStateAction<boolean>> }) => {
    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const [showLoader, setShowLoader] = useState(false);
    const [promptText, setPromptText] = useState<string>("");

    const { mutateAsync: addPromptFunc } = useMutation({
        mutationKey: [QUERY_KEYS.AI_STATISTICS_LIST],
        mutationFn: addPrompt,
        onSuccess: () => {
            setShowLoader(false);
            queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.AI_STATISTICS_LIST] });
            showSuccessToast("Prompt added successfully");
            setOpen(false);
            dispatch(setCloseDrawer());
        },
        onError: (err: any) => {
            setShowLoader(false);
            showErrorToast(err?.response?.data?.message || "Failed to add prompt");
        },
    });

    const onSubmit = async () => {
        if (promptText.trim() === '') {
            showErrorToast("Please enter prompt text");
            return;
        }
        setShowLoader(true);
        addPromptFunc({
            prompt: promptText
        });
    };

    return (
        <div className="flex flex-col gap-3 px-3 pt-2 max-h-[400px]">
            <div className={`flex flex-col gap-4 flex-1 overflow-hidden`}>
                <div className="flex flex-col gap-4 h-full overflow-auto">
                    <div className={`flex items-center justify-center flex-col gap-4 w-full p-4`}>
                        <div className="flex w-full gap-2 ">
                            <TextInput
                                value={promptText}
                                onChange={(e: any) => setPromptText(e.target.value)}
                                label={"Prompt"}
                                multiline={true}
                                placeholder={"Enter default prompt"}
                                mainClasses={"w-full"}
                            />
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
                    onClick={() => setOpen(false)}
                />
                <CommonButton
                    submitText={showLoader ? "Submitting..." : "Submit"}
                    btnType="submit"
                    border="border-grey-500/30"
                    textColor="text-white"
                    bgColor="bg-[#009FC9]"
                    extraClasses="cursor-pointer"
                    hoverBgColor="hover:bg-[#009FC9]/80"
                    onClick={() => onSubmit()}
                    disabled={showLoader}
                />
            </div>
        </div>
    );
};

export default AddPromptModal;
