import { useQuery } from "@tanstack/react-query";
import { getList } from "../components/Company/action";

export const useCompanyList = () => {
  return useQuery({
    queryKey: ["getCompanyList"],
    queryFn: () => getList({ page: 1, limit: 1000 }),
    select: (data: any) => data?.data||data?.result?.rows || [],
    // enabled: !!call_value,
  });
};
