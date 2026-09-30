//@ts-nocheck
import { useQuery } from "@tanstack/react-query";
import { getDashboardStats } from "./action";
import UserGraph from "./Components/UserGraph";
import BillingGraph from "./Components/BillingGraph";
import DIDNumberGraph from "./Components/DIDNumberGraph";

const Dashboard = () => {
  const { data: dashboardData, isLoading } = useQuery({
    queryKey: ["getDashboardStats"],
    queryFn: () => getDashboardStats({ company_uuid: null }),
  });
  const dashboardResultData = dashboardData?.data?.result;

  return (
    <section className="flex min-h-full w-full bg-[#f4f7fb]">
      <div className="flex w-full flex-col gap-4 px-4 py-6 sm:px-6">
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden pb-6">
          <div className="flex w-full gap-4">
            <div className="flex w-full flex-col gap-6 rounded-[26px] border border-[#e1e8f2] bg-white p-3 shadow-[0_16px_40px_rgba(15,23,42,0.04)]">
              <UserGraph
                graphData={dashboardResultData?.companyGraph}
                title="Yearly Users Summary"
              />
            </div>
          </div>
          <div className="flex w-full gap-4">
            <div className="flex w-full flex-col gap-6 rounded-[26px] border border-[#e1e8f2] bg-white p-3 shadow-[0_16px_40px_rgba(15,23,42,0.04)]">
              <BillingGraph
                graphData={dashboardResultData?.billingGraph}
                title="Yearly Billing Summary"
              />
            </div>
          </div>
          <div className="flex w-full gap-4">
            <div className="flex w-full flex-col gap-6 rounded-[26px] border border-[#e1e8f2] bg-white p-3 shadow-[0_16px_40px_rgba(15,23,42,0.04)]">
              <DIDNumberGraph
                graphData={dashboardResultData?.didNumberGraph}
                title="Yearly DIDs Summary"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default Dashboard;
