import Dialog from "@/Widgets/Dialog";
import CustomSelect from "../CustomSelect";
import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import { useMutation, useQuery } from "@tanstack/react-query";
import { LoginUser } from "./action";
import { companyMemberList } from "../UserInfo/action";
import { useState } from "react";
import conf from "@/conf";

const DashboardLoginDialog = ({
  dahsboardDialogData,
  setDialogData = () => { },
}: any) => {
  const { dialogModal = false, dialogDataDetails = {} } = dahsboardDialogData;
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const webAppURL = (localStorage.getItem("organisation_web_app_url") || "")
    .replace(/\/+$/, "");
  const apiURL = (localStorage.getItem("organisation_api_url") || "")
    .replace(/\/+$/, "");
  const { data } = useQuery({
    queryKey: ["getCompanyMembersInfo", dialogDataDetails?.uuid],
    queryFn: () =>
      companyMemberList({
        company_uuid: dialogDataDetails?.uuid,
        page: 1,
        limit: 500,
        search: "ADMIN",
      }),
    select: (data: any) => data?.data?.result?.rows || [],
    enabled: !!dialogDataDetails?.uuid,
  });

  const { mutate: mutateLogin } = useMutation({
    mutationFn: LoginUser,
    onSuccess: (data: any) => {
      const result = data?.data?.result;

      showSuccessToast(data?.message || "Token Generated Successfully");
      const params = new URLSearchParams({
        token: result?.token || "",
        role: result?.role || "",
      }).toString();

      const url = `${webAppURL || conf.VITE_WEB_APP_URL || ""}/verify-access-token?${params}`;
      if (result?.token) {
        window.open(url, "_blank");
      }

    },
  });

  const handleLoginToDashboard = () => {
    if (!selectedUser?.value) {
      showErrorToast("Please select a user");
      return;
    }



    mutateLogin({ baseURL: apiURL, uuid: selectedUser?.value });
  };


  return (
    <Dialog
      show={dialogModal}
      hideCancel
      hideSubmit
      showCloseIcon
      mainClass="w-[30%]"
      onClose={() => {
        //console.log({ close: "close" });
        setDialogData({
          dialogModal: false,
          dialogDataDetails: {},
        });
        setSelectedUser({});
      }}
    >
      <div className=" flex flex-col justify-between gap-3 min-h-[18vh]">
        <div className="flex gap-3">
          <CustomSelect
            options={data?.map((item: any) => {
              const fullname =
                `${item?.last_name
                  ? item?.first_name + " " + item?.last_name
                  : item?.first_name
                }` || "";
              return {
                label: fullname,
                value: item?.uuid,
              };
            })}
            selectWidth="w-full max-h-[14vh]"
            onChange={(value: any) => {
              setSelectedUser(value);
            }}
            value={selectedUser}
            isSearch={true}
            label="Select User"
            threshold={0}
          />
          <TextInput
            mainClasses="w-full gap-0"
            inputClass="bg-grey-100 flex-row"
            type="text"
            label="Role"
            value={"ADMIN"}
            disabled
            extraClasses="text-sm border-primary rounded-tl-lg rounded-bl-lg  focus:ring-0"
          />
        </div>
        <div className="flex justify-end items-end">
          <CommonButton
            submitText="Login to dashboard"
            btnType="button"
            onClick={handleLoginToDashboard}
            bgColor="bg-primary"
            hoverBgColor="hover:bg-primary/90"
            textColor="text-white"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
          />
        </div>
      </div>
    </Dialog>
  );
};

export default DashboardLoginDialog;
