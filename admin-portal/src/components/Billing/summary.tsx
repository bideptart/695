//@ts-nocheck
import { Chevron } from "@/assets/Icons";
import { cn } from "@/utils";
import { useQuery } from "@tanstack/react-query";
import { getList } from "../Company/action";

const Summary = ({
  summaryData = [],
  logsData = [],
  summaryHeader = "",
  summaryTitle = "",
  setTabSummary = () => { },
  tabSummary = {},
  collapse = {},
  setPlanLogKey = () => { },
}) => {
  // const { data, isLoading, refetch, isRefetching } = useQuery({
  //   queryKey: ["getCompaySummary"],
  //   queryFn: () => getList({ page: 1, limit: 1000 }),
  //   select: (data: any) => data?.data?.result?.logs,
  // });

  return (
    <>
      {collapse && (
        <div className="border border-gray-200 bg-gray-50 p-3 gap-6 flex flex-col w-full mb-3">
          <div className="cursor-pointer">
            <span
              className={`block overflow-hidden transition-all duration-300 `}
            >
              {/* <div className="flex items-center justify-end gap-4 h-8 cursor-pointer px-2">
              <h5 className="w-full font-semibold">{summaryHeader}</h5>
              <div
                className="flex justify-end w-full"
                role="button"
                onClick={(e) => {
                  setTabSummary((prev) => ({
                    ...prev,
                    collapse: !prev.collapse,
                  }));
                }}
              >
                <div className="flex flex-col gap-1">
                  <h6 className="font-medium">
                    {collapse ? "Hide Summary" : "Show Summary"}
                  </h6>
                </div>
                <div
                  className={`text-black hover:text-black/80 -rotate-${
                    collapse ? "360" : "90"
                  } transition-transform duration-300 cursor-pointer`}
                >
                  <Chevron className="w-6 h-6" />
                </div>
              </div>
            </div> */}

              <div className="flex flex-wrap gap-y-2.5   overflow-auto  md:h-40  xxl:h-80  ">
                {summaryData?.map((item, index) => {
                  //console.log(item, "item");
                  const cleanTitle = (key = "") => {
                    return key
                      .replace(/^_+/, "")
                      .replace(/_+/g, " ")
                      .replace(/\b\w/g, (c) => c.toUpperCase())
                      .replace(/\bDid\b/g, "DID");
                  };

                  return (
                    <div
                      key={index}
                      className="w-1/5 px-1.5 relative"
                      role="button"
                      onClick={() => {
                        setTabSummary((prev) => ({
                          ...prev,
                          summarySelected: item,
                        }));
                        setPlanLogKey(item?.plan_uuid ? true : false);
                      }}
                    >
                      {item?.key?.toLowerCase()?.includes("today") && (
                        <span className="inline-flex items-center rounded-b-md px-2 py-1 text-xs bg-primary text-white font-medium tracking-widest absolute top-0 right-5">
                          Today
                        </span>
                      )}
                      <div
                        className={cn(
                          "flex items-center bg-white border rounded-lg  h-full p-3  text-center",
                          tabSummary.summarySelected?.key === item?.key
                            ? "border-primary text-primary"
                            : " text-grey-500 border-gray-200 ",
                        )}
                      >
                        {/* <div className="xxl:h-11 xxl:w-11 xl:h-10 xl:w-10 lg:h-9 lg:w-9 md:h-8 md:w-8 sm:h-8 sm:w-8 p-1 rounded-full bg-gray-100 border border-gray-200 text-gray-600 flex items-center justify-center "> */}
                        <div
                          className={cn(
                            "xxl:h-11 xxl:w-11 xl:h-10 xl:w-10 lg:h-9 lg:w-9 md:h-8 md:w-8 sm:h-8 sm:w-8 p-1 rounded-full  border   flex items-center justify-center",
                            tabSummary.summarySelected?.key === item?.key
                              ? "border-primary bg-white text-primary"
                              : " text-grey-600 bg-gray-100 border-gray-200 ",
                          )}
                        >
                          {item?.iconText || 0}
                        </div>
                        <div className="flex flex-col justify-center xxl:w-[calc(100%_-_2.75rem)] xl:w-[calc(100%_-_2.5rem)] lg:w-[calc(100%_-_2.25rem)]  sm:w-[calc(100%_-_2rem)] pl-2">
                          <p className=" w-full text-left truncate capitalize">
                            {cleanTitle(item?.key)}
                          </p>
                          <small className=" w-full text-left truncate">
                            {item?.amount
                              ? `$${parseFloat(item?.amount).toFixed(2)}`
                              : item?.amount === 0
                                ? "$0.00"
                                : ""}
                          </small>
                          {item?.date && (
                            <small className=" w-full text-left truncate">
                              {item?.date}
                            </small>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </span>
          </div>
        </div>
      )}
    </>
  );
};

export default Summary;
