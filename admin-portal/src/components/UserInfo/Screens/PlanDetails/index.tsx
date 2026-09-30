//@ts-nocheck
import { useOutletContext } from "react-router";
import { formatDate } from "@/utils";

const PlanDetails = () => {
  const { companyInfo } = useOutletContext();

  return (
    <section className="bg-white border rounded-lg border-grey-300 h-full w-[calc(100%_-_13rem)] flex flex-col p-3 gap-4 overflow-y-auto">
      <div className="flex rounded-lg border border-grey-300 p-3 w-full items">
        <ul className="divide-y divide-grey-300 w-full" role="list">
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Plan</p>
            <p>{companyInfo?.plan?.plan_name || "---"}</p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Plan Cost</p>
            <p>{`$${companyInfo?.plan?.monthly_cost ?? 0} / mo`}</p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Plan Start Date</p>
            <p>
              {" "}
              {companyInfo?.plan_start_date
                ? formatDate(companyInfo?.plan_start_date)
                : "---"}
            </p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Plan Renewal Date</p>
            <p>
              {companyInfo?.plan_expiration_date
                ? formatDate(companyInfo?.plan_expiration_date)
                : "---"}
            </p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Free DIDs</p>
            <p>{companyInfo?.did_count || "0"}</p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Licenses</p>
            <p>{companyInfo?.licenses || 0}</p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">SMS count</p>
            <p>{companyInfo?.sms || 0}</p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Storage Given</p>
            <p>{companyInfo?.plan?.free_storage ? `${companyInfo?.plan?.free_storage} ${companyInfo?.plan?.cloud_space_amount || "GB"}` : "---"}</p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Extra Storage Given</p>
            <p>{companyInfo?.plan?.per_gb_price ? `${companyInfo?.extra_storage_space || 0} GB` : "---"}</p>
          </li>
          <li className="flex justify-between py-3 first:pt-0 last:pb-0">
            <p className="text-grey-900 font-medium">Extra Storage Cost</p>
            <p>{companyInfo?.plan?.per_gb_price ? `$${companyInfo?.plan?.per_gb_price}` : "---"}</p>
          </li>


          {/* {companyInfo?.cost && Array.isArray(companyInfo?.cost)
            ? companyInfo?.cost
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
            : null} */}
        </ul>
      </div>
      {/* <div className="flex gap-3 w-2xs">
        <Tab
          tabArray={tabArray}
          tabName={selectedTab}
          bgColor="bg-white"
          border="border-b border-grey-400"
        />
      </div> */}
      {/* <div className="space-y-4">
        {Object.entries(
          selectedTab === TAB.PLAN_FEATURES ? features : trialFeatures
        ).map(([category, featureState]) => (
          <div key={category} className="mb-4">
            <h6 className="font-medium text-gray-900">
              {category.replace("_", " ").toUpperCase()}
            </h6>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-1">
              {Object.entries(featureState).map(([feature, value]) => (
                <div
                  key={feature}
                  className="flex items-center p-2 hover:bg-gray-50 rounded"
                >
                  <input
                    type="checkbox"
                    checked={value}
                    onChange={() =>
                      toggleFeature(
                        category,
                        feature,
                        selectedTab === TAB.TRIAL_FEATURES
                      )
                    }
                    className="h-4 w-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
                  />
                  <label className="ml-2 text-sm text-gray-700">
                    {feature.replace(/_/g, " ")}
                  </label>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div> */}
      {/* <div className="border border-grey-300 px-3 py-2 bg-grey-100 gap-6 flex">
        <p className="font-semibold text-primary hover:text-primary/80">
          Your Plan Includes Following
        </p>
      </div>
      <div className="flex gap-5">
        <div className="flex rounded-lg border border-grey-300 p-3 w-full items">
          <ul className="divide-y divide-grey-300 w-full" role="list">
            <li className="flex justify-between py-3 first:pt-0 last:pb-0">
              <p className="text-grey-900 font-medium">
                Video Meeting duration up to
              </p>
              <p>5 hours</p>
            </li>
            <li className="flex justify-between py-3 first:pt-0 last:pb-0">
              <p className="text-grey-900 font-medium">
                Maximum Participants in a meeting
              </p>
              <p>100</p>
            </li>
            <li className="flex justify-between py-3 first:pt-0 last:pb-0">
              <p className="text-grey-900 font-medium">
                Recordings will be saved up to
              </p>
              <p>30 minutes</p>
            </li>
            <li className="flex justify-between py-3 first:pt-0 last:pb-0">
              <p className="text-grey-900 font-medium">
                Cloud Storage Space up to
              </p>
              <p>10 GB</p>
            </li>
          </ul>
        </div>
        <div className="flex rounded-lg border border-grey-300 p-3 w-full items">
          <ul className="divide-y divide-grey-300 w-full" role="list">
            <li className="flex justify-between py-3 first:pt-0 last:pb-0">
              <p className="text-grey-900 font-medium">Free DIDs</p>
              <p>(used) 0/1</p>
            </li>
            <li className="flex justify-between py-3 first:pt-0 last:pb-0">
              <p className="text-grey-900 font-medium">
                Free International Calling Minutes
              </p>
              <p>0/500</p>
            </li>
            <li className="flex justify-between py-3 first:pt-0 last:pb-0">
              <p className="text-grey-900 font-medium">
                Free International SMS
              </p>
              <p>0/0</p>
            </li>
            <li className="flex justify-between py-3 first:pt-0 last:pb-0">
              <p className="text-grey-900 font-medium">Number of members</p>
              <p>10</p>
            </li>
          </ul>
        </div>
      </div> */}
    </section>
  );
};

export default PlanDetails;
