//@ts-nocheck
import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
  useRef,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { useDispatch } from "react-redux";
import { CommonTableProps } from "./type";
import { NotFound, NotFoundNew } from "../../assets/Icons";
import Pagination from "./Pagination";
import { useDebounce } from "../../hooks";
import FullPageLoader from "../FullPageLoader";
import { useLocation } from "react-router";

const CommonTable = forwardRef<T, CommonTableProps<T>>((props, ref) => {
  const {
    queryKey = "",
    queryFn = async () => Promise.resolve(null),
    columns = [],
    tableActions = [],
    uniqueKey = "id",
    emptyTablePlaceholder = "No Result Found!",
    mainClass = "",
    search = "",
    filters = [],
    staticData = [],
    from = "",
    to = "",
    type = "",
    numberType = "",
    limit = null,
    sort = null,
    service = "",
    table_Data = [],
    isPagination = true,
    destination = "",
    global_search = "",
    company_uuid = "",
    listType = "",
    ratecard_uuid,
    uuid = null,
    isCompanyUuid = false,
    setCommonTableData = () => { },
    setTableDataResult = () => { },
    search_filters = [],
    log_key = "",
    value = "",
    paginationClass = "",
    uuidTablePlaceholder = "",
    errorMessage = "Unable to load this data right now.",
    minTableHeight = 0,
    // mainPaginationClass = "fixed",
    mainPaginationClass = "",
    ...rest
  } = props;
  const dispatch = useDispatch();
  const [tableData, setTableData] = useState<T[]>([]);
  const [checkedItems, setCheckedItems] = useState<string[]>([]);
  const [isCheckedAllItems, setIsCheckedAllItems] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [perPage, setPerPage] = useState<any>({
    label: 25,
    value: 25,
  });
  const [tableHeight, setTableHeight] = useState<number>(350);
  const debouncedSearch = useDebounce(search, 1200);
  const debouncedGlobalSearch = useDebounce(global_search, 1200);
  const stringifiedFilters = JSON.stringify(filters);
  const debouncedFiltersString = useDebounce(stringifiedFilters, 1200);
  const debouncedFilters = useMemo(() => {
    if (!filters || filters.length === 0) {
      return [];
    }
    try {
      return JSON.parse(debouncedFiltersString);
    } catch {
      return [];
    }
  }, [debouncedFiltersString, filters]);

  const stringifiedSearchFilters = JSON.stringify(search_filters);
  const debouncedSearchFiltersString = useDebounce(stringifiedSearchFilters, 1200);
  const debouncedSearchFilters = useMemo(() => {
    if (!search_filters || search_filters.length === 0) {
      return [];
    }
    try {
      return JSON.parse(debouncedSearchFiltersString);
    } catch {
      return [];
    }
  }, [debouncedSearchFiltersString, search_filters]);
  const { pathname } = useLocation();

  useImperativeHandle(ref, () => ({
    refetchTable: () => refetch(),
    getTableData: () => data,
    resetPage: () => setCurrentPage(1),
  }));

  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setCurrentPage(1);
  }, [
    log_key,
    value,
    debouncedSearch,
    debouncedGlobalSearch,
    JSON.stringify(debouncedFilters),
    JSON.stringify(debouncedSearchFilters),
  ]);

  const payload = useMemo(() => {
    return {
      page: currentPage,
      limit: limit ? limit : perPage?.value,
      ...(log_key && { log_key }),
      ...(debouncedSearch && { search: debouncedSearch || "" }),
      ...(debouncedFilters.length ? { filter: debouncedFilters } : {}),
      ...(debouncedSearchFilters.length
        ? { search_filters: debouncedSearchFilters }
        : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(type && { type }),
      ...(service && { service }),
      ...(global_search && { global_search: debouncedGlobalSearch }),
      sort: sort ? sort : undefined,
      ...(ratecard_uuid && { ratecard_uuid }),
      ...(uuid && { uuid }),
      ...(destination && { destination }),
      ...(listType && { listType }),
      ...(company_uuid && { company_uuid }),
      ...(value && { value }),
      ...(service && { service }),
    };
  }, [
    currentPage,
    limit,
    perPage?.value,
    search,
    debouncedSearch,
    debouncedFilters,
    from,
    to,
    type,
    service,
    global_search,
    debouncedGlobalSearch,
    ratecard_uuid,
    uuid,
    destination,
    listType,
    company_uuid,
    sort,
    log_key,
    value,
  ]);

  const { data, error, isError, isLoading, refetch, isRefetching } = useQuery({
    queryKey: [queryKey, payload],
    queryFn: () => queryFn(payload),
    select: (data) => data,
    enabled: !isCompanyUuid || !!company_uuid,
  });

  // console.error({ tableData: data });
  const handleCheckedAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setCheckedItems(tableData.map((item) => String(item[uniqueKey])));
      setIsCheckedAllItems(true);
    } else {
      setCheckedItems([]);
      setIsCheckedAllItems(false);
    }
  };

  const tableScrollRef = useRef<HTMLDivElement>(null);

  const adjustTableHeight = () => {
    const windowHeight = window.innerHeight;
    const offsetTop =
      tableScrollRef.current?.getBoundingClientRect()?.top ||
      0;
    const tableHeight =
      !tableData?.length && pathname?.includes("/company-info/")
        ? windowHeight - offsetTop - 50
        : !tableData?.length && !pathname?.includes("/company-info/")
          ? windowHeight - offsetTop - 35
          : tableData?.length && pathname?.includes("/company-info/")
            ? windowHeight - offsetTop - 105
            : windowHeight - offsetTop - 85;

    setTableHeight(Math.max(minTableHeight, tableHeight));
  };

  useEffect(() => {
    setTableData((data?.data || data?.result?.rows) ?? []);
    setCommonTableData((data || data?.result?.rows) ?? []);
    setTableDataResult((data || data?.result) ?? {});
  }, [data]);

  useEffect(() => {
    adjustTableHeight();
    window.addEventListener("resize", adjustTableHeight);
    return () => window.removeEventListener("resize", adjustTableHeight);
  }, [tableData, search, filters, log_key, pathname]);

  useEffect(() => {
    const apiData = Array.isArray(data?.data)
      ? data.data
      : Array.isArray(data?.data?.result?.rows)
        ? data?.data?.result?.rows
        : Array.isArray(data?.result)
          ? data?.result
          : Array.isArray(data?.result?.rows)
            ? data?.result?.rows
            : [];

    const finalData = [...staticData, ...apiData];

    setTableData(finalData);
    setCommonTableData(finalData);
  }, [data]); // only re-run when API changes  //for static data of admin

  return (
    <div className="w-full flex flex-col gap-2">
      {isRefetching && <FullPageLoader />}
      <div
        ref={tableScrollRef}
        className="overflow-auto table-scroll m-0 rounded-xl border border-hairline bg-white shadow-[var(--shadow-card)]"
        style={{ height: `${tableHeight}px` }}
      >
        <table
          className={`border-collapse table-auto w-full text-sm  ${mainClass}`}
        >
          {tableActions?.length ? (
            <caption className="caption-top rounded-t-xl border-b border-hairline bg-grey-100/70 p-1.5 px-3 text-left">
              <div className="flex gap-8">
                {tableActions.map((action, i) => (
                  <span
                    key={`${action.label}-${i}`}
                    className="flex items-center gap-2 hover:text-grey-800/80"
                    onClick={() => action?.cb(data)}
                  >
                    {action?.icon || ""}
                    <small>{action?.label}</small>
                  </span>
                ))}
              </div>
            </caption>
          ) : null}
          <thead>
            <tr>
              {columns.map((column, i) => {
                const { accessor, header, isSubHeader, subHeader } = column;
                if (accessor === "checkbox") {
                  return (
                    <th
                      key={`${accessor}-${i}`}
                      className="sticky top-0 z-10 border-b border-hairline bg-grey-100/95 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-grey-800 backdrop-blur"
                    >
                      <small>
                        <label className="flex items-center justify-center gap-1.5 cursor-pointer">
                          <input
                            onChange={handleCheckedAll}
                            checked={isCheckedAllItems}
                            type="checkbox"
                            className="bg-white border-grey-400 focus:border-grey-400 focus:ring-white checked:bg-grey-500 checked:hover:bg-grey-500 checked:focus:bg-grey-500 rounded"
                          />
                        </label>
                      </small>
                    </th>
                  );
                }
                return (
                  <th
                    key={`${accessor}-${i}`}
                    className="sticky top-0 z-10 border-b border-hairline bg-grey-100/95 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-grey-800 backdrop-blur"
                  >
                    <div className="flex justify-between flex-col">
                      <p className={`${isSubHeader ? "text-center" : ""} `}>
                        {header}
                      </p>
                      {isSubHeader && subHeader}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="mcm-stagger bg-white">
            {
              // isLoading ? (
              //   <tr>
              //     <td
              //       colSpan={columns?.length}
              //       className="bg-grey-100/10 border-b border-r last:border-r-0 border-gray-200 font-medium px-2 py-1.5 text-grey-700 text-center h-80"
              //     >
              //       <Spinner />
              //     </td>
              //   </tr>
              // ) :
              tableData?.length
                ? tableData?.map((row, index) => (
                  <tr
                    key={index}
                    className="transition-colors duration-150 hover:bg-primary-600/60"
                  >
                    {columns?.map((column, i) => {
                      const { accessor, cell = null } = column;
                      if (accessor === "checkbox") {
                        return (
                          <td
                            key={i}
                            className="border-b border-hairline px-3 py-2 text-left text-[13px] text-grey-900"
                          >
                            <p className="font-normal">
                              {cell
                                ? cell(
                                  accessor === "checkbox"
                                    ? row
                                    : row[accessor],
                                )
                                : row[accessor]}
                            </p>
                          </td>
                        );
                      }
                      return (
                        <td
                          key={i}
                          className="border-b border-hairline px-3 py-2 text-left text-[13px] text-grey-900"
                        >
                          <p className="font-normal">
                            {column?.cell
                              ? column?.cell(
                                accessor === "action" ? row : row[accessor],
                                row,
                              )
                              : row[accessor] || "---"}
                          </p>
                        </td>
                      );
                    })}
                  </tr>
                ))
                : // !isLoading && !company_uuid && uuidTablePlaceholder ? (
                //   <tr>
                //     <td
                //       colSpan={columns.length}
                //       className="bg-grey-100/10 border-b border-r last:border-r-0 border-gray-200 font-medium px-2 py-1.5 text-gray-700 text-center h-60"
                //     >
                //       <div className="flex flex-col justify-center items-center gap-2">
                //         <NotFound />
                //         <p>{uuidTablePlaceholder}</p>
                //       </div>
                //     </td>
                //   </tr>
                // ) :
                //  (
                //   <tr>
                //     <td
                //       colSpan={columns.length}
                //       className="bg-grey-100/10 border-b border-r last:border-r-0 border-gray-200 font-medium px-2 py-1.5 text-gray-700 text-center h-60"
                //     >
                //       <div className="flex flex-col justify-center items-center gap-2">
                //         <NotFound />
                //         <p>{emptyTablePlaceholder}</p>
                //       </div>
                //     </td>
                //   </tr>
                // )
                null
            }
          </tbody>
        </table>
        <>
          {isLoading ? (
            /* Skeleton rows rather than a spinner. A spinner says "wait"; rows
               of the right shape say what is coming, and the table does not
               jump when the data lands underneath them. */
            <div className="w-full px-3 py-2" aria-busy="true" aria-live="polite">
              <span className="sr-only">Loading</span>
              {Array.from({ length: 8 }).map((_, row) => (
                <div key={row} className="flex items-center gap-3 border-b border-hairline py-2.5">
                  {columns.map((_column: any, cell: number) => (
                    <div
                      key={cell}
                      className="mcm-shimmer h-3 rounded bg-slate-100"
                      style={{
                        /* Uneven widths, so it reads as content rather than as
                           a loading bar. */
                        flex: cell === 0 ? "1.6" : cell % 3 === 0 ? "0.7" : "1",
                        animationDelay: `${(row * 60 + cell * 25) % 700}ms`,
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
          ) : isError ? (
            <div className="w-full flex items-center justify-center h-[calc(100%-2.5rem)] p-4">
              <div role="alert" className="max-w-lg rounded-lg border border-red-100 bg-red-50 px-5 py-4 text-center">
                <p className="font-medium text-red-900">{errorMessage}</p>
                {error?.message ? (
                  <small className="mt-1 block text-red-700">{error.message}</small>
                ) : null}
                <button
                  type="button"
                  onClick={() => refetch()}
                  className="mt-3 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-semibold text-red-800 hover:bg-red-100"
                >
                  Try again
                </button>
              </div>
            </div>
          ) : !isLoading && !company_uuid && uuidTablePlaceholder ? (
            <div className="w-full flex items-center justify-center h-[calc(100%-2.5rem)]">
              <div className="font-medium px-2 py-1.5 text-gray-700 text-center h-auto">
                <div className="flex flex-col justify-center items-center gap-2">
                  <NotFoundNew className="w-36 h-auto" />
                  <p>{uuidTablePlaceholder}</p>
                </div>
              </div>
            </div>
          ) : !tableData?.length ? (
            <div className="w-full flex items-center justify-center h-[calc(100%-2.5rem)]">
              <div className="font-medium px-2 py-1.5 text-gray-700 text-center h-auto">
                <div className="flex flex-col justify-center items-center gap-2">
                  <NotFoundNew className="w-36 h-auto" />
                  <p>{emptyTablePlaceholder}</p>
                </div>
              </div>
            </div>
          ) : null}
        </>
      </div>
      {isPagination && !isLoading && tableData?.length ? (
        // <div
        //   className={`${mainPaginationClass} bottom-0 bg-white ${pathname?.includes("/company-info/")
        //     ? "w-[calc(100%_-_17rem)]"
        //     : "w-full"
        //     }`}
        // >
        <div className={`${mainPaginationClass} w-full`}>
          {/* <div
          className={`${mainPaginationClass}  ${pathname?.includes("/company-info/")
            ? "w-[calc(100%_-_17rem)]"
            : "w-full"
            }`}
        > */}
          <Pagination
            {...{
              currentPage,
              setCurrentPage,
              totalRecords:
                data?.total ??
                data?.totalRecords ??
                data?.totalItems ??
                data?.result?.total ??
                data?.result?.totalItems ??
                data?.data?.result?.total ??
                data?.data?.result?.totalItems ??
                0,
              perPage,
              setPerPage,
              paginationClass,
            }}
          />
        </div>
      ) : null}
    </div>
  );
});

export default React.memo(CommonTable);

// import React, {
//   forwardRef,
//   useEffect,
//   useImperativeHandle,
//   useMemo,
//   useState,
// } from "react";
// import { useQuery } from "@tanstack/react-query";
// import { useDispatch } from "react-redux";
// import { CommonTableProps } from "./type";
// import { NotFound } from "../../assets/Icons";
// import Pagination from "./Pagination";
// import { useDebounce } from "../../hooks";
// import Spinner from "../Spinner";
// import FullPageLoader from "../FullPageLoader";
// import { useLocation } from "react-router";

// // ✅ add (optional) icons if you want (keeps UI tiny & consistent)
// // if you already have icons elsewhere, replace these
// const ChevronDown = ({ className = "" }) => (
//   <svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none">
//     <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
//   </svg>
// );
// const ChevronRight = ({ className = "" }) => (
//   <svg className={className} width="14" height="14" viewBox="0 0 24 24" fill="none">
//     <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
//   </svg>
// );

// const CommonTable = forwardRef<T, CommonTableProps<T>>((props, ref) => {
//   const {
//     queryKey = "",
//     queryFn = async () => Promise.resolve(null),
//     columns = [],
//     tableActions = [],
//     uniqueKey = "id",
//     emptyTablePlaceholder = "No Result Found!",
//     mainClass = "",
//     search = "",
//     filters = [],
//     staticData = [],
//     from = "",
//     to = "",
//     type = "",
//     numberType = "",
//     limit = null,
//     sort = null,
//     service = "",
//     table_Data = [],
//     isPagination = true,
//     destination = "",
//     global_search = "",
//     company_uuid = "",
//     listType = "",
//     ratecard_uuid,
//     uuid = null,
//     isCompanyUuid = false,
//     setCommonTableData = () => {},
//     search_filters = [],
//     log_key = "",
//     value = "",
//     paginationClass = "",
//     uuidTablePlaceholder = "",
//     mainPaginationClass = "fixed",

//     // ✅ NEW (sub-row related) — default values so nothing changes unless used
//     hasSubRows = false,
//     subRowsMutateKey = "",
//     subRowsMutateFn = () => null,
//     makeSubRowPayload = () => null,
//     showMoreData = () => null,
//     getRowClassName = () => "",

//     ...rest
//   } = props;

//   const dispatch = useDispatch();
//   const [tableData, setTableData] = useState<T[]>([]);
//   const [checkedItems, setCheckedItems] = useState<string[]>([]);
//   const [isCheckedAllItems, setIsCheckedAllItems] = useState(false);
//   const [currentPage, setCurrentPage] = useState(1);
//   const [perPage, setPerPage] = useState<any>({
//     label: 25,
//     value: 25,
//   });
//   const [tableHeight, setTableHeight] = useState<number>(350);
//   const debouncedSearch = useDebounce(search, 1200);
//   const debouncedGlobalSearch = useDebounce(global_search, 1200);
//   const debouncedFilters = useDebounce(filters, 1200);
//   const debouncedSearchFilters = useDebounce(search_filters, 1200);
//   const { pathname } = useLocation();

//   // ✅ NEW: expand state + subrows cache
//   const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
//   const [subRowsMap, setSubRowsMap] = useState<Record<string, any>>({}); // keyed by `${subRowsMutateKey}-${rowId}`

//   useImperativeHandle(ref, () => ({
//     refetchTable: () => refetch(),
//     getTableData: () => data,
//   }));

//   const payload = useMemo(() => {
//     return {
//       page: currentPage,
//       limit: limit ? limit : perPage?.value,
//       ...(log_key && { log_key }),
//       ...(debouncedSearch && { search: debouncedSearch || "" }),
//       ...(debouncedFilters.length ? { filter: debouncedFilters } : []),
//       ...(debouncedSearchFilters.length
//         ? { search_filters: debouncedSearchFilters }
//         : []),
//       ...(from ? { from } : {}),
//       ...(to ? { to } : {}),
//       ...(type && { type }),
//       ...(service && { service }),
//       ...(global_search && { global_search: debouncedGlobalSearch }),
//       sort: sort ? sort : undefined,
//       ...(ratecard_uuid && { ratecard_uuid }),
//       ...(uuid && { uuid }),
//       ...(destination && { destination }),
//       ...(listType && { listType }),
//       ...(company_uuid && { company_uuid }),
//       ...(value && { value }),
//       ...(service && { service }),
//     };
//   }, [
//     currentPage,
//     limit,
//     perPage?.value,
//     search,
//     debouncedSearch,
//     debouncedFilters,
//     from,
//     to,
//     type,
//     service,
//     global_search,
//     debouncedGlobalSearch,
//     ratecard_uuid,
//     uuid,
//     destination,
//     listType,
//     company_uuid,
//     sort,
//     log_key,
//     value,
//   ]);

//   const { data, isLoading, refetch, isRefetching } = useQuery({
//     queryKey: [queryKey, payload],
//     queryFn: () => queryFn(payload),
//     select: (data) => data,
//     enabled: !isCompanyUuid || !!company_uuid,
//   });

//   const handleCheckedAll = (e: React.ChangeEvent<HTMLInputElement>) => {
//     if (e.target.checked) {
//       setCheckedItems(tableData.map((item) => String(item[uniqueKey])));
//       setIsCheckedAllItems(true);
//     } else {
//       setCheckedItems([]);
//       setIsCheckedAllItems(false);
//     }
//   };

//   const adjustTableHeight = () => {
//     const windowHeight = window.innerHeight;
//     const offsetTop =
//       document.querySelector(".table-scroll")?.getBoundingClientRect()?.top || 0;
//     setTableHeight(windowHeight - offsetTop - 60);
//   };

//   useEffect(() => {
//     setTableData((data?.data || data?.result?.rows) ?? []);
//     setCommonTableData((data || data?.result?.rows) ?? []);
//   }, [data]);

//   useEffect(() => {
//     adjustTableHeight();
//     window.addEventListener("resize", adjustTableHeight);
//     return () => window.removeEventListener("resize", adjustTableHeight);
//   }, []);

//   useEffect(() => {
//     const apiData = Array.isArray(data?.data)
//       ? data.data
//       : Array.isArray(data?.data?.result?.rows)
//       ? data?.data?.result?.rows
//       : Array.isArray(data?.result)
//       ? data?.result
//       : Array.isArray(data?.result?.rows)
//       ? data?.result?.rows
//       : [];

//     const finalData = [...staticData, ...apiData];

//     setTableData(finalData);
//     setCommonTableData(finalData);
//   }, [data]); // only re-run when API changes

//   // ✅ NEW: expand/collapse handler + optional lazy fetch
//   const toggleRowExpand = async (row: any) => {
//     const rowId = String(row?.[uniqueKey] ?? "");
//     if (!rowId) return;

//     const next = !expandedRows[rowId];
//     setExpandedRows((prev) => ({ ...prev, [rowId]: next }));

//     if (!next) return;

//     // If user provided a "showMoreData", we can render directly without fetching
//     // If they want fetch-based subrows, do it here
//     if (!subRowsMutateFn || !subRowsMutateKey || !makeSubRowPayload) return;

//     const cacheKey = `${subRowsMutateKey}-${rowId}`;
//     if (subRowsMap[cacheKey]) return;

//     try {
//       const payload = makeSubRowPayload(row);
//       const res = await subRowsMutateFn(payload);
//       setSubRowsMap((prev) => ({ ...prev, [cacheKey]: res }));
//     } catch (e) {
//       // silently fail - no UI change (keeps existing behavior stable)
//       setSubRowsMap((prev) => ({ ...prev, [`${cacheKey}-error`]: true }));
//     }
//   };

//   return (
//     <>
//       {(isRefetching || isLoading) && <FullPageLoader />}
//       <div className="overflow-auto table-scroll m-0" style={{ height: `${tableHeight}px` }}>
//         <table className={`border-collapse table-auto w-full text-sm border border-grey-300 ${mainClass}`}>
//           {tableActions?.length ? (
//             <caption className="caption-top bg-grey-100 p-1.5 px-3 text-left">
//               <div className="flex gap-8">
//                 {tableActions?.map((action, i) => (
//                   <span
//                     key={`${action.label}-${i}`}
//                     className="flex items-center gap-2 hover:text-grey-800/80"
//                     onClick={() => action?.cb(data)}
//                   >
//                     {action?.icon || ""}
//                     <small>{action?.label}</small>
//                   </span>
//                 ))}
//               </div>
//             </caption>
//           ) : null}

//           <thead>
//             <tr>
//               {/* ✅ NEW header cell for expander (only when hasSubRows) */}
//               {hasSubRows ? (
//                 <th className="border-b border-r last:border-r-0 border-grey font-bold p-3 text-white text-left bg-primary w-10">
//                   {/* empty */}
//                 </th>
//               ) : null}

//               {columns?.map((column, i) => {
//                 const { accessor, header, isSubHeader, subHeader } = column;

//                 if (accessor === "checkbox") {
//                   return (
//                     <th
//                       key={`${accessor}-${i}`}
//                       className="border-b border-r last:border-r-0 border-grey font-bold p-3 text-white text-left bg-[#009FC9]"
//                     >
//                       <small>
//                         <label className="flex items-center justify-center gap-1.5 cursor-pointer">
//                           <input
//                             onChange={handleCheckedAll}
//                             checked={isCheckedAllItems}
//                             type="checkbox"
//                             className="bg-white border-grey-400 focus:border-grey-400 focus:ring-white checked:bg-grey-500 checked:hover:bg-grey-500 checked:focus:bg-grey-500 rounded"
//                           />
//                         </label>
//                       </small>
//                     </th>
//                   );
//                 }

//                 return (
//                   <th
//                     key={`${accessor}-${i}`}
//                     className="border-b border-r last:border-r-0 border-grey font-bold p-3 text-white text-left bg-primary"
//                   >
//                     <div className="flex justify-between flex-col">
//                       <p className={`${isSubHeader ? "text-center" : ""} `}>{header}</p>
//                       {isSubHeader && subHeader}
//                     </div>
//                   </th>
//                 );
//               })}
//             </tr>
//           </thead>

//           <tbody className="bg-white">
//             {isLoading ? (
//               <tr>
//                 <td
//                   colSpan={columns?.length + (hasSubRows ? 1 : 0)}
//                   className="bg-grey-100/10 border-b border-r last:border-r-0 border-grey font-medium p-3 text-grey-700 text-center h-80"
//                 >
//                   <Spinner />
//                 </td>
//               </tr>
//             ) : tableData?.length ? (
//               tableData?.map((row, index) => {
//                 const rowId = String(row?.[uniqueKey] ?? index);
//                 const isExpanded = !!expandedRows[rowId];

//                 return (
//                   <React.Fragment key={rowId}>
//                     <tr className={getRowClassName ? getRowClassName(row) : ""}>
//                       {/* ✅ NEW expander cell */}
//                       {hasSubRows ? (
//                         <td className="bg-grey-100/10 border-b border-r last:border-r-0 border-grey font-medium p-3 text-black/70 text-left w-10">
//                           <button
//                             type="button"
//                             onClick={() => toggleRowExpand(row)}
//                             className="flex items-center justify-center w-6 h-6 rounded hover:bg-grey-200/60"
//                           >
//                             {isExpanded ? (
//                               <ChevronDown className="text-black/60" />
//                             ) : (
//                               <ChevronRight className="text-black/60" />
//                             )}
//                           </button>
//                         </td>
//                       ) : null}

//                       {columns?.map((column, i) => {
//                         const { accessor, cell = null } = column;

//                         if (accessor === "checkbox") {
//                           return (
//                             <td
//                               key={i}
//                               className="bg-grey-100/10 border-b border-r last:border-r-0 border-grey font-medium p-3 text-black/70 text-left"
//                             >
//                               <p className="font-normal">
//                                 {cell ? cell(accessor === "checkbox" ? row : row[accessor]) : row[accessor]}
//                               </p>
//                             </td>
//                           );
//                         }

//                         return (
//                           <td
//                             key={i}
//                             className="bg-grey-100/10 border-b border-r last:border-r-0 border-grey font-medium p-3 text-black/70 text-left"
//                           >
//                             <p className="font-normal">
//                               {column?.cell
//                                 ? column?.cell(accessor === "action" ? row : row[accessor], row)
//                                 : row[accessor] || "---"}
//                             </p>
//                           </td>
//                         );
//                       })}
//                     </tr>

//                     {/* ✅ NEW sub-row render (only when expanded) */}
//                     {hasSubRows && isExpanded ? (
//                       <tr>
//                         <td
//                           colSpan={columns.length + 1}
//                           className="bg-grey-100/10 border-b border-r last:border-r-0 border-grey font-medium p-3 text-black/70 text-left"
//                         >
//                           {/* Priority: showMoreData (like your TableManager pattern) */}
//                           {showMoreData ? (
//                             showMoreData(row)
//                           ) : (
//                             <div className="text-sm text-grey-700">
//                               {/* If you fetch subrows, you can see it from subRowsMap */}
//                               {/* Keeping default minimal so UI doesn't change unless you use it */}
//                               ---
//                             </div>
//                           )}
//                         </td>
//                       </tr>
//                     ) : null}
//                   </React.Fragment>
//                 );
//               })
//             ) : !isLoading && !company_uuid && uuidTablePlaceholder ? (
//               <tr>
//                 <td
//                   colSpan={columns.length + (hasSubRows ? 1 : 0)}
//                   className="bg-grey-100/10 border-b border-r last:border-r-0 border-grey font-medium p-3 text-grey-700 text-center h-60"
//                 >
//                   <div className="flex flex-col justify-center items-center gap-2">
//                     <NotFound />
//                     <p>{uuidTablePlaceholder}</p>
//                   </div>
//                 </td>
//               </tr>
//             ) : (
//               <tr>
//                 <td
//                   colSpan={columns.length + (hasSubRows ? 1 : 0)}
//                   className="bg-grey-100/10 border-b border-r last:border-r-0 border-grey font-medium p-3 text-grey-700 text-center h-60"
//                 >
//                   <div className="flex flex-col justify-center items-center gap-2">
//                     <NotFound />
//                     <p>{emptyTablePlaceholder}</p>
//                   </div>
//                 </td>
//               </tr>
//             )}
//           </tbody>
//         </table>
//       </div>

//       {isPagination && !isLoading && tableData?.length ? (
//         <div
//           className={`${mainPaginationClass} bottom-0 bg-white ${
//             pathname?.includes("/company-info/") ? "w-[calc(100%_-_17rem)]" : "w-full"
//           }`}
//         >
//           <Pagination
//             {...{
//               currentPage,
//               setCurrentPage,
//               totalRecords:
//                 data?.total ??
//                 data?.totalRecords ??
//                 data?.result?.total ??
//                 data?.data?.result?.total ??
//                 0,
//               perPage,
//               setPerPage,
//               paginationClass,
//             }}
//           />
//         </div>
//       ) : null}
//     </>
//   );
// });

// export default React.memo(CommonTable);
