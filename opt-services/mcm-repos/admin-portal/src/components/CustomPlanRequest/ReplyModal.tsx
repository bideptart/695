import { useDispatch } from "react-redux";
import CommonButton from "../CommonButton";
import TextInput from "../TextInput";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Dispatch, SetStateAction, useState } from "react";
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import { QUERY_KEYS } from "./constants";
import { sendReply } from "./action";
import { Action } from "@reduxjs/toolkit";

//@ts-nocheck
const ReplyModal = ({ id, setOpenSend }: { id: string, setOpenSend: Dispatch<SetStateAction<boolean>> }) => {

    const dispatch = useDispatch();
    const queryClient = useQueryClient();
    const [showLoader, setShowLoader] = useState(false);
    const [reply, setReply] = useState<string>("");




    const { mutateAsync: sendReplyFunc } = useMutation({
        mutationKey: [QUERY_KEYS.CUSTOM_PLAN_LIST],
        mutationFn: sendReply,
        onSuccess: () => {
            setShowLoader(false);
            queryClient.invalidateQueries({ queryKey: [QUERY_KEYS.CUSTOM_PLAN_LIST] });
            showSuccessToast("Reply sent Successfully");
            setOpenSend(false)
            dispatch(setCloseDrawer());
        },
        onError: () => {
            setShowLoader(false);
        },
    });


    const onSubmit = async () => {
        if (reply == '') {
            showErrorToast("Please enter reply")
            return;
        }
        sendReplyFunc({
            reply_message: reply,
            uuid: id

        })
    };


    return (
        <div className="flex flex-col gap-3 px-3 pt-2 max-h-[400px]">
            <div className={`flex flex-col gap-4 flex-1 overflow-hidden`}>
                {/* <div
                    className={`flex flex-col gap-4 xxl:h-[calc(100vh_-_7.5rem)] xl:h-[calc(100vh_-_7.6rem)] lg:h-[calc(100vh_-_7.1rem)] md:h-[calc(100vh_-_6.9rem)] sm:h-[calc(100vh_-_6.9rem)] xs:h-[calc(100vh_-_6.9rem)] overflow-auto`}
                > */}
                <div className="flex flex-col gap-4 h-full overflow-auto">
                    <>
                        <div
                            className={`flex items-center justify-center flex-col gap-4 w-full p-4`}
                        >
                            <div className="flex w-full gap-2 ">
                                <TextInput
                                    value={reply}
                                    onChange={(e) => setReply(e.target.value)}
                                    label={"Reply"}
                                    multiline={true}
                                    placeholder={"Enter your reply"}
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
                    onClick={() => setOpenSend(false)}
                />
                <CommonButton
                    submitText={"Send"}
                    btnType="submit"
                    border="border-grey-500/30"
                    textColor="text-white"
                    bgColor="bg-[#009FC9]"
                    extraClasses="cursor-pointer"
                    hoverBgColor="hover:bg-[#009FC9]/80"
                    onClick={() => onSubmit()}
                    disabled={false}
                />
            </div>
        </div>
    );
};

export default ReplyModal;
