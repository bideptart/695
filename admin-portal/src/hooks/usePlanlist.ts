import { useQuery } from "@tanstack/react-query";
import { PlanList } from "../components/Plans/action";

export const usePlanList = () => {
  return useQuery({
    queryKey: ["getPlanListCompany"],
    queryFn: () => PlanList({ page: 1, limit: 500 }),
    select: (data: any) => data?.data?.result?.rows || [],
  });
};
