//@ts-nocheck
import { useState, useRef } from "react";
import { useOutletContext } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Icon } from "@/assets";
import { Search, FormSelect, ConfirmationAlert } from "@/Widgets";
import { CommonButton, CommonTable } from "@/components";
import { deleteSite, getCompaniesSites, getVirtualNumbers } from "../../action";
import { showSuccessToast } from "@/Widgets/Toaster";
import { CommonFilter, transFilterObject } from "@/utils/commonFilters";
import { SITE_FILTER } from "@/constants";

const Site = () => {
  const queryClient = useQueryClient();
  const { companyUUID } = useOutletContext();
  const [search, setSearch] = useState<string>("");
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(null);
  const [isFilter, setIsFiltered] = useState(false);
  const [filters, setFilters] = useState<{ key: string; value: string }[]>([]);
  const filterRef = useRef(null);
  const tableRef = useRef(null);
  const { mutate, isPending } = useMutation({
    mutationFn: deleteSite,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["getCompaniesSites"] });
      showSuccessToast(data?.data?.message || "Site deleted successfully");
      setShowDeleteConfirmation(null);
    },
  });

  const handleRefetchTableData = () => {
    if (tableRef?.current) {
      tableRef?.current?.refetchTable();
    }
  };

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
    // {
    //   id: 1,
    //   name: "Edit",
    //   value: "edit",
    //   icon: <Icon name="Pen" />,
    //   cb: (initialData) => {},
    // },
    {
      id: 2,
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
      header: "Name",
      accessor: "name",
    },
    {
      header: "Address",
      accessor: "address",
    },
    {
      header: "Country",
      accessor: "country",
    },
    {
      header: "State",
      accessor: "state",
    },
    {
      header: "City",
      accessor: "city",
    },
    {
      header: "Postal Code",
      accessor: "postal_code",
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
      <div className="flex justify-between">
        {isFilter && (
          <div className="flex gap-1 w-full">
            <CommonFilter
              fields={SITE_FILTER}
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
        <div className="flex  w-full justify-end gap-2">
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
      <div>
        <CommonTable
          {...{
            queryKey: "getCompaniesSites",
            queryFn: getCompaniesSites,
            columns: callColumns,
            filters,
            company_uuid: companyUUID,
            search,
          }}
          ref={tableRef}
        />
      </div>

      <ConfirmationAlert
        show={!!showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(null)}
        isLoading={isPending}
        onConfirm={() => {
          mutate(showDeleteConfirmation?.uuid);
        }}
        message={`Are you sure want to delete this site?`}
      />
    </section>
  );
};

export default Site;
