import { useQuery } from "@tanstack/react-query";
import { ratesList } from "../components/Rates/action";

export const useRateList = (service: any) => {
  return useQuery({
    queryKey: ["getRateList", { service }],
    queryFn: () => ratesList({ type:service }),
    select: (data) => data?.data || [],
    // enabled: !!call_value,
  });
};
