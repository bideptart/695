//@ts-nocheck
import { useOutletContext } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { getDashboardStats } from "../../../Dashboard/action";
import {
  MemberGraph,
  UserBillingGraph,
  UserMettingGraph,
  UserCallsGraph,
} from "@/components";
const Dashboard = () => {
  const { companyUUID } = useOutletContext();

  const { data, isLoading } = useQuery(
    {
      queryKey: ["getDashboardStats"],
      queryFn: () => getDashboardStats({ company_uuid: companyUUID }),
    }
  );


  return (
    <>
      <section className="bg-white border rounded-lg border-grey-300 h-full w-[calc(100%_-_13rem)] flex flex-col p-3 gap-4 overflow-y-auto">
        <div className="flex w-full gap-4">
          <div className="border border-grey-300 bg-grey-100 p-3 gap-6 flex flex-col w-full">
            <MemberGraph graphData={data?.data?.result?.userGraph} />
          </div>
          <div className="border border-grey-300 bg-grey-100 p-3 gap-6 flex flex-col w-full">
            <UserBillingGraph graphData={data?.data?.result?.billingGraph} />
          </div>
        </div>
        <div className="flex w-full gap-4">
          <div className="border border-grey-300 bg-grey-100 p-3 gap-6 flex flex-col w-full">
            <UserMettingGraph graphData={data?.data?.result?.meetingGraph} />
          </div>
          <div className="border border-grey-300 bg-grey-100 p-3 gap-6 flex flex-col w-full">
            <UserCallsGraph graphData={data?.data?.result?.callGraph} />
          </div>
        </div>
      </section>
    </>
  );
};

export default Dashboard;
