//@ts-nocheck

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useOutletContext } from "react-router";
import {
  CommonButton,
  CommonTable,
  TextInput,
  CustomSelect,
} from "@/components";
import { upsertSettings } from "../../action";
import { showErrorToast, showSuccessToast } from "@/Widgets/Toaster";
import { PlanList, settingsPlanList } from "../../../Plans/action";
import Countries from "@/data/countries.json";
import { usePlanList } from "@/hooks/usePlanlist";
const planOptions = [
  {
    label: "1",
    value: "1",
  },
  {
    label: "3",
    value: "3",
  },
  {
    label: "12",
    value: "12",
  },
];

const defaultOption = {
  label: "",
  value: "",
};
const Settings = () => {
  const [settingState, setSettingState] = useState({
    planDuration: defaultOption,
    selectedPlan: defaultOption,
    addFund: null,
    deductFund: null,
  });
  const [type, setType] = useState("");
  const { companyUUID = "", companyInfo } = useOutletContext();
  const queryClient = useQueryClient();
  const { data: planListData } = usePlanList();
  const { mutate, isPending } = useMutation({
    mutationFn: upsertSettings,
    onSuccess: (data: any) => {
      setSettingState((prev) => ({ ...prev, addFund: null, deductFund: null }));
      queryClient.invalidateQueries({
        queryKey: ["getCompanyInfo", companyUUID],
      });
      showSuccessToast(data?.data?.message || "Settings Updated Successfully");
    },
  });

  const handleSettingsChange = (value: any) => {
    setSettingState((prev) => ({ ...prev, ...value }));
  };

  const selectedPlan =
    Array.isArray(planListData) && companyInfo?.plan_uuid
      ? planListData?.find((item) => item?.uuid === companyInfo?.plan_uuid)
      : null;

  const selectedPlanDuration =
    Array.isArray(planOptions) && companyInfo?.plan_duration
      ? planOptions.find(
        (item) => item?.value == String(companyInfo.plan_duration),
      )
      : null;

  useEffect(() => {
    setSettingState((prev) => ({
      ...prev,
      selectedPlan: selectedPlan
        ? {
          label: selectedPlan?.plan_name,
          value: selectedPlan?.uuid,
        }
        : defaultOption,
      planDuration: selectedPlanDuration ?? defaultOption,
    }));
  }, [planListData, companyInfo]);

  return (
    <section className="bg-white border flex flex-col p-3 gap-4 overflow-y-auto sm:p-4" data-testid="company-settings">
      <div className="min-w-0">
        <h2 className="text-[16px]! font-semibold leading-5 text-secondary">Wallet</h2>
        <div className="text-[12.5px] leading-[18px] text-grey-700">Add to or take from this company's wallet, in whole dollars.</div>
      </div>
      <div className="flex flex-col rounded-2xl border border-[#e4e9f1] px-3 py-5 w-full items-center sm:px-5">
        <div className="w-full sm:w-5/6 lg:w-2/3 xxl:w-1/2 mx-auto gap-5 flex flex-col">
          {/* <div className="flex gap-3 w-full">
            <CustomSelect
              label="Change Plan Duration:"
              mainDirection="flex-row w-full"
              labelExtraClasses="whitespace-nowrap w-[30%]"
              positionClasses="w-[70%]"
              mainWidth="gap-4"
              options={planOptions}
              onChange={(val: any) =>
                handleSettingsChange({ planDuration: val || {} })
              }
              value={settingState?.planDuration}
            />
            <div className="w-[20%]">&nbsp;</div>
          </div> */}
          {/* <div className="flex gap-3 w-full">
            <CustomSelect
              label="Change Plan:"
              isSearch
              options={planListData?.map((item: any) => ({
                label: item?.plan_name || "",
                value: item?.uuid || "",
              }))}
              value={settingState?.selectedPlan}
              onChange={(selectedPlan: any) =>
                handleSettingsChange({ selectedPlan })
              }
              mainDirection="flex-row w-full"
              labelExtraClasses="whitespace-nowrap w-[30%]"
              positionClasses="w-[70%]"
              mainWidth="gap-4"
            />

            <CommonButton
              btnType="button"
              bgColor="bg-white"
              border="border-primary"
              hoverBgColor="hover:bg-primary/90"
              textColor="text-primary"
              extraClasses="hover:text-white w-[20%]"
              contentClasses="flex-row-reverse"
              submitText="Save"
              isPending={isPending && type=='3'}
              onClick={() => {
                setType('3')
                if (settingState?.selectedPlan && !settingState?.planDuration)
                  return showErrorToast(
                    "Plan Duration is needed for plan to update",
                  );
                mutate({
                  type: "plan",
                  value: settingState?.selectedPlan?.value,
                  uuid: companyUUID,
                  plan_duration: settingState?.planDuration?.value,
                });
              }}
            />
          </div> */}
          {/* <div className="flex gap-3 w-full">
                        <TextInput
                            label="Change Password:"
                            direction="flex-row w-full"
                            labelExtraClasses="whitespace-nowrap w-[30%]"
                            Icon={<EyeLineOff />}
                            IconPosition="right-3 top-3"
                            mainClasses="gap-4"
                            containerWidth="w-[70%]"
                        />
                        <CommonButton 
                            btnType="button"
                            submitText="Save"
                            extraClasses="w-[20%]"
                        />
                    </div> */}
          <div className="flex max-sm:flex-col gap-3 w-full sm:items-center">
            <TextInput
              label="Add Fund:"
              direction="max-sm:flex-col sm:flex-row w-full"
              labelExtraClasses="whitespace-nowrap sm:w-[30%]"
              mainClasses="max-sm:gap-1.5 sm:gap-4"
              type="number"
              max={"6"}
              maxLengthToValidate={4}
              inputmode="numeric"
              pattern="^[1-9][0-9]*$"
              containerWidth="w-full sm:w-[70%]"
              value={settingState.addFund ?? ""}
              onChange={(e: any) => {
                setType("1");
                e.target.value = e.target.value
                  .replace(/^0+/, "")
                  .replace(/[^0-9]/g, "");
                handleSettingsChange({ addFund: e.target.value });
              }}
            />
            <CommonButton
              btnType="button"
              disabled={!settingState.addFund}
              submitText="Save"
              isPending={isPending && type == "1"}
              extraClasses="w-full sm:w-[20%] sm:min-w-24"
              onClick={() => {
                mutate({
                  type: "add_fund",
                  uuid: companyUUID,
                  value: settingState?.addFund,
                });
              }}
            />
          </div>
          <div className="flex max-sm:flex-col gap-3 w-full sm:items-center">
            <TextInput
              label="Deduct Fund:"
              direction="max-sm:flex-col sm:flex-row w-full"
              labelExtraClasses="whitespace-nowrap sm:w-[30%]"
              mainClasses="max-sm:gap-1.5 sm:gap-4"
              containerWidth="w-full sm:w-[70%]"
              type="number"
              maxLengthToValidate={4}
              min="1"
              value={settingState.deductFund ?? ""}
              onChange={(e: any) => {
                setType("2");
                e.target.value = e.target.value
                  .replace(/^0+/, "")
                  .replace(/[^0-9]/g, "");
                handleSettingsChange({ deductFund: e.target.value });
              }}
            />
            <CommonButton
              isPending={isPending && type == "2"}
              btnType="button"
              submitText="Save"
              disabled={!settingState.deductFund}
              extraClasses="w-full sm:w-[20%] sm:min-w-24"
              onClick={() => {
                mutate({
                  type: "deduct_fund",
                  value: settingState?.deductFund,
                  uuid: companyUUID,
                });
              }}
            />
          </div>
          {/* <div className="flex gap-3 w-full">
                        <CustomSelect
                            label="User Account:"
                            mainDirection="flex-row w-full"
                            labelExtraClasses="whitespace-nowrap w-[30%]"
                            positionClasses="w-[70%]"
                            mainWidth="gap-4"
                        />
                        <CommonButton 
                            btnType="button"
                            submitText="Save"
                            extraClasses="w-[20%]"
                        />
                    </div> */}
          {/* <div className="flex gap-3 w-full">
                        <TextInput
                            label="Add No of Members:"
                            direction="flex-row w-full"
                            labelExtraClasses="whitespace-nowrap w-[30%]"
                            mainClasses="gap-4"
                            containerWidth="w-[70%]"
                        />
                        <CommonButton 
                            btnType="button"
                            submitText="Save"
                            extraClasses="w-[20%]"
                        />
                    </div> */}
          {/* <div className="flex gap-3 w-full">
                        <TextInput
                            label="Add Free Call Credit:"
                            direction="flex-row w-full"
                            labelExtraClasses="whitespace-nowrap w-[30%]"
                            mainClasses="gap-4"
                            containerWidth="w-[70%]"
                        />
                        <CommonButton 
                            btnType="button"
                            submitText="Save"
                            extraClasses="w-[20%]"
                        />
                    </div> */}
          {/* <div className="flex gap-3 w-full">
                        <TextInput
                            label="Add No of Participants:"
                            direction="flex-row w-full"
                            labelExtraClasses="whitespace-nowrap w-[30%]"
                            mainClasses="gap-4"
                            containerWidth="w-[70%]"
                        />
                        <CommonButton 
                            btnType="button"
                            submitText="Save"
                            extraClasses="w-[20%]"
                        />
                    </div> */}
        </div>
      </div>
    </section>
  );
};

export default Settings;
