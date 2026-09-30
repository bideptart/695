//@ts-nocheck
import { useState, useRef } from "react";
import { useOutletContext } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/assets";
import { Search } from "@/Widgets";
import { CommonButton, CommonTable } from "@/components";
import { DID_NUMBER_FILTER_FIELDS } from "@/constants";
import { deleteVirtualNumber, getVirtualNumbers } from "../../action";
import { FormSelect, ConfirmationAlert } from "@/Widgets";
import { showSuccessToast } from "@/Widgets/Toaster";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";

const VirtualNumber = () => {
  const queryClient = useQueryClient();
  const { companyUUID } = useOutletContext();
  const [search, setSearch] = useState<string>("");
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const tableRef = useRef(null);
  const filterRef = useRef(null);
  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

  const { mutate, isPending } = useMutation({
    mutationFn: deleteVirtualNumber,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["virtualNumber"] });
      showSuccessToast(
        data?.data?.message || "Virtual number deleted successfully"
      );
      setShowDeleteConfirmation(null);
    },
  });

  const handleFilter = () => {
    setIsFiltered((prev) => !prev);
    setFilters([]);
  };

  const handleReset = () => {
    setFilters([]);
    if (filterRef?.current) {
      filterRef.current?.resetFilters();
    }
  };

  const handleFilterChange = (data) => {
    setFilters(transFilterObject(data));
  };

  const optionsAssigned = [
    {
      id: 1,
      name: "Delete",
      value: "delete",
      icon: <Icon name="TrashBin" />,
      cb: (props) => {
        setShowDeleteConfirmation(props);
      },
    },
  ];

  const callColumns = [
    {
      header: "Number",
      accessor: "did_number",
    },
    {
      header: "Country",
      accessor: "did_country",
    },
    {
      header: "Plan Date",
      isSubHeader: true,
      subHeader: (
        <div className="flex justify-center pt-1">
          <small className="border-r border-white last:border-0 pr-2 leading-none font-normal w-1/2 text-center">
            Start
          </small>
          <small className="border-r border-white last:border-0 px-2 leading-none font-normal w-1/2 text-center">
            Renewal
          </small>
        </div>
      ),
      accessor: "buy_date",
      // cell: (val, data) => `${val} - ${val}`,
      cell: (val, data) => {
        return (
          <div className="flex items-center justify-center">
            <small className="border-r border-white last:border-0 pr-2 leading-none font-normal w-1/3 flex justify-center">
              {val || "--"}
            </small>
            <small className="border-r border-white last:border-0 px-2 leading-none font-normal w-2/5 text-center">
              {data?.renewal_date || "--"}
            </small>
          </div>
        );
      },
    },
    {
      header: "Type",
      accessor: "did_type",
      cell: (_, _val) => {
        return _val?.did_type === "L" ? "Local" : _val?.did_type === "M" ? 'Mobile' : _val?.did_type === "T" ? "Toll Free" : "--";
      },
    },
    {
      header: "Assign To",
      accessor: "User",
      cell: (_, props) => {
        const username = props?.user_details?.first_name ? (
          `${props?.user_details?.first_name}${props?.user_details?.last_name ? ` ${props?.user_details?.last_name}` : ""
          }`
        ) : (
          <p className="text-primary">{"None"}</p>
        );
        return username;
      },
    },
    {
      header: "Site",
      accessor: "type",
      cell: (_, _val) => {
        return _val?.site_data?.name ?? "--";
      },
    },
    {
      header: "Billable",
      accessor: "type",
      cell: (_, _val) => {
        return _val?.type === "P" ? "Paid" : "Free";
      },
    },
    {
      header: "Forwarded Status",
      accessor: "renewal_date",
      cell: (props, data) => {
        return data?.forward_call_actions ? (
          "Forwarded"
        ) : (
          <p className="text-primary">{"None"}</p>
        );
      },
    },
    {
      header: "Action",
      accessor: "action",
      cell: (_, props) => {
        return (
          <span className="flex mt-2 text-center">
            <span className="text-secondary-900 hover:text-secondary-900/80">
              <FormSelect
                bgClasses="bg-none"
                extraClasses="border-0 shadow-none"
                btnMinWidth="min-w-1"
                padding="p-0"
                icon={
                  <Icon name="MenuDots" className="rotate-90 w-4 h-4 ml-auto" />
                }
                options={optionsAssigned}
                isActionDropdown={true}
                rowData={props}
              />
            </span>
          </span>
        );
      },
    },
  ];
  return (
    <section className="bg-white border rounded-lg border-grey-300 h-full w-[calc(100%_-_13rem)] flex flex-col p-3 gap-4 overflow-y-auto">
      <div className="flex  justify-between">
        {isFilter && (
          <div className="flex gap-1 w-full">
            <CommonFilter
              fields={DID_NUMBER_FILTER_FIELDS}
              ref={filterRef}
              onFilterChange={handleFilterChange}
            />
            <CommonButton
              submitText={"Reset"}
              btnType="button"
              bgColor="bg-white"
              border="border-primary"
              hoverBgColor="hover:bg-primary/90"
              textColor="text-primary"
              extraClasses="hover:text-white"
              contentClasses="flex-row-reverse"
              onClick={handleReset}
            />
          </div>
        )}
        <div className="flex w-full justify-end gap-2">
          <Search
            placeholder="Search"
            inputClasses="h-full"
            extraClasses="h-full"
            onChange={(e) => setSearch(e.target.value)}
            value={search}
          />
          <CommonButton
            btnType="button"
            bgColor="bg-white"
            border="border-[#009FC9]"
            hoverBgColor="hover:bg-[#009FC9]/90"
            textColor="text-[#009FC9]"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
            isIcon={true}
            Icon={<Icon name="Refresh" className="w-5 h-5" />}
            onClick={handleRefetchTableData}
          />
          <CommonButton
            btnType="button"
            bgColor="bg-white"
            border="border-[#009FC9]"
            hoverBgColor="hover:bg-[#009FC9]/90"
            textColor="text-[#009FC9]"
            extraClasses="hover:text-white"
            contentClasses="flex-row-reverse"
            isIcon={true}
            Icon={<Icon name="FilterLine" />}
            onClick={handleFilter}
          />
        </div>
      </div>
      <CommonTable
        {...{
          queryKey: "virtualNumber",
          queryFn: getVirtualNumbers,
          columns: callColumns,
          filters,
          company_uuid: companyUUID,
          search,
        }}
        ref={tableRef}
      />

      <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        isLoading={isPending}
        onConfirm={() => {
          mutate(showDeleteConfirmation?.uuid);
        }}
        message={`Are you sure want to delete this virtual number?`}
      />
    </section>
  );
};

export default VirtualNumber;
