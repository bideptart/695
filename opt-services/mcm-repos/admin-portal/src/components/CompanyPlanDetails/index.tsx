//@ts-nocheck
import { formatDate } from "@/utils";
import { useQuery } from "@tanstack/react-query";
import moment from "moment";
import { useLocation, useNavigate } from "react-router";
import { PlanInfo } from "./action";
import { Icon } from "@/assets";
import FeatureWithTrialTab from "../Plans/Features";
import { SideDrawer } from "@/Widgets";
import CommonButton from "../CommonButton";
import { useState } from "react";
import { PLAN_SETTINGS_STATUS, PLAN_STATUS } from "../Plans/constant";

const CompanyPlanDetails = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [showFeatureDrawer, setShowFeatureDrawer] = useState({
    featureDrawer: false,
    featureDrawerData: {},
  });
  const planData = location.state?.planData;



  const { data: planInfo, isPending: isPlanInfoPending } = useQuery({
    queryKey: ["plan-info", planData?.uuid],
    queryFn: () => PlanInfo(planData?.uuid),
    select: (data) => data?.data,
    // enabled: !!watch("rate_card"),
  });

  return (
    <section className="bg-white border rounded-lg border-grey-300 h-full w-full flex flex-col p-3 gap-4 overflow-y-auto">
      <span role="buttons" onClick={() => navigate(-1)}>
        <Icon className="w-6 h-6 cursor-pointer rotate-90" name="Chevron" />
      </span>
      <div className="border border-grey-300 px-3 py-2 bg-grey-100 gap-6 flex">
        <p className="font-semibold text-primary hover:text-primary/80">
          Plan Details
        </p>
      </div>
      <div className="flex rounded-lg border border-grey-300 p-3 w-full items">
        <ul className="divide-y divide-grey-300 w-full" role="list">
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Plan Name</p>
            <p>{planData?.plan_name || "---"}</p>
          </li>
          {/* <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Plan Cost</p>
            <p>{`$ ${planData?.monthly_cost ?? 0} / mo`}</p>
          </li> */}
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Plan Start Date</p>
            <p>
              {" "}
              {planData?.created_at
                ? moment(planData?.created_at).format("YYYY-MM-DD")
                : "---"}
            </p>
          </li>

          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Plan Status</p>
            <p>{PLAN_SETTINGS_STATUS[planData?.status]}</p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Number of Users</p>
            <p>{planData?.licenses === 0 ? "Unlimited" : (planData?.licenses ?? "---")}</p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Number of DIDs Can Be Purchased</p>
            <p>{planData?.did_count ?? "---"}</p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Storage Given</p>
            <p>{planData?.free_storage ? `${planData?.free_storage} ${planData?.cloud_space_amount || "GB"}` : "---"}</p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Extra Storage Cost</p>
            <p>{planData?.per_gb_price ? `$${planData?.per_gb_price}` : "---"}</p>
          </li>
          {planData?.cost && Array.isArray(planData?.cost)
            ? planData?.cost
              .filter((item) => item?.type !== "QUARTERLY" && item?.type !== "SIX_MONTH")
              .map((item) => (
                <li key={item?.type} className="flex justify-between py-3 first:pt-0 last:pb-0">
                  <p className="text-grey-900 font-medium">
                    Plan{" "}
                    {item?.type &&
                      item.type
                        .replace(/_/g, " ")
                        .toLowerCase()
                        .replace(/\b\w/, (c) => c.toUpperCase())}{" "}
                    Cost
                  </p>
                  <p>{`${item?.original_price ? `$${item?.original_price}` : "$0"
                    }`}</p>
                </li>
              ))
            : null}
          {/* <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Plan Month</p>
            <p>{planData?.plan_month}</p>
          </li>

          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Plan Status</p>
            <p>{PLAN_SETTINGS_STATUS[planData?.status]}</p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Plan Status</p>
            <p>{PLAN_SETTINGS_STATUS[planData?.status]}</p>
          </li> */}
        </ul>
      </div>

      <CommonButton
        onClick={() =>
          setShowFeatureDrawer({
            featureDrawer: true,
            featureDrawerData: planData,
          })
        }
        submitText="View Features"
        extraClasses="w-fit"
      />
      {showFeatureDrawer.featureDrawer && (
        <SideDrawer
          isOpenProp={showFeatureDrawer.featureDrawer}
          isHeaderProp={true}
          contentProp={
            <FeatureWithTrialTab
              isInputViewOnly={true}
              payloadProp={showFeatureDrawer?.featureDrawerData?.features || []}
              initialData={showFeatureDrawer?.featureDrawerData}
              setFeaturesDrawer={setShowFeatureDrawer}
            />
          }
          drawerConfigProp={{ title: "Features", width: "60%" }}
          onClose={() =>
            setShowFeatureDrawer({
              featureDrawer: false,
              featureDrawerData: {},
            })
          }
        />
      )}
    </section>
  );
};

export default CompanyPlanDetails;
